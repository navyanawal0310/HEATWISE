import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowUpDown,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Columns3,
  RotateCcw,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  useWardDetail,
  useWardGeoJSON,
  useWardHistory,
  useWardInterventions,
  useWards,
} from "@/api/hooks";
import { BengaluruMap2D } from "@/components/BengaluruMap2D";
import { WardSearchSelect } from "@/components/WardSearchSelect";
import { ApiErrorPanel, LoadingState } from "@/components/LoadingState";
import { COMMAND_LAYER_SPECS, MISSING_DATA_COLOR } from "@/utils/commandLayers";
import type { WardDetailResponse, WardInterventionsResponse } from "@/types/api";

// Restrained architectural land-cover palette (no neon/rainbow colors)
const LAND_COVER_CLASSES = [
  { key: "dw_prob_built", label: "Built-up area", color: "#52657A" },
  { key: "dw_prob_trees", label: "Tree cover (satellite-classified)", color: "#2F6B4F" },
  { key: "dw_prob_grass", label: "Grassland", color: "#6F8F6F" },
  { key: "dw_prob_shrub_and_scrub", label: "Shrub and scrub", color: "#8C9674" },
  { key: "dw_prob_crops", label: "Cropland", color: "#B8A56A" },
  { key: "dw_prob_bare", label: "Bare ground", color: "#9C7B5C" },
  { key: "dw_prob_water", label: "Water", color: "#3D6E8F" },
  { key: "dw_prob_flooded_vegetation", label: "Flooded vegetation", color: "#4E7A74" },
];

const EVIDENCE_RANK: Record<string, number> = {
  High: 4,
  Moderate: 3,
  "Low-Moderate": 2,
  Low: 1,
};

function translateIndicatorLabel(key: string): string {
  const map: Record<string, string> = {
    LST_C_mean: "Surface temperature (°C)",
    lst_c_mean: "Surface temperature (°C)",
    ndvi_primary: "Vegetation index (NDVI)",
    S2_NDVI: "Sentinel-2 NDVI",
    NDVI_mean: "Landsat NDVI",
    built_up_fraction: "GHSL built-up fraction",
    dw_prob_built: "Dynamic World built probability",
    dw_prob_trees: "Dynamic World tree probability",
    dw_prob_grass: "Dynamic World grass probability",
    dw_prob_bare: "Dynamic World bare ground probability",
    population_density: "Residential density (residents/km²)",
    estimated_population: "Estimated residents",
    area_km2: "Ward area (km²)",
    hotspot_persistence_pct: "Hotspot persistence (%)",
    osm_major_road_km: "Major road length (km)",
    osm_park_area_km2: "Mapped park area (km²)",
    osm_park_count: "Mapped park count",
    osm_public_facility_count: "Mapped public facilities",
  };
  return map[key] ?? key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatIndicatorValue(key: string, val: unknown): string {
  if (val == null) return "—";
  if (typeof val === "number") {
    if (key.includes("fraction") || key.includes("dw_prob_")) return `${(val * 100).toFixed(1)}%`;
    if (key.includes("population_density") || key.includes("estimated_population")) return Math.round(val).toLocaleString("en-IN");
    if (key.toLowerCase().includes("lst")) return `${val.toFixed(2)}°C`;
    if (key.toLowerCase().includes("ndvi")) return val.toFixed(3);
    if (Number.isInteger(val)) return val.toLocaleString("en-IN");
    return val.toFixed(2);
  }
  return String(val);
}

const FLAG_DESCRIPTIONS: Record<string, string> = {
  NONE: "No automated uncertainty flags were triggered. Observation coverage met screening thresholds, though satellite estimates still carry inherent uncertainty.",
  RECENT_HEAT_VS_HISTORICAL_DIVERGENCE:
    "Recent heat conditions differ from historical hotspot patterns: 2025 surface temperature was relatively high compared with this ward's 2022–2026 hottest-decile frequency.",
  LOW_THERMAL_COVERAGE:
    "Fewer than 80% of ward pixels met the minimum valid satellite observation count during March–May 2025.",
  MODERATE_OBS_COUNT:
    "Mean valid Landsat observation count per pixel was below five scenes, reducing seasonal median stability.",
  HIGH_LANDCOVER_MIXING:
    "Satellite land-cover probabilities are widely split across multiple classes, reflecting mixed urban surfaces and higher classification uncertainty.",
  LOW_S2_COVERAGE:
    "Sentinel-2 cloud-free pixel coverage fell below 90% in this ward during March–May 2025.",
};

function explainFlags(raw: string | undefined | null): string[] {
  if (!raw || raw === "NONE") return [FLAG_DESCRIPTIONS.NONE];
  return raw
    .split("|")
    .map((f) => f.trim())
    .filter(Boolean)
    .map((code) => FLAG_DESCRIPTIONS[code] ?? `Automated screening note: ${code.toLowerCase().replace(/_/g, " ")}.`);
}

function buildWardNarrative(a: Record<string, any>, wardName: string): string {
  const lst = a.LST_C_mean != null ? `${Number(a.LST_C_mean).toFixed(1)}°C` : "unavailable";
  const ndvi = a.ndvi_primary != null ? Number(a.ndvi_primary).toFixed(2) : "unavailable";
  const pop = a.population_density != null ? Math.round(Number(a.population_density)).toLocaleString("en-IN") : "unavailable";
  const hs = a.hotspot_persistence_pct != null ? `${Number(a.hotspot_persistence_pct).toFixed(1)}%` : "unavailable";
  const rank = a.priority_rank != null ? `#${a.priority_rank} of 225` : "unranked";

  const contrib = [
    { label: "surface heat", pts: Number(a.H_contrib_pts ?? 0) },
    { label: "limited vegetation", pts: Number(a.V_contrib_pts ?? 0) },
    { label: "residential population density", pts: Number(a.E_contrib_pts ?? 0) },
  ].sort((x, y) => y.pts - x.pts);

  return `${wardName} ranks ${rank} on the provisional priority index, driven most strongly by ${contrib[0].label} (${contrib[0].pts.toFixed(1)} points). It combines a March–May 2025 mean surface temperature of ${lst}, a vegetation index of ${ndvi}, and an estimated ${pop} residents per km², with ${hs} of clear historical summer scenes (2022–2026) falling in the city's hottest decile.`;
}

function buildComparisonInsight(
  details: WardDetailResponse[]
): string {
  if (details.length < 2) return "";
  const byTemp = [...details].sort(
    (a, b) => Number(b.attributes.LST_C_mean ?? -Infinity) - Number(a.attributes.LST_C_mean ?? -Infinity)
  );
  const byPrio = [...details].sort(
    (a, b) => Number(b.attributes.priority_score ?? -Infinity) - Number(a.attributes.priority_score ?? -Infinity)
  );
  const byPop = [...details].sort(
    (a, b) => Number(b.attributes.population_density ?? -Infinity) - Number(a.attributes.population_density ?? -Infinity)
  );
  const byHs = [...details].sort(
    (a, b) => Number(b.attributes.hotspot_persistence_pct ?? -Infinity) - Number(a.attributes.hotspot_persistence_pct ?? -Infinity)
  );

  const hottest = byTemp[0];
  const highestPrio = byPrio[0];
  const densest = byPop[0];
  const mostPersistent = byHs[0];

  const tempDiff =
    Math.abs(
      Number(byTemp[0].attributes.LST_C_mean ?? 0) -
        Number(byTemp[byTemp.length - 1].attributes.LST_C_mean ?? 0)
    ).toFixed(2);
  const prioDiff =
    Math.abs(
      Number(byPrio[0].attributes.priority_score ?? 0) -
        Number(byPrio[byPrio.length - 1].attributes.priority_score ?? 0)
    ).toFixed(1);

  if (mostPersistent.ward_id !== highestPrio.ward_id) {
    return `${mostPersistent.ward_name} experiences more frequent extreme heat (${Number(mostPersistent.attributes.hotspot_persistence_pct).toFixed(1)}% of clear scenes), whereas ${highestPrio.ward_name} ranks higher for intervention priority by ${prioDiff} points because its residential density (${Math.round(Number(densest.attributes.population_density)).toLocaleString("en-IN")} residents/km²) exposes far more people. This illustrates why recurring thermal hazard and intervention priority are distinct metrics.`;
  }

  return `${highestPrio.ward_name} leads both intervention priority (by ${prioDiff} points) and recurring heat exposure. Across the compared wards, mean 2025 surface temperature spans ${tempDiff}°C (warmest: ${hottest.ward_name}), while ${densest.ward_name} carries the highest residential density.`;
}

export default function WardExplorerPage() {
  const [params] = useSearchParams();
  const { data: wards = [], error: wErr, refetch } = useWards();
  const { data: geojson } = useWardGeoJSON(0.0004);

  const initialPrimary = (() => {
    const rawCmp = params.get("compare");
    if (rawCmp) {
      const first = Number(rawCmp.split(",")[0]);
      if (Number.isInteger(first) && first >= 1 && first <= 225) return first;
    }
    const w = Number(params.get("ward"));
    return Number.isInteger(w) && w >= 1 && w <= 225 ? w : 153;
  })();

  const initialCompareIds = (() => {
    const rawCmp = params.get("compare");
    if (!rawCmp) return [initialPrimary];
    const parsed = rawCmp
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 225)
      .slice(0, 3);
    return parsed.length ? parsed : [initialPrimary];
  })();

  const [selectedId, setSelectedId] = useState<number>(initialPrimary);
  const [compareIds, setCompareIds] = useState<number[]>(initialCompareIds);
  const [compareOpen, setCompareOpen] = useState<boolean>(initialCompareIds.length > 1);
  const [mapResetKey, setMapResetKey] = useState<number>(0);
  const [showMethod, setShowMethod] = useState<boolean>(false);
  const [showAllInterventions, setShowAllInterventions] = useState<boolean>(false);
  const [expandedIvKey, setExpandedIvKey] = useState<string | null>(null);
  const [ivSort, setIvSort] = useState<{
    col: "name" | "suitability" | "capacity" | "evidence";
    dir: "asc" | "desc";
  }>({ col: "suitability", dir: "desc" });
  const [showTechnical, setShowTechnical] = useState<boolean>(false);

  useEffect(() => {
    const rawCmp = params.get("compare");
    const w = Number(params.get("ward"));
    if (rawCmp) {
      const parsed = rawCmp
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 225)
        .slice(0, 3);
      if (parsed.length) {
        setCompareIds(parsed);
        setSelectedId(parsed[0]);
        setCompareOpen(parsed.length > 1);
      }
    } else if (Number.isInteger(w) && w >= 1 && w <= 225) {
      setSelectedId(w);
      setCompareIds((prev) => (prev.includes(w) ? prev : [w, ...prev.slice(0, 2)]));
    }
  }, [params]);

  const { data: detail, isLoading: detailLoading } = useWardDetail(selectedId);
  const { data: hist } = useWardHistory(selectedId);
  const { data: iv } = useWardInterventions(selectedId);

  // Up to 3 wards for side-by-side comparison (details + leading intervention)
  const cmp1 = useWardDetail(compareOpen ? (compareIds[0] ?? null) : null);
  const cmp2 = useWardDetail(compareOpen ? (compareIds[1] ?? null) : null);
  const cmp3 = useWardDetail(compareOpen ? (compareIds[2] ?? null) : null);
  const cmpIv1 = useWardInterventions(compareOpen ? (compareIds[0] ?? null) : null);
  const cmpIv2 = useWardInterventions(compareOpen ? (compareIds[1] ?? null) : null);
  const cmpIv3 = useWardInterventions(compareOpen ? (compareIds[2] ?? null) : null);

  const compareEntries = useMemo(() => {
    const dList: Array<WardDetailResponse | undefined> = [cmp1.data, cmp2.data, cmp3.data];
    const iList: Array<WardInterventionsResponse | undefined> = [cmpIv1.data, cmpIv2.data, cmpIv3.data];
    return compareIds
      .map((id, idx) => ({ id, detail: dList[idx], iv: iList[idx] }))
      .filter((e): e is { id: number; detail: WardDetailResponse; iv: WardInterventionsResponse | undefined } => Boolean(e.detail));
  }, [compareIds, cmp1.data, cmp2.data, cmp3.data, cmpIv1.data, cmpIv2.data, cmpIv3.data]);

  const landCover = useMemo(() => {
    if (!detail) return [];
    const a = detail.attributes;
    return LAND_COVER_CLASSES.map((c) => ({
      ...c,
      pct: Math.max(0, Number(a[c.key] ?? 0) * 100),
    }))
      .filter((c) => c.pct >= 0.1)
      .sort((x, y) => y.pct - x.pct);
  }, [detail]);

  const addCompare = (id: number) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev;
      return prev.length < 3 ? [...prev, id] : [...prev.slice(1), id];
    });
    setCompareOpen(true);
  };

  const sortedInterventions = useMemo(() => {
    const list = [...(iv?.interventions ?? [])];
    list.sort((x, y) => {
      let diff = 0;
      if (ivSort.col === "name") diff = x.intervention_name.localeCompare(y.intervention_name);
      else if (ivSort.col === "suitability") diff = x.suitability_score - y.suitability_score;
      else if (ivSort.col === "capacity") diff = x.capacity_proxy - y.capacity_proxy;
      else diff = (EVIDENCE_RANK[x.evidence_quality] ?? 0) - (EVIDENCE_RANK[y.evidence_quality] ?? 0);
      return ivSort.dir === "asc" ? diff : -diff;
    });
    return list;
  }, [iv?.interventions, ivSort]);

  if (wErr) {
    return (
      <div className="p-8 max-w-2xl mx-auto">
        <ApiErrorPanel title="Ward Explorer unavailable" error={wErr} onRetry={() => refetch()} />
      </div>
    );
  }

  const a = detail?.attributes ?? {};
  const visibleInterventions = showAllInterventions ? sortedInterventions : sortedInterventions.slice(0, 3);
  const toggleIvSort = (col: "name" | "suitability" | "capacity" | "evidence") => {
    setIvSort((prev) =>
      prev.col === col
        ? { col, dir: prev.dir === "desc" ? "asc" : "desc" }
        : { col, dir: col === "name" ? "asc" : "desc" }
    );
  };
  const flagMessages = explainFlags(a.uncertainty_flags);
  const narrative = detail ? buildWardNarrative(a, detail.ward_name) : "";
  const comparisonInsight = buildComparisonInsight(compareEntries.map((e) => e.detail));

  const priorityFactors = [
    {
      label: "Surface heat",
      pts: Number(a.H_contrib_pts ?? 0),
      maxPts: 45,
      color: "#C85A32",
      detail: a.LST_C_mean != null ? `${Number(a.LST_C_mean).toFixed(2)}°C ward mean surface temperature` : "No temperature data",
    },
    {
      label: "Limited vegetation",
      pts: Number(a.V_contrib_pts ?? 0),
      maxPts: 25,
      color: "#4E8A63",
      detail: a.ndvi_primary != null ? `Vegetation index ${Number(a.ndvi_primary).toFixed(3)} (lower increases score)` : "No vegetation data",
    },
    {
      label: "Residential population density",
      pts: Number(a.E_contrib_pts ?? 0),
      maxPts: 30,
      color: "#6FA8C8",
      detail: a.population_density != null ? `${Math.round(Number(a.population_density)).toLocaleString("en-IN")} estimated residents per km²` : "No population data",
    },
  ];

  const categoryColor = (cat?: string) => {
    const c = (cat || "").toLowerCase();
    if (c === "critical") return "text-[#E28A78]";
    if (c === "high") return "text-[#E09F63]";
    if (c === "moderate") return "text-[#D9C27B]";
    return "text-[#7FB2D4]";
  };

  return (
    <div className="flex-1 w-full max-w-[1480px] mx-auto px-5 sm:px-8 py-8 flex flex-col gap-10">
      {/* Page header */}
      <header className="flex flex-col gap-5 pb-7 border-b border-slate-800/80">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <h1 className="font-display text-[30px] sm:text-[36px] font-medium tracking-[-0.025em] text-[#F1F5F9] leading-[1.12]">
              Understand your ward
            </h1>
            <p className="text-[15px] text-[#CBD5E1]/85 mt-2 leading-relaxed">
              Explore local heat conditions, residential exposure and potential interventions across Bengaluru&apos;s 225 study wards.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <WardSearchSelect
              wards={wards}
              selectedId={selectedId}
              onSelect={(id) => setSelectedId(id)}
              placeholder="Search for a ward…"
              className="w-64 sm:w-72"
            />
            <button
              type="button"
              onClick={() => {
                setCompareIds((prev) => (prev.includes(selectedId) ? prev : [selectedId, ...prev.slice(0, 2)]));
                setCompareOpen((o) => !o);
              }}
              aria-expanded={compareOpen}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-[13px] border transition-colors ${
                compareOpen
                  ? "border-[#54D6F5]/70 bg-[#54D6F5]/12 text-[#F1F5F9]"
                  : "border-slate-700/80 text-[#CBD5E1] hover:border-[#54D6F5]/50 hover:text-[#F1F5F9]"
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              Compare wards{compareIds.length > 1 ? ` (${compareIds.length})` : ""}
            </button>
          </div>
        </div>

        {/* Optional compact comparison panel (supports up to 3 wards) */}
        {compareOpen && (
          <div className="pt-5 border-t border-slate-800/70 flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] text-[#94A3B8] mr-1">
                  Comparing ({compareIds.length}/3):
                </span>
                {compareIds.map((cid) => {
                  const info = wards.find((w) => w.ward_id === cid);
                  return (
                    <span
                      key={cid}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[13px] border border-slate-700/80 bg-[#07152B]/60 text-[#F1F5F9]"
                    >
                      <button type="button" onClick={() => setSelectedId(cid)} className="hover:text-[#54D6F5]">
                        {info?.ward_name ?? `Ward ${cid}`}
                      </button>
                      {compareIds.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove ward ${cid} from comparison`}
                          onClick={() => setCompareIds((prev) => prev.filter((x) => x !== cid))}
                          className="text-[#94A3B8] hover:text-[#F1F5F9]"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
                {compareIds.length < 3 && (
                  <WardSearchSelect
                    wards={wards}
                    onSelect={addCompare}
                    placeholder="Add a ward…"
                    className="w-44"
                  />
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setCompareIds([96, 153]);
                  setSelectedId(153);
                  setCompareOpen(true);
                }}
                className="text-[13px] text-[#54D6F5] hover:underline"
              >
                Example: HAL Airport vs Padarayanapura
              </button>
            </div>

            {compareEntries.length >= 2 && (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-[14px]">
                    <thead>
                      <tr className="text-[12px] text-[#94A3B8] border-b border-slate-800">
                        <th className="py-2 text-left font-normal w-56">Indicator</th>
                        {compareEntries.map((e) => (
                          <th key={e.id} className="py-2 text-right font-medium text-[#F1F5F9]">
                            {e.detail.ward_name}
                            <span className="ml-1.5 font-normal text-[#94A3B8]">#{e.id}</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 tabular">
                      <tr>
                        <td className="py-2.5 text-[#CBD5E1]">Intervention priority (0–100)</td>
                        {compareEntries.map((e) => (
                          <td key={e.id} className="py-2.5 text-right font-mono text-[13px] text-[#F1F5F9]">
                            {Number(e.detail.attributes.priority_score).toFixed(1)} (#{e.detail.attributes.priority_rank})
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2.5 text-[#CBD5E1]">Surface temperature (2025)</td>
                        {compareEntries.map((e) => (
                          <td key={e.id} className="py-2.5 text-right font-mono text-[13px] text-[#E09153]">
                            {Number(e.detail.attributes.LST_C_mean).toFixed(2)}°C
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2.5 text-[#CBD5E1]">Vegetation index (NDVI)</td>
                        {compareEntries.map((e) => (
                          <td key={e.id} className="py-2.5 text-right font-mono text-[13px] text-[#7DA88A]">
                            {Number(e.detail.attributes.ndvi_primary).toFixed(3)}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2.5 text-[#CBD5E1]">Residential density (residents/km²)</td>
                        {compareEntries.map((e) => (
                          <td key={e.id} className="py-2.5 text-right font-mono text-[13px] text-[#CBD5E1]">
                            {Math.round(Number(e.detail.attributes.population_density)).toLocaleString("en-IN")}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2.5 text-[#CBD5E1]">Hotspot persistence (2022–2026)</td>
                        {compareEntries.map((e) => (
                          <td key={e.id} className="py-2.5 text-right font-mono text-[13px] text-[#D99D66]">
                            {Number(e.detail.attributes.hotspot_persistence_pct).toFixed(1)}%
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2.5 text-[#CBD5E1]">Leading intervention</td>
                        {compareEntries.map((e) => (
                          <td key={e.id} className="py-2.5 text-right text-[13px] text-[#54D6F5]">
                            {e.iv?.interventions[0]?.intervention_name ?? "Loading…"}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>

                {comparisonInsight && (
                  <p className="text-[13px] text-[#CBD5E1] leading-relaxed border-l-2 border-slate-700 pl-3.5 max-w-4xl">
                    {comparisonInsight}
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </header>

      {detailLoading || !detail ? (
        <LoadingState label="Loading ward details…" />
      ) : (
        <>
          {/* Hero Ward Overview + Integrated Ward Locator Map */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 flex flex-col gap-6">
              <div>
                <div className="text-[13px] text-[#94A3B8]">
                  Ward {detail.ward_id} · Rank{" "}
                  <span className="font-mono text-[#F1F5F9]">#{a.priority_rank}</span> of 225 ·{" "}
                  <span className={categoryColor(a.priority_category)}>
                    {a.priority_category} priority
                  </span>
                </div>
                <h2 className="font-display text-[34px] sm:text-[42px] font-medium tracking-[-0.025em] text-[#F1F5F9] leading-[1.08] mt-1">
                  {detail.ward_name}
                </h2>
                <p className="text-[15px] text-[#CBD5E1] leading-relaxed mt-4 max-w-2xl">
                  {narrative}
                </p>
              </div>

              {/* Clean open metric grid (no boxed cards) */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-8 gap-y-6 pt-5 border-t border-slate-800/80">
                <div>
                  <div className="text-[13px] text-[#94A3B8]">Priority score</div>
                  <div className="font-mono text-[26px] font-medium text-[#F1F5F9] tabular mt-0.5">
                    {Number(a.priority_score).toFixed(1)}
                    <span className="text-[14px] text-[#94A3B8] font-normal"> / 100</span>
                  </div>
                </div>
                <div>
                  <div className="text-[13px] text-[#94A3B8]">Surface temperature</div>
                  <div className="font-mono text-[26px] font-medium text-[#E09153] tabular mt-0.5">
                    {Number(a.LST_C_mean).toFixed(2)}°C
                  </div>
                </div>
                <div>
                  <div className="text-[13px] text-[#94A3B8]">Estimated residents</div>
                  <div className="font-mono text-[26px] font-medium text-[#F1F5F9] tabular mt-0.5">
                    {Math.round(Number(a.estimated_population)).toLocaleString("en-IN")}
                  </div>
                </div>
                <div>
                  <div className="text-[13px] text-[#94A3B8]">Vegetation index</div>
                  <div className="font-mono text-[22px] font-medium text-[#7DA88A] tabular mt-0.5">
                    {Number(a.ndvi_primary).toFixed(3)}
                  </div>
                </div>
                <div>
                  <div className="text-[13px] text-[#94A3B8]">Residential density</div>
                  <div className="font-mono text-[22px] font-medium text-[#7FB2D4] tabular mt-0.5">
                    {Math.round(Number(a.population_density)).toLocaleString("en-IN")}
                    <span className="text-[12px] text-[#94A3B8] font-sans font-normal"> / km²</span>
                  </div>
                </div>
                <div>
                  <div className="text-[13px] text-[#94A3B8]">Ward area</div>
                  <div className="font-mono text-[22px] font-medium text-[#CBD5E1] tabular mt-0.5">
                    {Number(a.area_km2).toFixed(2)}
                    <span className="text-[12px] text-[#94A3B8] font-sans font-normal"> km²</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Integrated ward locator map */}
            <div className="lg:col-span-5 flex flex-col gap-2">
              <div className="relative w-full h-[380px] sm:h-[420px] border border-slate-800/80 bg-[#050C18] overflow-hidden">
                {geojson ? (
                  <>
                    <BengaluruMap2D
                      key={mapResetKey}
                      geojson={geojson}
                      layer="priority"
                      customStops={COMMAND_LAYER_SPECS.priority.stops}
                      missingColor={MISSING_DATA_COLOR}
                      selectedWardId={selectedId}
                      onSelectWard={(id) => setSelectedId(id)}
                      customFormatter={(val, props) =>
                        `Priority ${Number(val ?? props.priority_score).toFixed(1)} · Surface temp ${Number(props.LST_C_mean).toFixed(1)}°C`
                      }
                      heightClass="h-full w-full"
                    />
                    <button
                      type="button"
                      onClick={() => setMapResetKey((k) => k + 1)}
                      aria-label="Reset map view"
                      title="Reset map view"
                      className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] bg-[#07152B]/90 border border-slate-700/80 text-[#CBD5E1] hover:text-[#54D6F5] hover:border-[#54D6F5]/50 transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset map
                    </button>
                  </>
                ) : (
                  <LoadingState label="Loading ward map…" />
                )}
              </div>
              <p className="text-[12px] text-[#94A3B8]">
                Click any ward on the map to inspect it. Colours show intervention priority across the historical 2023 BBMP 225-ward geography.
              </p>
            </div>
          </section>

          {/* Priority score breakdown */}
          <section className="border-t border-slate-800/80 pt-8 flex flex-col gap-5">
            <div className="flex flex-wrap items-baseline justify-between gap-4">
              <div>
                <h2 className="font-display text-[22px] font-medium text-[#F1F5F9]">
                  Why this ward ranks here
                </h2>
                <p className="text-[14px] text-[#94A3B8] mt-1">
                  Actual weighted contribution of each factor toward the {Number(a.priority_score).toFixed(1)} / 100 intervention priority score.
                </p>
              </div>
              <button
                type="button"
                aria-expanded={showMethod}
                onClick={() => setShowMethod((s) => !s)}
                className="inline-flex items-center gap-1.5 text-[13px] text-[#CBD5E1] hover:text-[#54D6F5] transition-colors"
              >
                How this score is calculated
                {showMethod ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-1">
              {priorityFactors.map((f) => {
                const pct = Math.max(0, Math.min(100, (f.pts / f.maxPts) * 100));
                return (
                  <div key={f.label} className="flex flex-col gap-2">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[14px] font-medium text-[#F1F5F9]">{f.label}</span>
                      <span className="font-mono text-[13px] text-[#CBD5E1] tabular">
                        {f.pts.toFixed(1)} / {f.maxPts} pts
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-800/90 overflow-hidden">
                      <div
                        className="h-full transition-all duration-500"
                        style={{ width: `${pct}%`, backgroundColor: f.color }}
                      />
                    </div>
                    <p className="text-[12px] text-[#94A3B8] leading-snug">{f.detail}</p>
                  </div>
                );
              })}
            </div>

            {showMethod && (
              <div className="text-[13px] text-[#CBD5E1] leading-relaxed border-l-2 border-slate-700 pl-4 max-w-3xl">
                Each indicator is normalized across all 225 wards using 2nd–98th percentile clipping onto a 0–1 scale, then combined with provisional planning weights: 45% surface heat (maximum 45 points), 25% limited vegetation (maximum 25 points), and 30% residential population density (maximum 30 points). Population density reflects residential exposure rather than individual health vulnerability, and this index is not a medical or mortality risk score.
              </div>
            )}
          </section>

          {/* Historical conditions and land cover */}
          <section className="border-t border-slate-800/80 pt-8 grid grid-cols-1 lg:grid-cols-2 gap-10">
            {/* Historical surface temperature */}
            <div className="flex flex-col gap-3">
              <div>
                <h2 className="font-display text-[22px] font-medium text-[#F1F5F9]">
                  Historical surface temperature
                </h2>
                <p className="text-[13px] text-[#94A3B8] mt-1">
                  March–May seasonal median observations from Landsat 8/9 (2022–2026). Surface temperature differs from 2 m air temperature.
                </p>
              </div>
              <div className="h-[240px] w-full mt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={hist?.records ?? []}
                    margin={{ top: 10, right: 16, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid stroke="rgba(148,163,184,0.12)" vertical={false} />
                    <XAxis
                      dataKey="year"
                      stroke="#94A3B8"
                      fontSize={12}
                      tickLine={false}
                      axisLine={{ stroke: "#334155" }}
                    />
                    <YAxis
                      stroke="#94A3B8"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                      domain={["auto", "auto"]}
                      unit="°"
                    />
                    <Tooltip
                      contentStyle={{
                        background: "#07152B",
                        border: "1px solid rgba(148,163,184,0.35)",
                        fontSize: 12,
                        color: "#F1F5F9",
                      }}
                      formatter={(val: any) => [`${Number(val).toFixed(2)}°C`, "Surface temp."]}
                    />
                    <Line
                      type="linear"
                      dataKey="lst_c"
                      name="Surface temperature"
                      stroke="#D97736"
                      strokeWidth={2}
                      dot={{ r: 4.5, fill: "#D97736", stroke: "#030711", strokeWidth: 1.5 }}
                      activeDot={{ r: 6, fill: "#54D6F5" }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Restrained land-cover composition */}
            <div className="flex flex-col gap-4">
              <div>
                <h2 className="font-display text-[22px] font-medium text-[#F1F5F9]">
                  Land-cover composition (2025)
                </h2>
                <p className="text-[13px] text-[#94A3B8] mt-1">
                  Mean class probabilities from Google Dynamic World (10 m Sentinel-2 optical model). Satellite-classified tree cover is distinct from field-measured canopy coverage.
                </p>
              </div>

              {/* Single clean stacked composition bar */}
              <div className="h-5 w-full flex overflow-hidden border border-slate-800" aria-label="2025 land-cover composition bar">
                {landCover.map((c) => (
                  <div
                    key={c.key}
                    style={{ width: `${c.pct}%`, backgroundColor: c.color }}
                    title={`${c.label}: ${c.pct.toFixed(1)}%`}
                  />
                ))}
              </div>

              {/* Readable category breakdown list */}
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2.5 pt-1 text-[13px]">
                {landCover.map((c) => (
                  <div key={c.key} className="flex items-center justify-between gap-2 border-b border-slate-800/50 pb-1.5">
                    <dt className="flex items-center gap-2 text-[#CBD5E1] min-w-0">
                      <span
                        className="w-2.5 h-2.5 shrink-0"
                        style={{ backgroundColor: c.color }}
                      />
                      <span className="truncate">{c.label}</span>
                    </dt>
                    <dd className="font-mono text-[12px] text-[#F1F5F9] tabular shrink-0">
                      {c.pct.toFixed(1)}%
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          {/* Recommended interventions — compact sortable administrative table */}
          <section className="border-t border-slate-800/80 pt-7 flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-[22px] font-medium text-[#F1F5F9]">
                  What could help this ward?
                </h2>
                <p className="text-[13px] text-[#94A3B8] mt-1">
                  Suitability scores indicate contextual fit, not predicted temperature reductions. Estimated capacities are unverified planning proxies.
                </p>
              </div>
              <Link
                to={`/intervention-lab?ward=${selectedId}`}
                className="inline-flex items-center gap-1.5 text-[13px] text-[#54D6F5] hover:underline"
              >
                Open in Intervention Lab <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="overflow-x-auto border-t border-b border-slate-800/80">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-[12px] text-[#94A3B8] border-b border-slate-800/80">
                    <th className="py-2.5 pr-3 text-left font-normal">
                      <button
                        type="button"
                        onClick={() => toggleIvSort("name")}
                        className="inline-flex items-center gap-1 hover:text-[#F1F5F9]"
                      >
                        Intervention <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right font-normal">
                      <button
                        type="button"
                        onClick={() => toggleIvSort("suitability")}
                        className="inline-flex items-center gap-1 hover:text-[#F1F5F9] ml-auto"
                      >
                        Suitability <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right font-normal">
                      <button
                        type="button"
                        onClick={() => toggleIvSort("capacity")}
                        className="inline-flex items-center gap-1 hover:text-[#F1F5F9] ml-auto"
                      >
                        Estimated Capacity <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-left font-normal">
                      <button
                        type="button"
                        onClick={() => toggleIvSort("evidence")}
                        className="inline-flex items-center gap-1 hover:text-[#F1F5F9]"
                      >
                        Evidence <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 pl-3 text-right font-normal">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 tabular-nums">
                  {visibleInterventions.flatMap((item) => {
                    const isExpanded = expandedIvKey === item.intervention_type;
                    const capText =
                      item.capacity_proxy >= 50
                        ? Math.round(item.capacity_proxy).toLocaleString("en-IN")
                        : item.capacity_proxy.toFixed(1);
                    const unitText = item.capacity_unit.replace(" (proxy)", "").replace(" proxy", "");
                    const indicatorEntries = Object.entries(item.supporting_indicators ?? {});
                    const rows = [
                      <tr
                        key={item.intervention_type}
                        className={`transition-colors ${isExpanded ? "bg-[#07152B]/65" : "hover:bg-slate-800/35"}`}
                      >
                        <td className="py-2.5 pr-3">
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedIvKey((cur) =>
                                cur === item.intervention_type ? null : item.intervention_type
                              )
                            }
                            className="inline-flex items-center gap-2 text-left text-[#F1F5F9] font-medium hover:text-[#54D6F5] transition-colors"
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                            )}
                            <span>{item.intervention_name}</span>
                          </button>
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#54D6F5] font-medium">
                          {item.suitability_score.toFixed(1)}
                          <span className="text-[11px] text-[#94A3B8] font-normal"> / 100</span>
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#CBD5E1]">
                          {capText} <span className="text-[#94A3B8] text-[12px]">{unitText}</span>
                        </td>
                        <td className="py-2.5 px-3 text-[#CBD5E1]">{item.evidence_quality}</td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                          <Link
                            to={`/intervention-lab?ward=${selectedId}&intervention=${encodeURIComponent(item.intervention_type)}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] border border-slate-700/80 text-[#CBD5E1] hover:border-[#54D6F5] hover:text-[#F1F5F9] transition-colors"
                          >
                            Plan <ArrowUpRight className="w-3 h-3" />
                          </Link>
                        </td>
                      </tr>,
                    ];

                    if (isExpanded) {
                      rows.push(
                        <tr key={`${item.intervention_type}-detail`} className="bg-[#040A15]">
                          <td colSpan={5} className="px-4 py-4 border-t border-slate-800/50">
                            <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_1fr] gap-5 text-[13px]">
                              <div className="flex flex-col gap-2">
                                <div className="text-[12px] text-[#94A3B8]">Why this intervention fits</div>
                                <p className="text-[#CBD5E1] leading-relaxed">{item.rationale}</p>
                                <p className="text-[12px] text-[#94A3B8] leading-relaxed">
                                  <span className="text-[#CBD5E1]">Key site considerations:</span> {item.constraints}
                                </p>
                              </div>
                              {indicatorEntries.length > 0 && (
                                <div className="flex flex-col gap-1.5">
                                  <div className="text-[12px] text-[#94A3B8]">Supporting ward indicators</div>
                                  <dl className="divide-y divide-slate-800/60 text-[12px]">
                                    {indicatorEntries.map(([k, v]) => (
                                      <div key={k} className="py-1 flex justify-between gap-3">
                                        <dt className="text-[#94A3B8]">{translateIndicatorLabel(k)}</dt>
                                        <dd className="text-[#F1F5F9] tabular-nums">{formatIndicatorValue(k, v)}</dd>
                                      </div>
                                    ))}
                                  </dl>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    }
                    return rows;
                  })}
                </tbody>
              </table>
            </div>

            {sortedInterventions.length > 3 && (
              <button
                type="button"
                onClick={() => setShowAllInterventions((s) => !s)}
                className="self-start text-[13px] text-[#CBD5E1] hover:text-[#54D6F5] border-b border-slate-700 hover:border-[#54D6F5] pb-0.5 transition-colors"
              >
                {showAllInterventions
                  ? "Show top 3 recommendations"
                  : `View all ${sortedInterventions.length} recommendations`}
              </button>
            )}
          </section>

          {/* Expandable advanced technical details */}
          <section className="border-t border-slate-800/80 pt-5 pb-4">
            <button
              type="button"
              aria-expanded={showTechnical}
              onClick={() => setShowTechnical((s) => !s)}
              className="w-full flex items-center justify-between text-left py-2 group"
            >
              <div>
                <span className="font-display text-[18px] font-medium text-[#F1F5F9] group-hover:text-[#54D6F5] transition-colors">
                  Technical details &amp; data quality
                </span>
                <span className="block text-[13px] text-[#94A3B8] mt-0.5">
                  Thermal percentiles, spectral indices, built-up definitions, hotspot history, infrastructure proxies, and uncertainty notes
                </span>
              </div>
              {showTechnical ? (
                <ChevronUp className="w-4 h-4 text-[#94A3B8]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#94A3B8]" />
              )}
            </button>

            {showTechnical && (
              <div className="pt-6 grid grid-cols-1 lg:grid-cols-2 gap-8 text-[13px]">
                <div className="flex flex-col gap-6">
                  <div>
                    <h3 className="text-[13px] font-medium text-[#F1F5F9] mb-2.5">
                      Thermal, optical &amp; hotspot indicators
                    </h3>
                    <dl className="divide-y divide-slate-800/60">
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">90th percentile surface temp. (2025)</dt><dd className="font-mono text-[#F1F5F9]">{Number(a.LST_C_p90).toFixed(2)}°C</dd></div>
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">5-year mean / std. dev. (2022–2026)</dt><dd className="font-mono text-[#F1F5F9]">{Number(a.lst_5yr_mean_c).toFixed(2)}°C ± {Number(a.lst_5yr_std_c).toFixed(2)}</dd></div>
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">Sentinel-2 NDVI / NDWI / NDBI</dt><dd className="font-mono text-[#F1F5F9]">{Number(a.S2_NDVI).toFixed(3)} / {Number(a.S2_NDWI).toFixed(3)} / {Number(a.S2_NDBI).toFixed(3)}</dd></div>
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">Landsat NDVI (2025)</dt><dd className="font-mono text-[#F1F5F9]">{Number(a.NDVI_mean).toFixed(3)}</dd></div>
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">Hotspot persistence (pooled / balanced)</dt><dd className="font-mono text-[#F1F5F9]">{Number(a.hotspot_persistence_pct).toFixed(1)}% / {Number(a.hotspot_persistence_year_balanced_pct).toFixed(1)}%</dd></div>
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">Hotspot scene observations</dt><dd className="font-mono text-[#F1F5F9]">{Number(a.valid_observations).toFixed(1)} scenes ({a.years_represented ?? 5} yrs)</dd></div>
                    </dl>
                  </div>

                  <div>
                    <h3 className="text-[13px] font-medium text-[#F1F5F9] mb-2.5">
                      Built-up estimates (differing definitions)
                    </h3>
                    <dl className="divide-y divide-slate-800/60">
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">GHSL 2025 built-up surface fraction</dt><dd className="font-mono text-[#F1F5F9]">{(Number(a.built_up_fraction) * 100).toFixed(1)}%</dd></div>
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">Dynamic World built-class probability</dt><dd className="font-mono text-[#F1F5F9]">{(Number(a.dw_prob_built) * 100).toFixed(1)}%</dd></div>
                    </dl>
                    <p className="text-[12px] text-[#94A3B8] leading-relaxed mt-2">
                      These two figures differ by definition: GHSL estimates physical built-surface footprint area within 100 m cells, whereas Dynamic World estimates the 10 m optical probability that pixels belong to the built-up land-cover class (often including yards, roads, and mixed surroundings).
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-6">
                  <div>
                    <h3 className="text-[13px] font-medium text-[#F1F5F9] mb-2.5">
                      Infrastructure &amp; classification metrics
                    </h3>
                    <dl className="divide-y divide-slate-800/60">
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">Dynamic World entropy uncertainty</dt><dd className="font-mono text-[#F1F5F9]">{Number(a.dw_entropy_norm).toFixed(3)} (0–1)</dd></div>
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">Dynamic World top-class confidence</dt><dd className="font-mono text-[#F1F5F9]">{(Number(a.dw_max_prob_mean) * 100).toFixed(1)}%</dd></div>
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">OpenStreetMap parks (area)</dt><dd className="font-mono text-[#F1F5F9]">{a.osm_park_count ?? 0} ({Number(a.osm_park_area_km2 ?? 0).toFixed(2)} km²)</dd></div>
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">OpenStreetMap major roads</dt><dd className="font-mono text-[#F1F5F9]">{Number(a.osm_major_road_km ?? 0).toFixed(1)} km</dd></div>
                      <div className="py-2 flex justify-between"><dt className="text-[#94A3B8]">OpenStreetMap public facility proxies</dt><dd className="font-mono text-[#F1F5F9]">{a.osm_public_facility_count ?? 0}</dd></div>
                    </dl>
                  </div>

                  <div>
                    <h3 className="text-[13px] font-medium text-[#F1F5F9] mb-2">
                      Observation coverage &amp; uncertainty notes
                    </h3>
                    <p className="text-[#CBD5E1] font-mono text-[13px] mb-2">
                      Coverage index: {Number(a.data_quality_score).toFixed(1)} / 100
                    </p>
                    <p className="text-[12px] text-[#94A3B8] leading-relaxed mb-3">
                      A score of 100/100 indicates complete valid satellite pixel coverage for Landsat and Sentinel-2 screening — it does <strong className="text-[#CBD5E1]">not</strong> mean scientific certainty. Sensor bias, clear-sky sampling, and modeled population errors remain.
                    </p>
                    <ul className="space-y-1.5 text-[12px] text-[#CBD5E1] leading-relaxed list-disc pl-4">
                      {flagMessages.map((msg, i) => (
                        <li key={i}>{msg}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
