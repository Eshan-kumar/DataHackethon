import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, RotateCcw, Search, Sparkles, Upload } from "lucide-react";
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
import { fetchBuildings, resetBuildingsDataset, uploadBuildingsCsv } from "../api";
import JudgeChartCard from "./JudgeChartCard";
import { BmsCard } from "./MotionPrimitives";
import { ECO_AXIS_COLOR, ECO_COLORS, ECO_GRID_COLOR, ECO_TOOLTIP_STYLE } from "../chartTheme";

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
    <div style={ECO_TOOLTIP_STYLE} className="p-3 border">
      <div className="font-semibold mb-1" style={{ color: "var(--text-main)" }}>
        {label}
      </div>
      <div className="font-mono text-[11px]" style={{ color: "var(--text-muted)" }}>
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

  const handleResetDataset = async () => {
    setUploadStatus("Resetting to default dataset...");
    setError("");
    try {
      const res = await resetBuildingsDataset();
      setUploadStatus(
        `Reset to ${res.filename}: ${res.dataset_rows.toLocaleString()} rows (${res.total_anomalies.toLocaleString()} anomalies)`
      );
      setPage(0);
      await loadBuildings(0);
      if (onDataUpdated) await onDataUpdated();
    } catch (err) {
      setError(err.message || "Dataset reset failed");
      setUploadStatus("");
    }
  };

  const totalPages = Math.max(1, Math.ceil(data.total_matching / PAGE_SIZE));

  const plainReasonsData = (overview?.anomaly_breakdown || []).map((item) => ({
    label: toPlainReason(item.category),
    count: item.count,
  }));

  const safetyCheckData = overview?.safety_check || [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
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
                <CartesianGrid strokeDasharray="3 3" stroke={ECO_GRID_COLOR} />
                <XAxis type="number" stroke={ECO_AXIS_COLOR} tick={{ fontSize: 11 }}>
                  <Label
                    value="Number of Flagged Buildings"
                    position="insideBottom"
                    offset={-12}
                    fill={ECO_AXIS_COLOR}
                    fontSize={11}
                  />
                </XAxis>
                <YAxis
                  type="category"
                  dataKey="label"
                  width={220}
                  stroke={ECO_AXIS_COLOR}
                  tick={{ fontSize: 10 }}
                />
                <Tooltip content={<CountTooltip />} />
                <Bar
                  dataKey="count"
                  name="Number of Flagged Buildings"
                  fill={ECO_COLORS.amber}
                  radius={[0, 6, 6, 0]}
                >
                  <LabelList
                    dataKey="count"
                    position="right"
                    formatter={(v) => Number(v).toLocaleString()}
                    fill="var(--text-main)"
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
                <CartesianGrid strokeDasharray="3 3" stroke={ECO_GRID_COLOR} />
                <XAxis type="number" stroke={ECO_AXIS_COLOR} tick={{ fontSize: 11 }}>
                  <Label
                    value="Number of Flagged Buildings"
                    position="insideBottom"
                    offset={-12}
                    fill={ECO_AXIS_COLOR}
                    fontSize={11}
                  />
                </XAxis>
                <YAxis
                  type="category"
                  dataKey="status"
                  width={185}
                  stroke={ECO_AXIS_COLOR}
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
                      fill={
                        entry.status.includes("Inspection") || entry.status.includes("Held")
                          ? ECO_COLORS.coral
                          : ECO_COLORS.lime
                      }
                    />
                  ))}
                  <LabelList
                    dataKey="count"
                    position="right"
                    formatter={(v) => `${Number(v).toLocaleString()} buildings`}
                    fill="var(--text-main)"
                    fontSize={11}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </JudgeChartCard>
      </div>

      <BmsCard className="flex flex-wrap items-center justify-between gap-4">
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
                className={active ? "btn btn-primary" : "btn"}
              >
                {pill.label}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setOnlyAnomalies((prev) => !prev)}
            className={`btn ${onlyAnomalies ? "btn-coral" : ""}`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Anomalies Only
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: "var(--text-dim)" }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Building_ID..."
              className="input !pl-9"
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
            className="btn"
          >
            <Upload className="w-3.5 h-3.5" style={{ color: "var(--accent-text)" }} />
            Upload CSV
          </button>

          <button
            type="button"
            onClick={handleResetDataset}
            className="btn"
            title="Reload default buildings.csv"
          >
            <RotateCcw className="w-3.5 h-3.5" style={{ color: "var(--text-muted)" }} />
            Reset Dataset
          </button>
        </div>
      </BmsCard>

      {uploadStatus && (
        <div className="bms-card border-[var(--secondary-border)] text-xs" style={{ color: "var(--secondary-text)" }}>
          {uploadStatus}
        </div>
      )}

      {error && (
        <div className="bms-card border-[var(--coral-border)] text-xs" style={{ color: "var(--coral-text)" }}>
          {error}
        </div>
      )}

      <BmsCard className="!p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="eco-table">
            <thead>
              <tr>
                <th>Building ID &amp; Type</th>
                <th>Occupancy %</th>
                <th>Actual vs. Expected Energy</th>
                <th>Estimated Waste (+kWh)</th>
                <th>Anomaly</th>
                <th style={{ textAlign: "right" }}>Action</th>
              </tr>
            </thead>
            <tbody className={loading && data.buildings.length > 0 ? "opacity-60 transition-opacity" : ""}>
              {loading && data.buildings.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center" style={{ color: "var(--text-muted)" }}>
                    Loading buildings...
                  </td>
                </tr>
              ) : data.buildings.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center" style={{ color: "var(--text-muted)" }}>
                    No matching buildings found.
                  </td>
                </tr>
              ) : (
                data.buildings.map((row) => {
                  const wasteKwh = Number(row.Energy_Residual_kWh || 0);
                  return (
                    <tr key={row.Building_ID}>
                      <td>
                        <div className="font-semibold" style={{ color: "var(--text-main)" }}>
                          {row.Building_ID}
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {row.Building_Type} · {row.Lifecycle_Stage}
                        </div>
                      </td>
                      <td className="font-mono">
                        {Number(row.Occupancy_Rate_Percent).toFixed(1)}%
                      </td>
                      <td className="font-mono">
                        <span className="font-medium" style={{ color: "var(--text-main)" }}>
                          {Number(row.Grid_Energy_Consumption_kWh).toLocaleString()} kWh
                        </span>
                        <span style={{ color: "var(--text-muted)" }}>
                          {" "}
                          vs. {Number(row.Predicted_Grid_kWh).toLocaleString()} kWh
                        </span>
                      </td>
                      <td className="font-mono">
                        <span
                          className={`badge ${
                            wasteKwh > 1000
                              ? "badge-coral"
                              : wasteKwh > 0
                                ? "badge-amber"
                                : "badge-sage"
                          }`}
                        >
                          {wasteKwh >= 0 ? "+" : ""}
                          {wasteKwh.toLocaleString()} kWh
                        </span>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1 max-w-md">
                          {row.is_anomaly && row.anomaly_tags?.length > 0 ? (
                            row.anomaly_tags.map((tag) => (
                              <span key={tag} className="badge badge-amber">
                                {toPlainReason(tag)}
                              </span>
                            ))
                          ) : (
                            <span className="badge badge-sage">Operating Normally</span>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          onClick={() => onSelectBuildingForAgent(row.Building_ID)}
                          className="btn btn-sage"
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

        <div
          className="px-4 py-3 flex items-center justify-between text-xs border-t"
          style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
        >
          <span>
            Showing {data.buildings.length} of {data.total_matching.toLocaleString()} matching buildings
            (Page {page + 1} of {totalPages})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => handlePageChange(page - 1)}
              className="btn p-1.5"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() => handlePageChange(page + 1)}
              className="btn p-1.5"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </BmsCard>
    </div>
  );
}
