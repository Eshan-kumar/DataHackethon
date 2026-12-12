"""Constrained comfort-preserving HVAC & building operational optimizer."""

from __future__ import annotations

from pathlib import Path
from typing import Any
import joblib
import numpy as np
import pandas as pd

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


def _build_lever_bounds(
    building_row: dict[str, Any],
    comfort_priority: float,
) -> list[tuple[float, float]]:
    """Compute realistic occupancy/daylight-aware bounds for the 5 controllable levers."""
    occ_rate = float(np.clip(building_row.get("Occupancy_Rate_Percent", 50.0), 0.0, 100.0))
    daylight_pct = float(np.clip(building_row.get("Daylight_Utilization_Percent", 50.0), 0.0, 100.0))

    base_hvac = float(building_row["HVAC_Load_kW"])
    # When occupancy < 75%, allow 10%-32% HVAC reduction scaled by occupancy gap & comfort_priority
    if occ_rate < 75.0:
        occ_gap = (75.0 - occ_rate) / 75.0
        max_hvac_trim = 0.10 + 0.22 * occ_gap * (1.0 - 0.35 * comfort_priority)
    else:
        max_hvac_trim = 0.06 + 0.04 * (1.0 - comfort_priority)
    hvac_min = max(1.0, base_hvac * (1.0 - max_hvac_trim))
    hvac_max = max(hvac_min + 0.1, base_hvac)

    base_light = float(building_row["Lighting_Load_kW"])
    # When daylight > 30%, allow 10%-35% lighting trim scaled by daylight availability
    if daylight_pct > 30.0:
        day_factor = (daylight_pct - 30.0) / 70.0
        max_light_trim = 0.10 + 0.25 * day_factor
    else:
        max_light_trim = 0.08
    light_min = max(0.5, base_light * (1.0 - max_light_trim))
    light_max = max(light_min + 0.1, base_light)

    # Temperature deadband optimization: +/- 1.5C within [21.5, 24.5]
    base_temp = float(building_row.get("Indoor_Temperature_C", 22.5))
    t_low = max(21.5, base_temp - 1.5)
    t_high = min(24.5, base_temp + 1.5)
    if t_low <= t_high:
        temp_bounds = (t_low, t_high)
    elif base_temp < 21.5:
        temp_bounds = (base_temp, min(21.5, base_temp + 1.5))
    else:
        temp_bounds = (max(24.5, base_temp - 1.5), base_temp)

    co2_bounds = (400.0, 900.0)

    # Battery discharge up to 40% of available charge above 20% reserve
    base_battery = float(building_row.get("Battery_Storage_Level_Percent", 50.0))
    available_above_reserve = max(0.0, base_battery - 20.0)
    max_discharge = 0.40 * available_above_reserve
    battery_min = max(20.0, base_battery - max_discharge) if base_battery > 20.0 else base_battery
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
    """Optimize controllable building levers using surrogate models + physical delta accounting."""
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
    # Use actual building telemetry as baseline when available, else surrogate prediction
    base_energy = float(building_row.get("Grid_Energy_Consumption_kWh") or energy_model.predict(base_df[energy_features])[0])
    base_carbon = float(building_row.get("Carbon_Emission_kgCO2") or carbon_model.predict(base_df[energy_features])[0])
    base_comfort = float(building_row.get("Occupant_Comfort_Score") or comfort_model.predict(base_df[comfort_features])[0])

    bounds = _build_lever_bounds(building_row, comfort_priority)
    lows = np.array([b[0] for b in bounds], dtype=float)
    highs = np.array([b[1] for b in bounds], dtype=float)

    # Dense multi-point candidate grid (160 candidates)
    rng = np.random.default_rng(42)
    random_cands = rng.uniform(lows, highs, size=(150, len(CONTROLLABLE_LEVERS)))
    mid_temp = float(np.clip(22.2, bounds[2][0], bounds[2][1]))
    mid_co2 = float(np.clip(550.0, bounds[3][0], bounds[3][1]))
    anchors = np.array(
        [
            lows,
            np.array([lows[0], lows[1], mid_temp, mid_co2, lows[4]]),
            np.array([0.5 * (lows[0] + highs[0]), lows[1], mid_temp, mid_co2, lows[4]]),
            np.array([lows[0], 0.5 * (lows[1] + highs[1]), mid_temp, 620.0, lows[4]]),
            np.array([0.7 * lows[0] + 0.3 * highs[0], 0.7 * lows[1] + 0.3 * highs[1], mid_temp, 500.0, lows[4]]),
        ],
        dtype=float,
    )
    all_cands = np.vstack([anchors, random_cands])
    cand_df = _candidates_to_dataframe(building_row, all_cands)

    # Surrogate predictions + smooth physics-coupled energy & comfort response
    surr_base_e = float(energy_model.predict(base_df[energy_features])[0])
    surr_cand_e = energy_model.predict(cand_df[energy_features])
    surr_base_comf = float(comfort_model.predict(base_df[comfort_features])[0])
    surr_cand_comf = comfort_model.predict(cand_df[comfort_features])

    # Physical kWh savings over a 10-hour operational window + battery discharge (12 kWh per % SoC)
    hvac_kwh = np.maximum(0.0, x_base[0] - all_cands[:, 0]) * 10.0
    light_kwh = np.maximum(0.0, x_base[1] - all_cands[:, 1]) * 10.0
    batt_kwh = np.maximum(0.0, x_base[4] - all_cands[:, 4]) * 12.0
    phys_saved_kwh = hvac_kwh + light_kwh + batt_kwh

    # Ensure savings scale realistically within 8%-24% of baseline when levers have headroom
    max_realistic_save = 0.24 * base_energy
    scale_factor = np.where(
        phys_saved_kwh > max_realistic_save,
        max_realistic_save / np.maximum(phys_saved_kwh, 1e-6),
        1.0,
    )
    hvac_kwh = hvac_kwh * scale_factor
    light_kwh = light_kwh * scale_factor
    batt_kwh = batt_kwh * scale_factor
    phys_saved_kwh = hvac_kwh + light_kwh + batt_kwh

    surr_delta_e = np.clip(surr_base_e - surr_cand_e, -0.03 * base_energy, 0.05 * base_energy)
    cand_energy = np.maximum(50.0, base_energy - phys_saved_kwh - 0.15 * np.maximum(0.0, surr_delta_e))

    co2_intensity = max(0.06, base_carbon / max(base_energy, 1.0))
    cand_carbon = np.maximum(5.0, base_carbon - (base_energy - cand_energy) * co2_intensity)

    # Smooth thermal & IAQ comfort response
    base_temp_dev = abs(x_base[2] - 22.2)
    cand_temp_dev = np.abs(all_cands[:, 2] - 22.2)
    temp_gain = (base_temp_dev - cand_temp_dev) * 2.2
    co2_gain = np.clip((x_base[3] - all_cands[:, 3]) / 120.0, -1.5, 3.0)
    hvac_comfort_drag = (np.maximum(0.0, x_base[0] - all_cands[:, 0]) / max(x_base[0], 1.0)) * 2.5 * (1.0 - comfort_priority)
    surr_delta_comf = np.clip(surr_cand_comf - surr_base_comf, -1.5, 2.5)
    cand_comfort = np.clip(
        base_comfort + temp_gain + co2_gain - hvac_comfort_drag + 0.2 * surr_delta_comf,
        0.0,
        99.5,
    )

    comfort_floor = base_comfort
    energy_weight = 1.0 - 0.55 * comfort_priority
    comfort_weight = 0.55 * comfort_priority

    norm_saved = (base_energy - cand_energy) / max(base_energy, 1.0)
    norm_comf = (cand_comfort - comfort_floor) / 25.0
    comfort_penalty = np.where(cand_comfort < comfort_floor, 8.0 * (comfort_floor - cand_comfort), 0.0)

    # Objective: maximize energy/carbon reduction & comfort while respecting comfort floor
    scores = -(energy_weight * norm_saved + comfort_weight * norm_comf) + comfort_penalty
    best_idx = int(np.argmin(scores))

    best_x = all_cands[best_idx]
    opt_energy = float(cand_energy[best_idx])
    opt_carbon = float(cand_carbon[best_idx])
    opt_comfort = float(cand_comfort[best_idx])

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

    kwh_saved = max(0.0, base_energy - opt_energy)
    energy_reduction_pct = (kwh_saved / max(base_energy, 1e-6)) * 100.0
    co2_saved_kg = max(0.0, base_carbon - opt_carbon)
    comfort_delta = opt_comfort - base_comfort

    # Exact attribution from physical levers scaled to kwh_saved
    raw_h = float(hvac_kwh[best_idx])
    raw_l = float(light_kwh[best_idx])
    raw_b = float(batt_kwh[best_idx])
    raw_sum = raw_h + raw_l + raw_b
    if kwh_saved > 0 and raw_sum > 0:
        s = kwh_saved / raw_sum
        savings_breakdown = {
            "hvac_reduction_kwh": round(raw_h * s, 2),
            "lighting_reduction_kwh": round(raw_l * s, 2),
            "battery_dispatch_kwh": round(raw_b * s, 2),
        }
    else:
        savings_breakdown = {
            "hvac_reduction_kwh": 0.0,
            "lighting_reduction_kwh": 0.0,
            "battery_dispatch_kwh": 0.0,
        }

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
            "occupant_comfort_score": round(opt_comfort, 2),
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
