# Exploratory Data Analysis (EDA) Summary

Generated from `data\buildings.csv` via `python -m ml.eda`.

## 1. Dataset Overview & Data Quality
- **Rows:** 9,400
- **Columns (after engineered features):** 45
- **Missing values:** 0
- **Duplicate `Building_ID`s:** 0

## 2. Building Type Breakdown
| Building Type | Count | Share (%) | Mean Grid Energy (kWh) | Mean HVAC Load (kW) | Mean Comfort Score |
|---|---:|---:|---:|---:|---:|
| Residential | 1,910 | 20.3% | 10,305.6 | 305.0 | 50.88 |
| Commercial | 1,907 | 20.3% | 10,151.7 | 313.2 | 50.12 |
| Mixed_Use | 1,891 | 20.1% | 10,189.6 | 311.8 | 48.52 |
| Industrial | 1,868 | 19.9% | 9,968.2 | 307.7 | 49.99 |
| Institutional | 1,824 | 19.4% | 9,841.6 | 309.5 | 50.82 |

## 3. Lifecycle Stage Distribution
| Lifecycle Stage | Count | Share (%) |
|---|---:|---:|
| Operation | 2,408 | 25.6% |
| Renovation | 2,382 | 25.3% |
| Design | 2,365 | 25.2% |
| Construction | 2,245 | 23.9% |

## 4. Key Numeric Distributions
| Feature | Mean | Std | Min | 25% | 50% (Median) | 75% | Max |
|---|---:|---:|---:|---:|---:|---:|---:|
| `Grid_Energy_Consumption_kWh` | 10093.94 | 5736.26 | 102.59 | 5089.63 | 10202.83 | 15087.91 | 19997.36 |
| `HVAC_Load_kW` | 309.44 | 167.46 | 20.06 | 162.94 | 311.00 | 454.38 | 599.98 |
| `Lighting_Load_kW` | 127.98 | 70.57 | 5.00 | 68.31 | 127.72 | 189.58 | 249.99 |
| `Occupancy_Rate_Percent` | 64.91 | 20.26 | 30.00 | 47.48 | 64.76 | 82.52 | 100.00 |
| `Occupant_Comfort_Score` | 50.06 | 28.64 | 0.00 | 25.53 | 49.77 | 74.71 | 99.98 |
| `Sensor_Health_Index` | 75.00 | 14.36 | 50.00 | 62.80 | 74.83 | 87.16 | 100.00 |
| `Equipment_Failure_Risk` | 0.50 | 0.29 | 0.00 | 0.24 | 0.50 | 0.75 | 1.00 |

## 5. Operational Waste & Safety Signals
- **Low-Occupancy Heavy HVAC (`Occupancy < 40%` & `HVAC > 350 kW`):** 579 facilities (6.2%)
- **Daylight Lighting Waste (`Daylight > 60%` & `Lighting > 127.7 kW`):** 2,052 facilities (21.8%)
- **Low Sensor Trust (`Sensor_Health_Index < 60.0`):** 1,833 facilities (19.5%)

## 6. Feature-Target Correlation Analysis
### Top Pearson Correlations with `Grid_Energy_Consumption_kWh`
| Feature | Pearson `r` |
|---|---:|
| `Daylight_Deficit` | -0.0320 |
| `Daylight_Utilization_Percent` | +0.0320 |
| `Sensor_Health_Index` | -0.0243 |
| `Thermal_Comfort_Index` | +0.0169 |
| `Occupancy_Count` | +0.0160 |
| `Resource_Optimization_Score` | +0.0149 |

### Top Pearson Correlations with `Occupant_Comfort_Score`
| Feature | Pearson `r` |
|---|---:|
| `Floor_Area_m2` | -0.0249 |
| `Energy_Efficiency_Rating` | +0.0236 |
| `Predictive_Maintenance_Score` | +0.0180 |
| `Daylight_Utilization_Percent` | -0.0177 |
| `Daylight_Deficit` | +0.0177 |
| `Noise_Level_dB` | -0.0138 |

### Key EDA Takeaway
All input features exhibit near-zero linear correlation (`|r| < 0.04`) with both `Grid_Energy_Consumption_kWh` and `Occupant_Comfort_Score`. This explains why regularized `Ridge` outperforms deeper tree models under 3-fold CV, and motivates combining ML anomaly detection with physics-aware SciPy setpoint deltas.
