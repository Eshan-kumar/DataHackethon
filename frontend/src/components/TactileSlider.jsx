export default function TactileSlider({ label, value, min, max, step, unit = "", onChange }) {
  const safeVal = Number.isFinite(Number(value)) ? Number(value) : min;
  const pct = Math.max(0, Math.min(100, ((safeVal - min) / Math.max(max - min, 1e-6)) * 100));

  return (
    <div className="tactile-slider">
      <div className="tactile-slider-head">
        <span className="text-xs font-medium" style={{ color: "var(--text-main)" }}>
          {label}
        </span>
        <span className="tactile-val font-mono">
          {Number.isInteger(step) ? Math.round(safeVal) : safeVal.toFixed(1)}
          {unit}
        </span>
      </div>
      <div className="tactile-track-wrap">
        <div className="tactile-track-bg" />
        <div className="tactile-track-fill" style={{ width: `${pct}%` }} />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={safeVal}
          onChange={(e) => onChange(parseFloat(e.target.value))}
        />
      </div>
    </div>
  );
}
