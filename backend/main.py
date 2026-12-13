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
from backend.db import get_recent_runs, init_db, log_optimization_run
from backend.schemas import (
    AgentChatRequest,
    AgentChatResponse,
    BuildingsResponse,
    HealthResponse,
    HistoryResponse,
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

    # 250-point waste quadrant & sensor scatter samples
    quad_n = min(250, total_buildings)
    quad_df = enriched.sample(n=quad_n, random_state=7) if total_buildings > quad_n else enriched
    waste_quadrant = [
        {
            "Building_ID": str(r["Building_ID"]),
            "Building_Type": str(r["Building_Type"]),
            "Occupancy_Rate_Percent": round(float(r["Occupancy_Rate_Percent"]), 2),
            "HVAC_Load_kW": round(float(r["HVAC_Load_kW"]), 2),
            "HVAC_Intensity_kW_m2": round(float(r["HVAC_Intensity_kW_m2"]), 4),
            "Grid_Energy_Consumption_kWh": round(float(r["Grid_Energy_Consumption_kWh"]), 2),
            "is_anomaly": bool(r["is_anomaly"]),
        }
        for _, r in quad_df.iterrows()
    ]
    sensor_scatter = [
        {
            "Building_ID": str(r["Building_ID"]),
            "Building_Type": str(r["Building_Type"]),
            "Sensor_Health_Index": round(float(r["Sensor_Health_Index"]), 2),
            "Equipment_Failure_Risk": round(float(r["Equipment_Failure_Risk"]), 3),
            "is_anomaly": bool(r["is_anomaly"]),
        }
        for _, r in quad_df.iterrows()
    ]
    median_hvac_intensity = round(float(enriched["HVAC_Intensity_kW_m2"].median()), 4)
    p95_hvac_intensity = round(float(enriched["HVAC_Intensity_kW_m2"].quantile(0.95)), 4)
    p96_hvac_intensity = round(float(enriched["HVAC_Intensity_kW_m2"].quantile(0.96)), 4)

    # Top 8 feature importances from energy_model (supports both tree and linear models)
    feature_labels = {
        "HVAC_Load_kW": "HVAC Load (kW)",
        "Lighting_Load_kW": "Lighting Load (kW)",
        "Floor_Area_m2": "Floor Area (m²)",
        "Occupancy_Rate_Percent": "Occupancy Rate (%)",
        "Occupancy_Count": "Occupancy Count",
        "Total_Active_Load_kW": "Total Active Load (kW)",
        "HVAC_Intensity_kW_m2": "HVAC Intensity (kW/m²)",
        "Load_Per_Occupant": "Load Per Occupant",
        "Renewable_Energy_Output_kW": "Renewable Output (kW)",
        "Net_Renewable_Offset": "Net Renewable Offset",
        "Daylight_Utilization_Percent": "Daylight Utilization (%)",
        "Daylight_Deficit": "Daylight Deficit (%)",
        "Battery_Storage_Level_Percent": "Battery Storage (%)",
        "Construction_Age_Years": "Building Age (Years)",
        "Lifecycle_Cost_Index": "Lifecycle Cost Index",
        "Number_of_Floors": "Number of Floors",
        "Building_Type": "Building Type",
        "Lifecycle_Stage": "Lifecycle Stage",
    }
    try:
        feat_names = list(energy_model.named_steps["preprocessor"].get_feature_names_out())
        reg = energy_model.named_steps["regressor"]
        if hasattr(reg, "feature_importances_"):
            importances = [float(x) for x in reg.feature_importances_]
        elif hasattr(reg, "coef_"):
            importances = [abs(float(x)) for x in reg.coef_]
        else:
            importances = [1.0 for _ in feat_names]
        total_imp = max(sum(importances), 1e-6)
        paired = sorted(
            zip(feat_names, importances),
            key=lambda item: item[1],
            reverse=True,
        )[:8]
        feature_importance = [
            {
                "feature": fname,
                "label": feature_labels.get(fname, fname.replace("_", " ")),
                "importance": round(float(imp) / float(total_imp) * 100.0, 2),
            }
            for fname, imp in paired
        ]
    except Exception:
        feature_importance = []

    # Anomaly tag counts across the dataset
    target_tags = [
        "Excess Grid Energy / Phantom Load",
        "High HVAC at Low Occupancy",
        "Lighting Waste Despite High Daylight",
        "Degraded Sensor Health",
        "Elevated Equipment Failure Risk",
    ]
    tag_counts: dict[str, int] = {t: 0 for t in target_tags}
    for tags in enriched["anomaly_tags"]:
        for t in tags:
            if t in tag_counts:
                tag_counts[t] += 1
    anomaly_breakdown = [
        {"category": k, "count": v}
        for k, v in sorted(tag_counts.items(), key=lambda x: x[1], reverse=True)
    ]

    # Portfolio savings potential if flagged Commercial & Institutional buildings are optimized
    flagged_ci = enriched[
        enriched["is_anomaly"] & enriched["Building_Type"].isin(["Commercial", "Institutional"])
    ]
    if not flagged_ci.empty:
        est_kwh = float(
            (
                flagged_ci["Energy_Residual_kWh"].clip(lower=0.0) * 0.65
                + flagged_ci["Grid_Energy_Consumption_kWh"] * 0.10
            ).sum()
        )
    else:
        est_kwh = 0.0
    portfolio_savings_potential = {
        "flagged_ci_count": int(len(flagged_ci)),
        "estimated_kwh_saved": round(est_kwh, 2),
        "estimated_mwh_saved": round(est_kwh / 1000.0, 2),
        "estimated_co2_tons_saved": round((est_kwh * 0.42) / 1000.0, 2),
    }

    # Building Type breakdown: Expected vs Actual Energy
    bt_grouped = (
        enriched.groupby("Building_Type", dropna=False)
        .agg(
            count=("Building_ID", "count"),
            expected_kwh=("Predicted_Grid_kWh", "mean"),
            actual_kwh=("Grid_Energy_Consumption_kWh", "mean"),
        )
        .reset_index()
    )
    building_type_breakdown = [
        {
            "building_type": str(r["Building_Type"]),
            "count": int(r["count"]),
            "expected_kwh": round(float(r["expected_kwh"]), 0),
            "actual_kwh": round(float(r["actual_kwh"]), 0),
        }
        for _, r in bt_grouped.iterrows()
    ]

    # 4-bracket Portfolio Grid Consumption Tiers
    grid_vals = enriched["Grid_Energy_Consumption_kWh"]
    tier_defs = [
        ("0–5,000 kWh Efficient", grid_vals < 5000),
        ("5,000–10,000 kWh Standard", (grid_vals >= 5000) & (grid_vals < 10000)),
        ("10,000–15,000 kWh Elevated", (grid_vals >= 10000) & (grid_vals < 15000)),
        ("15,000+ kWh Excessive Waste", grid_vals >= 15000),
    ]
    consumption_tiers = [
        {
            "tier": label,
            "count": int(mask.sum()),
            "commercial_count": int((mask & (enriched["Building_Type"] == "Commercial")).sum()),
            "institutional_count": int((mask & (enriched["Building_Type"] == "Institutional")).sum()),
        }
        for label, mask in tier_defs
    ]

    # Equipment safety check across flagged buildings
    flagged_all = enriched[enriched["is_anomaly"]]
    needs_insp_mask = (
        (flagged_all["Sensor_Health_Index"] < 60.0)
        | (flagged_all["Equipment_Failure_Risk"] > 0.7)
    )
    needs_inspection = int(needs_insp_mask.sum())
    ready_auto = int(len(flagged_all) - needs_inspection)
    safety_check = [
        {"status": "Approved for Auto-Control", "count": ready_auto},
        {"status": "Held for Technician Inspection", "count": needs_inspection},
    ]

    # Pick a clean anomalous Commercial building (Sensor_Health_Index >= 60) as Tab 3 default
    clean_comm_anom = enriched[
        enriched["is_anomaly"]
        & (enriched["Building_Type"] == "Commercial")
        & (enriched["Sensor_Health_Index"] >= 60.0)
        & (enriched["Equipment_Failure_Risk"] <= 0.7)
    ]
    default_agent_building_id = (
        str(clean_comm_anom.iloc[0]["Building_ID"])
        if not clean_comm_anom.empty
        else str(enriched.iloc[0]["Building_ID"])
    )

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
        "waste_quadrant": waste_quadrant,
        "median_hvac_intensity": median_hvac_intensity,
        "p95_hvac_intensity": p95_hvac_intensity,
        "p96_hvac_intensity": p96_hvac_intensity,
        "feature_importance": feature_importance,
        "anomaly_breakdown": anomaly_breakdown,
        "building_type_breakdown": building_type_breakdown,
        "consumption_tiers": consumption_tiers,
        "safety_check": safety_check,
        "portfolio_savings_potential": portfolio_savings_potential,
        "sensor_scatter": sensor_scatter,
        "default_agent_building_id": default_agent_building_id,
    }


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize models, SQLite audit DB, and batch-scored portfolio state on startup."""
    init_db()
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
    if payload.overrides:
        allowed_override_keys = {
            "Occupancy_Rate_Percent",
            "Indoor_Temperature_C",
            "Indoor_Humidity_Percent",
            "CO2_Concentration_ppm",
            "HVAC_Load_kW",
            "Lighting_Load_kW",
            "Daylight_Utilization_Percent",
            "Renewable_Energy_Output_kW",
            "Battery_Storage_Level_Percent",
        }
        old_occ_rate = max(float(row_dict.get("Occupancy_Rate_Percent", 50.0)), 1.0)
        for k, v in payload.overrides.items():
            if k in allowed_override_keys and v is not None:
                row_dict[k] = float(v)
        if "Occupancy_Rate_Percent" in payload.overrides:
            scale = float(row_dict["Occupancy_Rate_Percent"]) / old_occ_rate
            row_dict["Occupancy_Count"] = max(1, int(round(float(row_dict.get("Occupancy_Count", 10)) * scale)))
        # Recompute engineered features for the overridden simulation state
        row_dict["Total_Active_Load_kW"] = float(row_dict["HVAC_Load_kW"]) + float(row_dict["Lighting_Load_kW"])
        row_dict["Load_Per_Occupant"] = row_dict["Total_Active_Load_kW"] / max(float(row_dict.get("Occupancy_Count", 1)), 1.0)
        row_dict["HVAC_Intensity_kW_m2"] = float(row_dict["HVAC_Load_kW"]) / max(float(row_dict.get("Floor_Area_m2", 1.0)), 1.0)
        row_dict["Daylight_Deficit"] = 100.0 - float(row_dict["Daylight_Utilization_Percent"])
        row_dict["Net_Renewable_Offset"] = float(row_dict["Renewable_Energy_Output_kW"]) - row_dict["Total_Active_Load_kW"]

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
    profile_keys = [
        "Building_ID",
        "Building_Type",
        "Lifecycle_Stage",
        "Floor_Area_m2",
        "Number_of_Floors",
        "Construction_Age_Years",
        "Occupancy_Count",
        "Occupancy_Rate_Percent",
        "HVAC_Load_kW",
        "Lighting_Load_kW",
        "Indoor_Temperature_C",
        "Indoor_Humidity_Percent",
        "CO2_Concentration_ppm",
        "Air_Quality_Index",
        "Daylight_Utilization_Percent",
        "Renewable_Energy_Output_kW",
        "Battery_Storage_Level_Percent",
        "Grid_Energy_Consumption_kWh",
        "Carbon_Emission_kgCO2",
        "Occupant_Comfort_Score",
        "Sensor_Health_Index",
        "Equipment_Failure_Risk",
        "Energy_Efficiency_Rating",
    ]
    building_features = {
        k: (
            str(row_dict[k])
            if isinstance(row_dict.get(k), str)
            else (float(row_dict[k]) if row_dict.get(k) is not None else None)
        )
        for k in profile_keys
        if k in row_dict
    }
    log_optimization_run(
        building_id=opt_result["building_id"],
        building_type=opt_result["building_type"],
        comfort_priority=opt_result["comfort_priority"],
        baseline_kwh=opt_result["baseline_metrics"]["grid_energy_kwh"],
        optimized_kwh=opt_result["optimized_metrics"]["grid_energy_kwh"],
        kwh_saved=opt_result["savings_summary"]["kwh_saved"],
        bms_approved=opt_result["guardrails"]["bms_writeback_approved"],
    )

    return OptimizeResponse(
        **opt_result,
        anomaly_info=anomaly_info,
        building_features=building_features,
        recommendations=recommendations,
    )


@app.get("/api/history", response_model=HistoryResponse)
def optimization_history(limit: int = Query(default=25, ge=1, le=200)) -> HistoryResponse:
    """Return persisted optimization dispatch history from SQLite."""
    runs = get_recent_runs(limit=limit)
    return HistoryResponse(total_runs=len(runs), runs=runs)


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


@app.post("/api/reset-dataset", response_model=UploadCsvResponse)
def reset_dataset() -> UploadCsvResponse:
    """Reload the default ./data/buildings.csv dataset and re-score portfolio state."""
    df, source_csv = load_building_data(DATA_DIR)
    _score_and_store_dataframe(df, str(source_csv))
    overview = APP_STATE["overview"]
    return UploadCsvResponse(
        status="ok",
        filename=Path(source_csv).name,
        dataset_rows=overview["total_buildings"],
        total_anomalies=overview["total_anomalies"],
        commercial_anomalies=overview["commercial_anomalies"],
        institutional_anomalies=overview["institutional_anomalies"],
    )
