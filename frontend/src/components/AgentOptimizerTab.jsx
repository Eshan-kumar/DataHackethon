import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import {
  AlertOctagon,
  Bot,
  CheckCircle2,
  MessageSquare,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchBuildings, optimizeBuilding, sendAgentChat } from "../api";
import BuildingProfileSummaryCard from "./BuildingProfileSummaryCard";
import ThreeBuildingTwin from "./ThreeBuildingTwin";
import { BmsCard, KpiTile, VerdictBanner } from "./MotionPrimitives";
import { ECO_AXIS_COLOR, ECO_COLORS, ECO_GRID_COLOR, ECO_TOOLTIP_STYLE } from "../chartTheme";

const ANOMALY_EXPLANATIONS = {
  "Excess Grid Energy / Phantom Load": {
    title: "Excess Grid Draw / Phantom Load",
    detail: "Actual grid consumption exceeds the ML-predicted baseline.",
  },
  "High HVAC at Low Occupancy": {
    title: "High HVAC in Low-Occupancy Building",
    detail: "HVAC plant is running at high load despite low occupant presence.",
  },
  "Lighting Waste Despite High Daylight": {
    title: "Lights On Despite High Daylight",
    detail: "Perimeter lighting load remains high even with strong natural daylight.",
  },
  "Degraded Sensor Health": {
    title: "Degraded Sensor Health",
    detail: "Zone sensor reliability fell below safe threshold (< 60), blocking auto-dispatch.",
  },
  "Elevated Equipment Failure Risk": {
    title: "High Equipment Failure Risk",
    detail: "Equipment failure risk score is elevated (> 0.70); inspection advised.",
  },
  "Elevated CO2 / Poor Ventilation": {
    title: "High Indoor CO2 / Poor Ventilation",
    detail: "Indoor CO2 concentration is elevated, requiring fresh-air damper modulation.",
  },
  "Multivariate Operational Anomaly": {
    title: "Unusual Combined Equipment Load",
    detail: "IsolationForest detected an abnormal combination of load, occupancy, and health metrics.",
  },
};

export default function AgentOptimizerTab({ selectedBuildingId, onSelectBuildingId }) {
  const [quickPicks, setQuickPicks] = useState(["GB_100015", "GB_100005"]);
  const [manualId, setManualId] = useState(selectedBuildingId || "GB_100015");
  const [comfortPriority, setComfortPriority] = useState(0.5);
  const [optResult, setOptResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [theme, setTheme] = useState(() =>
    document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark"
  );

  useEffect(() => {
    const obs = new MutationObserver(() => {
      setTheme(document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    fetchBuildings({ buildingType: "Commercial", onlyAnomalies: true, limit: 5 })
      .then((res) => {
        const ids = (res.buildings || []).map((b) => b.Building_ID);
        const merged = Array.from(new Set([...ids, "GB_100005"])).slice(0, 6);
        if (merged.length > 0) setQuickPicks(merged);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (selectedBuildingId) {
      setManualId(selectedBuildingId);
    }
  }, [selectedBuildingId]);

  useEffect(() => {
    const targetId = selectedBuildingId || "GB_100015";
    let cancelled = false;
    setLoading(true);
    setError("");

    optimizeBuilding(targetId, comfortPriority)
      .then((res) => {
        if (!cancelled) {
          setOptResult(res);
          setMessages([
            {
              role: "assistant",
              source: "agent",
              text: `**Headline Summary**\nLoaded **${res.building_id}** (${res.building_type}). Grid energy drops from **${res.baseline_metrics.grid_energy_kwh.toLocaleString()}** to **${res.optimized_metrics.grid_energy_kwh.toLocaleString()} kWh** (**${res.savings_summary.kwh_saved.toLocaleString()} kWh** saved). Ask me anything about these setpoints or guardrails.`,
            },
          ]);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Optimization failed");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedBuildingId, comfortPriority]);

  const handleLoadBuilding = (e) => {
    e.preventDefault();
    if (manualId.trim()) {
      onSelectBuildingId(manualId.trim());
    }
  };

  const handleSendChat = async (promptText) => {
    const text = (promptText ?? chatInput).trim();
    if (!text || !optResult) return;

    setMessages((prev) => [...prev, { role: "user", text }]);
    if (!promptText) setChatInput("");
    setChatLoading(true);

    try {
      const res = await sendAgentChat(optResult.building_id, text, comfortPriority);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", source: res.source, text: res.reply },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", source: "error", text: err.message || "Chat request failed" },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const actualDrawKwh = optResult?.baseline_metrics?.grid_energy_kwh || 0;
  const residualKwh = optResult?.anomaly_info?.Energy_Residual_kWh || 0;
  const expectedBaselineKwh = Math.max(0, Math.round((actualDrawKwh - residualKwh) * 100) / 100);
  const optimizedTargetKwh = optResult?.optimized_metrics?.grid_energy_kwh || 0;
  const hvacSavedKwh = optResult?.savings_breakdown?.hvac_reduction_kwh || 0;
  const lightingSavedKwh = optResult?.savings_breakdown?.lighting_reduction_kwh || 0;
  const afterTrimKwh = Math.max(0, Math.round(actualDrawKwh - hvacSavedKwh - lightingSavedKwh));

  const waterfallData = optResult
    ? [
        {
          stage: "Current Baseline Draw",
          kwh: Math.round(actualDrawKwh),
          color: ECO_COLORS.coral,
        },
        {
          stage: "After HVAC & Lighting Trim",
          kwh: afterTrimKwh,
          color: ECO_COLORS.amber,
        },
        {
          stage: "Final Optimized Target with Battery",
          kwh: Math.round(optimizedTargetKwh),
          color: ECO_COLORS.lime,
        },
      ]
    : [];

  const attributionData = optResult?.savings_breakdown
    ? [
        { lever: "HVAC Adjustment", kwh: optResult.savings_breakdown.hvac_reduction_kwh },
        { lever: "Daylight Lighting Trim", kwh: optResult.savings_breakdown.lighting_reduction_kwh },
        { lever: "Battery Peak Shaving", kwh: optResult.savings_breakdown.battery_dispatch_kwh },
      ]
    : [];

  const leverCards = optResult
    ? [
        {
          title: "HVAC Capacity",
          key: "HVAC_Load_kW",
          ...optResult.action_deltas.HVAC_Load_kW,
          maxScale: Math.max(optResult.action_deltas.HVAC_Load_kW.before, 1) * 1.1,
        },
        {
          title: "Perimeter Lighting",
          key: "Lighting_Load_kW",
          ...optResult.action_deltas.Lighting_Load_kW,
          maxScale: Math.max(optResult.action_deltas.Lighting_Load_kW.before, 1) * 1.1,
        },
        {
          title: "Zone Thermostat",
          key: "Indoor_Temperature_C",
          ...optResult.action_deltas.Indoor_Temperature_C,
          maxScale: 32,
        },
        {
          title: "Battery Reserve",
          key: "Battery_Storage_Level_Percent",
          ...optResult.action_deltas.Battery_Storage_Level_Percent,
          maxScale: 100,
        },
      ]
    : [];

  const warnings = optResult?.guardrails?.sensor_trust_warnings || [];
  const bmsApproved = optResult?.guardrails?.bms_writeback_approved;

  const pitchSummary = optResult
    ? `Building ${optResult.building_id} (${optResult.building_type}) currently draws ${actualDrawKwh.toLocaleString()} kWh with ${
        optResult.anomaly_info?.Is_Anomaly
          ? `flagged anomalies (${(optResult.anomaly_info.Anomaly_Reasons || []).slice(0, 2).join(", ")})`
          : "baseline operational drift"
      }. Our agent trims HVAC (${optResult.action_deltas.HVAC_Load_kW.delta} kW) and lighting (${optResult.action_deltas.Lighting_Load_kW.delta} kW) to save ${optResult.savings_summary.kwh_saved.toLocaleString()} kWh (${optResult.savings_summary.energy_reduction_pct.toFixed(1)}%) while shifting occupant comfort from ${optResult.baseline_metrics.occupant_comfort_score.toFixed(1)} to ${optResult.optimized_metrics.occupant_comfort_score.toFixed(1)}.`
    : "";

  return (
    <div className="space-y-5">
      <BmsCard className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold mr-1" style={{ color: "var(--text-muted)" }}>
              Demo Quick-Picks:
            </span>
            {quickPicks.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onSelectBuildingId(id)}
                className={selectedBuildingId === id ? "btn btn-primary !py-1 !px-2.5" : "btn !py-1 !px-2.5"}
              >
                {id}
              </button>
            ))}
          </div>

          <form onSubmit={handleLoadBuilding} className="flex items-center gap-2">
            <input
              type="text"
              value={manualId}
              onChange={(e) => setManualId(e.target.value)}
              placeholder="Enter Building_ID (e.g. GB_100015)"
              className="input"
            />
            <button type="submit" className="btn btn-primary">
              Load Facility
            </button>
          </form>
        </div>

        <div className="min-w-[280px] max-w-md w-full space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-semibold" style={{ color: "var(--text-main)" }}>
              <SlidersHorizontal className="w-3.5 h-3.5" style={{ color: "var(--accent-text)" }} />
              Comfort vs. Carbon Priority
            </span>
            <span className="badge badge-amber font-mono">{comfortPriority.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={comfortPriority}
            onChange={(e) => setComfortPriority(parseFloat(e.target.value))}
            className="w-full cursor-pointer"
            style={{ accentColor: "var(--accent)" }}
          />
          <div className="flex justify-between text-[11px]" style={{ color: "var(--text-muted)" }}>
            <span>0.0 Max Carbon Savings</span>
            <span>1.0 Max Comfort</span>
          </div>
        </div>
      </BmsCard>

      {error && (
        <div className="bms-card border-[var(--coral-border)] text-xs" style={{ color: "var(--coral-text)" }}>
          {error}
        </div>
      )}

      {loading && (
        <div className="bms-card p-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
          Running optimization for {selectedBuildingId}...
        </div>
      )}

      {!loading && optResult && (
        <>
          {optResult.building_features && (
            <div className="grid grid-cols-1 lg:grid-cols-[330px_1fr] gap-4 items-stretch">
              <BmsCard className="flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="panel-head !mb-1">
                    <span className="panel-title">
                      <ShieldAlert className="w-4 h-4" style={{ color: "var(--accent-text)" }} />
                      Current Condition
                    </span>
                    <span
                      className={`badge ${
                        optResult.anomaly_info?.Is_Anomaly ? "badge-coral" : "badge-sage"
                      }`}
                    >
                      {optResult.anomaly_info?.Is_Anomaly ? "Flagged Anomaly" : "Normal"}
                    </span>
                  </div>

                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                    <strong style={{ color: "var(--text-main)" }}>
                      {optResult.building_features.Building_ID}
                    </strong>{" "}
                    · {optResult.building_features.Building_Type} ·{" "}
                    {optResult.building_features.Lifecycle_Stage} (
                    {Number(optResult.building_features.Floor_Area_m2 || 0).toLocaleString()} m²,{" "}
                    {optResult.building_features.Number_of_Floors} floors)
                  </div>

                  <div
                    className="grid grid-cols-2 gap-2 rounded-xl border p-3 text-xs"
                    style={{ background: "var(--surface-inset)", borderColor: "var(--border)" }}
                  >
                    <div>
                      <div className="text-[10px] uppercase" style={{ color: "var(--text-muted)" }}>
                        Occupancy
                      </div>
                      <div className="font-mono font-semibold" style={{ color: "var(--text-main)" }}>
                        {Number(optResult.building_features.Occupancy_Rate_Percent).toFixed(1)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase" style={{ color: "var(--text-muted)" }}>
                        Indoor Temp
                      </div>
                      <div className="font-mono font-semibold" style={{ color: "var(--text-main)" }}>
                        {Number(optResult.building_features.Indoor_Temperature_C).toFixed(1)} °C
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase" style={{ color: "var(--text-muted)" }}>
                        HVAC / Lighting
                      </div>
                      <div className="font-mono font-semibold" style={{ color: "var(--text-main)" }}>
                        {Number(optResult.building_features.HVAC_Load_kW).toFixed(0)} /{" "}
                        {Number(optResult.building_features.Lighting_Load_kW).toFixed(0)} kW
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase" style={{ color: "var(--text-muted)" }}>
                        CO₂ / Daylight
                      </div>
                      <div className="font-mono font-semibold" style={{ color: "var(--text-main)" }}>
                        {Number(optResult.building_features.CO2_Concentration_ppm).toFixed(0)} ppm ·{" "}
                        {Number(optResult.building_features.Daylight_Utilization_Percent).toFixed(0)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase" style={{ color: "var(--text-muted)" }}>
                        Sensor Health
                      </div>
                      <div
                        className="font-mono font-semibold"
                        style={{
                          color:
                            optResult.building_features.Sensor_Health_Index < 60
                              ? "var(--coral-text)"
                              : "var(--secondary-text)",
                        }}
                      >
                        {Number(optResult.building_features.Sensor_Health_Index).toFixed(1)} / 100
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase" style={{ color: "var(--text-muted)" }}>
                        Failure Risk
                      </div>
                      <div
                        className="font-mono font-semibold"
                        style={{
                          color:
                            optResult.building_features.Equipment_Failure_Risk > 0.7
                              ? "var(--coral-text)"
                              : "var(--text-main)",
                        }}
                      >
                        {Number(optResult.building_features.Equipment_Failure_Risk).toFixed(2)}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold" style={{ color: "var(--text-main)" }}>
                        Anomaly Diagnostics
                      </span>
                      <span className="font-mono text-[11px]" style={{ color: "var(--text-muted)" }}>
                        Residual: {residualKwh >= 0 ? "+" : ""}
                        {Math.round(residualKwh).toLocaleString()} kWh
                      </span>
                    </div>

                    {optResult.anomaly_info?.Is_Anomaly &&
                    optResult.anomaly_info?.Anomaly_Reasons?.length > 0 ? (
                      <div className="space-y-2">
                        {optResult.anomaly_info.Anomaly_Reasons.map((reason) => {
                          const info = ANOMALY_EXPLANATIONS[reason] || {
                            title: reason,
                            detail: "Flagged by residual or IsolationForest operational checks.",
                          };
                          return (
                            <div
                              key={reason}
                              className="rounded-xl border p-2.5 text-xs space-y-0.5"
                              style={{
                                background: "var(--coral-soft)",
                                borderColor: "var(--coral-border)",
                              }}
                            >
                              <div className="font-semibold" style={{ color: "var(--coral-text)" }}>
                                {info.title}
                              </div>
                              <p className="text-[11px] leading-snug" style={{ color: "var(--text-main)" }}>
                                {info.detail}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div
                        className="rounded-xl border p-3 text-xs space-y-1"
                        style={{
                          background: "var(--secondary-soft)",
                          borderColor: "var(--secondary-border)",
                        }}
                      >
                        <div className="font-semibold" style={{ color: "var(--secondary-text)" }}>
                          No Active Anomalies Flagged
                        </div>
                        <p className="text-[11px] leading-snug" style={{ color: "var(--text-main)" }}>
                          Facility operates within normal baseline bounds; optimization targets routine efficiency gains.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </BmsCard>

              <div className="gsap-card flex w-full min-w-0">
                <ThreeBuildingTwin
                  key={optResult.building_id}
                  buildingMeta={{
                    building_id: optResult.building_features.Building_ID,
                    building_type: optResult.building_features.Building_Type,
                    number_of_floors: optResult.building_features.Number_of_Floors,
                    floor_area_m2: optResult.building_features.Floor_Area_m2,
                  }}
                  baseline={{
                    indoor_temp_c: optResult.action_deltas.Indoor_Temperature_C.before,
                    co2_ppm: optResult.action_deltas.CO2_Concentration_ppm.before,
                    hvac_load_kw: optResult.action_deltas.HVAC_Load_kW.before,
                    lighting_load_kw: optResult.action_deltas.Lighting_Load_kW.before,
                    renewable_kw: optResult.building_features.Renewable_Energy_Output_kW,
                  }}
                  optimised={{
                    indoor_temp_c: optResult.action_deltas.Indoor_Temperature_C.after,
                    co2_ppm: optResult.action_deltas.CO2_Concentration_ppm.after,
                    hvac_load_kw: optResult.action_deltas.HVAC_Load_kW.after,
                    lighting_load_kw: optResult.action_deltas.Lighting_Load_kW.after,
                    renewable_kw: optResult.building_features.Renewable_Energy_Output_kW,
                  }}
                  occupancyPct={optResult.building_features.Occupancy_Rate_Percent}
                  theme={theme}
                />
              </div>
            </div>
          )}

          <VerdictBanner className="flex items-start gap-3">
            <Sparkles className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "var(--accent-text)" }} />
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent-text)" }}>
                Executive Pitch Summary
              </h3>
              <p className="text-sm mt-1 leading-relaxed" style={{ color: "var(--text-main)" }}>
                {pitchSummary}
              </p>
            </div>
          </VerdictBanner>

          {warnings.length > 0 ? (
            <BmsCard className="flex items-start gap-3 border-[var(--coral-border)]">
              <AlertOctagon className="w-5 h-5 shrink-0 mt-0.5" style={{ color: "var(--coral-text)" }} />
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-semibold" style={{ color: "var(--coral-text)" }}>
                    Sensor Trust &amp; Hardware Guardrail Triggered
                  </h3>
                  <span className="badge badge-coral">
                    BMS Write-Back: {bmsApproved ? "Approved" : "Held for Inspection"}
                  </span>
                </div>
                {warnings.map((w) => (
                  <p key={w.code} className="text-xs" style={{ color: "var(--text-main)" }}>
                    {w.message}
                  </p>
                ))}
              </div>
            </BmsCard>
          ) : (
            <div className="bms-card gsap-card !py-3 flex items-center gap-2.5 text-xs border-[var(--secondary-border)]">
              <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: "var(--secondary-text)" }} />
              <span style={{ color: "var(--secondary-text)" }}>
                Sensor health &amp; equipment failure guardrails passed — automated BMS write-back approved.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <KpiTile>
              <div className="kpi-label">Grid Energy Consumption</div>
              <div className="kpi-val !text-xl">
                {optResult.baseline_metrics.grid_energy_kwh.toLocaleString()} →{" "}
                <span style={{ color: "var(--secondary-text)" }}>
                  {optResult.optimized_metrics.grid_energy_kwh.toLocaleString()} kWh
                </span>
              </div>
              <div className="kpi-foot" style={{ color: "var(--secondary-text)" }}>
                Saved {optResult.savings_summary.kwh_saved.toLocaleString()} kWh (
                {optResult.savings_summary.energy_reduction_pct.toFixed(1)}%)
              </div>
            </KpiTile>

            <KpiTile>
              <div className="kpi-label">Carbon Emissions</div>
              <div className="kpi-val !text-xl">
                {optResult.baseline_metrics.carbon_emission_kgco2.toLocaleString()} →{" "}
                <span style={{ color: "var(--accent-text)" }}>
                  {optResult.optimized_metrics.carbon_emission_kgco2.toLocaleString()} kgCO₂
                </span>
              </div>
              <div className="kpi-foot" style={{ color: "var(--accent-text)" }}>
                Saved {optResult.savings_summary.co2_saved_kg.toFixed(2)} kgCO₂
              </div>
            </KpiTile>

            <KpiTile>
              <div className="kpi-label">Occupant Comfort Score</div>
              <div className="kpi-val !text-xl">
                {optResult.baseline_metrics.occupant_comfort_score.toFixed(1)} →{" "}
                <span style={{ color: "var(--accent-text)" }}>
                  {optResult.optimized_metrics.occupant_comfort_score.toFixed(1)}
                </span>
              </div>
              <div className="kpi-foot">
                Delta: {optResult.savings_summary.comfort_delta >= 0 ? "+" : ""}
                {optResult.savings_summary.comfort_delta.toFixed(2)} pts (Floor:{" "}
                {optResult.guardrails.comfort_floor})
              </div>
            </KpiTile>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <BmsCard>
              <h3 className="panel-title mb-1">3-Step Energy Drop (kWh)</h3>
              <p className="text-xs mb-3" style={{ color: "var(--text-muted)" }}>
                Current Baseline Draw → After HVAC &amp; Lighting Trim → Final Optimized Target with Battery
              </p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={waterfallData} margin={{ top: 24, right: 16, left: 8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={ECO_GRID_COLOR} />
                    <XAxis dataKey="stage" stroke={ECO_AXIS_COLOR} tick={{ fontSize: 10 }} />
                    <YAxis stroke={ECO_AXIS_COLOR} tick={{ fontSize: 11 }} />
                    <Tooltip
                      contentStyle={ECO_TOOLTIP_STYLE}
                      formatter={(v) => [`${Number(v).toLocaleString()} kWh`, "Energy"]}
                    />
                    <Bar dataKey="kwh" radius={[8, 8, 0, 0]} maxBarSize={72}>
                      {waterfallData.map((entry, idx) => (
                        <Cell key={`wf-${idx}`} fill={entry.color} />
                      ))}
                      <LabelList
                        dataKey="kwh"
                        position="top"
                        formatter={(v) => `${Number(v).toLocaleString()} kWh`}
                        fill="var(--text-main)"
                        fontSize={11}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </BmsCard>

            <BmsCard>
              <h3 className="panel-title mb-1">Savings Attribution Breakdown</h3>
              <p className="text-xs mb-3" style={{ color: "var(--text-muted)" }}>
                Exact kWh saved by HVAC, Daylight Lighting Trim, and Battery Peak Shaving
              </p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={attributionData} layout="vertical" margin={{ left: 24, right: 56 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={ECO_GRID_COLOR} />
                    <XAxis type="number" stroke={ECO_AXIS_COLOR} tick={{ fontSize: 11 }} />
                    <YAxis
                      type="category"
                      dataKey="lever"
                      width={125}
                      stroke={ECO_AXIS_COLOR}
                      tick={{ fontSize: 11 }}
                    />
                    <Tooltip
                      contentStyle={ECO_TOOLTIP_STYLE}
                      formatter={(v) => [`${Number(v).toFixed(2)} kWh`, "Saved"]}
                    />
                    <Bar dataKey="kwh" name="kWh Saved" fill={ECO_COLORS.lime} radius={[0, 6, 6, 0]}>
                      <LabelList
                        dataKey="kwh"
                        position="right"
                        formatter={(v) => `${Number(v).toFixed(1)} kWh`}
                        fill="var(--text-main)"
                        fontSize={11}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </BmsCard>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {leverCards.map((card) => {
              const beforePct = Math.min(100, Math.max(5, (card.before / card.maxScale) * 100));
              const afterPct = Math.min(100, Math.max(5, (card.after / card.maxScale) * 100));
              const pctChange = card.before
                ? ((card.after - card.before) / Math.abs(card.before)) * 100
                : 0;
              return (
                <KpiTile key={card.key} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold" style={{ color: "var(--text-main)" }}>
                      {card.title}
                    </span>
                    <span className="badge badge-sage font-mono">
                      {card.delta >= 0 ? "+" : ""}
                      {card.delta} {card.unit} ({pctChange >= 0 ? "+" : ""}
                      {pctChange.toFixed(0)}%)
                    </span>
                  </div>

                  <div className="space-y-2 text-[11px]">
                    <div>
                      <div className="flex justify-between mb-1" style={{ color: "var(--text-muted)" }}>
                        <span>Before</span>
                        <span className="font-mono">
                          {card.before} {card.unit}
                        </span>
                      </div>
                      <div
                        className="h-2 rounded-full overflow-hidden"
                        style={{ background: "var(--surface-inset)" }}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${beforePct}%`, background: "var(--text-dim)" }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between mb-1" style={{ color: "var(--secondary-text)" }}>
                        <span>After</span>
                        <span className="font-mono font-semibold">
                          {card.after} {card.unit}
                        </span>
                      </div>
                      <div
                        className="h-2 rounded-full overflow-hidden"
                        style={{ background: "var(--surface-inset)" }}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${afterPct}%`, background: "var(--secondary)" }}
                        />
                      </div>
                    </div>
                  </div>
                </KpiTile>
              );
            })}
          </div>

          <BmsCard className="space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              How to Explain This Chart (Judge Walkthrough)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
              <div
                className="rounded-xl border p-3"
                style={{ background: "var(--coral-soft)", borderColor: "var(--coral-border)" }}
              >
                <div className="font-semibold mb-1" style={{ color: "var(--coral-text)" }}>
                  1. Waste Detected
                </div>
                <p style={{ color: "var(--text-main)" }}>
                  {optResult.building_id} draws{" "}
                  <strong>{Math.round(actualDrawKwh).toLocaleString()} kWh</strong> vs.{" "}
                  <strong>{Math.round(expectedBaselineKwh).toLocaleString()} kWh</strong> model
                  expected baseline ({residualKwh >= 0 ? "+" : ""}
                  {Math.round(residualKwh).toLocaleString()} kWh residual).
                </p>
              </div>
              <div
                className="rounded-xl border p-3"
                style={{ background: "var(--accent-soft)", borderColor: "var(--accent-border)" }}
              >
                <div className="font-semibold mb-1" style={{ color: "var(--accent-text)" }}>
                  2. Smart Adjustments
                </div>
                <p style={{ color: "var(--text-main)" }}>
                  Agent trims HVAC by{" "}
                  <strong>{optResult.action_deltas.HVAC_Load_kW.delta} kW</strong>, dims lighting by{" "}
                  <strong>{optResult.action_deltas.Lighting_Load_kW.delta} kW</strong>, and
                  dispatches battery to cut{" "}
                  <strong>{optResult.savings_summary.kwh_saved.toLocaleString()} kWh</strong>.
                </p>
              </div>
              <div
                className="rounded-xl border p-3"
                style={{ background: "var(--secondary-soft)", borderColor: "var(--secondary-border)" }}
              >
                <div className="font-semibold mb-1" style={{ color: "var(--secondary-text)" }}>
                  3. Comfort Protected
                </div>
                <p style={{ color: "var(--text-main)" }}>
                  Occupant comfort moves from{" "}
                  <strong>{optResult.baseline_metrics.occupant_comfort_score.toFixed(1)}</strong> to{" "}
                  <strong>{optResult.optimized_metrics.occupant_comfort_score.toFixed(1)}</strong>{" "}
                  (staying above the {optResult.guardrails.comfort_floor} guardrail floor).
                </p>
              </div>
            </div>
          </BmsCard>

          <BuildingProfileSummaryCard optResult={optResult} />

          <BmsCard className="space-y-4">
            <div className="flex items-center gap-2">
              <Wrench className="w-4 h-4" style={{ color: "var(--accent-text)" }} />
              <h3 className="panel-title">Prioritized Facility Work Orders</h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(optResult.recommendations || []).map((rec, idx) => (
                <div key={`${rec.category}-${idx}`} className="rec-card !mb-0 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold" style={{ color: "var(--text-main)" }}>
                      {rec.title}
                    </span>
                    <span
                      className={`badge ${
                        rec.priority === "Critical"
                          ? "badge-coral"
                          : rec.priority === "High"
                            ? "badge-amber"
                            : "badge-sage"
                      }`}
                    >
                      {rec.priority}
                    </span>
                  </div>
                  <p style={{ color: "var(--text-main)" }}>{rec.action}</p>
                  <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {rec.rationale}
                  </p>
                </div>
              ))}
            </div>
          </BmsCard>

          <button
            type="button"
            onClick={() => setChatOpen((prev) => !prev)}
            className="chatbot-fab"
            aria-label={chatOpen ? "Close Facility Copilot" : "Open Facility Copilot"}
            title="Interactive Facility Copilot"
          >
            {chatOpen ? <X className="w-6 h-6" /> : <MessageSquare className="w-6 h-6" />}
          </button>

          <div className={`chatbot-drawer ${chatOpen ? "open" : ""}`} aria-hidden={!chatOpen}>
            <div className="chatbot-header">
              <div className="flex items-center gap-2.5">
                <Bot className="w-5 h-5" style={{ color: "var(--accent-text)" }} />
                <div>
                  <div className="panel-title !text-sm">Interactive Facility Copilot</div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {optResult.building_id} · {optResult.building_type}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                className="btn !p-1.5"
                aria-label="Close chat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="chatbot-body">
              <div className="flex flex-wrap gap-1.5">
                {[
                  "Explain the energy savings",
                  "Any sensor warnings?",
                  "How is comfort affected?",
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSendChat(q)}
                    className="btn !py-1 !px-2 !text-[11px]"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div
                className="rounded-xl border p-3.5 space-y-3 h-64 overflow-y-auto"
                style={{ background: "var(--surface-inset)", borderColor: "var(--border)" }}
              >
                {messages.map((m, i) => (
                  <div
                    key={i}
                    className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className="max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs border"
                      style={
                        m.role === "user"
                          ? {
                              background: "var(--accent-soft)",
                              borderColor: "var(--accent-border)",
                              color: "var(--text-main)",
                            }
                          : {
                              background: "var(--surface-solid)",
                              borderColor: "var(--border)",
                              color: "var(--text-main)",
                            }
                      }
                    >
                      <div className="space-y-2 leading-relaxed">
                        <ReactMarkdown
                          components={{
                            p: ({ children }) => <p className="mb-1.5 last:mb-0">{children}</p>,
                            strong: ({ children }) => (
                              <strong className="font-semibold" style={{ color: "var(--accent-text)" }}>
                                {children}
                              </strong>
                            ),
                            ul: ({ children }) => (
                              <ul className="list-disc pl-4 space-y-1 my-1">{children}</ul>
                            ),
                            ol: ({ children }) => (
                              <ol className="list-decimal pl-4 space-y-1 my-1">{children}</ol>
                            ),
                            li: ({ children }) => <li>{children}</li>,
                          }}
                        >
                          {m.text}
                        </ReactMarkdown>
                      </div>
                      {m.source && m.role === "assistant" && (
                        <span className="block text-[10px] mt-1" style={{ color: "var(--text-dim)" }}>
                          Source: {m.source}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
                {chatLoading && (
                  <div className="text-xs flex items-center gap-1.5" style={{ color: "var(--text-muted)" }}>
                    <ShieldAlert className="w-3.5 h-3.5 animate-pulse" />
                    Copilot is analyzing telemetry...
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendChat();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={`Ask the copilot about ${optResult.building_id}...`}
                  className="input flex-1"
                />
                <button
                  type="submit"
                  disabled={chatLoading || !chatInput.trim()}
                  className="btn btn-primary"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </form>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
