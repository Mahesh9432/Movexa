export default function StatCard({
  label,
  value,
  description,
  subtext,
  icon: Icon,
  trend,
  trendDirection = "neutral",
  className = "",
}) {
  const detail = description ?? subtext;

  const trendStyles = {
    positive: "text-emerald-700 bg-emerald-50 ring-1 ring-emerald-600/15",
    negative: "text-rose-700 bg-rose-50 ring-1 ring-rose-600/15",
    neutral: "text-slate-600 bg-slate-100",
  };

  return (
    <section
      className={`rounded-2xl border border-[#E4EAF0] bg-white p-5 transition-all ${className}`}
      style={{ boxShadow: "var(--shadow-movexa)" }}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
          {label}
        </p>
        {Icon && (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EBF6F4] text-[#0A7C72]">
            <Icon size={17} strokeWidth={2} aria-hidden="true" />
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
        <p
          className="text-[28px] font-extrabold leading-none tracking-tight text-[#0F2742] tabular-nums"
          style={{ fontFamily: "var(--font-display)" }}
        >
          {value ?? "—"}
        </p>
        {trend && (
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              trendStyles[trendDirection] || trendStyles.neutral
            }`}
          >
            {trend}
          </span>
        )}
      </div>

      {detail && (
        <p className="mt-2.5 text-xs leading-5 text-[#64748B]">{detail}</p>
      )}
    </section>
  );
}
