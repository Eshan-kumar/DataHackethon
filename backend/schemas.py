"""Pydantic request and response schemas for the Green Building HVAC API."""

from __future__ import annotations

from typing import Any
from pydantic import BaseModel, Field


class OptimizeRequest(BaseModel):
    """Request payload for building optimization."""

    comfort_priority: float = Field(default=0.5, ge=0.0, le=1.0)
    overrides: dict[str, float] | None = None


class AgentChatRequest(BaseModel):
    """Request payload for interactive facility copilot chat."""

    building_id: str = Field(..., min_length=1)
    message: str = Field(..., min_length=1)
    comfort_priority: float = Field(default=0.5, ge=0.0, le=1.0)


class HealthResponse(BaseModel):
    """Health check response."""

    status: str
    dataset_rows: int
    source_csv: str
    artifacts_loaded: bool
    building_counts: dict[str, int]


class OverviewMetricsResponse(BaseModel):
    """Portfolio KPIs and chart data for dashboard overview."""

    total_buildings: int
    total_anomalies: int
    commercial_anomalies: int
    institutional_anomalies: int
    avg_occupant_comfort_score: float
    total_grid_energy_kwh: float
    model_metrics: dict[str, dict[str, Any]]
    actual_vs_predicted: list[dict[str, Any]]
    lifecycle_breakdown: list[dict[str, Any]]
    waste_quadrant: list[dict[str, Any]]
    median_hvac_intensity: float
    p95_hvac_intensity: float
    p96_hvac_intensity: float
    feature_importance: list[dict[str, Any]]
    anomaly_breakdown: list[dict[str, Any]]
    building_type_breakdown: list[dict[str, Any]]
    consumption_tiers: list[dict[str, Any]]
    safety_check: list[dict[str, Any]]
    portfolio_savings_potential: dict[str, Any]
    sensor_scatter: list[dict[str, Any]]
    default_agent_building_id: str


class BuildingsResponse(BaseModel):
    """Filtered list of enriched building records."""

    total_matching: int
    returned: int
    buildings: list[dict[str, Any]]


class OptimizeResponse(BaseModel):
    """Optimization metrics, action deltas, guardrails, and recommendations."""

    building_id: str
    building_type: str
    comfort_priority: float
    baseline_metrics: dict[str, float]
    optimized_metrics: dict[str, float]
    action_deltas: dict[str, dict[str, Any]]
    savings_summary: dict[str, float]
    savings_breakdown: dict[str, float]
    radar_metrics: dict[str, dict[str, float]]
    guardrails: dict[str, Any]
    anomaly_info: dict[str, Any]
    building_features: dict[str, Any]
    recommendations: list[dict[str, Any]]


class AgentChatResponse(BaseModel):
    """Copilot chat response."""

    building_id: str
    reply: str
    source: str


class UploadCsvResponse(BaseModel):
    """Response after uploading and scoring a new CSV."""

    status: str
    filename: str
    dataset_rows: int
    total_anomalies: int
    commercial_anomalies: int
    institutional_anomalies: int


class HistoryResponse(BaseModel):
    """Persisted optimization audit log response."""

    total_runs: int
    runs: list[dict[str, Any]]
