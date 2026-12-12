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
    """Rule-based copilot response formatted in clean Markdown when offline or rate-limited."""
    q = user_question.lower()
    opt = building_context.get("optimization", {})
    base = opt.get("baseline_metrics", {})
    after = opt.get("optimized_metrics", {})
    savings = opt.get("savings_summary", {})
    deltas = opt.get("action_deltas", {})
    guardrails = opt.get("guardrails", {})
    warnings = guardrails.get("sensor_trust_warnings", [])
    anomaly = building_context.get("anomaly", {})

    base_kwh = base.get("grid_energy_kwh", 0.0)
    opt_kwh = after.get("grid_energy_kwh", 0.0)
    kwh_saved = savings.get("kwh_saved", 0.0)
    energy_pct = savings.get("energy_reduction_pct", 0.0)

    base_co2 = base.get("carbon_emission_kgco2", 0.0)
    opt_co2 = after.get("carbon_emission_kgco2", 0.0)
    co2_saved = savings.get("co2_saved_kg", 0.0)
    co2_pct = (co2_saved / base_co2 * 100.0) if base_co2 else 0.0

    base_comf = base.get("occupant_comfort_score", 0.0)
    opt_comf = after.get("occupant_comfort_score", 0.0)
    comf_delta = savings.get("comfort_delta", 0.0)

    hvac_d = deltas.get("HVAC_Load_kW", {})
    light_d = deltas.get("Lighting_Load_kW", {})
    temp_d = deltas.get("Indoor_Temperature_C", {})
    batt_d = deltas.get("Battery_Storage_Level_Percent", {})

    if any(k in q for k in ("sensor", "fault", "risk", "warning", "maintenance", "write-back", "block")):
        if warnings:
            headline = (
                f"Automated BMS write-back for **{building_id}** is currently **held for inspection** "
                f"because {len(warnings)} hardware/sensor guardrail(s) were triggered."
            )
        else:
            headline = (
                f"**{building_id}** passed all sensor health and equipment failure checks; "
                "automated BMS write-back is approved."
            )
    elif any(k in q for k in ("anomal", "residual", "phantom", "flag")):
        if anomaly.get("Is_Anomaly"):
            reasons = ", ".join(anomaly.get("Anomaly_Reasons", []))
            headline = (
                f"**{building_id}** is flagged as anomalous with an energy residual of "
                f"**{anomaly.get('Energy_Residual_kWh', 0):+.1f} kWh** ({reasons})."
            )
        else:
            headline = f"**{building_id}** is operating within normal energy and multivariate bounds."
    elif any(k in q for k in ("comfort", "temp", "co2", "occupant")):
        headline = (
            f"For **{building_id}**, optimization adjusts comfort from **{base_comf:.1f}** to "
            f"**{opt_comf:.1f}** ({comf_delta:+.2f} pts) while keeping temperature shifts within "
            f"±2.0°C ({temp_d.get('before', 'N/A')}°C → {temp_d.get('after', 'N/A')}°C)."
        )
    else:
        headline = (
            f"Optimizing **{building_id}** reduces grid energy by **{kwh_saved:.1f} kWh ({energy_pct:.1f}%)** "
            f"and carbon emissions by **{co2_saved:.1f} kgCO2 ({co2_pct:.1f}%)** while preserving occupant comfort."
        )

    guardrail_line = (
        "; ".join(w["message"] for w in warnings)
        if warnings
        else f"Sensor health and equipment failure checks passed; comfort floor is {guardrails.get('comfort_floor', 75.0)}."
    )

    return (
        f"**Headline Summary**\n{headline}\n\n"
        f"**Key Metrics & Deltas**\n"
        f"- **Grid Energy:** {base_kwh:,.2f} → {opt_kwh:,.2f} kWh ({-energy_pct:+.1f}%)\n"
        f"- **Carbon Emissions:** {base_co2:,.2f} → {opt_co2:,.2f} kgCO2 ({-co2_pct:+.1f}%)\n"
        f"- **Occupant Comfort:** {base_comf:.2f} → {opt_comf:.2f} ({comf_delta:+.2f} pts)\n\n"
        f"**Recommended Actions**\n"
        f"- **HVAC Load:** Adjust from {hvac_d.get('before', 'N/A')} kW to {hvac_d.get('after', 'N/A')} kW ({hvac_d.get('delta', 0):+.2f} kW).\n"
        f"- **Lighting & Daylight:** Dim perimeter lighting from {light_d.get('before', 'N/A')} kW to {light_d.get('after', 'N/A')} kW ({light_d.get('delta', 0):+.2f} kW).\n"
        f"- **Temperature & Battery:** Shift setpoint {temp_d.get('before', 'N/A')}°C → {temp_d.get('after', 'N/A')}°C; dispatch battery {batt_d.get('before', 'N/A')}% → {batt_d.get('after', 'N/A')}%.\n\n"
        f"**Guardrail / Trade-off Note**\n"
        f"- {guardrail_line}"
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
                "Answer concisely using ONLY the provided building telemetry, optimization results, "
                "and anomaly diagnostics.\n\n"
                "Format your response in clean Markdown with blank lines (\\n\\n) between sections, "
                "using these exact four section headers and bullet formatting:\n"
                "**Headline Summary**\n"
                "1-2 clear sentences directly answering the user's question for this Building_ID.\n\n"
                "**Key Metrics & Deltas**\n"
                "- Bullet list with exact before -> after values and % changes for Grid Energy, Carbon Emissions, and Occupant Comfort.\n\n"
                "**Recommended Actions**\n"
                "- Bullet list explaining HVAC, lighting/daylight, and battery adjustments.\n\n"
                "**Guardrail / Trade-off Note**\n"
                "- 1 bullet noting sensor health status, BMS write-back approval, or any trade-offs.\n\n"
                "Never put multiple bullets on a single line.\n\n"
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
