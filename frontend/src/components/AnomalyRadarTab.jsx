import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Search, Sparkles, Upload } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Label,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchBuildings, uploadBuildingsCsv } from "../api";
import JudgeChartCard from "./JudgeChartCard";

const PAGE_SIZE = 20;

const PLAIN_ENGLISH_REASONS = {
  "Excess Grid Energy / Phantom Load": "Excess Grid Draw / Phantom Load",
  "High HVAC at Low Occupancy": "High HVAC in Low-Occupancy Building",
  "Lighting Waste Despite High Daylight": "Lights On Despite High Daylight",
  "Degraded Sensor Health": "Degraded Sensor Health",
  "Elevated Equipment Failure Risk": "High Equipment Failure Risk",
  "Elevated CO2 / Poor Ventilation": "High Indoor CO2 / Poor Ventilation",
  "Multivariate Operational Anomaly": "Unusual Combined Equipment Load",
};

function toPlainReason(tag) {
  return PLAIN_ENGLISH_REASONS[tag] || tag;
}

function CountTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs shadow-lg">
      <div className="font-semibold text-slate-100 mb-1">{label}</div>
      <div className="text-slate-300 tabular-nums">
        Number of Flagged Buildings: {Number(payload[0].value).toLocaleString()}
      </div>
    </div>
  );
}

export default function AnomalyRadarTab({ overview, onSelectBuildingForAgent, onDataUpdated }) {
  const [buildingType, setBuildingType] = useState("");
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState({ total_matching: 0, returned: 0, buildings: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [uploadStatus, setUploadStatus] = useState("");
  const fileInputRef = useRef(null);

  const loadBuildings = async (targetPage = page) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetchBuildings({
        buildingType,
        onlyAnomalies,
        search: search.trim(),
        limit: PAGE_SIZE,
        offset: targetPage * PAGE_SIZE,
      });
      setData(res);
    } catch (err) {
      setError(err.message || "Failed to fetch buildings");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPage(0);
    loadBuildings(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildingType, onlyAnomalies, search]);

  const handlePageChange = (nextPage) => {
    setPage(nextPage);
    loadBuildings(nextPage);
  };

  const handleCsvUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadStatus("Uploading and scoring CSV...");
    setError("");
    try {
      const res = await uploadBuildingsCsv(file);
      setUploadStatus(
        `Loaded ${res.filename}: ${res.dataset_rows.toLocaleString()} rows (${res.total_anomalies.toLocaleString()} anomalies)`
      );
      setPage(0);
      await loadBuildings(0);
      if (onDataUpdated) await onDataUpdated();
    } catch (err) {
      setError(err.message || "CSV upload failed");
      setUploadStatus("");
    } finally {
      event.target.value = "";
    }
  };

  const totalPages = Math.max(1, Math.ceil(data.total_matching / PAGE_SIZE));

  const plainReasonsData = (overview?.anomaly_breakdown || []).map((item) => ({
    label: toPlainReason(item.category),
    count: item.count,
  }));

  const safetyCheckData = overview?.safety_check || [];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <JudgeChartCard
          title="Top Reasons Buildings Are Flagged"
          takeaway="Each bar counts how many buildings exhibit a specific waste pattern or sensor issue, ranked from most common to least."
          ariaLabel="Horizontal bar chart of top plain-English reasons buildings are flagged"
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={plainReasonsData}
                layout="vertical"
                margin={{ top: 8, right: 56, bottom: 20, left: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis type="number" stroke="#94a3b8" tick={{ fontSize: 11 }}>
                  <Label
                    value="Number of Flagged Buildings"
                    position="insideBottom"
                    offset={-12}
                    fill="#94a3b8"
                    fontSize={11}
                  />
                </XAxis>
                <YAxis
                  type="category"
                  dataKey="label"
                  width={220}
                  stroke="#94a3b8"
                  tick={{ fontSize: 10 }}
                />
                <Tooltip content={<CountTooltip />} />
                <Bar
                  dataKey="count"
                  name="Number of Flagged Buildings"
                  fill="#f59e0b"
                  radius={[0, 6, 6, 0]}
                >
                  <LabelList
                    dataKey="count"
                    position="right"
                    formatter={(v) => Number(v).toLocaleString()}
                    fill="#e2e8f0"
                    fontSize={11}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </JudgeChartCard>

        <JudgeChartCard
          title="Automation Readiness Check"
          takeaway="Flagged buildings with healthy sensors are approved for automated optimization; degraded hardware is held for technician inspection."
          ariaLabel="Horizontal bar chart comparing flagged buildings approved for auto-control versus held for technician inspection"
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={safetyCheckData}
                layout="vertical"
                margin={{ top: 16, right: 90, bottom: 20, left: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis type="number" stroke="#94a3b8" tick={{ fontSize: 11 }}>
                  <Label
                    value="Number of Flagged Buildings"
                    position="insideBottom"
                    offset={-12}
                    fill="#94a3b8"
                    fontSize={11}
                  />
                </XAxis>
                <YAxis
                  type="category"
                  dataKey="status"
                  width={185}
                  stroke="#94a3b8"
                  tick={{ fontSize: 11 }}
                />
                <Tooltip content={<CountTooltip />} />
                <Bar
                  dataKey="count"
                  name="Flagged Buildings"
                  radius={[0, 8, 8, 0]}
                  barSize={36}
                >
                  {safetyCheckData.map((entry, idx) => (
                    <Cell
                      key={`safe-${idx}`}
                      fill={entry.status.includes("Inspection") || entry.status.includes("Held") ? "#ef4444" : "#10b981"}
                    />
                  ))}
                  <LabelList
                    dataKey="count"
                    position="right"
                    formatter={(v) => `${Number(v).toLocaleString()} buildings`}
                    fill="#e2e8f0"
                    fontSize={11}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </JudgeChartCard>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { label: "All Buildings", value: "" },
            { label: "Commercial Only", value: "Commercial" },
            { label: "Institutional Only", value: "Institutional" },
          ].map((pill) => {
            const active = buildingType === pill.value;
            return (
              <button
                key={pill.label}
                type="button"
                onClick={() => setBuildingType(pill.value)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer ${
                  active
                    ? "bg-emerald-500 text-slate-950 shadow-sm"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {pill.label}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setOnlyAnomalies((prev) => !prev)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 border transition cursor-pointer ${
              onlyAnomalies
                ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                : "bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-700"
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Anomalies Only
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Building_ID..."
              className="pl-9 pr-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv"
            onChange={handleCsvUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-400" />
            Upload CSV
          </button>
        </div>
      </div>

      {uploadStatus && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {uploadStatus}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 overflow-hidden shadow-lg">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400 uppercase tracking-wider">
                <th className="py-3 px-4">Building ID &amp; Type</th>
                <th className="py-3 px-4">Occupancy %</th>
                <th className="py-3 px-4">Actual vs. Expected Energy</th>
                <th className="py-3 px-4">Estimated Waste (+kWh)</th>
                <th className="py-3 px-4">Plain-English Issue</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Loading buildings...
                  </td>
                </tr>
              ) : data.buildings.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    No matching buildings found.
                  </td>
                </tr>
              ) : (
                data.buildings.map((row) => {
                  const wasteKwh = Number(row.Energy_Residual_kWh || 0);
                  return (
                    <tr key={row.Building_ID} className="hover:bg-slate-800/40 transition">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-100">{row.Building_ID}</div>
                        <div className="text-[11px] text-slate-400">
                          {row.Building_Type} · {row.Lifecycle_Stage}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-300 tabular-nums">
                        {Number(row.Occupancy_Rate_Percent).toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 tabular-nums">
                        <span className="text-slate-100 font-medium">
                          {Number(row.Grid_Energy_Consumption_kWh).toLocaleString()} kWh
                        </span>
                        <span className="text-slate-400">
                          {" "}
                          vs. {Number(row.Predicted_Grid_kWh).toLocaleString()} kWh
                        </span>
                      </td>
                      <td className="py-3 px-4 tabular-nums">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            wasteKwh > 1000
                              ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                              : wasteKwh > 0
                                ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                                : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          }`}
                        >
                          {wasteKwh >= 0 ? "+" : ""}
                          {wasteKwh.toLocaleString()} kWh
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1 max-w-md">
                          {row.is_anomaly && row.anomaly_tags?.length > 0 ? (
                            row.anomaly_tags.map((tag) => (
                              <span
                                key={tag}
                                className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30"
                              >
                                {toPlainReason(tag)}
                              </span>
                            ))
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                              Operating Normally
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectBuildingForAgent(row.Building_ID)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 font-medium transition cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Optimize with Agent
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <span>
            Showing {data.buildings.length} of {data.total_matching.toLocaleString()} matching buildings
            (Page {page + 1} of {totalPages})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => handlePageChange(page - 1)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() => handlePageChange(page + 1)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
