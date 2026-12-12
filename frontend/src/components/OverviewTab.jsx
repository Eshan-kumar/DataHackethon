import { Activity, Building2, Gauge, Zap } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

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

  const scatterGroups = Object.keys(TYPE_COLORS).map((bType) => ({
    name: bType,
    color: TYPE_COLORS[bType],
    data: (overview.actual_vs_predicted || []).filter((p) => p.building_type === bType),
  }));

  const kpis = [
    {
      label: "Total Facilities Monitored",
      value: overview.total_buildings.toLocaleString(),
      sub: `${(counts.commercial || 0).toLocaleString()} Commercial · ${(counts.institutional || 0).toLocaleString()} Institutional`,
      icon: Building2,
      accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    },
    {
      label: "Energy Model Accuracy (R²)",
      value: energyMetrics.r2 !== undefined ? energyMetrics.r2.toFixed(4) : "—",
      sub: `MAE: ${energyMetrics.mae !== undefined ? energyMetrics.mae.toFixed(1) : "—"} kWh · Comfort MAE: ${comfortMetrics.mae !== undefined ? comfortMetrics.mae.toFixed(2) : "—"}`,
      icon: Activity,
      accent: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
    },
    {
      label: "Avg Occupant Comfort Score",
      value: `${overview.avg_occupant_comfort_score.toFixed(1)} / 100`,
      sub: `${overview.total_anomalies.toLocaleString()} total flagged anomalies`,
      icon: Gauge,
      accent: "text-amber-400 bg-amber-500/10 border-amber-500/20",
    },
    {
      label: "Total Portfolio Grid Energy",
      value: `${(overview.total_grid_energy_kwh / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} MWh`,
      sub: `${overview.commercial_anomalies} Commercial & ${overview.institutional_anomalies} Institutional alerts`,
      icon: Zap,
      accent: "text-violet-400 bg-violet-500/10 border-violet-500/20",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-lg"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                  {kpi.label}
                </span>
                <div className={`p-2 rounded-xl border ${kpi.accent}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-bold text-slate-100">{kpi.value}</div>
              <p className="text-xs text-slate-400 mt-1.5">{kpi.sub}</p>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-lg">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-100">
              Actual vs. Predicted Grid Energy (kWh)
            </h2>
            <p className="text-xs text-slate-400">
              Stratified sample colored by Building Type (Commercial &amp; Institutional highlighted)
            </p>
          </div>
          <div className="h-80">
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
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-100">
              Average Grid Energy &amp; Comfort by Lifecycle Stage
            </h2>
            <p className="text-xs text-slate-400">
              Portfolio energy intensity across building lifecycle stages
            </p>
          </div>
          <div className="h-80">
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
