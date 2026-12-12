import { useEffect, useState } from "react";
import {
  AlertOctagon,
  Bot,
  CheckCircle2,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchBuildings, optimizeBuilding, sendAgentChat } from "../api";

export default function AgentOptimizerTab({ selectedBuildingId, onSelectBuildingId }) {
  const [quickPicks, setQuickPicks] = useState(["GB_100005", "GB_100007"]);
  const [manualId, setManualId] = useState(selectedBuildingId || "GB_100005");
  const [comfortPriority, setComfortPriority] = useState(0.5);
  const [optResult, setOptResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [messages, setMessages] = useState([]);

  useEffect(() => {
    fetchBuildings({ onlyAnomalies: true, limit: 6 })
      .then((res) => {
        const ids = (res.buildings || []).map((b) => b.Building_ID);
        if (ids.length > 0) setQuickPicks(ids);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (selectedBuildingId) {
      setManualId(selectedBuildingId);
    }
  }, [selectedBuildingId]);

  useEffect(() => {
    const targetId = selectedBuildingId || "GB_100005";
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
              text: `Loaded ${res.building_id} (${res.building_type}). Grid energy: ${res.baseline_metrics.grid_energy_kwh} -> ${res.optimized_metrics.grid_energy_kwh} kWh (${res.savings_summary.kwh_saved} kWh saved). Ask me anything about these setpoints or guardrails.`,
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

  const comparisonChartData = optResult
    ? [
        {
          metric: "HVAC (kW)",
          Before: optResult.action_deltas.HVAC_Load_kW.before,
          After: optResult.action_deltas.HVAC_Load_kW.after,
        },
        {
          metric: "Lighting (kW)",
          Before: optResult.action_deltas.Lighting_Load_kW.before,
          After: optResult.action_deltas.Lighting_Load_kW.after,
        },
        {
          metric: "Comfort",
          Before: optResult.baseline_metrics.occupant_comfort_score,
          After: optResult.optimized_metrics.occupant_comfort_score,
        },
      ]
    : [];

  const warnings = optResult?.guardrails?.sensor_trust_warnings || [];
  const bmsApproved = optResult?.guardrails?.bms_writeback_approved;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-400 mr-1">Demo Quick-Picks:</span>
            {quickPicks.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onSelectBuildingId(id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                  selectedBuildingId === id
                    ? "bg-emerald-500 text-slate-950"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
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
              placeholder="Enter Building_ID (e.g. GB_100005)"
              className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              Load Facility
            </button>
          </form>
        </div>

        <div className="min-w-[280px] max-w-md w-full space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-medium text-slate-200">
              <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
              Comfort vs. Carbon Priority
            </span>
            <span className="font-mono text-emerald-400">{comfortPriority.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={comfortPriority}
            onChange={(e) => setComfortPriority(parseFloat(e.target.value))}
            className="w-full accent-emerald-500 cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>0.0 Max Carbon Savings</span>
            <span>1.0 Max Comfort</span>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {loading && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-slate-400 text-sm">
          Running constrained Powell optimization for {selectedBuildingId}...
        </div>
      )}

      {!loading && optResult && (
        <>
          {warnings.length > 0 ? (
            <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 flex items-start gap-3">
              <AlertOctagon className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-rose-300">
                    Sensor Trust &amp; Hardware Guardrail Triggered
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-500/20 text-rose-300 border border-rose-500/30">
                    BMS Write-Back: {bmsApproved ? "Approved" : "Held for Inspection"}
                  </span>
                </div>
                {warnings.map((w) => (
                  <p key={w.code} className="text-xs text-rose-200/90">
                    {w.message}
                  </p>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 flex items-center gap-2.5 text-xs text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Sensor health &amp; equipment failure guardrails passed — automated BMS write-back approved.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
              <div className="text-xs text-slate-400 mb-1">Grid Energy Consumption</div>
              <div className="text-lg font-bold text-slate-100">
                {optResult.baseline_metrics.grid_energy_kwh.toLocaleString()} →{" "}
                <span className="text-emerald-400">
                  {optResult.optimized_metrics.grid_energy_kwh.toLocaleString()} kWh
                </span>
              </div>
              <div className="text-xs text-emerald-400 mt-1">
                Saved {optResult.savings_summary.kwh_saved.toLocaleString()} kWh (
                {optResult.savings_summary.energy_reduction_pct.toFixed(1)}%)
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
              <div className="text-xs text-slate-400 mb-1">Carbon Emissions</div>
              <div className="text-lg font-bold text-slate-100">
                {optResult.baseline_metrics.carbon_emission_kgco2.toLocaleString()} →{" "}
                <span className="text-cyan-400">
                  {optResult.optimized_metrics.carbon_emission_kgco2.toLocaleString()} kgCO₂
                </span>
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Delta: {-optResult.savings_summary.co2_saved_kg >= 0 ? "+" : ""}
                {(-optResult.savings_summary.co2_saved_kg).toFixed(2)} kgCO₂
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
              <div className="text-xs text-slate-400 mb-1">Occupant Comfort Score</div>
              <div className="text-lg font-bold text-slate-100">
                {optResult.baseline_metrics.occupant_comfort_score.toFixed(1)} →{" "}
                <span className="text-amber-400">
                  {optResult.optimized_metrics.occupant_comfort_score.toFixed(1)}
                </span>
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Delta: {optResult.savings_summary.comfort_delta >= 0 ? "+" : ""}
                {optResult.savings_summary.comfort_delta.toFixed(2)} pts (Floor:{" "}
                {optResult.guardrails.comfort_floor})
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-4">
              <h3 className="text-sm font-semibold text-slate-100">
                Before vs. After Operational Levers
              </h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparisonChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="metric" stroke="#94a3b8" tick={{ fontSize: 11 }} />
                    <YAxis stroke="#94a3b8" tick={{ fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0f172a",
                        borderColor: "#334155",
                        borderRadius: "0.75rem",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar dataKey="Before" fill="#64748b" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="After" fill="#10b981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                {Object.entries(optResult.action_deltas).map(([lever, info]) => (
                  <div
                    key={lever}
                    className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5"
                  >
                    <div className="text-[11px] text-slate-400 truncate">{lever}</div>
                    <div className="font-semibold text-slate-100 mt-0.5">
                      {info.before} → {info.after} {info.unit}
                    </div>
                    <div
                      className={`text-[11px] font-mono ${
                        info.delta < 0 ? "text-emerald-400" : "text-amber-400"
                      }`}
                    >
                      {info.delta >= 0 ? "+" : ""}
                      {info.delta} {info.unit}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <Wrench className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    Prioritized Facility Work Orders
                  </h3>
                </div>
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {(optResult.recommendations || []).map((rec, idx) => (
                    <div
                      key={`${rec.category}-${idx}`}
                      className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100">{rec.title}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                            rec.priority === "Critical"
                              ? "bg-rose-500/20 text-rose-300"
                              : rec.priority === "High"
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-emerald-500/15 text-emerald-300"
                          }`}
                        >
                          {rec.priority}
                        </span>
                      </div>
                      <p className="text-slate-300">{rec.action}</p>
                      <p className="text-slate-400 text-[11px]">{rec.rationale}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Interactive Facility Copilot Chat
                </h3>
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  "Explain the energy savings",
                  "Any sensor or hardware warnings?",
                  "How is occupant comfort affected?",
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSendChat(q)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3 max-h-60 overflow-y-auto">
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-2xl rounded-xl px-3.5 py-2.5 text-xs ${
                      m.role === "user"
                        ? "bg-emerald-500/20 text-emerald-100 border border-emerald-500/30"
                        : "bg-slate-800/90 text-slate-200 border border-slate-700"
                    }`}
                  >
                    <p>{m.text}</p>
                    {m.source && m.role === "assistant" && (
                      <span className="block text-[10px] text-slate-400 mt-1">
                        Source: {m.source}
                      </span>
                    )}
                  </div>
                </div>
              ))}
              {chatLoading && (
                <div className="text-xs text-slate-400 flex items-center gap-1.5">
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
                className="flex-1 px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={chatLoading || !chatInput.trim()}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}
