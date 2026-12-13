"""Train and compare surrogate models (Ridge, RF, HistGB, LightGBM) and anomaly detector."""

from __future__ import annotations

from pathlib import Path
import joblib
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.model_selection import cross_val_predict, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OrdinalEncoder, StandardScaler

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


def build_pipeline(feature_cols: list[str], df: pd.DataFrame, estimator: object) -> Pipeline:
    """Build a ColumnTransformer + Regressor pipeline encoding categoricals and scaling numerics."""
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
            ("num", StandardScaler(), num_cols),
        ],
        remainder="drop",
        verbose_feature_names_out=False,
    )

    return Pipeline(
        steps=[
            ("preprocessor", preprocessor),
            ("regressor", estimator),
        ]
    )


def _candidate_estimators() -> dict[str, object]:
    """Return regularized candidate regressors for CV model selection."""
    return {
        "Ridge": Ridge(alpha=10.0),
        "RandomForest": RandomForestRegressor(
            n_estimators=80,
            max_depth=8,
            min_samples_leaf=20,
            random_state=42,
            n_jobs=1,
        ),
        "HistGradientBoosting": HistGradientBoostingRegressor(
            max_iter=150,
            learning_rate=0.05,
            max_leaf_nodes=31,
            min_samples_leaf=30,
            random_state=42,
        ),
        "LightGBM": LGBMRegressor(
            n_estimators=200,
            learning_rate=0.05,
            num_leaves=31,
            min_child_samples=30,
            subsample_for_bin=50000,
            random_state=42,
            n_jobs=1,
            verbose=-1,
        ),
    }


def evaluate_and_fit_surrogate(
    df: pd.DataFrame,
    feature_cols: list[str],
    target_col: str,
    train_idx: pd.Index,
    test_idx: pd.Index,
) -> tuple[Pipeline, dict]:
    """Compare candidate regressors via 3-fold CV, evaluate best on 20% test split, and refit."""
    _validate_no_leakage(feature_cols, target_col)

    x_train = df.loc[train_idx, feature_cols]
    y_train = df.loc[train_idx, target_col]
    x_test = df.loc[test_idx, feature_cols]
    y_test = df.loc[test_idx, target_col]

    best_name = ""
    best_cv_r2 = -float("inf")
    candidates = _candidate_estimators()
    candidate_cv_r2: dict[str, float] = {}

    for name, est in candidates.items():
        pipe = build_pipeline(feature_cols, df, est)
        cv_scores = cross_val_score(pipe, x_train, y_train, cv=3, scoring="r2")
        mean_cv = float(np.mean(cv_scores))
        candidate_cv_r2[name] = round(mean_cv, 4)
        if mean_cv > best_cv_r2:
            best_cv_r2 = mean_cv
            best_name = name

    eval_pipe = build_pipeline(feature_cols, df, _candidate_estimators()[best_name])
    eval_pipe.fit(x_train, y_train)
    preds = eval_pipe.predict(x_test)

    mae = float(mean_absolute_error(y_test, preds))
    wmape = float(np.sum(np.abs(y_test - preds)) / np.maximum(np.sum(np.abs(y_test)), 1e-6) * 100.0)
    precision_pct = max(0.0, 100.0 - wmape)

    metrics = {
        "best_model": best_name,
        "cv_r2": round(best_cv_r2, 4),
        "r2": round(float(r2_score(y_test, preds)), 4),
        "mae": round(mae, 4),
        "wmape": round(wmape, 2),
        "precision_pct": round(precision_pct, 2),
        "candidate_cv_r2": candidate_cv_r2,
    }

    prod_pipe = build_pipeline(feature_cols, df, _candidate_estimators()[best_name])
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

    # Also fit a regularized LGBM for feature importance fallback if Ridge wins
    oof_pipe = build_pipeline(ENERGY_FEATURES, df, _candidate_estimators()[energy_metrics["best_model"]])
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
    print("\n=== 80/20 Stratified Test Split Metrics (Best CV Model Selected) ===")
    for target, m in metadata["metrics"].items():
        print(
            f"  {target:<30} | Model: {m['best_model']:<20} | "
            f"R2: {m['r2']:.4f} | MAE: {m['mae']:.2f} | Precision: {m['precision_pct']:.2f}%"
        )

    print(f"\nLayer 1 Residual Threshold (85th pct): {anomaly_detector.residual_threshold_:.2f} kWh")
    print(f"Total Flagged Anomalies (Layer 1 or 2): {int(anomaly_results['Is_Anomaly'].sum())} / {len(df)}")

    return metadata


if __name__ == "__main__":
    train_all()
