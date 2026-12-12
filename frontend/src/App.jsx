import { useEffect, useState } from "react";
import { Activity, AlertTriangle, Bot, Leaf, RefreshCw } from "lucide-react";
import { fetchHealth, fetchOverviewMetrics } from "./api";
import OverviewTab from "./components/OverviewTab";
import AnomalyRadarTab from "./components/AnomalyRadarTab";
import AgentOptimizerTab from "./components/AgentOptimizerTab";

const TABS = [
  { id: "overview", label: "Lifecycle & Energy Forecast", icon: Activity },
  { id: "radar", label: "Anomaly & Waste Radar", icon: AlertTriangle },
  { id: "agent", label: "Interactive Facility Agent", icon: Bot },
];

export default function App() {
  const [activeTab, setActiveTab] = useState("overview");
  const [selectedBuildingId, setSelectedBuildingId] = useState("GB_100029");
  const [userPickedBuilding, setUserPickedBuilding] = useState(false);
  const [health, setHealth] = useState(null);
  const [overview, setOverview] = useState(null);
  const [backendError, setBackendError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const loadPortfolioData = async () => {
    setRefreshing(true);
    setBackendError("");
    try {
      const [h, o] = await Promise.all([fetchHealth(), fetchOverviewMetrics()]);
      setHealth(h);
      setOverview(o);
      if (!userPickedBuilding && o?.default_agent_building_id) {
        setSelectedBuildingId(o.default_agent_building_id);
      }
    } catch (err) {
      setBackendError(err.message || "Unable to reach FastAPI backend at localhost:8000");
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadPortfolioData();
  }, []);

  const handleSelectBuildingForAgent = (buildingId) => {
    setUserPickedBuilding(true);
    setSelectedBuildingId(buildingId);
    setActiveTab("agent");
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              <Leaf className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-100">
                Smart Green Building Control Center
              </h1>
              <p className="text-xs text-slate-400">
                HVAC &amp; Comfort Optimization Agent · LightGBM + IsolationForest + SciPy Powell
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border ${
                health?.status === "ok"
                  ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                  : "bg-rose-500/10 text-rose-300 border-rose-500/30"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  health?.status === "ok" ? "bg-emerald-400" : "bg-rose-400"
                }`}
              />
              {health?.status === "ok"
                ? `API Online (${health.dataset_rows.toLocaleString()} facilities)`
                : "API Offline"}
            </span>

            <button
              type="button"
              onClick={loadPortfolioData}
              disabled={refreshing}
              className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 cursor-pointer"
              title="Refresh telemetry"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex gap-1 overflow-x-auto">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2.5 text-xs font-medium border-b-2 transition whitespace-nowrap cursor-pointer ${
                  active
                    ? "border-emerald-400 text-emerald-300"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {backendError && (
          <div className="mb-6 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            Backend connection issue: {backendError}
          </div>
        )}

        {activeTab === "overview" && <OverviewTab overview={overview} health={health} />}
        {activeTab === "radar" && (
          <AnomalyRadarTab
            overview={overview}
            onSelectBuildingForAgent={handleSelectBuildingForAgent}
            onDataUpdated={loadPortfolioData}
          />
        )}
        {activeTab === "agent" && (
          <AgentOptimizerTab
            selectedBuildingId={selectedBuildingId}
            onSelectBuildingId={(id) => {
              setUserPickedBuilding(true);
              setSelectedBuildingId(id);
            }}
          />
        )}
      </main>
    </div>
  );
}
