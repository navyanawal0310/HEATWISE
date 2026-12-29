import { lazy, Suspense, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowUpRight, Box, Info, Map as MapIcon, RotateCcw, X } from "lucide-react";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useWardGeoJSON, useWards } from "@/api/hooks";
import type { LayerKey, WardSummary } from "@/types/api";
import { buildLinearGradient } from "@/utils/colors";
import {
  buildLayerDistribution,
  buildWardExplanation,
  COMMAND_LAYER_ORDER,
  COMMAND_LAYER_SPECS,
  getCommandMetricFromProps,
  getCommandMetricFromSummary,
  MISSING_DATA_COLOR,
} from "@/utils/commandLayers";
import { BengaluruMap2D } from "@/components/BengaluruMap2D";
import type { Custom3DLayerSpec } from "@/components/BengaluruCity3D";
import { WardSearchSelect } from "@/components/WardSearchSelect";
import { ApiErrorPanel, LoadingState } from "@/components/LoadingState";

const BengaluruCity3D = lazy(() =>
  import("@/components/BengaluruCity3D").then((m) => ({ default: m.BengaluruCity3D }))
);

function SummaryMetric({
  label,
  value,
  hint,
  accentClass = "text-[#F1F5F9]",
}: {
  label: string;
  value: string;
  hint: string;
  accentClass?: string;
}) {
  return (
    <div className="flex flex-col gap-0.5 border-l border-slate-700/60 pl-4 min-w-0">
      <div className="flex items-center gap-1.5 text-[12px] font-sans text-[#CBD5E1]/85">
        <span className="truncate">{label}</span>
        <span
          className="relative group inline-flex items-center shrink-0 cursor-help text-[#94A3B8] hover:text-[#54D6F5]"
          tabIndex={0}
          aria-label={hint}
        >
          <Info className="w-3.5 h-3.5" />
          <span className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity duration-200 absolute top-full left-1/2 -translate-x-1/2 mt-2 w-64 z-50 bg-[#07152B] border border-slate-600/70 shadow-2xl px-3 py-2 text-[12px] leading-snug text-[#E2E8F0] font-normal">
            {hint}
          </span>
        </span>
      </div>
      <div className={`font-display text-[22px] sm:text-[24px] font-medium tabular leading-tight ${accentClass}`}>
        {value}
      </div>
    </div>
  );
}

const CITY_AREA_WEIGHTED_NOTE = "Area-weighted city pixel mean is 38.39°C (March–May 2025).";

const CUSTOM_3D_SPECS: Record<LayerKey, Custom3DLayerSpec> = Object.fromEntries(
  COMMAND_LAYER_ORDER.map((key) => {
    const spec = COMMAND_LAYER_SPECS[key];
    return [
      key,
      {
        label: spec.label,
        unit: spec.unit,
        min: spec.min,
        max: spec.max,
        stops: spec.stops,
        invertHeight: spec.invertHeight,
        getValue: (props) => getCommandMetricFromProps(props, key),
        formatValue: spec.formatValue,
      },
    ];
  })
) as Record<LayerKey, Custom3DLayerSpec>;

export default function CommandCentrePage() {
  const navigate = useNavigate();
  const { data: geojson, isLoading: geoLoading, error: geoErr, refetch } = useWardGeoJSON(0.0004);
  const { data: wards = [] } = useWards();

  const [mode, setMode] = useState<"3d" | "2d">("3d");
  const [layer, setLayer] = useState<LayerKey>("priority");
  // Do NOT auto-select Padarayanapura on initial page load
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [resetKey, setResetKey] = useState(0);

  const activeSpec = COMMAND_LAYER_SPECS[layer];

  // Primary four citywide metrics (verified real backend values)
  const overview = useMemo(() => {
    if (!wards.length) return null;
    const validTemps = wards.map((w) => w.lst_c_mean).filter((v): v is number => v != null && Number.isFinite(v));
    const unweightedMeanLst = validTemps.length
      ? validTemps.reduce((a, b) => a + b, 0) / validTemps.length
      : null;
    const totalArea = wards.reduce((s, w) => s + (w.area_km2 ?? 0), 0);
    const totalPop = wards.reduce((s, w) => s + (w.estimated_population ?? 0), 0);
    const criticalCount = wards.filter(
      (w) => (w.priority_category || "").toLowerCase() === "critical"
    ).length;
    const weightedLstDenom = wards.reduce(
      (s, w) => (w.lst_c_mean != null && w.area_km2 ? s + w.area_km2 : s),
      0
    );
    const areaWeightedWardLst = weightedLstDenom
      ? wards.reduce(
          (s, w) => (w.lst_c_mean != null && w.area_km2 ? s + w.lst_c_mean * w.area_km2 : s),
          0
        ) / weightedLstDenom
      : null;

    return {
      wardCount: wards.length,
      totalArea,
      unweightedMeanLst,
      areaWeightedWardLst,
      totalPop,
      criticalCount,
    };
  }, [wards]);

  // Dynamic ranking across all 225 wards for the active layer
  const rankedWards = useMemo(() => {
    const withVal = wards
      .map((w) => ({ ward: w, value: getCommandMetricFromSummary(w, layer) }))
      .filter((entry): entry is { ward: WardSummary; value: number } => entry.value != null);

    withVal.sort((a, b) =>
      activeSpec.descendingRank ? b.value - a.value : a.value - b.value
    );
    return withVal;
  }, [wards, layer, activeSpec.descendingRank]);

  const rankByWardId = useMemo(() => {
    const m = new Map<number, number>();
    rankedWards.forEach((entry, idx) => m.set(entry.ward.ward_id, idx + 1));
    return m;
  }, [rankedWards]);

  const topFive = rankedWards.slice(0, 5);

  const distribution = useMemo(
    () => buildLayerDistribution(wards, layer),
    [wards, layer]
  );

  const selectedWard = useMemo(
    () => (selectedId != null ? wards.find((w) => w.ward_id === selectedId) ?? null : null),
    [wards, selectedId]
  );

  const map2DValues = useMemo(() => {
    const out: Record<number, number | null> = {};
    for (const w of wards) {
      out[w.ward_id] = getCommandMetricFromSummary(w, layer);
    }
    return out;
  }, [wards, layer]);

  if (geoErr) {
    return (
      <div className="p-8 max-w-2xl mx-auto">
        <ApiErrorPanel title="Command Centre unavailable" error={geoErr} onRetry={() => refetch()} />
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col max-w-[1600px] w-full mx-auto lg:h-[calc(100vh-3.5rem)] lg:overflow-hidden">
      {/* Calm architectural header + exactly 4 plain-language summary metrics */}
      <header className="px-5 sm:px-7 py-4 hairline-b flex flex-wrap items-center justify-between gap-6 shrink-0 bg-[#030711]">
        <div className="min-w-[230px]">
          <h1 className="font-display text-[28px] sm:text-[32px] font-medium tracking-[-0.02em] text-[#F1F5F9] leading-tight">
            Command Centre
          </h1>
          <p className="text-[14px] text-[#CBD5E1]/80 mt-0.5">
            Historical 2023 BBMP ward geography · March–May 2025 baseline
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-x-7 gap-y-4">
          <SummaryMetric
            label="Wards studied"
            value={overview ? `${overview.wardCount}` : "—"}
            hint={
              overview
                ? `${overview.wardCount} wards from the historical 2023 BBMP delimitation covering ${overview.totalArea.toFixed(1)} km². This may differ from subsequent administrative updates.`
                : "Historical 2023 BBMP ward boundaries."
            }
          />
          <SummaryMetric
            label="Average surface temp."
            value={overview?.unweightedMeanLst != null ? `${overview.unweightedMeanLst.toFixed(2)}°C` : "—"}
            accentClass="text-[#E09153]"
            hint={`Unweighted mean across 225 wards (Landsat 8/9 daytime radiative skin temperature — not 2 m air temperature). ${
              overview?.areaWeightedWardLst != null
                ? `Ward-area-weighted mean is ${overview.areaWeightedWardLst.toFixed(2)}°C. `
                : ""
            }${CITY_AREA_WEIGHTED_NOTE}`}
          />
          <SummaryMetric
            label="Estimated residents"
            value={overview ? `${(overview.totalPop / 1e6).toFixed(2)}M` : "—"}
            hint="Modeled 2025 residential population from the Global Human Settlement Layer (GHSL). Reflects where residents live, not individual heat vulnerability."
          />
          <SummaryMetric
            label="Critical-priority wards"
            value={overview ? `${overview.criticalCount}` : "—"}
            accentClass="text-[#D47059]"
            hint="Wards scoring 70 or higher on the provisional 0–100 priority index (45% surface heat, 25% vegetation deficit, 30% residential density). Distinct from measured temperature."
          />
        </div>
      </header>

      {/* Main workspace: dominant map left, calm contextual sidebar right */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_360px]">
        {/* Map area */}
        <section
          aria-label="Bengaluru ward map"
          className="relative flex flex-col min-h-[480px] lg:min-h-0 bg-[#030711] lg:hairline-r overflow-hidden"
        >
          {/* Floating minimalist controls */}
          <div className="relative z-20 px-4 sm:px-6 pt-4 pb-2 flex flex-wrap items-center justify-between gap-3 pointer-events-none">
            <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
              {/* Layer selector */}
              <div
                role="tablist"
                aria-label="Visualization layer"
                className="inline-flex flex-wrap items-center gap-1 bg-[#07152B]/78 backdrop-blur-md border border-slate-700/60 p-1"
              >
                {COMMAND_LAYER_ORDER.map((k) => {
                  const spec = COMMAND_LAYER_SPECS[k];
                  const active = layer === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setLayer(k)}
                      className={`px-3 py-1.5 text-[13px] font-sans transition-colors ${
                        active
                          ? "bg-[#54D6F5]/16 text-[#F1F5F9] border border-[#54D6F5]/55"
                          : "text-[#CBD5E1]/80 border border-transparent hover:text-[#F1F5F9]"
                      }`}
                    >
                      {spec.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right control cluster: search, 3D/2D, reset */}
            <div className="flex items-center gap-2 pointer-events-auto">
              <WardSearchSelect
                wards={wards}
                selectedId={selectedId}
                onSelect={setSelectedId}
                placeholder="Find a ward…"
                className="w-48 sm:w-56"
              />
              <div className="inline-flex items-center bg-[#07152B]/78 backdrop-blur-md border border-slate-700/60 p-0.5">
                <button
                  type="button"
                  onClick={() => setMode("3d")}
                  aria-label="3D view"
                  aria-pressed={mode === "3d"}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-sans transition-colors ${
                    mode === "3d" ? "bg-[#54D6F5]/18 text-[#F1F5F9]" : "text-[#CBD5E1]/75 hover:text-[#F1F5F9]"
                  }`}
                >
                  <Box className="w-3.5 h-3.5" /> 3D
                </button>
                <button
                  type="button"
                  onClick={() => setMode("2d")}
                  aria-label="2D view"
                  aria-pressed={mode === "2d"}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-sans transition-colors ${
                    mode === "2d" ? "bg-[#54D6F5]/18 text-[#F1F5F9]" : "text-[#CBD5E1]/75 hover:text-[#F1F5F9]"
                  }`}
                >
                  <MapIcon className="w-3.5 h-3.5" /> 2D
                </button>
              </div>
              {mode === "3d" && (
                <button
                  type="button"
                  onClick={() => setResetKey((k) => k + 1)}
                  title="Reset camera view"
                  aria-label="Reset camera view"
                  className="p-2 bg-[#07152B]/78 backdrop-blur-md border border-slate-700/60 text-[#CBD5E1] hover:text-[#54D6F5] hover:border-[#54D6F5]/50 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Dominant map canvas */}
          <div className="flex-1 min-h-[380px] relative">
            {geoLoading || !geojson ? (
              <LoadingState label="Loading Bengaluru ward boundaries…" />
            ) : mode === "3d" ? (
              <Suspense fallback={<LoadingState label="Preparing 3D view…" />}>
                <BengaluruCity3D
                  geojson={geojson}
                  layer={layer}
                  selectedWardId={selectedId}
                  onSelectWard={setSelectedId}
                  resetCameraKey={resetKey}
                  customLayerSpecs={CUSTOM_3D_SPECS}
                  maxExtrusionHeight={0.82}
                  baseExtrusionHeight={0.05}
                  subtleGrid
                  cameraPosition={[10.4, 12.2, 12.6]}
                  cameraTarget={[0, 0.12, 0]}
                  missingColor={MISSING_DATA_COLOR}
                  transitionDurationMs={650}
                  outlineColor="#243850"
                  heightClass="h-full w-full"
                />
              </Suspense>
            ) : (
              <BengaluruMap2D
                geojson={geojson}
                layer={layer}
                selectedWardId={selectedId}
                onSelectWard={setSelectedId}
                customValues={map2DValues}
                customStops={activeSpec.stops}
                missingColor={MISSING_DATA_COLOR}
                customFormatter={(val) =>
                  `${activeSpec.label}: ${activeSpec.formatValue(val ?? null)}`
                }
                heightClass="h-full w-full"
              />
            )}

            {/* Persistent restrained legend */}
            <div
              className="absolute bottom-4 left-4 sm:left-6 z-20 hairline-panel px-4 py-3 max-w-[330px] pointer-events-auto"
              aria-label={`Legend for ${activeSpec.label}`}
            >
              <div className="flex items-baseline justify-between gap-4 mb-2">
                <span className="text-[13px] font-medium text-[#F1F5F9]">
                  {activeSpec.label}
                </span>
                <span className="text-[11px] font-mono text-[#CBD5E1]/85 whitespace-nowrap">
                  {activeSpec.unit}
                </span>
              </div>
              <div
                className="h-2 w-full rounded-[1px] border border-white/10"
                style={{ background: buildLinearGradient(activeSpec.stops) }}
              />
              <div className="flex justify-between mt-1.5 text-[11px] font-mono text-[#CBD5E1]/80 tabular">
                {activeSpec.ticks.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
              <div className="flex items-center justify-between gap-3 mt-2 pt-2 border-t border-slate-700/50 text-[11px] text-[#CBD5E1]/80 leading-snug">
                <span>
                  {activeSpec.colorMeaning}{" "}
                  {mode === "3d" ? activeSpec.extrusionMeaning : ""}
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-[#CBD5E1]/75">
                <span
                  className="inline-block w-3 h-2.5 border border-slate-500/60"
                  style={{ backgroundColor: MISSING_DATA_COLOR }}
                />
                <span>{activeSpec.missingMeaning}</span>
              </div>
            </div>
          </div>
        </section>

        {/* Contextual Sidebar: Default state vs Selected ward state */}
        <aside
          aria-label="Contextual ward intelligence"
          className="bg-[#050C18] p-6 flex flex-col gap-6 overflow-y-auto border-t lg:border-t-0 border-slate-800/70"
        >
          {!selectedWard ? (
            /* -------------------- DEFAULT STATE -------------------- */
            <>
              <div>
                <div className="text-[12px] font-sans text-[#54D6F5] mb-1">
                  Active layer
                </div>
                <h2 className="font-display text-[22px] font-medium text-[#F1F5F9] leading-snug">
                  {activeSpec.label}
                </h2>
                <p className="text-[14px] text-[#CBD5E1] leading-relaxed mt-2">
                  {activeSpec.summary}
                </p>
                <p className="text-[12px] text-[#94A3B8] leading-relaxed mt-2.5 border-l-2 border-slate-700 pl-3">
                  {activeSpec.scientificNote}
                </p>
              </div>

              <div className="border-t border-slate-800/80 pt-5">
                <div className="flex items-baseline justify-between mb-3">
                  <h3 className="text-[13px] font-medium text-[#F1F5F9]">
                    {layer === "vegetation" ? "Five wards with lowest canopy" : "Top five wards"}
                  </h3>
                  <span className="text-[12px] text-[#94A3B8]">Click to inspect</span>
                </div>
                <ul className="divide-y divide-slate-800/70">
                  {topFive.map(({ ward, value }, idx) => (
                    <li key={ward.ward_id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(ward.ward_id)}
                        className="w-full py-2.5 px-1 flex items-center justify-between gap-3 text-left hover:bg-[#103C80]/20 transition-colors group"
                      >
                        <div className="flex items-baseline gap-2.5 min-w-0">
                          <span className="font-mono text-[12px] text-[#94A3B8] tabular w-4">
                            {idx + 1}
                          </span>
                          <span className="text-[14px] text-[#F1F5F9] group-hover:text-[#54D6F5] truncate transition-colors">
                            {ward.ward_name}
                          </span>
                        </div>
                        <span className="font-mono text-[13px] text-[#E2E8F0] tabular shrink-0">
                          {activeSpec.formatValue(value)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="border-t border-slate-800/80 pt-5">
                <div className="flex items-baseline justify-between mb-2">
                  <h3 className="text-[13px] font-medium text-[#F1F5F9]">
                    Distribution across 225 wards
                  </h3>
                  {distribution.missing > 0 && (
                    <span className="text-[11px] font-mono text-[#94A3B8]">
                      {distribution.missing} missing
                    </span>
                  )}
                </div>
                <div className="h-[145px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={distribution.bins}
                      margin={{ top: 6, right: 4, left: -24, bottom: 0 }}
                    >
                      <XAxis
                        dataKey="label"
                        stroke="#94A3B8"
                        fontSize={11}
                        tickLine={false}
                        axisLine={{ stroke: "#1E293B" }}
                      />
                      <YAxis
                        stroke="#94A3B8"
                        fontSize={11}
                        tickLine={false}
                        axisLine={false}
                        allowDecimals={false}
                      />
                      <Tooltip
                        cursor={{ fill: "rgba(84,214,245,0.08)" }}
                        contentStyle={{
                          background: "#07152B",
                          border: "1px solid rgba(148,163,184,0.35)",
                          fontSize: 12,
                          color: "#F1F5F9",
                        }}
                        formatter={(val: any) => [`${val} wards`, "Count"]}
                      />
                      <Bar
                        dataKey="count"
                        fill={activeSpec.chartColor}
                        radius={[2, 2, 0, 0]}
                        opacity={0.9}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[12px] text-[#94A3B8] mt-3">
                  Select any ward on the map or search above to view its supporting indicators.
                </p>
              </div>
            </>
          ) : (
            /* -------------------- SELECTED WARD STATE -------------------- */
            (() => {
              const activeVal = getCommandMetricFromSummary(selectedWard, layer);
              const activeRank = rankByWardId.get(selectedWard.ward_id) ?? null;
              const explanation = buildWardExplanation(
                selectedWard,
                layer,
                activeRank,
                rankedWards.length
              );

              return (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[12px] text-[#94A3B8]">
                        Ward {selectedWard.ward_id} · {selectedWard.area_km2.toFixed(2)} km²
                      </div>
                      <h2 className="font-display text-[26px] font-medium text-[#F1F5F9] leading-tight mt-0.5">
                        {selectedWard.ward_name}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedId(null)}
                      aria-label="Clear selection"
                      className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9] border border-slate-700/70 hover:border-slate-500 transition-colors shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Active metric highlight */}
                  <div className="border-t border-b border-slate-800/80 py-4">
                    <div className="text-[13px] text-[#CBD5E1]/85">{activeSpec.label}</div>
                    <div className="flex items-baseline justify-between gap-3 mt-1">
                      <span className="font-mono text-[26px] font-medium text-[#54D6F5] tabular">
                        {activeSpec.formatValue(activeVal)}
                      </span>
                      <span className="text-[13px] text-[#CBD5E1]">
                        {activeRank ? `Rank #${activeRank} of ${rankedWards.length}` : "Unranked"}
                      </span>
                    </div>
                    <p className="text-[12px] text-[#94A3B8] mt-1.5">
                      {activeSpec.scientificNote}
                    </p>
                  </div>

                  {/* Supporting plain-language indicators */}
                  <div>
                    <h3 className="text-[13px] font-medium text-[#F1F5F9] mb-3">
                      Supporting indicators
                    </h3>
                    <dl className="divide-y divide-slate-800/70 text-[14px]">
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-[#CBD5E1]/85">Surface temperature</dt>
                        <dd className="font-mono text-[13px] text-[#F1F5F9] tabular">
                          {selectedWard.lst_c_mean != null ? `${selectedWard.lst_c_mean.toFixed(2)}°C` : "No data"}
                        </dd>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-[#CBD5E1]/85">Vegetation index</dt>
                        <dd className="font-mono text-[13px] text-[#F1F5F9] tabular">
                          {selectedWard.ndvi_primary != null ? selectedWard.ndvi_primary.toFixed(3) : "No data"}
                        </dd>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-[#CBD5E1]/85">Population density</dt>
                        <dd className="font-mono text-[13px] text-[#F1F5F9] tabular">
                          {selectedWard.population_density != null
                            ? `${Math.round(selectedWard.population_density).toLocaleString("en-IN")} / km²`
                            : "No data"}
                        </dd>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-[#CBD5E1]/85">Built-up surface</dt>
                        <dd className="font-mono text-[13px] text-[#F1F5F9] tabular">
                          {selectedWard.built_up_fraction != null
                            ? `${(selectedWard.built_up_fraction * 100).toFixed(1)}%`
                            : "No data"}
                        </dd>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-[#CBD5E1]/85">Persistent hotspots</dt>
                        <dd className="font-mono text-[13px] text-[#F1F5F9] tabular">
                          {selectedWard.hotspot_persistence_pct != null
                            ? `${selectedWard.hotspot_persistence_pct.toFixed(1)}% of scenes`
                            : "No data"}
                        </dd>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <dt className="text-[#CBD5E1]/85">Priority score</dt>
                        <dd className="font-mono text-[13px] text-[#F1F5F9] tabular">
                          {selectedWard.priority_score != null
                            ? `${selectedWard.priority_score.toFixed(1)} (${selectedWard.priority_category})`
                            : "No data"}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Plain-language data-driven significance */}
                  <div>
                    <h3 className="text-[13px] font-medium text-[#F1F5F9] mb-1.5">
                      Why this ward stands out
                    </h3>
                    <p className="text-[14px] text-[#CBD5E1] leading-relaxed">
                      {explanation}
                    </p>
                  </div>

                  {/* Clear actions */}
                  <div className="flex flex-col gap-2.5 mt-auto pt-3 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => navigate(`/ward-explorer?ward=${selectedWard.ward_id}`)}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-[14px] font-sans font-medium bg-[#54D6F5]/14 border border-[#54D6F5]/60 text-[#F1F5F9] hover:bg-[#54D6F5]/22 transition-colors"
                    >
                      Open full ward profile
                      <ArrowUpRight className="w-4 h-4 text-[#54D6F5]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedId(null)}
                      className="w-full py-2 text-[13px] font-sans text-[#CBD5E1] border border-slate-700/70 hover:text-[#F1F5F9] hover:border-slate-500 transition-colors"
                    >
                      Clear selection
                    </button>
                  </div>
                </>
              );
            })()
          )}
        </aside>
      </div>
    </div>
  );
}
