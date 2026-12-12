import { Activity, Building2, Gauge, Leaf, Zap } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const DRIVER_COLORS = [
  "#10b981",
  "#14b8a6",
  "#06b6d4",
  "#0ea5e9",
  "#38bdf8",
  "#22d3ee",
  "#34d399",
  "#6ee7b7",
];

const TYPE_COLORS = {
  Commercial: "#10b981",
  Institutional: "#f59e0b",
  Residential: "#38bdf8",
  Industrial: "#a855f7",
  "Mixed-Use": "#ec4899",
};

export default function OverviewTab({ overview, health }) {
  if (!overview) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-slate-400">
        Loading portfolio telemetry...
      </div>
    );
  }

  const energyMetrics = overview.model_metrics?.Grid_Energy_Consumption_kWh || {};
  const comfortMetrics = overview.model_metrics?.Occupant_Comfort_Score || {};
  const counts = health?.building_counts || {};
  const savingsPot = overview.portfolio_savings_potential || {};

  const scatterGroups = Object.keys(TYPE_COLORS).map((bType) => ({
    name: bType,
    color: TYPE_COLORS[bType],
    data: (overview.actual_vs_predicted || []).filter((p) => p.building_type === bType),
  }));

  const normalQuad = (overview.waste_quadrant || []).filter((p) => !p.is_anomaly);
  const anomQuad = (overview.waste_quadrant || []).filter((p) => p.is_anomaly);
  const medianIntensity = overview.median_hvac_intensity || 0.012;
  const p96Intensity = overview.p96_hvac_intensity || 0.13;
  const anomalyCoveragePct = overview.total_buildings
    ? (overview.total_anomalies / overview.total_buildings) * 100
    : 0;

  const kpis = [
    {
      label: "Total Facilities Monitored",
      value: overview.total_buildings.toLocaleString(),
      sub: `${(counts.commercial || 0).toLocaleString()} Commercial · ${(counts.institutional || 0).toLocaleString()} Institutional`,
      icon: Building2,
      accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    },
    {
      label: "Forecasting Precision (100 - wMAPE)",
      value: energyMetrics.precision_pct !== undefined ? `${energyMetrics.precision_pct.toFixed(1)}%` : "—",
      sub: `Model: ${energyMetrics.best_model || "Surrogate"} · MAE: ${energyMetrics.mae !== undefined ? energyMetrics.mae.toFixed(0) : "—"} kWh`,
      icon: Activity,
      accent: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
    },
    {
      label: "Anomaly Detection Coverage",
      value: `${anomalyCoveragePct.toFixed(1)}%`,
      sub: `${overview.total_anomalies.toLocaleString()} flagged (${overview.commercial_anomalies} Commercial, ${overview.institutional_anomalies} Institutional)`,
      icon: Gauge,
      accent: "text-amber-400 bg-amber-500/10 border-amber-500/20",
    },
    {
      label: "Avg Comfort & Grid Energy",
      value: `${overview.avg_occupant_comfort_score.toFixed(1)} / 100`,
      sub: `Total Grid: ${(overview.total_grid_energy_kwh / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} MWh`,
      icon: Zap,
      accent: "text-violet-400 bg-violet-500/10 border-violet-500/20",
    },
    {
      label: "Portfolio Savings Potential",
      value: `${(savingsPot.estimated_mwh_saved || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })} MWh`,
      sub: `${(savingsPot.estimated_co2_tons_saved || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })} tons CO₂ across ${savingsPot.flagged_ci_count || 0} flagged C&I sites`,
      icon: Leaf,
      accent: "text-emerald-400 bg-emerald-500/15 border-emerald-500/30",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 shadow-lg"
            >
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  {kpi.label}
                </span>
                <div className={`p-1.5 rounded-xl border ${kpi.accent}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="text-xl font-bold text-slate-100">{kpi.value}</div>
              <p className="text-[11px] text-slate-400 mt-1">{kpi.sub}</p>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-lg">
          <div className="mb-3">
            <h2 className="text-base font-semibold text-slate-100">
              Occupancy vs. HVAC Intensity Quadrant
            </h2>
            <p className="text-xs text-amber-300/90 mt-0.5">
              Key Takeaway: Top-left quadrant (&lt;40% occupancy, above-median HVAC intensity) isolates prime Phantom Load waste targets.
            </p>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 16, bottom: 10, left: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  type="number"
                  dataKey="Occupancy_Rate_Percent"
                  name="Occupancy (%)"
                  domain={[0, 100]}
                  stroke="#94a3b8"
                  tick={{ fontSize: 11 }}
                />
                <YAxis
                  type="number"
                  dataKey="HVAC_Intensity_kW_m2"
                  name="HVAC Intensity (kW/m²)"
                  domain={[0, p96Intensity]}
                  allowDataOverflow={true}
                  stroke="#94a3b8"
                  tick={{ fontSize: 11 }}
                />
                <ReferenceArea
                  x1={0}
                  x2={40}
                  y1={medianIntensity}
                  y2={p96Intensity}
                  fill="#ef4444"
                  fillOpacity={0.12}
                  stroke="#f59e0b"
                  strokeOpacity={0.3}
                />
                <ReferenceLine x={40} stroke="#f59e0b" strokeDasharray="4 4" />
                <ReferenceLine y={medianIntensity} stroke="#f59e0b" strokeDasharray="4 4" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "0.75rem",
                    fontSize: "12px",
                    color: "#f1f5f9",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Scatter name="Normal Operation" data={normalQuad} fill="#10b981" fillOpacity={0.55} />
                <Scatter name="Flagged Anomaly" data={anomQuad} fill="#ef4444" fillOpacity={0.9} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-lg">
          <div className="mb-3">
            <h2 className="text-base font-semibold text-slate-100">
              Top Drivers of Grid Energy Consumption (LightGBM)
            </h2>
            <p className="text-xs text-cyan-300/90 mt-0.5">
              Key Takeaway: Controllable HVAC, lighting, and occupancy-normalized loads dominate energy variance without target leakage.
            </p>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={overview.feature_importance || []}
                layout="vertical"
                margin={{ top: 8, right: 44, bottom: 8, left: 24 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis type="number" stroke="#94a3b8" tick={{ fontSize: 11 }} unit="%" />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={135}
                  stroke="#94a3b8"
                  tick={{ fontSize: 11 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "0.75rem",
                    fontSize: "12px",
                    color: "#f1f5f9",
                  }}
                  formatter={(v) => [`${Number(v).toFixed(2)}%`, "Importance Share"]}
                />
                <Bar dataKey="importance" name="Importance (%)" radius={[0, 6, 6, 0]}>
                  {(overview.feature_importance || []).map((_, idx) => (
                    <Cell key={`driver-${idx}`} fill={DRIVER_COLORS[idx % DRIVER_COLORS.length]} />
                  ))}
                  <LabelList
                    dataKey="importance"
                    position="right"
                    formatter={(v) => `${Number(v).toFixed(1)}%`}
                    fill="#cbd5e1"
                    fontSize={11}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-lg">
          <div className="mb-3">
            <h2 className="text-base font-semibold text-slate-100">
              Actual vs. Predicted Grid Energy (kWh) Parity Plot
            </h2>
            <p className="text-xs text-emerald-300/90 mt-0.5">
              Key Takeaway: Surrogate predictions track actual facility load across Commercial &amp; Institutional buildings to isolate residuals.
            </p>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 16, bottom: 10, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  type="number"
                  dataKey="predicted_kwh"
                  name="Predicted kWh"
                  stroke="#94a3b8"
                  tick={{ fontSize: 11 }}
                />
                <YAxis
                  type="number"
                  dataKey="actual_kwh"
                  name="Actual kWh"
                  stroke="#94a3b8"
                  tick={{ fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ strokeDasharray: "3 3" }}
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "0.75rem",
                    fontSize: "12px",
                    color: "#f1f5f9",
                  }}
                  formatter={(value, name) => [`${Number(value).toLocaleString()} kWh`, name]}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                {scatterGroups.map(
                  (grp) =>
                    grp.data.length > 0 && (
                      <Scatter
                        key={grp.name}
                        name={grp.name}
                        data={grp.data}
                        fill={grp.color}
                        fillOpacity={grp.name === "Commercial" || grp.name === "Institutional" ? 0.9 : 0.45}
                      />
                    )
                )}
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-lg">
          <div className="mb-3">
            <h2 className="text-base font-semibold text-slate-100">
              Grid Energy &amp; Comfort by Lifecycle Stage
            </h2>
            <p className="text-xs text-violet-300/90 mt-0.5">
              Key Takeaway: Older and retrofit-stage facilities exhibit elevated baseloads, making them high-ROI optimization candidates.
            </p>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={overview.lifecycle_breakdown || []}
                margin={{ top: 10, right: 16, bottom: 10, left: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="lifecycle_stage" stroke="#94a3b8" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="left" stroke="#94a3b8" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="right" orientation="right" stroke="#f59e0b" tick={{ fontSize: 11 }} domain={[0, 100]} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "0.75rem",
                    fontSize: "12px",
                    color: "#f1f5f9",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar
                  yAxisId="left"
                  dataKey="avg_grid_energy_kwh"
                  name="Avg Grid Energy (kWh)"
                  fill="#10b981"
                  radius={[6, 6, 0, 0]}
                />
                <Bar
                  yAxisId="right"
                  dataKey="avg_comfort_score"
                  name="Avg Comfort Score"
                  fill="#f59e0b"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
