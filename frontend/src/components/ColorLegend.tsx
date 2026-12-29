import { buildLinearGradient, LAYER_SPECS } from "@/utils/colors";
import type { LayerKey } from "@/types/api";

export function ColorLegend({
  layer,
  showExtrusionNote = false,
  customTitle,
  customUnit,
  customStops,
  customTicks,
  customNote,
  className = "",
}: {
  layer?: LayerKey;
  showExtrusionNote?: boolean;
  customTitle?: string;
  customUnit?: string;
  customStops?: Array<[number, string]>;
  customTicks?: string[];
  customNote?: string;
  className?: string;
}) {
  const spec = layer ? LAYER_SPECS[layer] : null;
  const title = customTitle ?? spec?.label ?? "";
  const unit = customUnit ?? spec?.unit ?? "";
  const stops = customStops ?? spec?.stops ?? [];
  const ticks = customTicks ?? spec?.ticks ?? [];
  const note = customNote ?? (showExtrusionNote ? spec?.extrusionNote : spec?.description);

  return (
    <div
      className={`hairline-panel px-3.5 py-2.5 text-[#F1F5F9] max-w-[290px] ${className}`}
      aria-label={`Legend: ${title}`}
    >
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <span className="text-[11px] font-medium tracking-wide uppercase text-[#F1F5F9]">
          {title}
        </span>
        <span className="text-[10px] font-mono text-[#54D6F5] whitespace-nowrap">{unit}</span>
      </div>
      <div
        className="h-2 w-full rounded-[1px] border border-white/10"
        style={{ background: buildLinearGradient(stops) }}
      />
      <div className="flex justify-between mt-1 text-[10px] font-mono text-[#94A3B8] tabular">
        {ticks.map((t, idx) => (
          <span key={idx}>{t}</span>
        ))}
      </div>
      {note && <p className="text-[10px] text-[#94A3B8] leading-snug mt-1.5">{note}</p>}
    </div>
  );
}
