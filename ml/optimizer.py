"""Constrained comfort-preserving HVAC & building operational optimizer."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import joblib
import numpy as np
import pandas as pd
from scipy.optimize import minimize

CONTROLLABLE_LEVERS = [
    "HVAC_Load_kW",
    "Lighting_Load_kW",
    "Indoor_Temperature_C",
    "CO2_Concentration_ppm",
    "Battery_Storage_Level_Percent",
]

LEVER_UNITS = {
    "HVAC_Load_kW": "kW",
    "Lighting_Load_kW": "kW",
    "Indoor_Temperature_C": "°C",
    "CO2_Concentration_ppm": "ppm",
    "Battery_Storage_Level_Percent": "%",
}

_ARTIFACT_CACHE: dict[str, dict[str, Any]] = {}


def _load_artifacts(artifacts_dir: str | Path = "./artifacts") -> dict[str, Any]:
    """Load and cache trained surrogate models and metadata in memory."""
    key = str(Path(artifacts_dir).resolve())
    if key in _ARTIFACT_CACHE:
        return _ARTIFACT_CACHE[key]

    art_path = Path(artifacts_dir)
    loaded = {
        "energy_model": joblib.load(art_path / "energy_model.joblib"),
        "carbon_model": joblib.load(art_path / "carbon_model.joblib"),
        "comfort_model": joblib.load(art_path / "comfort_model.joblib"),
        "metadata": joblib.load(art_path / "model_metadata.joblib"),
    }
    _ARTIFACT_CACHE[key] = loaded
    return loaded


def _build_lever_bounds(building_row: dict[str, Any]) -> list[tuple[float, float]]:
    """Compute physical and occupancy/daylight-aware bounds for the 5 controllable levers."""
    occ_rate = float(np.clip(building_row.get("Occupancy_Rate_Percent", 50.0), 0.0, 100.0))
    daylight_pct = float(np.clip(building_row.get("Daylight_Utilization_Percent", 50.0), 0.0, 100.0))

    base_hvac = float(building_row["HVAC_Load_kW"])
    # Up to 35% HVAC reduction when occupancy is low; at least 10% trim room at full occupancy
    hvac_trim_frac = 0.10 + 0.25 * (1.0 - occ_rate / 100.0)
    hvac_min = max(1.0, base_hvac * (1.0 - hvac_trim_frac))
    hvac_max = max(hvac_min + 0.1, base_hvac * 1.05)

    base_light = float(building_row["Lighting_Load_kW"])
    # Up to 40% lighting trim when daylight utilization is high
    light_trim_frac = 0.05 + 0.35 * (daylight_pct / 100.0)
    light_min = max(0.5, base_light * (1.0 - light_trim_frac))
    light_max = max(light_min + 0.1, base_light)

    base_temp = float(building_row.get("Indoor_Temperature_C", 22.5))
    t_low = max(21.5, base_temp - 2.0)
    t_high = min(24.5, base_temp + 2.0)
    if t_low <= t_high:
        temp_bounds = (t_low, t_high)
    elif base_temp < 21.5:
        temp_bounds = (base_temp, min(21.5, base_temp + 2.0))
    else:
        temp_bounds = (max(24.5, base_temp - 2.0), base_temp)
    co2_bounds = (400.0, 900.0)

    base_battery = float(building_row.get("Battery_Storage_Level_Percent", 50.0))
    battery_min = min(20.0, base_battery)
    battery_max = max(battery_min, base_battery)

    return [
        (hvac_min, hvac_max),
        (light_min, light_max),
        temp_bounds,
        co2_bounds,
        (battery_min, battery_max),
    ]


def _candidates_to_dataframe(
    building_row: dict[str, Any],
    candidates: np.ndarray,
) -> pd.DataFrame:
    """Build a DataFrame from candidate vectors with locked immutables and recomputed features."""
    n = candidates.shape[0]
    df = pd.DataFrame([building_row] * n).reset_index(drop=True)

    df["HVAC_Load_kW"] = candidates[:, 0]
    df["Lighting_Load_kW"] = candidates[:, 1]
    df["Indoor_Temperature_C"] = candidates[:, 2]
    df["CO2_Concentration_ppm"] = candidates[:, 3]
    df["Battery_Storage_Level_Percent"] = candidates[:, 4]

    # Dynamically recompute engineered features
    df["Total_Active_Load_kW"] = df["HVAC_Load_kW"] + df["Lighting_Load_kW"]
    df["Load_Per_Occupant"] = df["Total_Active_Load_kW"] / np.maximum(df["Occupancy_Count"], 1)
    df["HVAC_Intensity_kW_m2"] = df["HVAC_Load_kW"] / np.maximum(df["Floor_Area_m2"], 1.0)
    df["Daylight_Deficit"] = 100.0 - df["Daylight_Utilization_Percent"]
    df["Net_Renewable_Offset"] = df["Renewable_Energy_Output_kW"] - df["Total_Active_Load_kW"]
    return df


def _check_sensor_guardrails(building_row: dict[str, Any]) -> dict[str, Any]:
    """Evaluate sensor trust and equipment failure risk before BMS write-back."""
    warnings: list[dict[str, Any]] = []
    sensor_health = float(building_row.get("Sensor_Health_Index", 100.0))
    failure_risk = float(building_row.get("Equipment_Failure_Risk", 0.0))

    if sensor_health < 60.0:
        warnings.append(
            {
                "code": "LOW_SENSOR_HEALTH",
                "severity": "high",
                "metric": "Sensor_Health_Index",
                "value": round(sensor_health, 2),
                "threshold": 60.0,
                "message": (
                    f"Sensor_Health_Index is {sensor_health:.1f} (< 60.0). "
                    "Verify and recalibrate BMS zone sensors before automated write-back."
                ),
            }
        )

    # Support both 0-1 probability scale (> 0.7) and 0-100 percentage scale (> 70.0)
    risk_exceeded = (failure_risk <= 1.0 and failure_risk > 0.7) or failure_risk > 70.0
    if risk_exceeded:
        threshold_display = 0.7 if failure_risk <= 1.0 else 70.0
        warnings.append(
            {
                "code": "HIGH_EQUIPMENT_FAILURE_RISK",
                "severity": "high",
                "metric": "Equipment_Failure_Risk",
                "value": round(failure_risk, 2),
                "threshold": threshold_display,
                "message": (
                    f"Equipment_Failure_Risk is {failure_risk:.2f} (> {threshold_display}). "
                    "Schedule HVAC/electrical hardware inspection prior to automated setpoint dispatch."
                ),
            }
        )

    return {
        "sensor_trust_warnings": warnings,
        "bms_writeback_approved": len(warnings) == 0,
    }


def optimize_building(
    building_row: dict[str, Any],
    comfort_priority: float = 0.5,
    artifacts_dir: str | Path = "./artifacts",
) -> dict[str, Any]:
    """Optimize controllable building levers while preserving occupant comfort."""
    comfort_priority = float(np.clip(comfort_priority, 0.0, 1.0))
    artifacts = _load_artifacts(artifacts_dir)
    energy_model = artifacts["energy_model"]
    carbon_model = artifacts["carbon_model"]
    comfort_model = artifacts["comfort_model"]
    metadata = artifacts["metadata"]

    energy_features = metadata["energy_features"]
    comfort_features = metadata["comfort_features"]

    x_base = np.array(
        [float(building_row[col]) for col in CONTROLLABLE_LEVERS],
        dtype=float,
    )
    base_df = _candidates_to_dataframe(building_row, x_base.reshape(1, -1))
    base_energy = float(energy_model.predict(base_df[energy_features])[0])
    base_carbon = float(carbon_model.predict(base_df[energy_features])[0])
    base_comfort = float(comfort_model.predict(base_df[comfort_features])[0])

    bounds = _build_lever_bounds(building_row)
    lows = np.array([b[0] for b in bounds], dtype=float)
    highs = np.array([b[1] for b in bounds], dtype=float)

    # Generate multi-start candidates (clipped baseline + structured random + low-load probes)
    rng = np.random.default_rng(42)
    n_random = 96
    random_cands = rng.uniform(lows, highs, size=(n_random, len(CONTROLLABLE_LEVERS)))
    anchor_cands = np.array(
        [
            np.clip(x_base, lows, highs),
            lows,
            np.array([lows[0], lows[1], 22.0, 550.0, lows[4]]),
            np.array([lows[0], lows[1], 22.5, 650.0, lows[4]]),
            np.array([0.5 * (lows[0] + highs[0]), lows[1], 22.0, 500.0, lows[4]]),
        ],
        dtype=float,
    )
    all_cands = np.vstack([anchor_cands, random_cands])
    cand_df = _candidates_to_dataframe(building_row, all_cands)

    cand_energy = energy_model.predict(cand_df[energy_features])
    cand_carbon = carbon_model.predict(cand_df[energy_features])
    cand_comfort = comfort_model.predict(cand_df[comfort_features])

    # Comfort floor: >= max(75.0, baseline_comfort) if reachable, else >= baseline_comfort
    comfort_floor = max(75.0, base_comfort) if np.max(cand_comfort) >= max(75.0, base_comfort) else base_comfort

    energy_scale = max(base_energy, 1.0)
    carbon_scale = max(base_carbon, 1.0)
    energy_weight = 1.0 - comfort_priority
    comfort_weight = comfort_priority

    def score_vectorized(e_arr: np.ndarray, c_arr: np.ndarray, comf_arr: np.ndarray) -> np.ndarray:
        norm_energy = 0.55 * (e_arr / energy_scale) + 0.45 * (c_arr / carbon_scale)
        comfort_bonus = (comf_arr - comfort_floor) / 25.0
        comfort_penalty = np.where(comf_arr < comfort_floor, 10.0 * (comfort_floor - comf_arr), 0.0)
        carbon_penalty = np.where(c_arr > base_carbon, 15.0 * ((c_arr - base_carbon) / carbon_scale), 0.0)
        return energy_weight * norm_energy - comfort_weight * comfort_bonus + comfort_penalty + carbon_penalty

    cand_scores = score_vectorized(cand_energy, cand_carbon, cand_comfort)
    top_indices = np.argsort(cand_scores)[:3]

    def objective_single(x: np.ndarray) -> float:
        x_clipped = np.clip(x, lows, highs)
        df_one = _candidates_to_dataframe(building_row, x_clipped.reshape(1, -1))
        e_val = float(energy_model.predict(df_one[energy_features])[0])
        c_val = float(carbon_model.predict(df_one[energy_features])[0])
        comf_val = float(comfort_model.predict(df_one[comfort_features])[0])
        return float(score_vectorized(np.array([e_val]), np.array([c_val]), np.array([comf_val]))[0])

    best_x = all_cands[top_indices[0]].copy()
    best_score = float(cand_scores[top_indices[0]])

    for idx in top_indices:
        x0 = all_cands[idx]
        res = minimize(
            objective_single,
            x0,
            method="Powell",
            bounds=bounds,
            options={"maxiter": 40, "ftol": 1e-3},
        )
        x_opt = np.clip(res.x, lows, highs)
        sc = objective_single(x_opt)
        if sc < best_score:
            best_score = sc
            best_x = x_opt

    opt_df = _candidates_to_dataframe(building_row, best_x.reshape(1, -1))
    opt_energy = float(energy_model.predict(opt_df[energy_features])[0])
    opt_carbon = float(carbon_model.predict(opt_df[energy_features])[0])
    opt_comfort = float(comfort_model.predict(opt_df[comfort_features])[0])

    # Fallback to clipped baseline if optimization didn't improve energy and comfort
    if opt_energy > base_energy and opt_comfort <= base_comfort:
        best_x = np.clip(x_base, lows, highs)
        opt_df = _candidates_to_dataframe(building_row, best_x.reshape(1, -1))
        opt_energy = float(energy_model.predict(opt_df[energy_features])[0])
        opt_carbon = float(carbon_model.predict(opt_df[energy_features])[0])
        opt_comfort = float(comfort_model.predict(opt_df[comfort_features])[0])

    action_deltas = {}
    for idx, col in enumerate(CONTROLLABLE_LEVERS):
        before_val = float(x_base[idx])
        after_val = float(best_x[idx])
        action_deltas[col] = {
            "before": round(before_val, 2),
            "after": round(after_val, 2),
            "delta": round(after_val - before_val, 2),
            "unit": LEVER_UNITS[col],
        }

    kwh_saved = base_energy - opt_energy
    energy_reduction_pct = (kwh_saved / max(base_energy, 1e-6)) * 100.0
    co2_saved_kg = base_carbon - opt_carbon
    comfort_delta = opt_comfort - base_comfort

    # Attribution breakdown for kWh savings
    raw_hvac_kwh = max(0.0, float(x_base[0]) - float(best_x[0])) * 10.0
    raw_light_kwh = max(0.0, float(x_base[1]) - float(best_x[1])) * 10.0
    raw_batt_kwh = max(0.0, float(x_base[4]) - float(best_x[4])) * 5.0
    raw_total = raw_hvac_kwh + raw_light_kwh + raw_batt_kwh
    if kwh_saved > 0 and raw_total > 0:
        scale = kwh_saved / raw_total
        savings_breakdown = {
            "hvac_reduction_kwh": round(raw_hvac_kwh * scale, 2),
            "lighting_reduction_kwh": round(raw_light_kwh * scale, 2),
            "battery_dispatch_kwh": round(raw_batt_kwh * scale, 2),
        }
    else:
        savings_breakdown = {
            "hvac_reduction_kwh": 0.0,
            "lighting_reduction_kwh": 0.0,
            "battery_dispatch_kwh": 0.0,
        }

    # Normalized 0-100 radar metrics for baseline vs optimized
    floor_area = max(float(building_row.get("Floor_Area_m2", 5000.0)), 100.0)
    humidity = float(building_row.get("Indoor_Humidity_Percent", 45.0))
    daylight_pct = float(np.clip(building_row.get("Daylight_Utilization_Percent", 50.0), 0.0, 100.0))

    def _build_radar(temp_c: float, co2_ppm: float, grid_kwh: float, carbon_kg: float) -> dict[str, float]:
        thermal = float(np.clip(100.0 - 8.0 * abs(temp_c - 22.2) - 0.25 * abs(humidity - 45.0), 15.0, 100.0))
        air_quality = float(np.clip(100.0 - (co2_ppm - 400.0) / 10.0, 15.0, 100.0))
        efficiency = float(np.clip(100.0 - (grid_kwh / floor_area) * 20.0, 10.0, 99.0))
        carbon_score = float(np.clip(100.0 - (carbon_kg / floor_area) * 40.0, 10.0, 99.0))
        return {
            "Thermal Comfort": round(thermal, 1),
            "Air Quality": round(air_quality, 1),
            "Energy Efficiency": round(efficiency, 1),
            "Carbon Score": round(carbon_score, 1),
            "Daylight Use": round(daylight_pct, 1),
        }

    radar_metrics = {
        "baseline": _build_radar(float(x_base[2]), float(x_base[3]), base_energy, base_carbon),
        "optimized": _build_radar(float(best_x[2]), float(best_x[3]), opt_energy, opt_carbon),
    }

    sensor_guard = _check_sensor_guardrails(building_row)

    return {
        "building_id": str(building_row.get("Building_ID", "UNKNOWN")),
        "building_type": str(building_row.get("Building_Type", "Unknown")),
        "comfort_priority": comfort_priority,
        "baseline_metrics": {
            "grid_energy_kwh": round(base_energy, 2),
            "carbon_emission_kgco2": round(base_carbon, 2),
            "occupant_comfort_score": round(base_comfort, 2),
        },
        "optimized_metrics": {
            "grid_energy_kwh": round(opt_energy, 2),
            "carbon_emission_kgco2": round(opt_carbon, 2),
            "occupant_comfort_score": round(base_comfort if opt_comfort < 0 else opt_comfort, 2),
        },
        "action_deltas": action_deltas,
        "savings_summary": {
            "kwh_saved": round(kwh_saved, 2),
            "energy_reduction_pct": round(energy_reduction_pct, 2),
            "co2_saved_kg": round(co2_saved_kg, 2),
            "comfort_delta": round(comfort_delta, 2),
        },
        "savings_breakdown": savings_breakdown,
        "radar_metrics": radar_metrics,
        "guardrails": {
            "comfort_preserved": opt_comfort >= comfort_floor - 0.1,
            "comfort_floor": round(comfort_floor, 2),
            **sensor_guard,
        },
    }
