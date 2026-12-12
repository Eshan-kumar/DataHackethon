"""Data loading, synthetic fallback generation, imputation, and feature engineering."""

from __future__ import annotations

from pathlib import Path
import numpy as np
import pandas as pd

BUILDING_TYPES = [
    "Commercial",
    "Institutional",
    "Residential",
    "Industrial",
    "Mixed-Use",
]

EXPECTED_COLUMNS = [
    "Building_ID",
    "Building_Type",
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
    "PM2_5_Level",
    "Air_Quality_Index",
    "Water_Consumption_Liters",
    "Waste_Generation_kg",
    "Recycled_Waste_Percent",
    "Smart_Device_Count",
    "Sensor_Health_Index",
    "Maintenance_Cost_USD",
    "Lifecycle_Stage",
    "Lifecycle_Cost_Index",
    "Carbon_Emission_kgCO2",
    "Energy_Efficiency_Rating",
    "Thermal_Comfort_Index",
    "Daylight_Utilization_Percent",
    "Noise_Level_dB",
    "Occupant_Comfort_Score",
    "Environmental_Impact_Score",
    "Infrastructure_Health_Index",
    "Equipment_Failure_Risk",
    "Predictive_Maintenance_Score",
    "Sustainability_Compliance_Index",
    "Resource_Optimization_Score",
    "Lifecycle_Optimization_Score",
    "Green_Building_Certification_Level",
    "Sustainability_Performance_Class",
]

# Guardrail: never use these as input features when predicting
# Grid_Energy_Consumption_kWh or Occupant_Comfort_Score.
DOWNSTREAM_TARGET_COLUMNS = [
    "Carbon_Emission_kgCO2",
    "Sustainability_Performance_Class",
    "Environmental_Impact_Score",
    "Resource_Optimization_Score",
    "Lifecycle_Optimization_Score",
]

ENGINEERED_FEATURES = [
    "Total_Active_Load_kW",
    "Load_Per_Occupant",
    "HVAC_Intensity_kW_m2",
    "Daylight_Deficit",
    "Net_Renewable_Offset",
]


def generate_synthetic_buildings(
    output_path: Path,
    n_rows: int = 500,
    seed: int = 42,
) -> pd.DataFrame:
    """Generate a realistic 500-row synthetic buildings dataset with all 40 columns."""
    rng = np.random.default_rng(seed)

    # Type-specific physical baselines: (area_mean, area_std, floors_range, hvac_w_m2, occ_density_m2_per_person)
    type_profiles = {
        "Commercial": (8500.0, 3200.0, (3, 25), 0.055, 14.0),
        "Institutional": (11000.0, 4000.0, (2, 12), 0.050, 12.0),
        "Residential": (4200.0, 1800.0, (2, 18), 0.032, 28.0),
        "Industrial": (14000.0, 5000.0, (1, 5), 0.042, 45.0),
        "Mixed-Use": (9500.0, 3500.0, (4, 22), 0.048, 18.0),
    }

    b_types = rng.choice(BUILDING_TYPES, size=n_rows, p=[0.28, 0.22, 0.22, 0.14, 0.14])
    rows = []

    for idx in range(n_rows):
        b_type = str(b_types[idx])
        area_mean, area_std, (f_min, f_max), hvac_base, occ_density = type_profiles[b_type]

        age = int(rng.integers(1, 55))
        floor_area = float(np.clip(rng.normal(area_mean, area_std), 600.0, 35000.0))
        num_floors = int(rng.integers(f_min, f_max + 1))

        occ_rate = float(np.clip(rng.normal(72.0, 16.0), 15.0, 99.0))
        max_occ = max(10, int(floor_area / occ_density))
        occ_count = max(1, int(max_occ * (occ_rate / 100.0)))

        indoor_temp = float(np.clip(rng.normal(22.4, 1.8), 18.0, 28.5))
        indoor_humidity = float(np.clip(rng.normal(46.0, 8.5), 25.0, 75.0))
        daylight_pct = float(np.clip(rng.normal(54.0, 18.0), 5.0, 95.0))

        # Loads driven by area, occupancy, age, and thermal deviation from 22C
        temp_penalty = 1.0 + 0.06 * abs(indoor_temp - 22.0)
        age_penalty = 1.0 + 0.005 * age
        hvac_load = float(
            np.clip(
                floor_area * hvac_base * temp_penalty * age_penalty * rng.normal(1.0, 0.10),
                12.0,
                2500.0,
            )
        )
        lighting_load = float(
            np.clip(
                floor_area * 0.012 * (1.15 - 0.55 * (daylight_pct / 100.0)) * rng.normal(1.0, 0.08),
                3.0,
                600.0,
            )
        )
        renewable_kw = float(
            np.clip(
                floor_area * rng.uniform(0.005, 0.025) * rng.normal(1.0, 0.12),
                0.0,
                600.0,
            )
        )
        battery_pct = float(np.clip(rng.normal(58.0, 22.0), 5.0, 100.0))

        # Daily grid energy consumption (kWh)
        net_kw = max(5.0, hvac_load + lighting_load - 0.85 * renewable_kw)
        grid_kwh = float(np.clip(net_kw * rng.uniform(8.5, 13.5), 80.0, 35000.0))

        co2_ppm = float(np.clip(390.0 + 3.2 * (occ_count / max(1.0, floor_area / 20.0)) * 50.0 + rng.normal(0, 65), 380.0, 1800.0))
        pm25 = float(np.clip(rng.gamma(3.0, 4.5), 2.0, 60.0))
        aqi = float(np.clip(15.0 + 1.4 * pm25 + 0.02 * (co2_ppm - 400.0) + rng.normal(0, 6), 10.0, 180.0))
        noise_db = float(np.clip(rng.normal(46.0 if b_type != "Industrial" else 62.0, 7.0), 28.0, 82.0))

        thermal_comfort = float(
            np.clip(
                100.0 - 7.5 * abs(indoor_temp - 22.0) - 0.35 * abs(indoor_humidity - 45.0) + rng.normal(0, 3.0),
                20.0,
                100.0,
            )
        )
        occupant_comfort = float(
            np.clip(
                0.55 * thermal_comfort
                + 0.20 * (100.0 - np.clip((co2_ppm - 400.0) / 12.0, 0, 100))
                + 0.15 * daylight_pct
                + 0.10 * (100.0 - np.clip((noise_db - 30.0) * 1.8, 0, 100))
                + rng.normal(0, 2.5),
                15.0,
                99.5,
            )
        )

        water_liters = float(np.clip(occ_count * rng.uniform(35.0, 85.0), 200.0, 150000.0))
        waste_kg = float(np.clip(occ_count * rng.uniform(0.6, 2.2), 10.0, 5000.0))
        recycled_pct = float(np.clip(rng.normal(48.0, 18.0), 5.0, 95.0))

        smart_devices = int(np.clip(floor_area / rng.uniform(35.0, 80.0), 10, 1200))
        sensor_health = float(np.clip(96.0 - 0.35 * age + rng.normal(0, 4.5), 40.0, 100.0))
        infra_health = float(np.clip(95.0 - 0.6 * age + rng.normal(0, 5.0), 30.0, 100.0))
        failure_risk = float(np.clip((100.0 - infra_health) * 0.8 + rng.normal(0, 5.0), 1.0, 95.0))
        pred_maint_score = float(np.clip(0.5 * sensor_health + 0.5 * infra_health + rng.normal(0, 3.0), 25.0, 100.0))
        maint_cost = float(np.clip(floor_area * (1.2 + 0.04 * age) * rng.normal(1.0, 0.15), 1500.0, 180000.0))

        if age <= 5:
            lifecycle_stage = "New"
        elif age <= 20:
            lifecycle_stage = "Operation"
        elif age <= 35:
            lifecycle_stage = "Retrofit"
        else:
            lifecycle_stage = "Aging"

        lifecycle_cost_idx = float(np.clip(30.0 + 0.8 * age + rng.normal(0, 8.0), 10.0, 98.0))
        carbon_kg = float(np.clip(grid_kwh * 0.42 + rng.normal(0, 25.0), 20.0, 18000.0))

        eff_score = float(np.clip(100.0 - (grid_kwh / max(1.0, floor_area)) * 45.0 + rng.normal(0, 5.0), 10.0, 99.0))
        if eff_score >= 85:
            eff_rating = "A+"
        elif eff_score >= 70:
            eff_rating = "A"
        elif eff_score >= 55:
            eff_rating = "B"
        elif eff_score >= 40:
            eff_rating = "C"
        else:
            eff_rating = "D"

        compliance_idx = float(np.clip(0.4 * eff_score + 0.3 * sensor_health + 0.3 * recycled_pct + rng.normal(0, 4.0), 20.0, 99.0))
        env_impact_score = float(np.clip(100.0 - 0.004 * carbon_kg + 0.2 * recycled_pct + rng.normal(0, 4.0), 15.0, 99.0))
        res_opt_score = float(np.clip(0.45 * eff_score + 0.30 * recycled_pct + 0.25 * (renewable_kw / max(1.0, hvac_load + lighting_load) * 100.0), 15.0, 99.0))
        lifecycle_opt_score = float(np.clip(0.5 * infra_health + 0.5 * compliance_idx + rng.normal(0, 3.0), 20.0, 99.0))

        if compliance_idx >= 82:
            cert_level = "Platinum"
        elif compliance_idx >= 70:
            cert_level = "Gold"
        elif compliance_idx >= 55:
            cert_level = "Silver"
        elif compliance_idx >= 40:
            cert_level = "Bronze"
        else:
            cert_level = "None"

        perf_composite = 0.4 * env_impact_score + 0.35 * res_opt_score + 0.25 * occupant_comfort
        if perf_composite >= 78:
            perf_class = "Excellent"
        elif perf_composite >= 62:
            perf_class = "High"
        elif perf_composite >= 45:
            perf_class = "Moderate"
        else:
            perf_class = "Low"

        rows.append(
            {
                "Building_ID": f"BLD-{idx + 1:04d}",
                "Building_Type": b_type,
                "Construction_Age_Years": age,
                "Floor_Area_m2": round(floor_area, 2),
                "Number_of_Floors": num_floors,
                "Occupancy_Count": occ_count,
                "Occupancy_Rate_Percent": round(occ_rate, 2),
                "HVAC_Load_kW": round(hvac_load, 2),
                "Lighting_Load_kW": round(lighting_load, 2),
                "Renewable_Energy_Output_kW": round(renewable_kw, 2),
                "Grid_Energy_Consumption_kWh": round(grid_kwh, 2),
                "Battery_Storage_Level_Percent": round(battery_pct, 2),
                "Indoor_Temperature_C": round(indoor_temp, 2),
                "Indoor_Humidity_Percent": round(indoor_humidity, 2),
                "CO2_Concentration_ppm": round(co2_ppm, 1),
                "PM2_5_Level": round(pm25, 2),
                "Air_Quality_Index": round(aqi, 1),
                "Water_Consumption_Liters": round(water_liters, 1),
                "Waste_Generation_kg": round(waste_kg, 2),
                "Recycled_Waste_Percent": round(recycled_pct, 2),
                "Smart_Device_Count": smart_devices,
                "Sensor_Health_Index": round(sensor_health, 2),
                "Maintenance_Cost_USD": round(maint_cost, 2),
                "Lifecycle_Stage": lifecycle_stage,
                "Lifecycle_Cost_Index": round(lifecycle_cost_idx, 2),
                "Carbon_Emission_kgCO2": round(carbon_kg, 2),
                "Energy_Efficiency_Rating": eff_rating,
                "Thermal_Comfort_Index": round(thermal_comfort, 2),
                "Daylight_Utilization_Percent": round(daylight_pct, 2),
                "Noise_Level_dB": round(noise_db, 2),
                "Occupant_Comfort_Score": round(occupant_comfort, 2),
                "Environmental_Impact_Score": round(env_impact_score, 2),
                "Infrastructure_Health_Index": round(infra_health, 2),
                "Equipment_Failure_Risk": round(failure_risk, 2),
                "Predictive_Maintenance_Score": round(pred_maint_score, 2),
                "Sustainability_Compliance_Index": round(compliance_idx, 2),
                "Resource_Optimization_Score": round(res_opt_score, 2),
                "Lifecycle_Optimization_Score": round(lifecycle_opt_score, 2),
                "Green_Building_Certification_Level": cert_level,
                "Sustainability_Performance_Class": perf_class,
            }
        )

    df = pd.DataFrame(rows, columns=EXPECTED_COLUMNS)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(output_path, index=False)
    return df


def impute_missing_values(df: pd.DataFrame) -> pd.DataFrame:
    """Impute numeric columns with median by Building_Type and categoricals with mode."""
    df = df.copy()

    if "Building_Type" in df.columns and df["Building_Type"].isna().any():
        mode_vals = df["Building_Type"].mode(dropna=True)
        df["Building_Type"] = df["Building_Type"].fillna(
            mode_vals.iloc[0] if not mode_vals.empty else "Commercial"
        )

    numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()
    categorical_cols = [c for c in df.columns if c not in numeric_cols]

    for col in numeric_cols:
        if df[col].isna().any():
            if "Building_Type" in df.columns:
                df[col] = df[col].fillna(
                    df.groupby("Building_Type")[col].transform("median")
                )
            df[col] = df[col].fillna(df[col].median())

    for col in categorical_cols:
        if df[col].isna().any():
            mode_vals = df[col].mode(dropna=True)
            fill_val = mode_vals.iloc[0] if not mode_vals.empty else "Unknown"
            df[col] = df[col].fillna(fill_val)

    return df


def engineer_features(df: pd.DataFrame) -> pd.DataFrame:
    """Add domain-engineered HVAC, load, and daylight features."""
    df = df.copy()
    df["Total_Active_Load_kW"] = df["HVAC_Load_kW"] + df["Lighting_Load_kW"]
    df["Load_Per_Occupant"] = df["Total_Active_Load_kW"] / np.maximum(df["Occupancy_Count"], 1)
    df["HVAC_Intensity_kW_m2"] = df["HVAC_Load_kW"] / np.maximum(df["Floor_Area_m2"], 1.0)
    df["Daylight_Deficit"] = 100.0 - df["Daylight_Utilization_Percent"]
    df["Net_Renewable_Offset"] = df["Renewable_Energy_Output_kW"] - df["Total_Active_Load_kW"]
    return df


def load_building_data(data_dir: str | Path = "./data") -> tuple[pd.DataFrame, Path]:
    """Load CSV from ./data/ (or generate synthetic buildings.csv if none exists), impute, and engineer features."""
    data_path = Path(data_dir)
    data_path.mkdir(parents=True, exist_ok=True)

    csv_files = sorted(data_path.glob("*.csv"))
    if not csv_files:
        target_csv = data_path / "buildings.csv"
        raw_df = generate_synthetic_buildings(target_csv)
    else:
        target_csv = csv_files[0]
        raw_df = pd.read_csv(target_csv)

    clean_df = impute_missing_values(raw_df)
    featured_df = engineer_features(clean_df)
    return featured_df, target_csv


if __name__ == "__main__":
    pd.set_option("display.max_columns", None)
    pd.set_option("display.width", 200)
    df, source_path = load_building_data("./data")
    nan_count = int(df.isna().sum().sum())
    print(f"Loaded dataset: {source_path} | Shape: {df.shape} | Total NaNs: {nan_count}")
    assert nan_count == 0, f"Dataset still contains {nan_count} NaNs!"

    summary_cols = [
        "Floor_Area_m2",
        "HVAC_Load_kW",
        "Grid_Energy_Consumption_kWh",
        "Occupant_Comfort_Score",
        "Total_Active_Load_kW",
        "HVAC_Intensity_kW_m2",
    ]
    for b_type in ["Commercial", "Institutional"]:
        subset = df[df["Building_Type"] == b_type]
        print(f"\n=== Summary Stats: {b_type} (n={len(subset)}) ===")
        print(subset[summary_cols].describe().loc[["count", "mean", "std", "min", "50%", "max"]].round(2))
