import { useEffect, useState } from "react";
import { Activity, AlertTriangle, Bot, Moon, RefreshCw, Sun } from "lucide-react";
import { fetchHealth, fetchOverviewMetrics } from "./api";
import OverviewTab from "./components/OverviewTab";
import AnomalyRadarTab from "./components/AnomalyRadarTab";
import AgentOptimizerTab from "./components/AgentOptimizerTab";
import FacilitySearchDropdown from "./components/FacilitySearchDropdown";
import { AnimatedSection } from "./components/MotionPrimitives";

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
  const [theme, setTheme] = useState(() => {
    try {
      return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("ecopulse-theme", next);
    } catch {
      // ignore storage errors
    }
  };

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectBuildingForAgent = (buildingId) => {
    setUserPickedBuilding(true);
    setSelectedBuildingId(buildingId);
    setActiveTab("agent");
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="hud-topbar">
        <div className="brand-cluster">
          <div className="brand-emblem">GB</div>
          <div>
            <div className="brand-name">Smart Green Building Control Center</div>
            <div className="brand-sub">
              HVAC &amp; Comfort Optimization Agent · LightGBM + IsolationForest + SciPy
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <span
            className={`badge ${
              health?.status === "ok" ? "badge-sage" : "badge-coral"
            }`}
          >
            <span
              className="w-2 h-2 rounded-full inline-block"
              style={{
                background:
                  health?.status === "ok" ? "var(--secondary-text)" : "var(--coral-text)",
              }}
            />
            {health?.status === "ok"
              ? `API Online (${health.dataset_rows.toLocaleString()} facilities)`
              : "API Offline"}
          </span>

          <button
            type="button"
            onClick={toggleTheme}
            className="theme-toggle"
            title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          >
            <span className="theme-toggle-icon">
              {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </span>
            <span>{theme === "dark" ? "Light" : "Dark"}</span>
          </button>

          <button
            type="button"
            onClick={loadPortfolioData}
            disabled={refreshing}
            className="btn p-2"
            title="Refresh telemetry"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>
        </div>
      </header>

      <div className="hud-subnav">
        <div className="hud-subnav-inner">
          <nav className="hud-nav" aria-label="Control Center Tabs">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`hud-tab ${active ? "active" : ""}`}
                >
                  <Icon className="w-4 h-4" />
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {activeTab === "agent" && (
            <div className="w-full lg:w-[400px] shrink-0">
              <FacilitySearchDropdown
                selectedBuildingId={selectedBuildingId}
                onSelectBuildingId={(id) => {
                  setUserPickedBuilding(true);
                  setSelectedBuildingId(id);
                }}
              />
            </div>
          )}
        </div>
      </div>

      <main className="max-w-[1540px] w-full mx-auto px-4 sm:px-6 py-5 flex-1">
        {backendError && (
          <div className="mb-5 bms-card border-[var(--coral-border)] text-xs text-[var(--coral-text)]">
            Backend connection issue: {backendError}
          </div>
        )}

        <AnimatedSection triggerKey={activeTab}>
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
        </AnimatedSection>
      </main>
    </div>
  );
}
