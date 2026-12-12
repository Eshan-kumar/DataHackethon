"""FastAPI backend exposing ML surrogate models, anomaly detector, and optimization agent."""

from __future__ import annotations

from contextlib import asynccontextmanager
import io
import os
from pathlib import Path
from typing import Any
from dotenv import load_dotenv
from fastapi import Body, FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
import joblib
import pandas as pd

from backend.agent_service import chat_with_agent, generate_facility_recommendations
from backend.schemas import (
    AgentChatRequest,
    AgentChatResponse,
    BuildingsResponse,
    HealthResponse,
    OptimizeRequest,
    OptimizeResponse,
    OverviewMetricsResponse,
    UploadCsvResponse,
)
from ml.data_loader import (
    EXPECTED_COLUMNS,
    engineer_features,
    impute_missing_values,
    load_building_data,
)
from ml.optimizer import optimize_building

load_dotenv(dotenv_path=Path(__file__).resolve().parent / ".env", override=False)

ARTIFACTS_DIR = Path("./artifacts")
DATA_DIR = Path("./data")

APP_STATE: dict[str, Any] = {
    "artifacts_loaded": False,
    "energy_model": None,
    "anomaly_detector": None,
    "metadata": None,
    "df": None,
    "source_csv": "",
    "overview": None,
}


def _load_ml_artifacts() -> None:
    """Load trained models and anomaly detector into memory."""
    APP_STATE["energy_model"] = joblib.load(ARTIFACTS_DIR / "energy_model.joblib")
    APP_STATE["anomaly_detector"] = joblib.load(ARTIFACTS_DIR / "anomaly_detector.joblib")
    APP_STATE["metadata"] = joblib.load(ARTIFACTS_DIR / "model_metadata.joblib")
    APP_STATE["artifacts_loaded"] = True


def _score_and_store_dataframe(df: pd.DataFrame, source_label: str) -> None:
    """Run batch energy predictions and anomaly scoring and cache overview metrics."""
    energy_model = APP_STATE["energy_model"]
    anomaly_detector = APP_STATE["anomaly_detector"]
    metadata = APP_STATE["metadata"]

    energy_features = metadata["energy_features"]
    pred_grid = energy_model.predict(df[energy_features])
    residuals = df["Grid_Energy_Consumption_kWh"].to_numpy() - pred_grid
    anom_df = anomaly_detector.predict(df, residuals)

    enriched = df.copy()
    enriched["Predicted_Grid_kWh"] = pred_grid.round(2)
    enriched["Energy_Residual_kWh"] = anom_df["Energy_Residual_kWh"]
    enriched["is_anomaly"] = anom_df["Is_Anomaly"].astype(bool)
    enriched["anomaly_tags"] = anom_df["Anomaly_Reasons"]
    enriched["Anomaly_Score"] = anom_df["Anomaly_Score"]
    enriched["Layer1_Energy_Anomaly"] = anom_df["Layer1_Energy_Anomaly"].astype(bool)
    enriched["Layer2_Operational_Anomaly"] = anom_df["Layer2_Operational_Anomaly"].astype(bool)

    APP_STATE["df"] = enriched
    APP_STATE["source_csv"] = source_label

    # Precompute overview metrics
    total_buildings = int(len(enriched))
    total_anomalies = int(enriched["is_anomaly"].sum())
    commercial_anomalies = int(
        enriched.loc[enriched["Building_Type"] == "Commercial", "is_anomaly"].sum()
    )
    institutional_anomalies = int(
        enriched.loc[enriched["Building_Type"] == "Institutional", "is_anomaly"].sum()
    )

    sample_n = min(150, total_buildings)
    sample_df = enriched.sample(n=sample_n, random_state=42) if total_buildings > sample_n else enriched
    actual_vs_predicted = [
        {
            "building_id": str(r["Building_ID"]),
            "building_type": str(r["Building_Type"]),
            "actual_kwh": round(float(r["Grid_Energy_Consumption_kWh"]), 2),
            "predicted_kwh": round(float(r["Predicted_Grid_kWh"]), 2),
            "is_anomaly": bool(r["is_anomaly"]),
        }
        for _, r in sample_df.iterrows()
    ]

    lifecycle_grouped = (
        enriched.groupby("Lifecycle_Stage", dropna=False)
        .agg(
            count=("Building_ID", "count"),
            avg_grid_energy_kwh=("Grid_Energy_Consumption_kWh", "mean"),
            total_grid_energy_kwh=("Grid_Energy_Consumption_kWh", "sum"),
            avg_comfort_score=("Occupant_Comfort_Score", "mean"),
        )
        .reset_index()
    )
    lifecycle_breakdown = [
        {
            "lifecycle_stage": str(r["Lifecycle_Stage"]),
            "count": int(r["count"]),
            "avg_grid_energy_kwh": round(float(r["avg_grid_energy_kwh"]), 2),
            "total_grid_energy_kwh": round(float(r["total_grid_energy_kwh"]), 2),
            "avg_comfort_score": round(float(r["avg_comfort_score"]), 2),
        }
        for _, r in lifecycle_grouped.iterrows()
    ]

    APP_STATE["overview"] = {
        "total_buildings": total_buildings,
        "total_anomalies": total_anomalies,
        "commercial_anomalies": commercial_anomalies,
        "institutional_anomalies": institutional_anomalies,
        "avg_occupant_comfort_score": round(float(enriched["Occupant_Comfort_Score"].mean()), 2),
        "total_grid_energy_kwh": round(float(enriched["Grid_Energy_Consumption_kWh"].sum()), 2),
        "model_metrics": metadata["metrics"],
        "actual_vs_predicted": actual_vs_predicted,
        "lifecycle_breakdown": lifecycle_breakdown,
    }


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize models and batch-scored portfolio state on startup."""
    _load_ml_artifacts()
    df, source_csv = load_building_data(DATA_DIR)
    _score_and_store_dataframe(df, str(source_csv))
    yield


app = FastAPI(
    title="Green Building HVAC & Comfort Optimization API",
    version="1.0.0",
    lifespan=lifespan,
)

allowed_origins = ["http://localhost:5173", "http://127.0.0.1:5173"]
env_frontend_url = os.getenv("FRONTEND_URL", "").strip()
if env_frontend_url and env_frontend_url not in allowed_origins:
    allowed_origins.append(env_frontend_url)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _get_building_record(building_id: str) -> dict[str, Any]:
    """Fetch a single enriched building row by Building_ID or raise 404."""
    df: pd.DataFrame = APP_STATE["df"]
    match = df[df["Building_ID"].astype(str) == building_id]
    if match.empty:
        raise HTTPException(status_code=404, detail=f"Building '{building_id}' not found.")
    return match.iloc[0].to_dict()


@app.get("/api/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    """Return service health, dataset row count, artifact status, and target type counts."""
    df: pd.DataFrame = APP_STATE["df"]
    counts = {
        "total": int(len(df)),
        "commercial": int((df["Building_Type"] == "Commercial").sum()),
        "institutional": int((df["Building_Type"] == "Institutional").sum()),
    }
    return HealthResponse(
        status="ok",
        dataset_rows=int(len(df)),
        source_csv=APP_STATE["source_csv"],
        artifacts_loaded=bool(APP_STATE["artifacts_loaded"]),
        building_counts=counts,
    )


@app.get("/api/overview-metrics", response_model=OverviewMetricsResponse)
def get_overview_metrics() -> OverviewMetricsResponse:
    """Return portfolio KPIs and chart series."""
    return OverviewMetricsResponse(**APP_STATE["overview"])


@app.get("/api/buildings", response_model=BuildingsResponse)
def list_buildings(
    building_type: str | None = Query(default=None),
    lifecycle_stage: str | None = Query(default=None),
    only_anomalies: bool = Query(default=False),
    search: str | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=10000),
    offset: int = Query(default=0, ge=0),
) -> BuildingsResponse:
    """Filter and return enriched building telemetry and anomaly flags."""
    df: pd.DataFrame = APP_STATE["df"]
    filtered = df

    if building_type:
        filtered = filtered[filtered["Building_Type"] == building_type]
    if lifecycle_stage:
        filtered = filtered[filtered["Lifecycle_Stage"] == lifecycle_stage]
    if only_anomalies:
        filtered = filtered[filtered["is_anomaly"]]
    if search:
        filtered = filtered[
            filtered["Building_ID"].astype(str).str.contains(search, case=False, na=False)
        ]

    total_matching = int(len(filtered))
    sliced = filtered.iloc[offset : offset + limit]

    cols = [
        "Building_ID",
        "Building_Type",
        "Lifecycle_Stage",
        "Construction_Age_Years",
        "Floor_Area_m2",
        "Number_of_Floors",
        "Occupancy_Count",
        "Occupancy_Rate_Percent",
        "HVAC_Load_kW",
        "Lighting_Load_kW",
        "Renewable_Energy_Output_kW",
        "Grid_Energy_Consumption_kWh",
        "Battery_Storage_Level_Percent",
        "Indoor_Temperature_C",
        "Indoor_Humidity_Percent",
        "CO2_Concentration_ppm",
        "Daylight_Utilization_Percent",
        "Occupant_Comfort_Score",
        "Carbon_Emission_kgCO2",
        "Sensor_Health_Index",
        "Equipment_Failure_Risk",
        "Predicted_Grid_kWh",
        "Energy_Residual_kWh",
        "is_anomaly",
        "anomaly_tags",
        "Anomaly_Score",
    ]
    records = sliced[cols].to_dict(orient="records")
    return BuildingsResponse(
        total_matching=total_matching,
        returned=len(records),
        buildings=records,
    )


@app.post("/api/optimize/{building_id}", response_model=OptimizeResponse)
def optimize_single_building(
    building_id: str,
    payload: OptimizeRequest = Body(default_factory=OptimizeRequest),
) -> OptimizeResponse:
    """Run constrained comfort-preserving optimization and generate action recommendations."""
    row_dict = _get_building_record(building_id)
    anomaly_info = {
        "Is_Anomaly": bool(row_dict.get("is_anomaly", False)),
        "Anomaly_Reasons": row_dict.get("anomaly_tags", []),
        "Energy_Residual_kWh": float(row_dict.get("Energy_Residual_kWh", 0.0)),
        "Anomaly_Score": float(row_dict.get("Anomaly_Score", 0.0)),
    }
    opt_result = optimize_building(
        row_dict,
        comfort_priority=payload.comfort_priority,
        artifacts_dir=ARTIFACTS_DIR,
    )
    recommendations = generate_facility_recommendations(row_dict, opt_result, anomaly_info)
    return OptimizeResponse(
        **opt_result,
        anomaly_info=anomaly_info,
        recommendations=recommendations,
    )


@app.post("/api/agent-chat", response_model=AgentChatResponse)
def agent_chat(payload: AgentChatRequest) -> AgentChatResponse:
    """Answer facility questions grounded in optimization and anomaly context."""
    row_dict = _get_building_record(payload.building_id)
    anomaly_info = {
        "Is_Anomaly": bool(row_dict.get("is_anomaly", False)),
        "Anomaly_Reasons": row_dict.get("anomaly_tags", []),
        "Energy_Residual_kWh": float(row_dict.get("Energy_Residual_kWh", 0.0)),
    }
    opt_result = optimize_building(
        row_dict,
        comfort_priority=payload.comfort_priority,
        artifacts_dir=ARTIFACTS_DIR,
    )
    context = {
        "building": {
            "Building_ID": row_dict["Building_ID"],
            "Building_Type": row_dict["Building_Type"],
            "Lifecycle_Stage": row_dict["Lifecycle_Stage"],
            "Occupancy_Rate_Percent": row_dict["Occupancy_Rate_Percent"],
            "Daylight_Utilization_Percent": row_dict["Daylight_Utilization_Percent"],
            "Sensor_Health_Index": row_dict["Sensor_Health_Index"],
            "Equipment_Failure_Risk": row_dict["Equipment_Failure_Risk"],
        },
        "optimization": opt_result,
        "anomaly": anomaly_info,
    }
    reply = chat_with_agent(payload.building_id, payload.message, context)
    return AgentChatResponse(**reply)


@app.post("/api/upload-csv", response_model=UploadCsvResponse)
async def upload_csv(file: UploadFile = File(...)) -> UploadCsvResponse:
    """Accept a CSV upload, validate schema, engineer features, and refresh in-memory state."""
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only .csv files are supported.")

    raw_bytes = await file.read()
    try:
        uploaded_df = pd.read_csv(io.BytesIO(raw_bytes))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid CSV file: {exc}") from exc

    missing_cols = [col for col in EXPECTED_COLUMNS if col not in uploaded_df.columns]
    if missing_cols:
        raise HTTPException(
            status_code=400,
            detail=f"CSV is missing required columns: {missing_cols[:10]}",
        )

    clean_df = impute_missing_values(uploaded_df)
    featured_df = engineer_features(clean_df)
    _score_and_store_dataframe(featured_df, f"uploaded:{file.filename}")

    overview = APP_STATE["overview"]
    return UploadCsvResponse(
        status="ok",
        filename=file.filename,
        dataset_rows=overview["total_buildings"],
        total_anomalies=overview["total_anomalies"],
        commercial_anomalies=overview["commercial_anomalies"],
        institutional_anomalies=overview["institutional_anomalies"],
    )
