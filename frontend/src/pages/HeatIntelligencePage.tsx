import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowUpRight, ChevronDown, ChevronUp, X } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAllHistory, useHotspots, useWardGeoJSON } from "@/api/hooks";
import { BengaluruMap2D } from "@/components/BengaluruMap2D";
import { ApiErrorPanel, LoadingState } from "@/components/LoadingState";
import { buildLinearGradient } from "@/utils/colors";
import { MISSING_DATA_COLOR } from "@/utils/commandLayers";

type ModeKey = "temperature" | "vegetation" | "hotspots" | "change";
type HotspotMethod = "pooled" | "balanced";
type RankingTab = "hottest" | "coolest" | "increase" | "decrease";

const YEARS = [2022, 2023, 2024, 2025, 2026];

// Consistent fixed domains across all five years for honest historical comparison
const TEMP_STOPS: Array<[number, string]> = [
  [35.0, "#1B365D"],
  [36.8, "#456990"],
  [38.2, "#D4B483"],
  [39.5, "#D97736"],
  [40.8, "#B33A2E"],
  [42.0, "#7C1D1A"],
];

const VEG_STOPS: Array<[number, string]> = [
  [0.08, "#5C4033"],
  [0.16, "#856E52"],
  [0.24, "#8CA884"],
  [0.34, "#4E8A63"],
  [0.48, "#1F6040"],
];

const HOTSPOT_STOPS: Array<[number, string]> = [
  [0, "#102136"],
  [6, "#2F3E5C"],
  [14, "#8F6558"],
  [24, "#C97A40"],
  [37, "#A63429"],
];

// Diverging scale centered strictly on 0°C for spatial temperature change
const CHANGE_STOPS: Array<[number, string]> = [
  [-3.0, "#1D4E89"],
  [-1.5, "#5B92C2"],
  [0.0, "#334155"],
  [1.5, "#D98A4E"],
  [3.0, "#9E2A2B"],
];

const MODE_OPTIONS: Array<{ key: ModeKey; label: string }> = [
  { key: "temperature", label: "Surface temperature" },
  { key: "vegetation", label: "Vegetation" },
  { key: "hotspots", label: "Persistent hotspots" },
  { key: "change", label: "Temperature change" },
];

export default function HeatIntelligencePage() {
  const navigate = useNavigate();
  const { data: geojson, isLoading: geoLoading, error: geoError, refetch } = useWardGeoJSON(0.0004);
  const { data: history, isLoading: histLoading } = useAllHistory();
  const { data: hotspots } = useHotspots(225);

  const [mode, setMode] = useState<ModeKey>("temperature");
  const [year, setYear] = useState<number>(2025);
  const [compareYear, setCompareYear] = useState<number>(2022);
  const [hotspotMethod, setHotspotMethod] = useState<HotspotMethod>("pooled");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [rankingTab, setRankingTab] = useState<RankingTab>("hottest");
  const [showMoreRanks, setShowMoreRanks] = useState<boolean>(false);
  const [showMetContext, setShowMetContext] = useState<boolean>(false);
  const [showSensitivity, setShowSensitivity] = useState<boolean>(false);

  const isMultiYearMode = mode === "hotspots";

  // Lookup maps for quick, safe year calculations
  const recordsByYear = useMemo(() => {
    const out = new Map<number, Map<number, { ward_id: number; ward_name: string; LST_C: number; NDVI: number }>>();
    for (const y of YEARS) out.set(y, new Map());
    for (const r of history?.records ?? []) {
      out.get(r.year)?.set(r.ward_id, r);
    }
    return out;
  }, [history]);

  // Dynamic top summary indicators (zero hardcoded numbers)
  const summary = useMemo(() => {
    const curMap = recordsByYear.get(year);
    const cmpMap = recordsByYear.get(compareYear);
    const summaryMap = new Map((history?.yearly_summary ?? []).map((s) => [s.year, s]));
    const curSum = summaryMap.get(year);
    const cmpSum = summaryMap.get(compareYear);

    const avgTemp = curSum?.lst_mean_c ?? null;
    const cmpTemp = cmpSum?.lst_mean_c ?? null;
    const delta = avgTemp != null && cmpTemp != null ? avgTemp - cmpTemp : null;

    let hottest: { ward_id: number; ward_name: string; lst: number } | null = null;
    if (curMap) {
      for (const r of curMap.values()) {
        if (r.LST_C != null && Number.isFinite(r.LST_C)) {
          if (!hottest || r.LST_C > hottest.lst) {
            hottest = { ward_id: r.ward_id, ward_name: r.ward_name, lst: r.LST_C };
          }
        }
      }
    }
    return { avgTemp, cmpTemp, delta, hottest };
  }, [history, recordsByYear, year, compareYear]);

  // Map choropleth values per ward
  const mapValues = useMemo(() => {
    const out: Record<number, number | null> = {};
    if (mode === "hotspots") {
      for (const w of hotspots?.top_wards ?? []) {
        const raw =
          hotspotMethod === "pooled"
            ? w.hotspot_persistence_pooled_pct ?? w.hotspot_persistence_pct
            : w.hotspot_persistence_year_balanced_pct ?? w.hotspot_persistence_pct;
        out[Number(w.ward_id)] = raw != null && Number.isFinite(Number(raw)) ? Number(raw) : null;
      }
      return out;
    }

    const curMap = recordsByYear.get(year);
    const cmpMap = recordsByYear.get(compareYear);
    if (!curMap) return out;

    for (const [wid, rec] of curMap.entries()) {
      if (mode === "temperature") {
        out[wid] = Number.isFinite(rec.LST_C) ? rec.LST_C : null;
      } else if (mode === "vegetation") {
        out[wid] = Number.isFinite(rec.NDVI) ? rec.NDVI : null;
      } else {
        const prev = cmpMap?.get(wid);
        out[wid] =
          prev && Number.isFinite(rec.LST_C) && Number.isFinite(prev.LST_C)
            ? rec.LST_C - prev.LST_C
            : null;
      }
    }
    return out;
  }, [mode, hotspotMethod, hotspots, recordsByYear, year, compareYear]);

  // Trend chart data (surface LST vs regional ERA5 daily max air temperature)
  const trendSeries = useMemo(() => {
    if (!history) return [];
    const eraMap = new Map(history.era5_regional_context.map((e) => [e.year, e]));
    return history.yearly_summary.map((s) => {
      const e = eraMap.get(s.year);
      return {
        year: s.year,
        surface_lst: Number(s.lst_mean_c.toFixed(2)),
        air_tmax: e ? Number(e.t2m_max_mean_c.toFixed(2)) : null,
        precip_mm: e ? Number(e.precip_total_mm.toFixed(1)) : null,
        rh_pct: e ? Number(e.rh_mean_pct.toFixed(1)) : null,
        solar_mj: e ? Number(e.solar_rad_mean_mj_m2.toFixed(1)) : null,
        wind_ms: e ? Number(e.wind_speed_mean_ms.toFixed(2)) : null,
      };
    });
  }, [history]);

  // Dynamic plain-language analytical insight (cautious, zero causal or long-term trend claims)
  const insightText = useMemo(() => {
    if (!trendSeries.length) return "";
    const sorted = [...trendSeries].sort((a, b) => b.surface_lst - a.surface_lst);
    const warmest = sorted[0];
    const coolest = sorted[sorted.length - 1];
    const cur = trendSeries.find((d) => d.year === year);
    const cmp = trendSeries.find((d) => d.year === compareYear);

    const spanSentence = `Among the five observed summers, ${warmest.year} had the highest ward-average surface temperature (${warmest.surface_lst.toFixed(2)}°C), while ${coolest.year} was lowest (${coolest.surface_lst.toFixed(2)}°C).`;

    let yearSentence = "";
    if (cur && cmp && year !== compareYear) {
      const diff = cur.surface_lst - cmp.surface_lst;
      const dir = diff > 0.005 ? "warmer" : diff < -0.005 ? "cooler" : "nearly unchanged compared with";
      yearSentence =
        Math.abs(diff) <= 0.005
          ? ` ${year} was ${dir} ${compareYear}.`
          : ` On average, ${year} was ${Math.abs(diff).toFixed(2)}°C ${dir} than ${compareYear}.`;
    }

    return `${spanSentence}${yearSentence} Five seasonal snapshots describe interannual variation only and cannot establish a long-term climate trend or causal drivers.`;
  }, [trendSeries, year, compareYear]);

  // Unified ranking lists
  const rankingRows = useMemo(() => {
    const curMap = recordsByYear.get(year);
    const cmpMap = recordsByYear.get(compareYear);
    if (!curMap) return [];

    const items = Array.from(curMap.values()).map((r) => {
      const prev = cmpMap?.get(r.ward_id);
      return {
        ward_id: r.ward_id,
        ward_name: r.ward_name,
        lst: r.LST_C,
        ndvi: r.NDVI,
        delta: prev && Number.isFinite(prev.LST_C) ? r.LST_C - prev.LST_C : null,
      };
    });

    if (rankingTab === "hottest") {
      return items.filter((i) => Number.isFinite(i.lst)).sort((a, b) => b.lst - a.lst);
    }
    if (rankingTab === "coolest") {
      return items.filter((i) => Number.isFinite(i.lst)).sort((a, b) => a.lst - b.lst);
    }
    if (rankingTab === "increase") {
      return items.filter((i) => i.delta != null).sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0));
    }
    return items.filter((i) => i.delta != null).sort((a, b) => (a.delta ?? 0) - (b.delta ?? 0));
  }, [recordsByYear, year, compareYear, rankingTab]);

  const visibleRanks = showMoreRanks ? rankingRows.slice(0, 15) : rankingRows.slice(0, 5);

  const selectedWardInfo = useMemo(() => {
    if (selectedId == null) return null;
    const rec = recordsByYear.get(year)?.get(selectedId);
    const val = mapValues[selectedId] ?? null;
    if (!rec) return null;
    return { ...rec, val };
  }, [selectedId, recordsByYear, year, mapValues]);

  // Hotspot sensitivity rows (for secondary expandable section)
  const sensitivityRows = useMemo(() => {
    const thresholds = hotspots?.sensitivity_summary?.thresholds ?? {};
    return Object.entries(thresholds).map(([key, v]: [string, any]) => ({
      label: `≥${key.replace("cov_", "")}% coverage`,
      scenes: v.retained_scenes,
      minYear: v.min_year_scenes,
      maxYear: v.max_year_scenes,
    }));
  }, [hotspots]);

  const legend =
    mode === "temperature"
      ? {
          title: `Surface temperature · March–May ${year}`,
          unit: "°C (surface)",
          stops: TEMP_STOPS,
          ticks: ["35°", "37°", "38.5°", "40°", "42°"],
          note: "Ward-level median aggregates — not a continuous thermal raster. Fixed scale across 2022–2026.",
        }
      : mode === "vegetation"
        ? {
            title: `Vegetation index (NDVI) · March–May ${year}`,
            unit: "NDVI",
            stops: VEG_STOPS,
            ticks: ["0.08", "0.18", "0.28", "0.38", "0.48"],
            note: "Landsat seasonal optical greenness proxy — not a direct tree canopy measurement.",
          }
        : mode === "hotspots"
          ? {
              title:
                hotspotMethod === "pooled"
                  ? "Persistent hotspots · Pooled (2022–2026)"
                  : "Persistent hotspots · Year-balanced (2022–2026)",
              unit: "% of scenes",
              stops: HOTSPOT_STOPS,
              ticks: ["0%", "9%", "18%", "27%", "37%"],
              note: "Five-summer recurrence in the hottest 10% — not a single year or continuous heat exposure.",
            }
          : {
              title: `Temperature change · ${year} minus ${compareYear}`,
              unit: "Δ °C (surface)",
              stops: CHANGE_STOPS,
              ticks: ["−3.0°", "−1.5°", "0.0°", "+1.5°", "+3.0°"],
              note: "Diverging scale centred on zero: blue cooled, amber/red warmed between the two summers.",
            };

  const formatMapValue = (val: number | null | undefined) => {
    if (val == null || !Number.isFinite(val)) return "No data";
    if (mode === "temperature") return `${year} surface temp: ${val.toFixed(2)}°C`;
    if (mode === "vegetation") return `${year} vegetation index: ${val.toFixed(3)}`;
    if (mode === "hotspots") {
      return `2022–2026 (${hotspotMethod}): ${val.toFixed(1)}% of scenes`;
    }
    const sign = val > 0 ? "+" : "";
    return `${year} − ${compareYear}: ${sign}${val.toFixed(2)}°C`;
  };

  if (geoError) {
    return (
      <div className="p-8 max-w-2xl mx-auto">
        <ApiErrorPanel title="Heat Intelligence unavailable" error={geoError} onRetry={() => refetch()} />
      </div>
    );
  }

  return (
    <div className="flex-1 w-full max-w-[1480px] mx-auto px-5 sm:px-8 py-8 flex flex-col gap-9">
      {/* Editorial header + 3 dynamic summary indicators */}
      <header className="flex flex-col gap-7 pb-7 border-b border-slate-800/80">
        <div className="max-w-2xl">
          <h1 className="font-display text-[30px] sm:text-[36px] font-medium tracking-[-0.025em] text-[#F1F5F9] leading-[1.12]">
            How Bengaluru&apos;s heat has changed
          </h1>
          <p className="text-[15px] text-[#CBD5E1]/85 mt-2 leading-relaxed">
            Explore five summers of satellite observations, from 2022 to 2026.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 sm:gap-10 max-w-4xl">
          <div className="border-l border-slate-700/60 pl-4">
            <div className="text-[13px] text-[#CBD5E1]/80">
              Average surface temperature ({year})
            </div>
            <div className="font-display text-[28px] font-medium text-[#E09153] tabular mt-0.5 leading-tight">
              <span className="font-mono">
                {summary.avgTemp != null ? `${summary.avgTemp.toFixed(2)}°C` : "—"}
              </span>
            </div>
            <div className="text-[12px] text-[#94A3B8] mt-1">
              Unweighted mean across 225 wards
            </div>
          </div>

          <div className="border-l border-slate-700/60 pl-4">
            <div className="text-[13px] text-[#CBD5E1]/80">
              Change vs. {compareYear}
            </div>
            <div
              className={`font-display text-[28px] font-medium tabular mt-0.5 leading-tight ${
                summary.delta == null || Math.abs(summary.delta) < 0.01
                  ? "text-[#CBD5E1]"
                  : summary.delta > 0
                    ? "text-[#D97736]"
                    : "text-[#6FA8C8]"
              }`}
            >
              <span className="font-mono">
                {summary.delta != null
                  ? `${summary.delta > 0 ? "+" : ""}${summary.delta.toFixed(2)}°C`
                  : "—"}
              </span>
            </div>
            <div className="text-[12px] text-[#94A3B8] mt-1">
              Seasonal difference, March–May
            </div>
          </div>

          <div className="border-l border-slate-700/60 pl-4">
            <div className="text-[13px] text-[#CBD5E1]/80">
              Hottest ward ({year})
            </div>
            {summary.hottest ? (
              <button
                type="button"
                onClick={() => setSelectedId(summary.hottest!.ward_id)}
                className="text-left group mt-0.5"
              >
                <div className="font-display text-[22px] sm:text-[24px] font-medium text-[#F1F5F9] group-hover:text-[#54D6F5] transition-colors leading-tight">
                  {summary.hottest.ward_name}
                </div>
                <div className="text-[12px] font-mono text-[#E09153] tabular mt-1">
                  {summary.hottest.lst.toFixed(2)}°C surface temperature
                </div>
              </button>
            ) : (
              <div className="font-display text-[24px] text-[#94A3B8] mt-0.5">—</div>
            )}
          </div>
        </div>
      </header>

      {/* Visualization modes + elegant horizontal 2022–2026 timeline */}
      <section aria-label="Time and layer controls" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div role="tablist" aria-label="Map layer" className="flex flex-wrap items-center gap-5">
            {MODE_OPTIONS.map((opt) => {
              const active = mode === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(opt.key)}
                  className={`pb-2 text-[14px] font-sans transition-colors border-b-2 ${
                    active
                      ? "text-[#F1F5F9] border-[#54D6F5] font-medium"
                      : "text-[#94A3B8] border-transparent hover:text-[#CBD5E1]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Comparison year control (relevant to difference mode, header delta, and rankings) */}
          <div className="flex items-center gap-2.5 text-[13px] text-[#CBD5E1]">
            <label htmlFor="compare-year">Compare against</label>
            <select
              id="compare-year"
              value={compareYear}
              onChange={(e) => setCompareYear(Number(e.target.value))}
              className="bg-[#07152B] border border-slate-700/80 text-[#F1F5F9] font-mono text-[13px] px-2.5 py-1 focus:border-[#54D6F5] outline-none"
            >
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Horizontal 2022–2026 Timeline */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
          <div
            className={`relative flex items-center justify-between max-w-xl w-full transition-opacity duration-300 ${
              isMultiYearMode ? "opacity-45" : "opacity-100"
            }`}
            aria-label="Summer season timeline"
          >
            <div className="absolute left-3 right-3 top-[9px] h-px bg-slate-700/80" aria-hidden="true" />
            {YEARS.map((y) => {
              const active = !isMultiYearMode && year === y;
              const isCmp = !isMultiYearMode && compareYear === y && y !== year;
              return (
                <button
                  key={y}
                  type="button"
                  disabled={isMultiYearMode}
                  onClick={() => setYear(y)}
                  className="relative z-10 flex flex-col items-center gap-2 group focus:outline-none disabled:cursor-not-allowed"
                  aria-pressed={active}
                >
                  <span
                    className={`w-4 h-4 rounded-full border transition-all duration-300 ${
                      active
                        ? "bg-[#54D6F5] border-[#54D6F5] scale-110 shadow-[0_0_0_4px_rgba(84,214,245,0.16)]"
                        : isCmp
                          ? "bg-[#07152B] border-[#CBD5E1]"
                          : "bg-[#030711] border-slate-600 group-hover:border-[#CBD5E1]"
                    }`}
                  />
                  <span
                    className={`font-mono text-[13px] tabular transition-colors ${
                      active
                        ? "text-[#F1F5F9] font-medium"
                        : "text-[#94A3B8] group-hover:text-[#CBD5E1]"
                    }`}
                  >
                    {y}
                  </span>
                </button>
              );
            })}
          </div>

          {isMultiYearMode ? (
            <div className="flex flex-wrap items-center gap-3 text-[13px] text-[#CBD5E1]">
              <span className="text-[#94A3B8]">Five-year aggregate (2022–2026):</span>
              <div className="inline-flex border border-slate-700/80 p-0.5">
                <button
                  type="button"
                  onClick={() => setHotspotMethod("pooled")}
                  className={`px-2.5 py-1 text-[12px] transition-colors ${
                    hotspotMethod === "pooled"
                      ? "bg-[#54D6F5]/16 text-[#F1F5F9]"
                      : "text-[#94A3B8] hover:text-[#F1F5F9]"
                  }`}
                >
                  Pooled scenes
                </button>
                <button
                  type="button"
                  onClick={() => setHotspotMethod("balanced")}
                  className={`px-2.5 py-1 text-[12px] transition-colors ${
                    hotspotMethod === "balanced"
                      ? "bg-[#54D6F5]/16 text-[#F1F5F9]"
                      : "text-[#94A3B8] hover:text-[#F1F5F9]"
                  }`}
                >
                  Year-balanced
                </button>
              </div>
            </div>
          ) : (
            <p className="text-[12px] text-[#94A3B8]">
              {mode === "change"
                ? `Showing ${year} minus ${compareYear} ward differences`
                : `Showing March–May ${year} ward observations`}
            </p>
          )}
        </div>
      </section>

      {/* Main balanced two-column workspace (~60% map / ~40% trend chart & insight) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Map (~60%) */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          <div className="relative w-full h-[500px] sm:h-[540px] border border-slate-800/80 bg-[#050C18] overflow-hidden">
            {geoLoading || histLoading || !geojson ? (
              <LoadingState label="Loading historical ward observations…" />
            ) : (
              <>
                <BengaluruMap2D
                  geojson={geojson}
                  selectedWardId={selectedId}
                  onSelectWard={setSelectedId}
                  customValues={mapValues}
                  customStops={legend.stops}
                  missingColor={MISSING_DATA_COLOR}
                  customFormatter={(val) => formatMapValue(val)}
                  heightClass="h-full w-full"
                />

                {/* Compact persistent legend */}
                <div className="absolute bottom-4 left-4 z-10 hairline-panel px-3.5 py-2.5 max-w-[310px]">
                  <div className="flex items-baseline justify-between gap-3 mb-1.5">
                    <span className="text-[12px] font-medium text-[#F1F5F9]">{legend.title}</span>
                    <span className="text-[11px] font-mono text-[#CBD5E1]/80 whitespace-nowrap">
                      {legend.unit}
                    </span>
                  </div>
                  <div
                    className="h-2 w-full rounded-[1px]"
                    style={{ background: buildLinearGradient(legend.stops) }}
                  />
                  <div className="flex justify-between mt-1 text-[11px] font-mono text-[#CBD5E1]/80 tabular">
                    {legend.ticks.map((t) => (
                      <span key={t}>{t}</span>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-[#94A3B8]">
                    <span
                      className="inline-block w-2.5 h-2.5 border border-slate-600 shrink-0"
                      style={{ backgroundColor: MISSING_DATA_COLOR }}
                    />
                    <span>No data</span>
                  </div>
                </div>
              </>
            )}
          </div>
          <p className="text-[12px] text-[#94A3B8] leading-relaxed">{legend.note}</p>
        </div>

        {/* Right: Temperature trend chart + dynamic insight (~40%) */}
        <div className="lg:col-span-5 flex flex-col gap-6 pt-1">
          <div>
            <h2 className="font-display text-[20px] font-medium text-[#F1F5F9]">
              Seasonal temperature record (2022–2026)
            </h2>
            <p className="text-[13px] text-[#94A3B8] mt-1">
              Citywide satellite surface temperature compared with regional daily maximum air temperature.
            </p>

            <div className="h-[260px] w-full mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={trendSeries}
                  margin={{ top: 10, right: 16, left: -12, bottom: 4 }}
                >
                  <CartesianGrid
                    stroke="rgba(148,163,184,0.12)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="year"
                    stroke="#94A3B8"
                    fontSize={12}
                    tickLine={false}
                    axisLine={{ stroke: "#334155" }}
                    label={{
                      value: "Summer season (March–May)",
                      position: "insideBottom",
                      offset: -2,
                      fill: "#94A3B8",
                      fontSize: 11,
                    }}
                  />
                  <YAxis
                    stroke="#94A3B8"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    domain={[28, 42]}
                    unit="°"
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#07152B",
                      border: "1px solid rgba(148,163,184,0.35)",
                      fontSize: 12,
                      color: "#F1F5F9",
                    }}
                    formatter={(val: any, name: any) => [`${Number(val).toFixed(2)}°C`, name]}
                  />
                  <Legend
                    wrapperStyle={{ fontSize: 12, paddingTop: 10 }}
                    iconType="plainline"
                  />
                  {!isMultiYearMode && (
                    <ReferenceLine
                      x={year}
                      stroke="rgba(84,214,245,0.45)"
                      strokeDasharray="3 3"
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="surface_lst"
                    name="Surface temperature (Landsat, ward mean)"
                    stroke="#D97736"
                    strokeWidth={2.3}
                    dot={(props: any) => {
                      const isSel = !isMultiYearMode && props.payload.year === year;
                      return (
                        <circle
                          key={`lst-${props.payload.year}`}
                          cx={props.cx}
                          cy={props.cy}
                          r={isSel ? 6 : 3.5}
                          fill={isSel ? "#54D6F5" : "#D97736"}
                          stroke={isSel ? "#F1F5F9" : "#030711"}
                          strokeWidth={isSel ? 1.5 : 1}
                        />
                      );
                    }}
                    activeDot={{ r: 6 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="air_tmax"
                    name="Regional 2 m air max (ERA5-Land)"
                    stroke="#6FA8C8"
                    strokeWidth={1.8}
                    strokeDasharray="5 4"
                    dot={{ r: 3, fill: "#6FA8C8" }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Concise dynamically generated insight */}
          {insightText && (
            <div className="border-t border-slate-800/80 pt-5">
              <h3 className="text-[13px] font-medium text-[#F1F5F9] mb-1.5">
                Key observation
              </h3>
              <p className="text-[14px] text-[#CBD5E1] leading-relaxed">
                {insightText}
              </p>
            </div>
          )}

          {/* Contextual selected ward inline readout */}
          {selectedWardInfo && (
            <div className="border-t border-slate-800/80 pt-5 flex flex-col gap-2">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[12px] text-[#94A3B8]">
                    Selected ward · Ward {selectedWardInfo.ward_id}
                  </div>
                  <div className="font-display text-[20px] font-medium text-[#F1F5F9]">
                    {selectedWardInfo.ward_name}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  aria-label="Clear selected ward"
                  className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="font-mono text-[14px] text-[#54D6F5] tabular">
                {formatMapValue(selectedWardInfo.val)}
              </div>
              <button
                type="button"
                onClick={() => navigate(`/ward-explorer?ward=${selectedWardInfo.ward_id}`)}
                className="self-start inline-flex items-center gap-1.5 text-[13px] text-[#CBD5E1] hover:text-[#54D6F5] transition-colors mt-1"
              >
                Open full ward profile <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Single unified ward ranking component with 4 tabs */}
      <section aria-label="Ward rankings" className="border-t border-slate-800/80 pt-8 flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-[22px] font-medium text-[#F1F5F9]">
              Ward rankings
            </h2>
            <p className="text-[13px] text-[#94A3B8] mt-0.5">
              {rankingTab === "hottest" || rankingTab === "coolest"
                ? `March–May ${year} ward-level surface temperature`
                : `Change in ward surface temperature (${year} minus ${compareYear})`}
            </p>
          </div>

          <div role="tablist" aria-label="Ranking category" className="flex flex-wrap gap-5">
            {[
              { k: "hottest", l: "Hottest wards" },
              { k: "coolest", l: "Coolest wards" },
              { k: "increase", l: "Largest temperature increase" },
              { k: "decrease", l: "Largest temperature decrease" },
            ].map((t) => {
              const active = rankingTab === t.k;
              return (
                <button
                  key={t.k}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setRankingTab(t.k as RankingTab);
                    setShowMoreRanks(false);
                  }}
                  className={`pb-1.5 text-[13px] font-sans transition-colors border-b-2 ${
                    active
                      ? "text-[#F1F5F9] border-[#54D6F5] font-medium"
                      : "text-[#94A3B8] border-transparent hover:text-[#CBD5E1]"
                  }`}
                >
                  {t.l}
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[14px]">
            <thead>
              <tr className="text-[12px] text-[#94A3B8] border-b border-slate-800">
                <th className="py-2.5 text-left font-normal w-12">Rank</th>
                <th className="py-2.5 text-left font-normal">Ward</th>
                <th className="py-2.5 text-right font-normal">Surface temp. ({year})</th>
                <th className="py-2.5 text-right font-normal">Change vs. {compareYear}</th>
                <th className="py-2.5 text-right font-normal w-36">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {visibleRanks.map((row, idx) => {
                const isSel = selectedId === row.ward_id;
                const dSign = row.delta != null && row.delta > 0 ? "+" : "";
                return (
                  <tr
                    key={row.ward_id}
                    onClick={() => setSelectedId(row.ward_id)}
                    className={`cursor-pointer transition-colors ${
                      isSel ? "bg-[#54D6F5]/10" : "hover:bg-[#103C80]/15"
                    }`}
                  >
                    <td className="py-3 font-mono text-[13px] text-[#94A3B8] tabular">{idx + 1}</td>
                    <td className="py-3 text-[#F1F5F9] font-medium">
                      {row.ward_name}
                      <span className="ml-2 text-[12px] font-normal text-[#94A3B8]">
                        Ward {row.ward_id}
                      </span>
                    </td>
                    <td className="py-3 text-right font-mono text-[13px] text-[#E09153] tabular">
                      {Number.isFinite(row.lst) ? `${row.lst.toFixed(2)}°C` : "No data"}
                    </td>
                    <td
                      className={`py-3 text-right font-mono text-[13px] tabular ${
                        row.delta == null
                          ? "text-[#94A3B8]"
                          : row.delta > 0
                            ? "text-[#D97736]"
                            : "text-[#6FA8C8]"
                      }`}
                    >
                      {row.delta != null ? `${dSign}${row.delta.toFixed(2)}°C` : "—"}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/ward-explorer?ward=${row.ward_id}`);
                        }}
                        className="inline-flex items-center gap-1 text-[13px] text-[#CBD5E1] hover:text-[#54D6F5] transition-colors"
                      >
                        View profile <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {rankingRows.length > 5 && (
          <button
            type="button"
            onClick={() => setShowMoreRanks((s) => !s)}
            className="self-start text-[13px] text-[#CBD5E1] hover:text-[#54D6F5] border-b border-slate-700 hover:border-[#54D6F5] pb-0.5 transition-colors"
          >
            {showMoreRanks ? "Show top 5" : "Show top 15 wards"}
          </button>
        )}
      </section>

      {/* Secondary expandable sections */}
      <section className="border-t border-slate-800/80 pt-4 flex flex-col divide-y divide-slate-800/80">
        {/* Meteorological context */}
        <div className="py-4">
          <button
            type="button"
            aria-expanded={showMetContext}
            onClick={() => setShowMetContext((s) => !s)}
            className="w-full flex items-center justify-between text-left py-1 group"
          >
            <div>
              <span className="font-display text-[17px] font-medium text-[#F1F5F9] group-hover:text-[#54D6F5] transition-colors">
                Meteorological context (ERA5-Land, 2022–2026)
              </span>
              <span className="block text-[13px] text-[#94A3B8] mt-0.5">
                Citywide precipitation, humidity, wind, and solar radiation for regional background only
              </span>
            </div>
            {showMetContext ? (
              <ChevronUp className="w-4 h-4 text-[#94A3B8]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#94A3B8]" />
            )}
          </button>

          {showMetContext && (
            <div className="pt-5 grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
              <div className="h-[210px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trendSeries}>
                    <CartesianGrid stroke="rgba(148,163,184,0.1)" vertical={false} />
                    <XAxis dataKey="year" stroke="#94A3B8" fontSize={12} tickLine={false} />
                    <YAxis stroke="#94A3B8" fontSize={12} tickLine={false} axisLine={false} unit=" mm" />
                    <Tooltip
                      contentStyle={{
                        background: "#07152B",
                        border: "1px solid rgba(148,163,184,0.35)",
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="precip_mm" name="March–May rainfall (mm)" fill="#6FA8C8" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px] font-mono tabular">
                  <thead>
                    <tr className="text-[12px] font-sans text-[#94A3B8] border-b border-slate-800">
                      <th className="py-2 text-left font-normal">Year</th>
                      <th className="py-2 text-right font-normal">Rainfall</th>
                      <th className="py-2 text-right font-normal">Humidity</th>
                      <th className="py-2 text-right font-normal">Solar rad.</th>
                      <th className="py-2 text-right font-normal">Wind</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {trendSeries.map((row) => (
                      <tr key={row.year}>
                        <td className="py-2 text-[#F1F5F9]">{row.year}</td>
                        <td className="py-2 text-right text-[#6FA8C8]">{row.precip_mm} mm</td>
                        <td className="py-2 text-right text-[#CBD5E1]">{row.rh_pct}%</td>
                        <td className="py-2 text-right text-[#CBD5E1]">{row.solar_mj} MJ/m²</td>
                        <td className="py-2 text-right text-[#CBD5E1]">{row.wind_ms} m/s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-[12px] font-sans text-[#94A3B8] mt-3 leading-relaxed">
                  ERA5-Land (~11.1 km grid spacing) provides coarse regional weather context and is not an independent ward-level measurement.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Advanced methodology & sensitivity */}
        <div className="py-4">
          <button
            type="button"
            aria-expanded={showSensitivity}
            onClick={() => setShowSensitivity((s) => !s)}
            className="w-full flex items-center justify-between text-left py-1 group"
          >
            <div>
              <span className="font-display text-[17px] font-medium text-[#F1F5F9] group-hover:text-[#54D6F5] transition-colors">
                Scene-coverage sensitivity &amp; methodology
              </span>
              <span className="block text-[13px] text-[#94A3B8] mt-0.5">
                How persistent hotspot rankings behave across 70%, 80%, and 90% coverage thresholds
              </span>
            </div>
            {showSensitivity ? (
              <ChevronUp className="w-4 h-4 text-[#94A3B8]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#94A3B8]" />
            )}
          </button>

          {showSensitivity && (
            <div className="pt-5 flex flex-col gap-4 max-w-2xl">
              <table className="w-full text-[13px] font-mono tabular">
                <thead>
                  <tr className="text-[12px] font-sans text-[#94A3B8] border-b border-slate-800">
                    <th className="py-2 text-left font-normal">Threshold</th>
                    <th className="py-2 text-right font-normal">Retained scenes</th>
                    <th className="py-2 text-right font-normal">Scenes per year</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {sensitivityRows.map((r) => (
                    <tr key={r.label}>
                      <td className="py-2 text-[#F1F5F9] font-sans">{r.label}</td>
                      <td className="py-2 text-right text-[#CBD5E1]">{r.scenes}</td>
                      <td className="py-2 text-right text-[#94A3B8]">
                        {r.minYear}–{r.maxYear}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[13px] text-[#CBD5E1] leading-relaxed">
                Top-10 persistent hotspot membership is identical across all six tested combinations of coverage threshold (70%, 80%, 90%) and aggregation method (pooled vs. year-balanced).
              </p>
              <Link
                to="/scientific-evidence"
                className="self-start inline-flex items-center gap-1.5 text-[13px] text-[#54D6F5] hover:underline"
              >
                Explore full validation &amp; methodology in Scientific Evidence
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
