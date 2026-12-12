export default function JudgeChartCard({ title, takeaway, ariaLabel, children }) {
  return (
    <div
      role="img"
      aria-label={ariaLabel || title}
      className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-lg space-y-4"
    >
      <div className="space-y-1.5">
        <h2 className="text-base font-semibold text-slate-100">{title}</h2>
        <div className="flex items-start gap-2">
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0 mt-0.5">
            Key Takeaway
          </span>
          <p className="text-xs text-slate-300 leading-relaxed">{takeaway}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

