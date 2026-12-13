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
    breakdown = optimization_result.get("savings_breakdown", {})
    baseline = optimization_result.get("baseline_metrics", {})
    guardrails = optimization_result.get("guardrails", {})

    # 1. Sensor / equipment safety guardrails come first if triggered
    for warn in guardrails.get("sensor_trust_warnings", []):
        recommendations.append(
            {
                "priority": "Critical",
                "category": "Hardware & Sensor Guardrail",
                "title": f"Inspect {warn['metric']} before auto-control",
                "action": warn["message"],
                "rationale": (
                    f"Safety rule: {warn['metric']} is {warn['value']} (limit: {warn['threshold']}). "
                    "Auto-changes stay paused until a technician checks it."
                ),
                "expected_impact": "Prevents faulty control loops and equipment wear",
            }
        )

    # 2. HVAC load adjustment
    hvac = deltas["HVAC_Load_kW"]
    if abs(hvac["delta"]) >= 1.0:
        occ_rate = float(building_row.get("Occupancy_Rate_Percent", 50.0))
        direction = "Reduce" if hvac["delta"] < 0 else "Increase"
        hvac_kwh = float(breakdown.get("hvac_reduction_kwh", 0.0))
        recommendations.append(
            {
                "priority": "High",
                "category": "HVAC Load",
                "title": f"{direction} HVAC load from {hvac['before']} kW to {hvac['after']} kW",
                "action": f"{direction} HVAC power by {abs(hvac['delta']):.1f} kW ({hvac['before']} → {hvac['after']} kW).",
                "rationale": (
                    f"Occupancy is {occ_rate:.1f}% and the trained model estimates {hvac_kwh:.1f} kWh/day saved "
                    f"(out of {savings['kwh_saved']:.1f} kWh/day total) without hurting comfort."
                ),
                "expected_impact": f"Saves ~{hvac_kwh:.1f} kWh/day",
            }
        )

    # 3. Lighting adjustment
    light = deltas["Lighting_Load_kW"]
    if abs(light["delta"]) >= 0.5:
        daylight = float(building_row.get("Daylight_Utilization_Percent", 50.0))
        light_kwh = float(breakdown.get("lighting_reduction_kwh", 0.0))
        recommendations.append(
            {
                "priority": "High" if daylight >= 55.0 else "Medium",
                "category": "Lighting & Daylight Harvesting",
                "title": f"Dim perimeter lighting from {light['before']} kW to {light['after']} kW",
                "action": f"Lower lighting power by {abs(light['delta']):.1f} kW ({light['before']} → {light['after']} kW).",
                "rationale": (
                    f"Natural daylight covers {daylight:.1f}% of the space, so dimming lights saves "
                    f"{light_kwh:.1f} kWh/day."
                ),
                "expected_impact": f"Saves ~{light_kwh:.1f} kWh/day",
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
                "action": f"Set thermostat from {temp['before']}°C to {temp['after']}°C ({temp['delta']:+.1f}°C).",
                "rationale": (
                    f"Keeps rooms in the 21.5–24.5°C comfort range while the trained comfort model predicts "
                    f"{savings['comfort_delta']:+.2f} pts comfort change."
                ),
                "expected_impact": f"Comfort change: {savings['comfort_delta']:+.2f} pts",
            }
        )

    # 5. CO2 / Ventilation
    co2 = deltas["CO2_Concentration_ppm"]
    if abs(co2["delta"]) >= 15.0:
        action_verb = "Bring in more fresh air" if co2["delta"] < 0 else "Trim excess outside air"
        recommendations.append(
            {
                "priority": "Medium",
                "category": "Ventilation & IAQ",
                "title": f"{action_verb} (CO2: {co2['before']:.0f} → {co2['after']:.0f} ppm)",
                "action": f"{action_verb} to move CO2 from {co2['before']:.0f} ppm to {co2['after']:.0f} ppm.",
                "rationale": (
                    f"Keeps indoor CO2 within the 400–900 ppm safe zone ({co2['delta']:+.0f} ppm change) "
                    "without wasting fan power."
                ),
                "expected_impact": "Healthy air quality at lower fan load",
            }
        )

    # 6. Battery storage dispatch
    batt = deltas["Battery_Storage_Level_Percent"]
    if batt["delta"] <= -1.0:
        batt_kwh = float(breakdown.get("battery_dispatch_kwh", 0.0))
        recommendations.append(
            {
                "priority": "Medium",
                "category": "Battery Peak Shaving",
                "title": f"Dispatch battery storage from {batt['before']:.1f}% to {batt['after']:.1f}%",
                "action": f"Use {abs(batt['delta']):.1f}% battery ({batt['before']:.1f}% → {batt['after']:.1f}%), keeping 20% backup.",
                "rationale": (
                    f"Supplies {batt_kwh:.1f} kWh/day from stored power, cutting grid draw and "
                    f"saving {savings['co2_saved_kg']:.1f} kg CO2/day."
                ),
                "expected_impact": f"Offsets ~{batt_kwh:.1f} kWh/day from grid",
            }
        )

    # 7. Anomaly-specific remediation
    if anomaly_info and anomaly_info.get("Is_Anomaly"):
        reasons = anomaly_info.get("Anomaly_Reasons") or ["Operational Anomaly"]
        residual = float(anomaly_info.get("Energy_Residual_kWh", 0.0))
        actual_kwh = float(baseline.get("grid_energy_kwh", 0.0))
        predicted_kwh = max(0.0, actual_kwh - residual)
        recommendations.append(
            {
                "priority": "High",
                "category": "Anomaly Remediation",
                "title": f"Investigate flagged anomaly: {', '.join(reasons[:2])}",
                "action": f"Check schedules and meters for: {', '.join(reasons)}.",
                "rationale": (
                    f"Trained model expected {predicted_kwh:,.0f} kWh, but actual usage was "
                    f"{actual_kwh:,.0f} kWh ({residual:+,.0f} kWh difference)."
                ),
                "expected_impact": "Removes hidden waste and equipment drift",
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
