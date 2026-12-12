import { AlertTriangle, Building2, Leaf, Zap } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Label,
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
import JudgeChartCard from "./JudgeChartCard";

const TIER_COLORS = ["#10b981", "#38bdf8", "#f59e0b", "#ef4444"];

function HvacTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs shadow-lg">
      <div className="font-semibold text-slate-100 mb-1">
        {pt.Building_ID} · {pt.Building_Type}
      </div>
      <div className="text-slate-300 tabular-nums">
        Occupancy: {Number(pt.Occupancy_Rate_Percent).toFixed(1)}%
      </div>
      <div className="text-slate-300 tabular-nums">
        HVAC Load: {Number(pt.HVAC_Load_kW).toLocaleString()} kW
      </div>
      <div className="text-slate-300 tabular-nums">
        Grid Energy: {Number(pt.Grid_Energy_Consumption_kWh).toLocaleString()} kWh
      </div>
    </div>
  );
}

function TierTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs shadow-lg">
      <div className="font-semibold text-slate-100 mb-1">{pt.tier}</div>
      <div className="text-slate-200 tabular-nums font-medium">
        Total Facilities: {Number(pt.count).toLocaleString()}
      </div>
      <div className="text-emerald-300 tabular-nums">
        Commercial: {Number(pt.commercial_count || 0).toLocaleString()}
      </div>
      <div className="text-amber-300 tabular-nums">
        Institutional: {Number(pt.institutional_count || 0).toLocaleString()}
      </div>
    </div>
  );
}

export default function OverviewTab({ overview, health }) {
  if (!overview) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-slate-400">
        Loading portfolio telemetry...
      </div>
    );
  }

  const counts = health?.building_counts || {};
  const savingsPot = overview.portfolio_savings_potential || {};
  const commercialInstitutionalTotal =
    (counts.commercial || 0) + (counts.institutional || 0);
  const anomalyRatePct = overview.total_buildings
    ? (overview.total_anomalies / overview.total_buildings) * 100
    : 0;

  const quadPoints = overview.waste_quadrant || [];
  const wastePoints = quadPoints.filter(
    (p) => p.is_anomaly || (p.Occupancy_Rate_Percent < 40 && p.HVAC_Load_kW > 350)
  );
  const normalPoints = quadPoints.filter(
    (p) => !p.is_anomaly && !(p.Occupancy_Rate_Percent < 40 && p.HVAC_Load_kW > 350)
  );

  const kpis = [
    {
      label: "Total Buildings Monitored",
      value: overview.total_buildings.toLocaleString(),
      sub: `Portfolio grid draw: ${(overview.total_grid_energy_kwh / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} MWh`,
      icon: Building2,
      accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    },
    {
      label: "Commercial & Institutional Focus",
      value: commercialInstitutionalTotal.toLocaleString(),
      sub: `${(counts.commercial || 0).toLocaleString()} Commercial · ${(counts.institutional || 0).toLocaleString()} Institutional`,
      icon: Zap,
      accent: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
    },
    {
      label: "Anomaly Detection Rate",
      value: `${anomalyRatePct.toFixed(1)}%`,
      sub: `${overview.total_anomalies.toLocaleString()} flagged (${overview.commercial_anomalies} Commercial, ${overview.institutional_anomalies} Institutional)`,
      icon: AlertTriangle,
      accent: "text-amber-400 bg-amber-500/10 border-amber-500/20",
    },
    {
      label: "Portfolio Savings Potential",
      value: `${(savingsPot.estimated_mwh_saved || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })} MWh`,
      sub: `${(savingsPot.estimated_co2_tons_saved || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })} tons CO₂ across ${savingsPot.flagged_ci_count || 0} C&I sites`,
      icon: Leaf,
      accent: "text-emerald-400 bg-emerald-500/15 border-emerald-500/30",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
        <JudgeChartCard
          title="Where HVAC Power Is Wasted: Occupancy vs. HVAC Load"
          takeaway="Red points in the top-left are running heavy HVAC (>350 kW) while less than 40% occupied—prime targets for automated setback."
          ariaLabel="Scatter chart of Building Occupancy percent versus raw HVAC Load in kW"
        >
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 16, right: 16, bottom: 24, left: 12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  type="number"
                  dataKey="Occupancy_Rate_Percent"
                  name="Building Occupancy (%)"
                  domain={[0, 100]}
                  unit="%"
                  stroke="#94a3b8"
                  tick={{ fontSize: 11 }}
                >
                  <Label
                    value="Building Occupancy (%)"
                    position="insideBottom"
                    offset={-14}
                    fill="#94a3b8"
                    fontSize={11}
                  />
                </XAxis>
                <YAxis
                  type="number"
                  dataKey="HVAC_Load_kW"
                  name="HVAC Load (kW)"
                  domain={[0, 650]}
                  allowDataOverflow={true}
                  stroke="#94a3b8"
                  tick={{ fontSize: 11 }}
                >
                  <Label
                    value="HVAC Load (kW)"
                    angle={-90}
                    position="insideLeft"
                    offset={4}
                    style={{ textAnchor: "middle" }}
                    fill="#94a3b8"
                    fontSize={11}
                  />
                </YAxis>
                <ReferenceArea
                  x1={0}
                  x2={40}
                  y1={350}
                  y2={650}
                  fill="#ef4444"
                  fillOpacity={0.14}
                  stroke="#f59e0b"
                  strokeOpacity={0.4}
                >
                  <Label
                    value="Unoccupied HVAC Waste Zone"
                    position="insideTopLeft"
                    fill="#fca5a5"
                    fontSize={10}
                  />
                </ReferenceArea>
                <ReferenceLine x={40} stroke="#f59e0b" strokeDasharray="4 4" />
                <ReferenceLine y={350} stroke="#f59e0b" strokeDasharray="4 4" />
                <Tooltip cursor={{ strokeDasharray: "3 3" }} content={<HvacTooltip />} />
                <Legend verticalAlign="top" wrapperStyle={{ fontSize: "12px" }} />
                <Scatter
                  name="Normal Operation"
                  data={normalPoints}
                  fill="#10b981"
                  fillOpacity={0.65}
                />
                <Scatter
                  name="High HVAC Waste / Flagged"
                  data={wastePoints}
                  fill="#ef4444"
                  fillOpacity={0.9}
                />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </JudgeChartCard>

        <JudgeChartCard
          title="Portfolio Grid Consumption Tiers (9,400 Facilities)"
          takeaway="Over 2,300 facilities draw >15,000 kWh—isolating the top tail where demand-controlled HVAC and daylight dimming deliver immediate carbon cuts."
          ariaLabel="Bar chart grouping 9,400 facilities into 4 grid energy consumption tiers"
        >
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={overview.consumption_tiers || []}
                margin={{ top: 24, right: 16, bottom: 24, left: 16 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="tier"
                  stroke="#94a3b8"
                  tick={{ fontSize: 10 }}
                  interval={0}
                />
                <YAxis stroke="#94a3b8" tick={{ fontSize: 11 }}>
                  <Label
                    value="Number of Facilities"
                    angle={-90}
                    position="insideLeft"
                    offset={0}
                    style={{ textAnchor: "middle" }}
                    fill="#94a3b8"
                    fontSize={11}
                  />
                </YAxis>
                <Tooltip content={<TierTooltip />} />
                <Bar dataKey="count" name="Facilities" radius={[8, 8, 0, 0]} maxBarSize={72}>
                  {(overview.consumption_tiers || []).map((_, idx) => (
                    <Cell key={`tier-${idx}`} fill={TIER_COLORS[idx % TIER_COLORS.length]} />
                  ))}
                  <LabelList
                    dataKey="count"
                    position="top"
                    formatter={(v) => Number(v).toLocaleString()}
                    fill="#e2e8f0"
                    fontSize={11}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </JudgeChartCard>
      </div>
    </div>
  );
}
