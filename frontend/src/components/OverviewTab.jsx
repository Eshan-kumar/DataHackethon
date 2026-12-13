import { AlertTriangle, Building2, CheckCircle2, Leaf, Zap } from "lucide-react";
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
import { BmsCard, KpiTile } from "./MotionPrimitives";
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

function BuildingTypeTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;
  const gap = (pt.actual_kwh || 0) - (pt.expected_kwh || 0);
  const gapPct = pt.expected_kwh ? (gap / pt.expected_kwh) * 100 : 0;
  return (
    <div style={ECO_TOOLTIP_STYLE} className="p-3 border">
      <div className="font-semibold mb-1" style={{ color: "var(--text-main)" }}>
        {pt.building_type} ({Number(pt.count || 0).toLocaleString()} facilities)
      </div>
      <div className="font-mono text-[11px]" style={{ color: "var(--secondary-text)" }}>
        Expected Baseline: {Number(pt.expected_kwh || 0).toLocaleString()} kWh
      </div>
      <div className="font-mono text-[11px]" style={{ color: "var(--accent-text)" }}>
        Actual Mean Draw: {Number(pt.actual_kwh || 0).toLocaleString()} kWh
      </div>
      <div
        className="font-mono text-[11px] mt-1 pt-1 border-t"
        style={{
          color: gap > 0 ? "var(--coral-text)" : "var(--secondary-text)",
          borderColor: "var(--border)",
        }}
      >
        Variance: {gap >= 0 ? "+" : ""}
        {Math.round(gap).toLocaleString()} kWh ({gapPct >= 0 ? "+" : ""}
        {gapPct.toFixed(1)}%)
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

  const buildingTypeData = (overview.building_type_breakdown || []).map((row) => ({
    ...row,
    expected_label: `${(Number(row.expected_kwh || 0) / 1000).toFixed(1)}k`,
    actual_label: `${(Number(row.actual_kwh || 0) / 1000).toFixed(1)}k`,
  }));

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
          title={`Grid Energy Consumption by Building Type (${overview.total_buildings.toLocaleString()} Facilities)`}
          takeaway="Compares mean actual grid draw against the ML-predicted baseline across building types—highlighting where Commercial and Institutional sites exceed expected load."
          ariaLabel="Grouped bar chart comparing expected versus actual mean grid energy consumption by building type"
        >
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={buildingTypeData}
                margin={{ top: 28, right: 16, bottom: 20, left: 16 }}
                barGap={8}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={ECO_GRID_COLOR} />
                <XAxis
                  dataKey="building_type"
                  stroke={ECO_AXIS_COLOR}
                  tick={{ fontSize: 12, fontWeight: 600 }}
                  tickLine={false}
                  interval={0}
                />
                <YAxis
                  stroke={ECO_AXIS_COLOR}
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => `${(Number(v) / 1000).toFixed(0)}k`}
                  domain={[0, (dataMax) => Math.ceil((dataMax || 1000) * 1.18)]}
                >
                  <Label
                    value="Mean Grid Energy (kWh)"
                    angle={-90}
                    position="insideLeft"
                    offset={0}
                    style={{ textAnchor: "middle" }}
                    fill={ECO_AXIS_COLOR}
                    fontSize={11}
                  />
                </YAxis>
                <Tooltip content={<BuildingTypeTooltip />} />
                <Legend verticalAlign="top" height={32} />
                <Bar
                  dataKey="expected_kwh"
                  name="Expected Baseline (kWh)"
                  fill={ECO_COLORS.lime}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={44}
                >
                  <LabelList
                    dataKey="expected_label"
                    position="top"
                    fill="var(--text-main)"
                    fontSize={10}
                    fontWeight={600}
                  />
                </Bar>
                <Bar
                  dataKey="actual_kwh"
                  name="Actual Mean Draw (kWh)"
                  fill={ECO_COLORS.amber}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={44}
                >
                  <LabelList
                    dataKey="actual_label"
                    position="top"
                    fill="var(--text-main)"
                    fontSize={10}
                    fontWeight={600}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </JudgeChartCard>
      </div>

      {overview.model_metrics && Object.keys(overview.model_metrics).length > 0 && (
        <BmsCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="panel-title flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" style={{ color: "var(--secondary-text)" }} />
                Model Evaluation &amp; Leakage Guardrail Summary
              </h2>
              <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
                3-fold cross-validation across Ridge, RandomForest, HistGradientBoosting, and LightGBM on an 80/20 stratified split (downstream targets excluded to prevent leakage).
              </p>
            </div>
            <span className="badge badge-sage">Zero-Leakage Verified</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {Object.entries(overview.model_metrics).map(([target, m]) => (
              <div
                key={target}
                className="rounded-xl p-3.5 border space-y-2"
                style={{ background: "var(--surface-inset)", borderColor: "var(--border)" }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate" style={{ color: "var(--text-main)" }}>
                    {target.replace(/_/g, " ")}
                  </span>
                  <span className="badge badge-amber !text-[10px] shrink-0">
                    {m.best_model}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[11px] font-mono">
                  <div>
                    <div style={{ color: "var(--text-muted)" }}>CV R²</div>
                    <div style={{ color: "var(--text-main)" }}>{Number(m.cv_r2).toFixed(4)}</div>
                  </div>
                  <div>
                    <div style={{ color: "var(--text-muted)" }}>Test R²</div>
                    <div style={{ color: "var(--text-main)" }}>{Number(m.r2).toFixed(4)}</div>
                  </div>
                  <div>
                    <div style={{ color: "var(--text-muted)" }}>MAE</div>
                    <div style={{ color: "var(--text-main)" }}>{Number(m.mae).toLocaleString()}</div>
                  </div>
                </div>

                {m.candidate_cv_r2 && (
                  <div className="pt-2 border-t flex flex-wrap gap-1.5" style={{ borderColor: "var(--border)" }}>
                    {Object.entries(m.candidate_cv_r2).map(([cand, score]) => (
                      <span
                        key={cand}
                        className="text-[10px] font-mono px-1.5 py-0.5 rounded border"
                        style={{
                          borderColor: cand === m.best_model ? "var(--accent-border)" : "var(--border)",
                          color: cand === m.best_model ? "var(--accent-text)" : "var(--text-muted)",
                        }}
                      >
                        {cand}: {Number(score).toFixed(4)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </BmsCard>
      )}
    </div>
  );
}
