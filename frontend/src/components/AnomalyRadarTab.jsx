import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Search, Sparkles, Upload } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchBuildings, uploadBuildingsCsv } from "../api";

const PAGE_SIZE = 20;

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
  const sensorScatter = overview?.sensor_scatter || [];
  const healthySensors = sensorScatter.filter((s) => s.Sensor_Health_Index >= 60);
  const degradedSensors = sensorScatter.filter((s) => s.Sensor_Health_Index < 60);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-lg">
          <div className="mb-3">
            <h2 className="text-sm font-semibold text-slate-100">
              Anomaly Root-Cause Distribution
            </h2>
            <p className="text-xs text-slate-400">
              Exact counts of each waste &amp; fault category flagged across the portfolio
            </p>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={overview?.anomaly_breakdown || []}
                layout="vertical"
                margin={{ top: 4, right: 20, bottom: 4, left: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis type="number" stroke="#94a3b8" tick={{ fontSize: 11 }} />
                <YAxis
                  type="category"
                  dataKey="category"
                  width={175}
                  stroke="#94a3b8"
                  tick={{ fontSize: 10 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "0.75rem",
                    fontSize: "12px",
                    color: "#f1f5f9",
                  }}
                />
                <Bar dataKey="count" name="Flagged Buildings" fill="#f59e0b" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-lg">
          <div className="mb-3">
            <h2 className="text-sm font-semibold text-slate-100">
              Sensor Health vs. Equipment Failure Risk
            </h2>
            <p className="text-xs text-slate-400">
              Facilities below 60 Sensor Health or &gt;0.7 Failure Risk block automated BMS write-back
            </p>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 16, bottom: 8, left: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  type="number"
                  dataKey="Sensor_Health_Index"
                  name="Sensor Health"
                  domain={[0, 100]}
                  stroke="#94a3b8"
                  tick={{ fontSize: 11 }}
                />
                <YAxis
                  type="number"
                  dataKey="Equipment_Failure_Risk"
                  name="Failure Risk"
                  stroke="#94a3b8"
                  tick={{ fontSize: 11 }}
                />
                <ReferenceLine x={60} stroke="#ef4444" strokeDasharray="4 4" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "0.75rem",
                    fontSize: "12px",
                    color: "#f1f5f9",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Scatter name="Trusted Sensors (>=60)" data={healthySensors} fill="#10b981" fillOpacity={0.6} />
                <Scatter name="Degraded Hardware (<60)" data={degradedSensors} fill="#ef4444" fillOpacity={0.9} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>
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
                <th className="py-3 px-4">Building ID</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Lifecycle</th>
                <th className="py-3 px-4">Occupancy</th>
                <th className="py-3 px-4">Actual / Pred kWh</th>
                <th className="py-3 px-4">Estimated Waste</th>
                <th className="py-3 px-4">Sensor / Risk</th>
                <th className="py-3 px-4">Anomaly Tags</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    Loading buildings...
                  </td>
                </tr>
              ) : data.buildings.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    No matching buildings found.
                  </td>
                </tr>
              ) : (
                data.buildings.map((row) => {
                  const sensorBad = row.Sensor_Health_Index < 60;
                  const riskHigh =
                    (row.Equipment_Failure_Risk <= 1 && row.Equipment_Failure_Risk > 0.7) ||
                    row.Equipment_Failure_Risk > 70;
                  const wasteKwh = Number(row.Energy_Residual_kWh || 0);
                  return (
                    <tr key={row.Building_ID} className="hover:bg-slate-800/40 transition">
                      <td className="py-3 px-4 font-semibold text-slate-100">{row.Building_ID}</td>
                      <td className="py-3 px-4 text-slate-300">{row.Building_Type}</td>
                      <td className="py-3 px-4 text-slate-400">{row.Lifecycle_Stage}</td>
                      <td className="py-3 px-4 text-slate-300">
                        {Number(row.Occupancy_Rate_Percent).toFixed(1)}%
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-slate-100 font-medium">
                          {Number(row.Grid_Energy_Consumption_kWh).toLocaleString()}
                        </span>
                        <span className="text-slate-500">
                          {" "}
                          / {Number(row.Predicted_Grid_kWh).toLocaleString()}
                        </span>
                      </td>
                      <td className="py-3 px-4">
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
                        <span className={sensorBad ? "text-rose-400 font-medium" : "text-emerald-400"}>
                          {Number(row.Sensor_Health_Index).toFixed(1)}
                        </span>
                        <span className="text-slate-500"> / </span>
                        <span className={riskHigh ? "text-rose-400 font-medium" : "text-slate-300"}>
                          {Number(row.Equipment_Failure_Risk).toFixed(2)}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {row.is_anomaly && row.anomaly_tags?.length > 0 ? (
                            row.anomaly_tags.map((tag) => (
                              <span
                                key={tag}
                                className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30"
                              >
                                {tag}
                              </span>
                            ))
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                              Normal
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
