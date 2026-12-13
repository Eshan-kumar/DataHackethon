const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api";

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, options);
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      if (err?.detail) detail = err.detail;
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail);
  }
  return res.json();
}

export function fetchHealth() {
  return request("/health");
}

export function fetchOverviewMetrics() {
  return request("/overview-metrics");
}

export function fetchBuildings({
  buildingType = "",
  lifecycleStage = "",
  onlyAnomalies = false,
  search = "",
  limit = 25,
  offset = 0,
} = {}) {
  const params = new URLSearchParams();
  if (buildingType) params.set("building_type", buildingType);
  if (lifecycleStage) params.set("lifecycle_stage", lifecycleStage);
  if (onlyAnomalies) params.set("only_anomalies", "true");
  if (search) params.set("search", search);
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  return request(`/buildings?${params.toString()}`);
}

export function optimizeBuilding(buildingId, comfortPriority = 0.5, overrides = null) {
  const payload = { comfort_priority: comfortPriority };
  if (overrides && Object.keys(overrides).length > 0) {
    payload.overrides = overrides;
  }
  return request(`/optimize/${encodeURIComponent(buildingId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function sendAgentChat(buildingId, message, comfortPriority = 0.5) {
  return request("/agent-chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      building_id: buildingId,
      message,
      comfort_priority: comfortPriority,
    }),
  });
}

export function uploadBuildingsCsv(file) {
  const formData = new FormData();
  formData.append("file", file);
  return request("/upload-csv", {
    method: "POST",
    body: formData,
  });
}

export function resetBuildingsDataset() {
  return request("/reset-dataset", {
    method: "POST",
  });
}
