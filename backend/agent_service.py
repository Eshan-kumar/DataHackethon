"""Facility management recommendation generator and interactive Gemini copilot."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any
from dotenv import load_dotenv

try:
    from google import genai
except ImportError:
    genai = None

_ENV_PATH = Path(__file__).resolve().parent / ".env"


def _load_gemini_key() -> str:
    """Load GEMINI_API_KEY strictly from backend/.env."""
    load_dotenv(dotenv_path=_ENV_PATH, override=True)
    return os.getenv("GEMINI_API_KEY", "").strip()


def generate_facility_recommendations(
    building_row: dict[str, Any],
    optimization_result: dict[str, Any],
    anomaly_info: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Produce prioritized, plain-English facility action items from optimization & anomaly results."""
    recommendations: list[dict[str, Any]] = []
    deltas = optimization_result["action_deltas"]
    savings = optimization_result["savings_summary"]
    guardrails = optimization_result.get("guardrails", {})

    # 1. Sensor / equipment safety guardrails come first if triggered
    for warn in guardrails.get("sensor_trust_warnings", []):
        recommendations.append(
            {
                "priority": "Critical",
                "category": "Hardware & Sensor Guardrail",
                "title": f"Inspect {warn['metric']} before BMS write-back",
                "action": warn["message"],
                "rationale": (
                    f"{warn['metric']} ({warn['value']}) breached safety threshold ({warn['threshold']}). "
                    "Automated setpoint changes are held for technician sign-off."
                ),
                "expected_impact": "Prevents faulty control loops and equipment wear",
            }
        )

    # 2. HVAC load adjustment
    hvac = deltas["HVAC_Load_kW"]
    if abs(hvac["delta"]) >= 1.0:
        occ_rate = float(building_row.get("Occupancy_Rate_Percent", 50.0))
        direction = "Reduce" if hvac["delta"] < 0 else "Increase"
        recommendations.append(
            {
                "priority": "High",
                "category": "HVAC Load",
                "title": f"{direction} HVAC load from {hvac['before']} kW to {hvac['after']} kW",
                "action": f"Adjust chiller/AHU capacity by {hvac['delta']:+.2f} kW.",
                "rationale": (
                    f"Current occupancy is {occ_rate:.1f}%, allowing demand-controlled HVAC trimming "
                    "without degrading indoor thermal comfort."
                ),
                "expected_impact": f"Contributes toward {savings['kwh_saved']:.1f} kWh/day grid reduction",
            }
        )

    # 3. Lighting adjustment
    light = deltas["Lighting_Load_kW"]
    if abs(light["delta"]) >= 0.5:
        daylight = float(building_row.get("Daylight_Utilization_Percent", 50.0))
        recommendations.append(
            {
                "priority": "High" if daylight >= 55.0 else "Medium",
                "category": "Lighting & Daylight Harvesting",
                "title": f"Dim perimeter lighting from {light['before']} kW to {light['after']} kW",
                "action": f"Apply daylight-linked dimming ({light['delta']:+.2f} kW).",
                "rationale": (
                    f"Building has {daylight:.1f}% daylight utilization, enabling artificial lighting "
                    "curtailment in perimeter zones."
                ),
                "expected_impact": "Reduces baseload and internal cooling heat gain",
            }
        )

    # 4. Indoor temperature setpoint
    temp = deltas["Indoor_Temperature_C"]
    if abs(temp["delta"]) >= 0.2:
        recommendations.append(
            {
                "priority": "Medium",
                "category": "Thermal Setpoint",
                "title": f"Shift zone temperature setpoint from {temp['before']}°C to {temp['after']}°C",
                "action": f"Update BMS thermostat target by {temp['delta']:+.2f}°C within [21.5°C, 24.5°C].",
                "rationale": (
                    "Aligns indoor thermal envelope with occupant comfort sweet-spot while "
                    "minimizing compressor runtime."
                ),
                "expected_impact": f"Comfort score delta: {savings['comfort_delta']:+.2f} pts",
            }
        )

    # 5. CO2 / Ventilation
    co2 = deltas["CO2_Concentration_ppm"]
    if abs(co2["delta"]) >= 15.0:
        action_verb = "Increase fresh-air damper intake" if co2["delta"] < 0 else "Trim excess outside-air intake"
        recommendations.append(
            {
                "priority": "Medium",
                "category": "Ventilation & IAQ",
                "title": f"{action_verb} (CO2 target: {co2['before']:.0f} -> {co2['after']:.0f} ppm)",
                "action": f"Modulate demand-controlled ventilation to {co2['after']:.0f} ppm.",
                "rationale": (
                    "Keeps indoor CO2 safely inside the 400–900 ppm healthy cognitive band while "
                    "avoiding over-ventilation energy penalties."
                ),
                "expected_impact": "Balances indoor air quality and fan/conditioning load",
            }
        )

    # 6. Battery storage dispatch
    batt = deltas["Battery_Storage_Level_Percent"]
    if batt["delta"] <= -1.0:
        recommendations.append(
            {
                "priority": "Medium",
                "category": "Battery Peak Shaving",
                "title": f"Dispatch battery storage from {batt['before']:.1f}% to {batt['after']:.1f}%",
                "action": f"Discharge {abs(batt['delta']):.1f}% state-of-charge while preserving 20% safety reserve.",
                "rationale": "Offsets peak grid electricity draw and lowers Scope 2 carbon emissions.",
                "expected_impact": f"Supports {savings['co2_saved_kg']:.1f} kgCO2 reduction",
            }
        )

    # 7. Anomaly-specific remediation
    if anomaly_info and anomaly_info.get("Is_Anomaly"):
        reasons = anomaly_info.get("Anomaly_Reasons") or ["Operational Anomaly"]
        recommendations.append(
            {
                "priority": "High",
                "category": "Anomaly Remediation",
                "title": f"Investigate flagged anomaly: {', '.join(reasons[:2])}",
                "action": f"Audit schedules and sub-meters for: {', '.join(reasons)}.",
                "rationale": (
                    f"Building exceeded normal baseline with energy residual "
                    f"{anomaly_info.get('Energy_Residual_kWh', 0.0):+.1f} kWh."
                ),
                "expected_impact": "Eliminates phantom loads and equipment drift",
            }
        )

    return recommendations


def _deterministic_chat_fallback(
    building_id: str,
    user_question: str,
    building_context: dict[str, Any],
) -> str:
    """Rule-based copilot response when GEMINI_API_KEY is absent or offline."""
    q = user_question.lower()
    opt = building_context.get("optimization", {})
    base = opt.get("baseline_metrics", {})
    after = opt.get("optimized_metrics", {})
    savings = opt.get("savings_summary", {})
    deltas = opt.get("action_deltas", {})
    warnings = opt.get("guardrails", {}).get("sensor_trust_warnings", [])
    anomaly = building_context.get("anomaly", {})

    if any(k in q for k in ("sensor", "fault", "risk", "warning", "maintenance", "write-back")):
        if warnings:
            msgs = "; ".join(w["message"] for w in warnings)
            return f"Building {building_id} has active hardware guardrails: {msgs}"
        return f"Building {building_id} passed all sensor trust and equipment failure checks; BMS write-back is approved."

    if any(k in q for k in ("anomal", "residual", "phantom", "flag")):
        if anomaly.get("Is_Anomaly"):
            reasons = ", ".join(anomaly.get("Anomaly_Reasons", []))
            return (
                f"Building {building_id} is flagged as anomalous (energy residual "
                f"{anomaly.get('Energy_Residual_kWh', 0):+.1f} kWh). Detected drivers: {reasons}."
            )
        return f"Building {building_id} is operating within normal energy and multivariate bounds."

    if any(k in q for k in ("comfort", "temp", "co2", "occupant")):
        return (
            f"For {building_id}, Occupant Comfort Score moves from "
            f"{base.get('occupant_comfort_score', 'N/A')} to {after.get('occupant_comfort_score', 'N/A')} "
            f"({savings.get('comfort_delta', 0):+.2f} pts) with Indoor Temperature at "
            f"{deltas.get('Indoor_Temperature_C', {}).get('after', 'N/A')}°C and CO2 at "
            f"{deltas.get('CO2_Concentration_ppm', {}).get('after', 'N/A')} ppm."
        )

    return (
        f"Optimization for {building_id} reduces Grid Energy from "
        f"{base.get('grid_energy_kwh', 'N/A')} to {after.get('grid_energy_kwh', 'N/A')} kWh "
        f"(saving {savings.get('kwh_saved', 0):.1f} kWh / {savings.get('energy_reduction_pct', 0):.1f}% "
        f"and {savings.get('co2_saved_kg', 0):.1f} kgCO2) while keeping Comfort at "
        f"{after.get('occupant_comfort_score', 'N/A')}. Key levers: HVAC "
        f"{deltas.get('HVAC_Load_kW', {}).get('delta', 0):+.1f} kW, Lighting "
        f"{deltas.get('Lighting_Load_kW', {}).get('delta', 0):+.1f} kW."
    )


def chat_with_agent(
    building_id: str,
    user_question: str,
    building_context: dict[str, Any],
) -> dict[str, str]:
    """Answer facility questions using Gemini 2.5 Flash if configured, else deterministic fallback."""
    api_key = _load_gemini_key()
    if api_key and genai is not None:
        try:
            client = genai.Client(api_key=api_key)
            prompt = (
                "You are a Green Building HVAC & Comfort Optimization Copilot. "
                "Answer concisely using only the provided building telemetry, optimization results, "
                "and anomaly diagnostics.\n\n"
                f"Building ID: {building_id}\n"
                f"Context: {building_context}\n\n"
                f"User Question: {user_question}"
            )
            response = client.models.generate_content(
                model="gemini-2.5-flash",
                contents=prompt,
            )
            if response and getattr(response, "text", None):
                return {
                    "building_id": building_id,
                    "reply": response.text.strip(),
                    "source": "gemini",
                }
        except Exception:
            pass

    return {
        "building_id": building_id,
        "reply": _deterministic_chat_fallback(building_id, user_question, building_context),
        "source": "deterministic-fallback",
    }
