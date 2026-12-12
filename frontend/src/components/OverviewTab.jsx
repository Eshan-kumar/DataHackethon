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
import { KpiTile } from "./MotionPrimitives";
import { ECO_AXIS_COLOR, ECO_COLORS, ECO_GRID_COLOR, ECO_TOOLTIP_STYLE } from "../chartTheme";

const TIER_COLORS = [ECO_COLORS.lime, ECO_COLORS.amber, "#e09c1e", ECO_COLORS.coral];

function HvacTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;
  return (
    <div style={ECO_TOOLTIP_STYLE} className="p-3 border">
      <div className="font-semibold mb-1" style={{ color: "var(--text-main)" }}>
        {pt.Building_ID} · {pt.Building_Type}
      </div>
      <div style={{ color: "var(--text-muted)" }} className="font-mono text-[11px]">
        Occupancy: {Number(pt.Occupancy_Rate_Percent).toFixed(1)}%
      </div>
      <div style={{ color: "var(--text-muted)" }} className="font-mono text-[11px]">
        HVAC Load: {Number(pt.HVAC_Load_kW).toLocaleString()} kW
      </div>
      <div style={{ color: "var(--text-muted)" }} className="font-mono text-[11px]">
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
    <div style={ECO_TOOLTIP_STYLE} className="p-3 border">
      <div className="font-semibold mb-1" style={{ color: "var(--text-main)" }}>
        {pt.tier}
      </div>
      <div className="font-mono text-[11px]" style={{ color: "var(--text-main)" }}>
        Total Facilities: {Number(pt.count).toLocaleString()}
      </div>
      <div className="font-mono text-[11px]" style={{ color: "var(--secondary-text)" }}>
        Commercial: {Number(pt.commercial_count || 0).toLocaleString()}
      </div>
      <div className="font-mono text-[11px]" style={{ color: "var(--accent-text)" }}>
        Institutional: {Number(pt.institutional_count || 0).toLocaleString()}
      </div>
    </div>
  );
}

export default function OverviewTab({ overview, health }) {
  if (!overview) {
    return (
      <div className="bms-card p-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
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
      badgeClass: "badge-sky",
    },
    {
      label: "Commercial & Institutional Focus",
      value: commercialInstitutionalTotal.toLocaleString(),
      sub: `${(counts.commercial || 0).toLocaleString()} Commercial · ${(counts.institutional || 0).toLocaleString()} Institutional`,
      icon: Zap,
      badgeClass: "badge-amber",
    },
    {
      label: "Anomaly Detection Rate",
      value: `${anomalyRatePct.toFixed(1)}%`,
      sub: `${overview.total_anomalies.toLocaleString()} flagged (${overview.commercial_anomalies} Commercial, ${overview.institutional_anomalies} Institutional)`,
      icon: AlertTriangle,
      badgeClass: "badge-coral",
    },
    {
      label: "Portfolio Savings Potential",
      value: `${(savingsPot.estimated_mwh_saved || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })} MWh`,
      sub: `${(savingsPot.estimated_co2_tons_saved || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })} tons CO₂ across ${savingsPot.flagged_ci_count || 0} C&I sites`,
      icon: Leaf,
      badgeClass: "badge-sage",
    },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <KpiTile key={kpi.label}>
              <div className="flex items-center justify-between mb-1">
                <span className="kpi-label">{kpi.label}</span>
                <span className={`badge ${kpi.badgeClass}`}>
                  <Icon className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="kpi-val">{kpi.value}</div>
              <div className="kpi-foot">{kpi.sub}</div>
            </KpiTile>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <JudgeChartCard
          title="Where HVAC Power Is Wasted: Occupancy vs. HVAC Load"
          takeaway="Red points in the top-left are running heavy HVAC (>350 kW) while less than 40% occupied—prime targets for automated setback."
          ariaLabel="Scatter chart of Building Occupancy percent versus raw HVAC Load in kW"
        >
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 16, right: 16, bottom: 24, left: 12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={ECO_GRID_COLOR} />
                <XAxis
                  type="number"
                  dataKey="Occupancy_Rate_Percent"
                  name="Building Occupancy (%)"
                  domain={[0, 100]}
                  unit="%"
                  stroke={ECO_AXIS_COLOR}
                  tick={{ fontSize: 11 }}
                >
                  <Label
                    value="Building Occupancy (%)"
                    position="insideBottom"
                    offset={-14}
                    fill={ECO_AXIS_COLOR}
                    fontSize={11}
                  />
                </XAxis>
                <YAxis
                  type="number"
                  dataKey="HVAC_Load_kW"
                  name="HVAC Load (kW)"
                  domain={[0, 650]}
                  allowDataOverflow={true}
                  stroke={ECO_AXIS_COLOR}
                  tick={{ fontSize: 11 }}
                >
                  <Label
                    value="HVAC Load (kW)"
                    angle={-90}
                    position="insideLeft"
                    offset={4}
                    style={{ textAnchor: "middle" }}
                    fill={ECO_AXIS_COLOR}
                    fontSize={11}
                  />
                </YAxis>
                <ReferenceArea
                  x1={0}
                  x2={40}
                  y1={350}
                  y2={650}
                  fill={ECO_COLORS.coral}
                  fillOpacity={0.14}
                  stroke={ECO_COLORS.amber}
                  strokeOpacity={0.4}
                >
                  <Label
                    value="Unoccupied HVAC Waste Zone"
                    position="insideTopLeft"
                    fill="var(--coral-text)"
                    fontSize={10}
                  />
                </ReferenceArea>
                <ReferenceLine x={40} stroke={ECO_COLORS.amber} strokeDasharray="4 4" />
                <ReferenceLine y={350} stroke={ECO_COLORS.amber} strokeDasharray="4 4" />
                <Tooltip cursor={{ strokeDasharray: "3 3" }} content={<HvacTooltip />} />
                <Legend verticalAlign="top" wrapperStyle={{ fontSize: "12px" }} />
                <Scatter
                  name="Normal Operation"
                  data={normalPoints}
                  fill={ECO_COLORS.lime}
                  fillOpacity={0.7}
                />
                <Scatter
                  name="High HVAC Waste / Flagged"
                  data={wastePoints}
                  fill={ECO_COLORS.coral}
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
                <CartesianGrid strokeDasharray="3 3" stroke={ECO_GRID_COLOR} />
                <XAxis
                  dataKey="tier"
                  stroke={ECO_AXIS_COLOR}
                  tick={{ fontSize: 10 }}
                  interval={0}
                />
                <YAxis stroke={ECO_AXIS_COLOR} tick={{ fontSize: 11 }}>
                  <Label
                    value="Number of Facilities"
                    angle={-90}
                    position="insideLeft"
                    offset={0}
                    style={{ textAnchor: "middle" }}
                    fill={ECO_AXIS_COLOR}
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
                    fill="var(--text-main)"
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
