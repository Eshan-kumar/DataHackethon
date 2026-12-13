"""Automated unit and API integration tests for ML pipelines and FastAPI backend."""

from __future__ import annotations

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from backend.main import app
from ml.data_loader import (
    DOWNSTREAM_TARGET_COLUMNS,
    ENGINEERED_FEATURES,
    impute_missing_values,
    load_building_data,
)
from ml.optimizer import optimize_building
from ml.train import COMFORT_FEATURES, ENERGY_FEATURES, _validate_no_leakage


def test_leakage_guardrail_blocks_downstream_targets() -> None:
    """Ensure downstream targets cannot be used as training features."""
    _validate_no_leakage(ENERGY_FEATURES, "Grid_Energy_Consumption_kWh")
    _validate_no_leakage(COMFORT_FEATURES, "Occupant_Comfort_Score")

    for forbidden in DOWNSTREAM_TARGET_COLUMNS:
        with pytest.raises(ValueError, match="Data leakage detected"):
            _validate_no_leakage([*ENERGY_FEATURES, forbidden], "Grid_Energy_Consumption_kWh")


def test_data_loader_and_imputation() -> None:
    """Verify dataset loads cleanly with engineered features and no missing values."""
    df, _ = load_building_data("./data")
    assert len(df) == 9400
    for col in ENGINEERED_FEATURES:
        assert col in df.columns

    df_with_na = df.head(5).copy()
    df_with_na.loc[df_with_na.index[0], "HVAC_Load_kW"] = float("nan")
    cleaned = impute_missing_values(df_with_na)
    assert int(cleaned["HVAC_Load_kW"].isna().sum()) == 0


def test_sensor_guardrail_blocks_unsafe_writeback() -> None:
    """Verify Sensor_Health_Index < 60.0 blocks automated BMS write-back."""
    df, _ = load_building_data("./data")
    row = df.iloc[0].to_dict()

    unsafe_row = {**row, "Sensor_Health_Index": 55.0, "Equipment_Failure_Risk": 0.2}
    unsafe_res = optimize_building(unsafe_row, comfort_priority=0.5, artifacts_dir="./artifacts")
    assert unsafe_res["guardrails"]["bms_writeback_approved"] is False
    codes = [w["code"] for w in unsafe_res["guardrails"]["sensor_trust_warnings"]]
    assert "LOW_SENSOR_HEALTH" in codes

    safe_row = {**row, "Sensor_Health_Index": 85.0, "Equipment_Failure_Risk": 0.2}
    safe_res = optimize_building(safe_row, comfort_priority=0.5, artifacts_dir="./artifacts")
    assert safe_res["guardrails"]["bms_writeback_approved"] is True
    assert safe_res["guardrails"]["sensor_trust_warnings"] == []


def test_fastapi_endpoints() -> None:
    """Verify core FastAPI routes with lifespan-loaded artifacts and dataset."""
    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        h_json = health.json()
        assert h_json["status"] == "ok"
        assert h_json["artifacts_loaded"] is True
        assert h_json["dataset_rows"] == 9400

        overview = client.get("/api/overview-metrics")
        assert overview.status_code == 200
        o_json = overview.json()
        assert "Grid_Energy_Consumption_kWh" in o_json["model_metrics"]
        assert "candidate_cv_r2" in o_json["model_metrics"]["Grid_Energy_Consumption_kWh"]
        assert len(o_json["building_type_breakdown"]) > 0

        buildings = client.get("/api/buildings?limit=5")
        assert buildings.status_code == 200
        b_json = buildings.json()
        assert len(b_json["buildings"]) == 5

        target_id = o_json["default_agent_building_id"]
        opt = client.post(f"/api/optimize/{target_id}", json={"comfort_priority": 0.5})
        assert opt.status_code == 200
        opt_json = opt.json()
        assert opt_json["building_id"] == target_id
        assert "guardrails" in opt_json
        assert "savings_summary" in opt_json

        hist = client.get("/api/history?limit=5")
        assert hist.status_code == 200
        hist_json = hist.json()
        assert hist_json["total_runs"] >= 1
        assert hist_json["runs"][0]["building_id"] == target_id

        reset = client.post("/api/reset-dataset")
        assert reset.status_code == 200
        assert reset.json()["dataset_rows"] == 9400
