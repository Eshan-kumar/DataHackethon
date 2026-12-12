import { useState } from "react";
import { Building2, Gauge, ShieldCheck, Zap } from "lucide-react";

export default function BuildingProfileSummaryCard({ optResult }) {
  const [viewMode, setViewMode] = useState("after");

  if (!optResult || !optResult.building_features) return null;

  const f = optResult.building_features;
  const deltas = optResult.action_deltas || {};
  const base = optResult.baseline_metrics || {};
  const opt = optResult.optimized_metrics || {};
  const savings = optResult.savings_summary || {};
  const isAfter = viewMode === "after";

  const valOrOpt = (key, afterVal) => (isAfter && afterVal !== undefined ? afterVal : f[key]);

  const gridPct = base.grid_energy_kwh
    ? ((opt.grid_energy_kwh - base.grid_energy_kwh) / base.grid_energy_kwh) * 100
    : 0;
  const co2Pct = base.carbon_emission_kgco2
    ? ((opt.carbon_emission_kgco2 - base.carbon_emission_kgco2) / base.carbon_emission_kgco2) * 100
    : 0;

  const groups = [
    {
      title: "1. Facility Context",
      icon: Building2,
      rows: [
        { label: "Building Type", value: f.Building_Type },
        { label: "Lifecycle Stage", value: f.Lifecycle_Stage },
        { label: "Floor Area", value: `${Number(f.Floor_Area_m2 || 0).toLocaleString()} m²` },
        { label: "Floors", value: `${Number(f.Number_of_Floors || 0)}` },
        { label: "Age", value: `${Number(f.Construction_Age_Years || 0)} yrs` },
        {
          label: "Occupancy",
          value: `${Number(f.Occupancy_Count || 0).toLocaleString()} (${Number(f.Occupancy_Rate_Percent || 0).toFixed(1)}%)`,
        },
      ],
    },
    {
      title: "2. Energy & Control Levers",
      icon: Zap,
      rows: [
        {
          label: "HVAC Load",
          value: `${Number(valOrOpt("HVAC_Load_kW", deltas.HVAC_Load_kW?.after)).toFixed(2)} kW`,
          changed: isAfter && Math.abs(deltas.HVAC_Load_kW?.delta || 0) > 0,
          badge: `${deltas.HVAC_Load_kW?.delta >= 0 ? "+" : ""}${deltas.HVAC_Load_kW?.delta} kW`,
        },
        {
          label: "Lighting Load",
          value: `${Number(valOrOpt("Lighting_Load_kW", deltas.Lighting_Load_kW?.after)).toFixed(2)} kW`,
          changed: isAfter && Math.abs(deltas.Lighting_Load_kW?.delta || 0) > 0,
          badge: `${deltas.Lighting_Load_kW?.delta >= 0 ? "+" : ""}${deltas.Lighting_Load_kW?.delta} kW`,
        },
        {
          label: "Battery Storage",
          value: `${Number(valOrOpt("Battery_Storage_Level_Percent", deltas.Battery_Storage_Level_Percent?.after)).toFixed(1)}%`,
          changed: isAfter && Math.abs(deltas.Battery_Storage_Level_Percent?.delta || 0) > 0,
          badge: `${deltas.Battery_Storage_Level_Percent?.delta >= 0 ? "+" : ""}${deltas.Battery_Storage_Level_Percent?.delta}%`,
        },
        {
          label: "Renewable Output",
          value: `${Number(f.Renewable_Energy_Output_kW || 0).toFixed(1)} kW`,
        },
        {
          label: "Grid Energy",
          value: `${Number(valOrOpt("Grid_Energy_Consumption_kWh", opt.grid_energy_kwh)).toLocaleString()} kWh`,
          changed: isAfter && Math.abs(savings.kwh_saved || 0) > 0,
          badge: `${gridPct.toFixed(1)}%`,
        },
      ],
    },
    {
      title: "3. Indoor Environment & Comfort",
      icon: Gauge,
      rows: [
        {
          label: "Indoor Temp",
          value: `${Number(valOrOpt("Indoor_Temperature_C", deltas.Indoor_Temperature_C?.after)).toFixed(2)} °C`,
          changed: isAfter && Math.abs(deltas.Indoor_Temperature_C?.delta || 0) > 0,
          badge: `${deltas.Indoor_Temperature_C?.delta >= 0 ? "+" : ""}${deltas.Indoor_Temperature_C?.delta} °C`,
        },
        {
          label: "Humidity",
          value: `${Number(f.Indoor_Humidity_Percent || 0).toFixed(1)}%`,
        },
        {
          label: "CO₂ Level",
          value: `${Number(valOrOpt("CO2_Concentration_ppm", deltas.CO2_Concentration_ppm?.after)).toFixed(0)} ppm`,
          changed: isAfter && Math.abs(deltas.CO2_Concentration_ppm?.delta || 0) > 0,
          badge: `${deltas.CO2_Concentration_ppm?.delta >= 0 ? "+" : ""}${deltas.CO2_Concentration_ppm?.delta} ppm`,
        },
        {
          label: "Daylight Use",
          value: `${Number(f.Daylight_Utilization_Percent || 0).toFixed(1)}%`,
        },
        {
          label: "Comfort Score",
          value: `${Number(valOrOpt("Occupant_Comfort_Score", opt.occupant_comfort_score)).toFixed(1)} / 100`,
          changed: isAfter && Math.abs(savings.comfort_delta || 0) > 0,
          badge: `${savings.comfort_delta >= 0 ? "+" : ""}${Number(savings.comfort_delta || 0).toFixed(1)} pts`,
        },
      ],
    },
    {
      title: "4. System Health & Emissions",
      icon: ShieldCheck,
      rows: [
        {
          label: "Carbon Emissions",
          value: `${Number(valOrOpt("Carbon_Emission_kgCO2", opt.carbon_emission_kgco2)).toLocaleString()} kgCO₂`,
          changed: isAfter && Math.abs(savings.co2_saved_kg || 0) > 0,
          badge: `${co2Pct.toFixed(1)}%`,
        },
        {
          label: "Sensor Health",
          value: `${Number(f.Sensor_Health_Index || 0).toFixed(1)} / 100`,
        },
        {
          label: "Failure Risk",
          value: `${Number(f.Equipment_Failure_Risk || 0).toFixed(2)}`,
        },
        {
          label: "Efficiency Rating",
          value: f.Energy_Efficiency_Rating || "—",
        },
      ],
    },
  ];

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 space-y-5 shadow-lg">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            Building Profile &amp; Operational State Summary ({f.Building_ID})
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Inspect locked facility attributes vs. agent-optimized operational telemetry
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-950 p-1 border border-slate-800 self-start">
          <button
            type="button"
            onClick={() => setViewMode("before")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
              !isAfter
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Before Optimization (Baseline Telemetry)
          </button>
          <button
            type="button"
            onClick={() => setViewMode("after")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
              isAfter
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            After Agent Optimization (Recommended State)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {groups.map((grp) => {
          const Icon = grp.icon;
          return (
            <div
              key={grp.title}
              className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2.5"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200 border-b border-slate-800/80 pb-2">
                <Icon className="w-3.5 h-3.5 text-emerald-400" />
                <span>{grp.title}</span>
              </div>
              <div className="space-y-1.5">
                {grp.rows.map((row) => (
                  <div
                    key={row.label}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs ${
                      row.changed
                        ? "border border-emerald-500/45 bg-emerald-500/10"
                        : "border border-transparent"
                    }`}
                  >
                    <span className="text-slate-400">{row.label}</span>
                    <div className="flex items-center gap-1.5 tabular-nums">
                      <span
                        className={`font-medium ${
                          row.changed ? "text-emerald-200" : "text-slate-100"
                        }`}
                      >
                        {row.value}
                      </span>
                      {row.changed && row.badge && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          {row.badge}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
