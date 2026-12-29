export function MetricReadout({
  label,
  value,
  sub,
  accent = "default",
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: "default" | "cyan" | "heat" | "veg" | "warn";
}) {
  const color =
    accent === "cyan"
      ? "text-[#54D6F5]"
      : accent === "heat"
        ? "text-[#F97316]"
        : accent === "veg"
          ? "text-[#22C55E]"
          : accent === "warn"
            ? "text-[#FACC15]"
            : "text-[#F1F5F9]";

  return (
    <div className="flex flex-col gap-0.5 border-l border-[#94A3B8]/25 pl-3">
      <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#94A3B8]">
        {label}
      </span>
      <span className={`font-display text-xl sm:text-2xl font-medium tabular leading-tight ${color}`}>
        {value}
      </span>
      {sub && <span className="text-[11px] text-[#94A3B8] leading-tight">{sub}</span>}
    </div>
  );
}
