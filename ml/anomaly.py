"""Two-layer anomaly detection engine for building energy and operational faults."""

from __future__ import annotations

from dataclasses import dataclass, field
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest

ANOMALY_FEATURES = [
    "HVAC_Load_kW",
    "Lighting_Load_kW",
    "Occupancy_Rate_Percent",
    "Sensor_Health_Index",
    "Equipment_Failure_Risk",
    "CO2_Concentration_ppm",
    "Daylight_Utilization_Percent",
]


@dataclass
class AnomalyDetector:
    """Two-layer detector combining energy residual thresholding and IsolationForest."""

    contamination: float = 0.15
    random_state: int = 42
    residual_quantile: float = 0.85
    residual_threshold_: float = 0.0
    thresholds_: dict[str, float] = field(default_factory=dict)
    iso_forest: IsolationForest = field(init=False)

    def __post_init__(self) -> None:
        self.iso_forest = IsolationForest(
            contamination=self.contamination,
            random_state=self.random_state,
        )

    def fit(self, df: pd.DataFrame, energy_residuals: np.ndarray | pd.Series) -> AnomalyDetector:
        """Fit Layer 1 residual threshold, Layer 2 IsolationForest, and diagnostic baselines."""
        residuals_arr = np.asarray(energy_residuals, dtype=float)
        self.residual_threshold_ = float(np.quantile(residuals_arr, self.residual_quantile))

        x_iso = df[ANOMALY_FEATURES].copy()
        self.iso_forest.fit(x_iso)

        self.thresholds_ = {
            "hvac_high": float(df["HVAC_Load_kW"].median()),
            "occupancy_low": float(df["Occupancy_Rate_Percent"].quantile(0.35)),
            "lighting_high": float(df["Lighting_Load_kW"].median()),
            "daylight_high": 60.0,
            "sensor_low": float(min(80.0, df["Sensor_Health_Index"].quantile(0.25))),
            "failure_high": float(max(35.0, df["Equipment_Failure_Risk"].quantile(0.75))),
            "co2_high": float(max(950.0, df["CO2_Concentration_ppm"].quantile(0.80))),
        }
        return self

    def _build_reason_tags(
        self,
        row: pd.Series,
        layer1_flag: bool,
        layer2_flag: bool,
    ) -> list[str]:
        """Generate human-readable diagnostic tags for a flagged building."""
        tags: list[str] = []
        if layer1_flag:
            tags.append("Excess Grid Energy / Phantom Load")

        if (
            row["HVAC_Load_kW"] > self.thresholds_["hvac_high"]
            and row["Occupancy_Rate_Percent"] < self.thresholds_["occupancy_low"]
        ):
            tags.append("High HVAC at Low Occupancy")

        if (
            row["Lighting_Load_kW"] > self.thresholds_["lighting_high"]
            and row["Daylight_Utilization_Percent"] > self.thresholds_["daylight_high"]
        ):
            tags.append("Lighting Waste Despite High Daylight")

        if row["Sensor_Health_Index"] < self.thresholds_["sensor_low"]:
            tags.append("Degraded Sensor Health")

        if row["Equipment_Failure_Risk"] > self.thresholds_["failure_high"]:
            tags.append("Elevated Equipment Failure Risk")

        if row["CO2_Concentration_ppm"] > self.thresholds_["co2_high"]:
            tags.append("Elevated CO2 / Poor Ventilation")

        if (layer1_flag or layer2_flag) and not tags:
            tags.append("Multivariate Operational Anomaly")

        return tags

    def predict(
        self,
        df: pd.DataFrame,
        energy_residuals: np.ndarray | pd.Series,
    ) -> pd.DataFrame:
        """Run both anomaly layers and return flags, scores, and reason tags."""
        residuals_arr = np.asarray(energy_residuals, dtype=float)
        layer1_flags = residuals_arr > self.residual_threshold_

        x_iso = df[ANOMALY_FEATURES].copy()
        iso_preds = self.iso_forest.predict(x_iso)
        iso_scores = -self.iso_forest.decision_function(x_iso)
        layer2_flags = iso_preds == -1

        reasons: list[list[str]] = []
        for idx in range(len(df)):
            l1 = bool(layer1_flags[idx])
            l2 = bool(layer2_flags[idx])
            reasons.append(self._build_reason_tags(df.iloc[idx], l1, l2))

        return pd.DataFrame(
            {
                "Energy_Residual_kWh": np.round(residuals_arr, 2),
                "Layer1_Energy_Anomaly": layer1_flags,
                "Layer2_Operational_Anomaly": layer2_flags,
                "Is_Anomaly": layer1_flags | layer2_flags,
                "Anomaly_Score": np.round(iso_scores, 4),
                "Anomaly_Reasons": reasons,
            },
            index=df.index,
        )
