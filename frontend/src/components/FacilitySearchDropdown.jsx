import { useEffect, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { fetchBuildings } from "../api";

export default function FacilitySearchDropdown({ selectedBuildingId, onSelectBuildingId }) {
  const [query, setQuery] = useState(selectedBuildingId || "GB_100015");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (selectedBuildingId) {
      setQuery(selectedBuildingId);
    }
  }, [selectedBuildingId]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    const timer = setTimeout(() => {
      setLoading(true);
      fetchBuildings({
        search: trimmed && trimmed !== selectedBuildingId ? trimmed : "",
        limit: 30,
      })
        .then((res) => {
          setOptions(res.buildings || []);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 180);
    return () => clearTimeout(timer);
  }, [query, selectedBuildingId]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (query.trim()) {
      setDropdownOpen(false);
      onSelectBuildingId(query.trim());
    }
  };

  const handlePick = (buildingId) => {
    setQuery(buildingId);
    setDropdownOpen(false);
    onSelectBuildingId(buildingId);
  };

  return (
    <form
      ref={containerRef}
      onSubmit={handleSubmit}
      className="relative flex items-center gap-2 w-full max-w-md z-[100]"
    >
      <div className="relative flex-1">
        <Search
          className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          style={{ color: "var(--text-muted)" }}
        />
        <input
          type="text"
          value={query}
          onFocus={() => setDropdownOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setDropdownOpen(true);
          }}
          placeholder="Search Building_ID (e.g. GB_100015)..."
          aria-label="Search Building_ID"
          className="input w-full !pl-9 !pr-9"
          autoComplete="off"
        />
        <button
          type="button"
          onClick={() => setDropdownOpen((prev) => !prev)}
          aria-label="Toggle buildings dropdown"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded hover:opacity-80"
          style={{ color: "var(--text-muted)" }}
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform ${dropdownOpen ? "rotate-180" : ""}`}
          />
        </button>

        {dropdownOpen && (
          <div
            className="absolute left-0 right-0 mt-2 max-h-72 overflow-y-auto rounded-xl border z-[120]"
            style={{
              background: "var(--card-solid)",
              borderColor: "var(--border)",
              boxShadow: "var(--shadow-menu)",
            }}
          >
            {loading ? (
              <div className="px-3.5 py-2.5 text-xs" style={{ color: "var(--text-muted)" }}>
                Searching facilities...
              </div>
            ) : options.length === 0 ? (
              <div className="px-3.5 py-2.5 text-xs" style={{ color: "var(--text-muted)" }}>
                No matching buildings found.
              </div>
            ) : (
              options.map((b) => {
                const isSelected = b.Building_ID === selectedBuildingId;
                return (
                  <button
                    key={b.Building_ID}
                    type="button"
                    onClick={() => handlePick(b.Building_ID)}
                    className="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs transition-colors"
                    style={{
                      background: isSelected ? "var(--accent-soft)" : "transparent",
                      color: "var(--text-main)",
                      borderBottom: "1px solid var(--border)",
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-semibold">{b.Building_ID}</span>
                      <span className="truncate" style={{ color: "var(--text-muted)" }}>
                        {b.Building_Type} · {b.Lifecycle_Stage}
                      </span>
                    </div>
                    {b.is_anomaly ? (
                      <span className="badge badge-coral !py-0.5 !px-2 !text-[10px]">
                        Anomaly
                      </span>
                    ) : (
                      <span className="badge badge-sage !py-0.5 !px-2 !text-[10px]">
                        Normal
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      <button type="submit" className="btn btn-primary shrink-0">
        Load
      </button>
    </form>
  );
}
