export default function JudgeChartCard({ title, takeaway, ariaLabel, children }) {
  return (
    <div
      role="img"
      aria-label={ariaLabel || title}
      className="bms-card gsap-card space-y-4"
    >
      <div className="space-y-1.5">
        <h2 className="panel-title">{title}</h2>
        <div className="flex items-start gap-2">
          <span className="badge badge-amber shrink-0 mt-0.5">Key Takeaway</span>
          <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
            {takeaway}
          </p>
        </div>
      </div>
      {children}
    </div>
  );
}
