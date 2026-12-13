# Model Card & Technical Reference

## 1. Dataset & Leakage Guardrails
- **Source:** `./data/buildings.csv` (`9,400` rows, `40` columns, `0` missing values).
- **Engineered Features** ([ml/data_loader.py](../ml/data_loader.py)):
  - `Total_Active_Load_kW`
  - `Load_Per_Occupant`
  - `HVAC_Intensity_kW_m2`
  - `Daylight_Deficit`
  - `Net_Renewable_Offset`
- **Data Leakage Prevention** ([ml/train.py](../ml/train.py)): `_validate_no_leakage()` explicitly blocks downstream targets (`Carbon_Emission_kgCO2`, `Sustainability_Performance_Class`, `Environmental_Impact_Score`, `Resource_Optimization_Score`, `Lifecycle_Optimization_Score`) and `Building_ID` from entering energy or comfort training features.

---

## 2. Surrogate Model Selection & Honest Evaluation
`ml/train.py` evaluates **4 candidate regressors** via **3-fold cross-validation** (`r2` scoring) inside a `ColumnTransformer` (`OrdinalEncoder` + `StandardScaler`) on an 80/20 stratified split by `Building_Type`, then refits the winning pipeline on all `9,400` rows:

- Candidates: `Ridge(alpha=10.0)`, `RandomForestRegressor`, `HistGradientBoostingRegressor`, `LGBMRegressor`
- **Current Saved Results** (`artifacts/model_metadata.joblib`):
  - `Grid_Energy_Consumption_kWh`: **Ridge** (`cv_r2: -0.0019`, `r2: -0.0029`, `mae: 4926.40`, `wmape: 48.72%`)
  - `Carbon_Emission_kgCO2`: **Ridge** (`cv_r2: -0.0038`, `r2: 0.0007`, `mae: 372.16`, `wmape: 49.32%`)
  - `Occupant_Comfort_Score`: **Ridge** (`cv_r2: -0.0025`, `r2: -0.0022`, `mae: 24.82`, `wmape: 50.16%`)

### Why did Ridge win over LightGBM?
In `data/buildings.csv`, the input features have very weak statistical correlation with `Grid_Energy_Consumption_kWh` (maximum Pearson `|r| = 0.032`). Under 3-fold CV, tree models (`RandomForest`, `HistGradientBoosting`, `LightGBM`) overfit noise slightly more than regularized `Ridge`, so `Ridge` wins CV selection honestly. Because of this, the optimizer in `ml/optimizer.py` combines surrogate predictions with **physics-grounded delta accounting** rather than relying solely on unconstrained black-box predictions.

---

## 3. Two-Layer Anomaly Detection (`ml/anomaly.py`)
1. **Layer 1 (Energy Residual Threshold):** Computes 5-fold out-of-fold energy residuals (`actual - predicted`) and flags buildings above the **85th percentile** (`Excess Grid Energy / Phantom Load`).
2. **Layer 2 (Multivariate IsolationForest):** `IsolationForest(contamination=0.15, random_state=42)` trained on 7 operational/sensor features (`HVAC_Load_kW`, `Lighting_Load_kW`, `Occupancy_Rate_Percent`, `Sensor_Health_Index`, `Equipment_Failure_Risk`, `CO2_Concentration_ppm`, `Daylight_Utilization_Percent`).
3. **Diagnostic Reason Tags:**
   - `High HVAC at Low Occupancy`
   - `Lighting Waste Despite High Daylight`
   - `Degraded Sensor Health` — `Sensor_Health_Index < 62.8` (`min(80.0, 25th percentile)`)
   - `Elevated Equipment Failure Risk`
   - `Elevated CO2 / Poor Ventilation`

---

## 4. BMS Safety Guardrails (`ml/optimizer.py`)
Before recommending automated BMS setpoint write-back, `_check_sensor_guardrails()` enforces two hard operational cutoffs:
- `Sensor_Health_Index < 60.0` → raises `LOW_SENSOR_HEALTH` (`~19.5%` bottom tail of the `50–100` dataset range) and sets `bms_writeback_approved = False`.
- `Equipment_Failure_Risk > 0.7` (or `> 70.0` on a 0–100 scale) → raises `HIGH_EQUIPMENT_FAILURE_RISK` and holds the facility for technician inspection.
