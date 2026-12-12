"""Train LightGBM surrogate models and two-layer anomaly detector, then save artifacts."""

from __future__ import annotations

from pathlib import Path
import joblib
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from sklearn.compose import ColumnTransformer
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.model_selection import cross_val_predict, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OrdinalEncoder

from ml.anomaly import ANOMALY_FEATURES, AnomalyDetector
from ml.data_loader import DOWNSTREAM_TARGET_COLUMNS, load_building_data

ENERGY_FEATURES = [
    "Building_Type",
    "Construction_Age_Years",
    "Floor_Area_m2",
    "Number_of_Floors",
    "Lifecycle_Stage",
    "Lifecycle_Cost_Index",
    "Occupancy_Count",
    "Occupancy_Rate_Percent",
    "HVAC_Load_kW",
    "Lighting_Load_kW",
    "Daylight_Utilization_Percent",
    "Renewable_Energy_Output_kW",
    "Battery_Storage_Level_Percent",
    "Total_Active_Load_kW",
    "Load_Per_Occupant",
    "HVAC_Intensity_kW_m2",
    "Daylight_Deficit",
    "Net_Renewable_Offset",
]

COMFORT_FEATURES = [
    "Indoor_Temperature_C",
    "Indoor_Humidity_Percent",
    "CO2_Concentration_ppm",
    "PM2_5_Level",
    "Noise_Level_dB",
    "Daylight_Utilization_Percent",
    "Occupancy_Rate_Percent",
    "HVAC_Load_kW",
    "Lighting_Load_kW",
    "Building_Type",
]


def _validate_no_leakage(feature_cols: list[str], target_name: str) -> None:
    """Enforce leakage guardrails against downstream composite targets and IDs."""
    forbidden = set(DOWNSTREAM_TARGET_COLUMNS) | {
        "Building_ID",
        "Grid_Energy_Consumption_kWh",
        "Occupant_Comfort_Score",
    }
    overlap = forbidden.intersection(feature_cols)
    if overlap:
        raise ValueError(
            f"Data leakage detected for {target_name}: forbidden features {sorted(overlap)}"
        )


def build_lgbm_pipeline(feature_cols: list[str], df: pd.DataFrame) -> Pipeline:
    """Build a ColumnTransformer + LGBMRegressor pipeline encoding categoricals cleanly."""
    cat_cols = [
        col
        for col in feature_cols
        if df[col].dtype == "object" or str(df[col].dtype) in {"category", "string", "str"}
    ]
    num_cols = [col for col in feature_cols if col not in cat_cols]

    preprocessor = ColumnTransformer(
        transformers=[
            (
                "cat",
                OrdinalEncoder(
                    handle_unknown="use_encoded_value",
                    unknown_value=-1,
                ),
                cat_cols,
            ),
            ("num", "passthrough", num_cols),
        ],
        remainder="drop",
        verbose_feature_names_out=False,
    )

    model = LGBMRegressor(
        n_estimators=300,
        learning_rate=0.05,
        num_leaves=31,
        subsample_for_bin=50000,
        random_state=42,
        verbose=-1,
    )

    return Pipeline(
        steps=[
            ("preprocessor", preprocessor),
            ("regressor", model),
        ]
    )


def evaluate_and_fit_surrogate(
    df: pd.DataFrame,
    feature_cols: list[str],
    target_col: str,
    train_idx: pd.Index,
    test_idx: pd.Index,
) -> tuple[Pipeline, dict[str, float]]:
    """Evaluate on 80/20 stratified split, then fit production pipeline on full dataset."""
    _validate_no_leakage(feature_cols, target_col)

    x_train = df.loc[train_idx, feature_cols]
    y_train = df.loc[train_idx, target_col]
    x_test = df.loc[test_idx, feature_cols]
    y_test = df.loc[test_idx, target_col]

    eval_pipe = build_lgbm_pipeline(feature_cols, df)
    eval_pipe.fit(x_train, y_train)
    preds = eval_pipe.predict(x_test)

    metrics = {
        "r2": round(float(r2_score(y_test, preds)), 4),
        "mae": round(float(mean_absolute_error(y_test, preds)), 4),
    }

    prod_pipe = build_lgbm_pipeline(feature_cols, df)
    prod_pipe.fit(df[feature_cols], df[target_col])
    return prod_pipe, metrics


def train_all(
    data_dir: str | Path = "./data",
    artifacts_dir: str | Path = "./artifacts",
) -> dict:
    """Train all surrogate models and anomaly detector, and persist artifacts."""
    df, source_csv = load_building_data(data_dir)
    artifacts_path = Path(artifacts_dir)
    artifacts_path.mkdir(parents=True, exist_ok=True)

    train_idx, test_idx = train_test_split(
        df.index,
        test_size=0.2,
        random_state=42,
        stratify=df["Building_Type"],
    )

    energy_model, energy_metrics = evaluate_and_fit_surrogate(
        df, ENERGY_FEATURES, "Grid_Energy_Consumption_kWh", train_idx, test_idx
    )
    carbon_model, carbon_metrics = evaluate_and_fit_surrogate(
        df, ENERGY_FEATURES, "Carbon_Emission_kgCO2", train_idx, test_idx
    )
    comfort_model, comfort_metrics = evaluate_and_fit_surrogate(
        df, COMFORT_FEATURES, "Occupant_Comfort_Score", train_idx, test_idx
    )

    # Use 5-fold out-of-fold predictions for honest Layer 1 energy residuals
    oof_pipe = build_lgbm_pipeline(ENERGY_FEATURES, df)
    oof_energy_preds = cross_val_predict(
        oof_pipe, df[ENERGY_FEATURES], df["Grid_Energy_Consumption_kWh"], cv=5
    )
    energy_residuals = df["Grid_Energy_Consumption_kWh"].to_numpy() - oof_energy_preds

    anomaly_detector = AnomalyDetector(contamination=0.15, random_state=42)
    anomaly_detector.fit(df, energy_residuals)
    anomaly_results = anomaly_detector.predict(df, energy_residuals)

    metadata = {
        "source_csv": str(source_csv),
        "n_rows": int(len(df)),
        "energy_features": ENERGY_FEATURES,
        "comfort_features": COMFORT_FEATURES,
        "anomaly_features": ANOMALY_FEATURES,
        "downstream_excluded": DOWNSTREAM_TARGET_COLUMNS,
        "metrics": {
            "Grid_Energy_Consumption_kWh": energy_metrics,
            "Carbon_Emission_kgCO2": carbon_metrics,
            "Occupant_Comfort_Score": comfort_metrics,
        },
        "residual_threshold_kwh": round(anomaly_detector.residual_threshold_, 4),
    }

    joblib.dump(energy_model, artifacts_path / "energy_model.joblib")
    joblib.dump(carbon_model, artifacts_path / "carbon_model.joblib")
    joblib.dump(comfort_model, artifacts_path / "comfort_model.joblib")
    joblib.dump(anomaly_detector, artifacts_path / "anomaly_detector.joblib")
    joblib.dump(metadata, artifacts_path / "model_metadata.joblib")

    print(f"Source dataset: {source_csv} ({len(df)} rows)")
    print("\n=== 80/20 Stratified Test Split Metrics ===")
    for target, m in metadata["metrics"].items():
        print(f"  {target:<30} | R2: {m['r2']:.4f} | MAE: {m['mae']:.4f}")

    print(f"\nLayer 1 Residual Threshold (85th pct): {anomaly_detector.residual_threshold_:.2f} kWh")
    print(f"Total Flagged Anomalies (Layer 1 or 2): {int(anomaly_results['Is_Anomaly'].sum())} / {len(df)}")

    df_with_anom = pd.concat([df[["Building_ID", "Building_Type"]], anomaly_results], axis=1)
    for b_type in ["Commercial", "Institutional"]:
        sub = df_with_anom[df_with_anom["Building_Type"] == b_type]
        flagged = sub[sub["Is_Anomaly"]]
        print(
            f"  {b_type:<15} | Total: {len(sub):>3} | Flagged: {len(flagged):>3} "
            f"(L1: {int(sub['Layer1_Energy_Anomaly'].sum())}, L2: {int(sub['Layer2_Operational_Anomaly'].sum())})"
        )
        if not flagged.empty:
            sample = flagged.iloc[0]
            print(f"    Sample {sample['Building_ID']}: {sample['Anomaly_Reasons']}")

    print("\nSaved artifacts:")
    for p in sorted(artifacts_path.glob("*.joblib")):
        print(f"  - {p}")

    return metadata


if __name__ == "__main__":
    train_all()
