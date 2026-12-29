import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  List,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { apiClient } from "@/api/client";
import { staticData } from "@/api/staticData";
import { BengaluruMap2D } from "@/components/BengaluruMap2D";
import type { Custom3DLayerSpec } from "@/components/BengaluruCity3D";
import {
  DATA_SOURCE_LAYERS,
  DEMO_SCENES,
  TEAM_CREDITS,
} from "@/data/visualDemoScenes";
import type {
  AllHistoryResponse,
  AllInterventionsResponse,
  LayerKey,
  OptimizeResponse,
  ValidationResponse,
  WardGeoJSON,
  WardSummary,
} from "@/types/api";
import { buildLinearGradient } from "@/utils/colors";
import {
  COMMAND_LAYER_ORDER,
  COMMAND_LAYER_SPECS,
  getCommandMetricFromProps,
  MISSING_DATA_COLOR,
} from "@/utils/commandLayers";
import { computeProjection, projectLonLat } from "@/utils/projection";
import { prefersReducedMotion } from "@/utils/webgl";

const BengaluruCity3D = lazy(() =>
  import("@/components/BengaluruCity3D").then((m) => ({ default: m.BengaluruCity3D }))
);

interface DemoBundle {
  geoMap: WardGeoJSON;
  geo3D: WardGeoJSON;
  wards: WardSummary[];
  history: AllHistoryResponse;
  interventions: AllInterventionsResponse;
  validation: ValidationResponse;
  opt100: OptimizeResponse & { snapshot_source?: string };
}

const DEMO_3D_SPECS = Object.fromEntries(
  COMMAND_LAYER_ORDER.map((k) => {
    const s = COMMAND_LAYER_SPECS[k];
    return [
      k,
      {
        label: s.label,
        unit: s.unit,
        min: s.min,
        max: s.max,
        stops: s.stops,
        invertHeight: s.invertHeight,
        getValue: (props) => getCommandMetricFromProps(props, k),
        formatValue: s.formatValue,
      } satisfies Custom3DLayerSpec,
    ];
  })
) as Record<LayerKey, Custom3DLayerSpec>;

const RUPEE_STOPS: Array<[number, string]> = [
  [0, "#122B49"],
  [180, "#1F567D"],
  [380, "#3D8EA6"],
  [650, "#54D6F5"],
  [1000, "#C9B27C"],
];

const SUIT_STOPS: Array<[number, string]> = [
  [0, "#102136"],
  [30, "#2B5074"],
  [52, "#4F8C84"],
  [72, "#C9B27C"],
  [100, "#2F6B4F"],
];

const IV_SHOWCASE = [
  { key: "cool_roofs", label: "Cool roofs" },
  { key: "urban_tree_planting", label: "Tree planting" },
  { key: "cool_pavements", label: "Cool pavements" },
];

const ALL_7_IVS = [
  "Cool roofs",
  "Tree planting",
  "Cool pavements",
  "Shaded walkways",
  "Green spaces",
  "Public cooling stations",
  "Water-sensitive design",
];

const SHORT_IV_LABELS: Record<string, string> = {
  cool_roofs: "Cool roofs",
  public_cooling_facilities: "Cooling stations",
  urban_tree_planting: "Tree planting",
  shaded_pedestrian_corridors: "Shaded walkways",
  green_spaces: "Green spaces",
  cool_pavements: "Cool pavements",
  water_sensitive_urban_design: "Water-sensitive",
};

const WORKFLOW_WORDS = ["Observe", "Understand", "Prioritise", "Intervene", "Allocate"];

/** Lightweight SVG boundary drawing of the real 225 Bengaluru wards (zero extra WebGL context). */
function BengaluruOutlineSVG({
  geojson,
  replayKey,
  reduced,
}: {
  geojson: WardGeoJSON;
  replayKey: number;
  reduced: boolean;
}) {
  const paths = useMemo(() => {
    const proj = computeProjection(geojson, 480);
    return geojson.features.map((f) => {
      const polys =
        f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
      const dParts: string[] = [];
      for (const poly of polys) {
        const ring = poly[0] ?? [];
        if (ring.length < 3) continue;
        ring.forEach(([lon, lat]: [number, number], idx: number) => {
          const [x, y] = projectLonLat(lon, lat, proj);
          const sx = (x + 280).toFixed(1);
          const sy = (280 - y).toFixed(1);
          dParts.push(`${idx === 0 ? "M" : "L"}${sx},${sy}`);
        });
        dParts.push("Z");
      }
      return { id: f.properties.ward_id, d: dParts.join(" ") };
    });
  }, [geojson]);

  return (
    <svg
      key={replayKey}
      viewBox="0 0 560 560"
      className="w-full h-full max-w-[540px] max-h-[540px]"
      aria-label="Bengaluru 225-ward geographic outline"
    >
      {paths.map((p, idx) => (
        <path
          key={p.id}
          d={p.d}
          fill="rgba(84,214,245,0.025)"
          stroke="#54D6F5"
          strokeOpacity={0.52}
          strokeWidth={0.75}
          style={
            reduced
              ? undefined
              : {
                  strokeDasharray: 420,
                  strokeDashoffset: 420,
                  animation: `heatwise-draw 2.2s ease-out ${Math.min(idx * 4, 900)}ms forwards`,
                }
          }
        />
      ))}
    </svg>
  );
}

export default function VisualDemoPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const reduced = useMemo(() => prefersReducedMotion(), []);

  // Preloader state
  const [bundle, setBundle] = useState<DemoBundle | null>(null);
  const [loadCount, setLoadCount] = useState(0);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [started, setStarted] = useState<boolean>(() => {
    const sc = Number(params.get("scene"));
    return Number.isInteger(sc) && sc >= 1 && sc <= 12;
  });

  // Scene navigation state
  const initialScene = (() => {
    const sc = Number(params.get("scene"));
    return Number.isInteger(sc) && sc >= 1 && sc <= 12 ? sc : 1;
  })();
  const [scene, setScene] = useState<number>(initialScene);
  const [replayKey, setReplayKey] = useState<number>(0);
  const [indexOpen, setIndexOpen] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Per-scene interactive states
  const [s2Revealed, setS2Revealed] = useState<boolean>(reduced);
  const [s3Layer, setS3Layer] = useState<LayerKey>("thermal");
  const [s4VisibleCount, setS4VisibleCount] = useState<number>(reduced ? 7 : 0);
  const [s5Year, setS5Year] = useState<number>(2022);
  const [s5HotspotMode, setS5HotspotMode] = useState<boolean>(false);
  const [s7Mode, setS7Mode] = useState<"weights" | "3d">(reduced ? "3d" : "weights");
  const [s9IvKey, setS9IvKey] = useState<string>("cool_roofs");
  const [s11LiveOpt, setS11LiveOpt] = useState<OptimizeResponse | null>(null);
  const [s11LiveBusy, setS11LiveBusy] = useState<boolean>(false);
  const [s11LiveErr, setS11LiveErr] = useState<string | null>(null);

  const TOTAL_ASSETS = 7;

  const preloadAssets = useCallback(async () => {
    setLoadErr(null);
    setLoadCount(0);
    let done = 0;
    const track = <T,>(p: Promise<T>): Promise<T> =>
      p.then((res) => {
        done += 1;
        setLoadCount(done);
        return res;
      });

    try {
      const [geoMap, geo3D, wards, history, interventions, validation, opt100] = await Promise.all([
        track(staticData.geojsonMap()),
        track(staticData.geojson3D()),
        track(staticData.wards()),
        track(staticData.allHistory()),
        track(staticData.allInterventions()),
        track(staticData.validation()),
        track(staticData.demoOptimization100Cr()),
      ]);
      setBundle({ geoMap, geo3D, wards, history, interventions, validation, opt100 });
    } catch (err) {
      setLoadErr(
        err instanceof Error ? err.message : "Unable to load precomputed presentation datasets."
      );
    }
  }, []);

  useEffect(() => {
    preloadAssets();
  }, [preloadAssets]);

  // Keep ?scene=N synced for reliable refresh recovery
  useEffect(() => {
    if (!started) return;
    setParams({ scene: String(scene) }, { replace: true });
  }, [scene, started, setParams]);

  // Reset & drive gentle per-scene entrance choreography (never auto-advances scenes!)
  useEffect(() => {
    if (!started) return;
    const timers: number[] = [];

    if (scene === 2) {
      setS2Revealed(reduced);
      if (!reduced) timers.push(window.setTimeout(() => setS2Revealed(true), 650));
    }
    if (scene === 3) {
      setS3Layer("thermal");
    }
    if (scene === 4) {
      setS4VisibleCount(reduced ? 7 : 0);
      if (!reduced) {
        DATA_SOURCE_LAYERS.forEach((_d, i) => {
          timers.push(window.setTimeout(() => setS4VisibleCount(i + 1), 240 + i * 260));
        });
      }
    }
    if (scene === 5) {
      setS5HotspotMode(false);
      setS5Year(2022);
      if (!reduced) {
        [2023, 2024, 2025, 2026].forEach((yr, i) => {
          timers.push(window.setTimeout(() => setS5Year(yr), (i + 1) * 950));
        });
      } else {
        setS5Year(2025);
      }
    }
    if (scene === 7) {
      setS7Mode(reduced ? "3d" : "weights");
      if (!reduced) timers.push(window.setTimeout(() => setS7Mode("3d"), 2400));
    }

    return () => {
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [scene, replayKey, started, reduced]);

  // Track fullscreen changes
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      stageRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const goNext = useCallback(() => setScene((s) => Math.min(12, s + 1)), []);
  const goPrev = useCallback(() => setScene((s) => Math.max(1, s - 1)), []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "Escape") {
        if (indexOpen) {
          setIndexOpen(false);
        } else {
          navigate("/");
        }
        return;
      }
      if (!started) return;
      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        goNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === "f" || e.key === "F") {
        toggleFullscreen();
      } else if (e.key === "g" || e.key === "G" || e.key === "i" || e.key === "I") {
        setIndexOpen((o) => !o);
      } else if (e.key === "r" || e.key === "R") {
        setReplayKey((k) => k + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [started, indexOpen, goNext, goPrev, toggleFullscreen, navigate]);

  // Derived real datasets (memoized across all scenes)
  const thermalStats = useMemo(() => {
    if (!bundle) return null;
    const t = bundle.validation.validation_metrics?.thermal_2025 ?? {};
    const sorted = [...bundle.wards].sort((a, b) => (b.lst_c_mean ?? 0) - (a.lst_c_mean ?? 0));
    const pad = bundle.wards.find((w) => w.ward_id === 153);
    const hal = bundle.wards.find((w) => w.ward_id === 96);
    return {
      minC: t.lst_min_c ?? sorted[sorted.length - 1]?.lst_c_mean ?? 0,
      maxC: t.lst_max_c ?? sorted[0]?.lst_c_mean ?? 0,
      wardMeanC: t.lst_ward_mean_c ?? 0,
      areaMeanC: t.lst_area_weighted_mean_c ?? 0,
      hottest: sorted.slice(0, 3),
      coolest: sorted.slice(-2).reverse(),
      pad,
      hal,
    };
  }, [bundle]);

  const yearLstMap = useMemo(() => {
    const out: Record<number, number | null> = {};
    if (!bundle) return out;
    for (const r of bundle.history.records) {
      if (r.year === s5Year) out[r.ward_id] = r.LST_C ?? null;
    }
    return out;
  }, [bundle, s5Year]);

  const s5YearAvg = useMemo(() => {
    if (!bundle) return null;
    return bundle.history.yearly_summary.find((y) => y.year === s5Year)?.lst_mean_c ?? null;
  }, [bundle, s5Year]);

  const modisDailyScatter = useMemo(() => {
    if (!bundle) return [];
    return (bundle.validation.modis_daily_strict ?? []).map((d: any) => ({
      date: String(d.date),
      modis: Number(Number(d.modis_mean_c).toFixed(2)),
      landsat: Number(Number(d.landsat_mean_c).toFixed(2)),
      n: Number(d.n_samples),
      bias: Number(Number(d.bias).toFixed(2)),
    }));
  }, [bundle]);

  const ivSuitabilityMap = useMemo(() => {
    const out: Record<number, number | null> = {};
    if (!bundle) return out;
    for (const r of bundle.interventions.records) {
      if (r.intervention_type === s9IvKey) out[r.ward_id] = r.suitability_score;
    }
    return out;
  }, [bundle, s9IvKey]);

  const ivTopPad = useMemo(() => {
    if (!bundle) return null;
    return bundle.interventions.records.find(
      (r) => r.ward_id === 153 && r.intervention_type === s9IvKey
    );
  }, [bundle, s9IvKey]);

  const activeOpt = s11LiveOpt ?? bundle?.opt100 ?? null;
  const optWardSpendMap = useMemo(() => {
    const out: Record<number, number | null> = {};
    if (!activeOpt) return out;
    for (const a of activeOpt.allocations) {
      out[a.ward_id] = (out[a.ward_id] ?? 0) + a.expenditure_lakh_illustrative;
    }
    return out;
  }, [activeOpt]);

  const optByType = useMemo(() => {
    const m: Record<string, number> = {};
    for (const a of activeOpt?.allocations ?? []) {
      m[a.intervention_type] = (m[a.intervention_type] ?? 0) + a.expenditure_lakh_illustrative;
    }
    return Object.entries(m)
      .map(([k, v]) => ({
        name: SHORT_IV_LABELS[k] ?? k,
        cr: Number((v / 100).toFixed(2)),
      }))
      .sort((a, b) => b.cr - a.cr);
  }, [activeOpt]);

  const runLiveOptimizer = async () => {
    setS11LiveBusy(true);
    setS11LiveErr(null);
    try {
      const res = await apiClient.optimize({
        budget_lakh: 10000,
        max_ward_budget_share: 0.1,
        min_wards_served: 20,
      });
      setS11LiveOpt(res);
    } catch {
      setS11LiveErr("Live optimizer backend unavailable — continuing with verified snapshot.");
    } finally {
      setS11LiveBusy(false);
    }
  };

  const sceneMeta = DEMO_SCENES[scene - 1];
  const progressPct = (scene / DEMO_SCENES.length) * 100;

  // Preparation / Preloading screen before the demo starts
  if (!bundle || !started) {
    return (
      <div
        ref={stageRef}
        className="min-h-screen w-full bg-[#030711] text-[#F1F5F9] flex flex-col items-center justify-center px-6 relative"
      >
        <style>{`@keyframes heatwise-draw { to { stroke-dashoffset: 0; } }`}</style>
        <button
          type="button"
          onClick={() => navigate("/")}
          className="absolute top-6 left-6 inline-flex items-center gap-1.5 text-[13px] text-[#94A3B8] hover:text-[#F1F5F9]"
        >
          <ArrowLeft className="w-4 h-4" /> Back to HEATWISE
        </button>

        <div className="max-w-xl w-full flex flex-col items-center text-center gap-6">
          <p className="text-[13px] text-[#54D6F5]">
            Final Project Review · 30 December 2026
          </p>
          <h1 className="font-display text-[40px] sm:text-[52px] font-medium tracking-[-0.03em] leading-tight">
            HEATWISE
          </h1>
          <p className="text-[16px] text-[#CBD5E1]/85 leading-relaxed">
            Twelve-scene cinematic walkthrough across four presenters using verified static geospatial datasets (~291 KB compressed). Zero dependency on backend cold starts.
          </p>

          {loadErr ? (
            <div className="p-4 border border-[#DC2626]/50 bg-[#DC2626]/10 text-[13px] text-[#FCA5A5] flex flex-col items-center gap-3">
              <span>{loadErr}</span>
              <button
                type="button"
                onClick={preloadAssets}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 border border-[#54D6F5]/60 text-[#F1F5F9]"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Retry preload
              </button>
            </div>
          ) : !bundle ? (
            <div className="w-full max-w-sm flex flex-col gap-2">
              <div className="h-1 bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#54D6F5] transition-all duration-300"
                  style={{ width: `${(loadCount / TOTAL_ASSETS) * 100}%` }}
                />
              </div>
              <p className="text-[12px] text-[#94A3B8] tabular-nums">
                Preloading verified datasets… {loadCount}/{TOTAL_ASSETS}
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => setStarted(true)}
                className="inline-flex items-center gap-2.5 px-7 py-3 text-[15px] font-medium bg-[#54D6F5] text-[#030711] hover:bg-[#7CE1F8] transition-colors"
              >
                <Play className="w-4 h-4" /> Begin Visual Demo
              </button>
              <p className="text-[12px] text-[#94A3B8]">
                Controls: ← / → or Space · F fullscreen · G presenter index · R replay · Esc exit
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const modisM = bundle.validation.validation_metrics?.modis_validation?.strict_ge80_metrics ?? {};
  const pad = thermalStats?.pad;
  const hal = thermalStats?.hal;
  const neutralStops: Array<[number, string]> = [[0, "#102136"], [100, "#102136"]];

  return (
    <div
      ref={stageRef}
      className="h-screen w-full bg-[#030711] text-[#F1F5F9] flex flex-col overflow-hidden relative select-none"
    >
      <style>{`@keyframes heatwise-draw { to { stroke-dashoffset: 0; } }`}</style>

      {/* Discreet Top Stage Chrome */}
      <header className="h-12 shrink-0 px-5 flex items-center justify-between border-b border-slate-800/60 bg-[#030711]/95 z-30">
        <div className="flex items-center gap-3 text-[12px] min-w-0">
          <span className="text-[#54D6F5] font-medium shrink-0">{sceneMeta.act}</span>
          <span className="text-slate-600">·</span>
          <span className="text-[#CBD5E1] truncate">{sceneMeta.presenter}</span>
          <span className="text-slate-600 hidden sm:inline">·</span>
          <span className="text-[#94A3B8] hidden sm:inline tabular-nums">
            {String(scene).padStart(2, "0")} / 12
          </span>
        </div>

        <div className="flex items-center gap-2 text-[12px]">
          <button
            type="button"
            onClick={() => setIndexOpen((o) => !o)}
            title="Presenter scene index (G)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[#CBD5E1] hover:text-[#54D6F5] border border-slate-800 hover:border-slate-700"
          >
            <List className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Index</span>
          </button>
          <button
            type="button"
            onClick={() => setReplayKey((k) => k + 1)}
            title="Replay scene animation (R)"
            className="p-1.5 text-[#CBD5E1] hover:text-[#54D6F5] border border-slate-800"
            aria-label="Replay scene"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            title="Toggle fullscreen (F)"
            className="p-1.5 text-[#CBD5E1] hover:text-[#54D6F5] border border-slate-800"
            aria-label="Toggle fullscreen"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => navigate("/")}
            title="Exit presentation (Esc)"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[#CBD5E1] hover:text-[#F1F5F9] border border-slate-800"
          >
            <X className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>
      </header>

      {/* Main Presentation Stage */}
      <main className="flex-1 min-h-0 relative overflow-hidden">
        {/* SCENE 1 — OPENING */}
        {scene === 1 && (
          <div className="h-full w-full grid grid-cols-1 lg:grid-cols-2 items-center px-8 lg:px-16 gap-8">
            <div className="flex flex-col gap-5 max-w-xl">
              <p className="text-[13px] text-[#54D6F5]">Act I — The Problem</p>
              <h1 className="font-display text-[56px] sm:text-[72px] font-medium tracking-[-0.03em] leading-[0.98] text-[#F1F5F9]">
                HEATWISE
              </h1>
              <h2 className="font-display text-[24px] sm:text-[28px] font-normal text-[#CBD5E1]">
                Urban Heat Intelligence for Bengaluru
              </h2>
              <p className="text-[17px] text-[#94A3B8] pt-2">
                From satellite observations to municipal action.
              </p>
            </div>
            <div className="flex items-center justify-center h-[360px] lg:h-[520px]">
              <BengaluruOutlineSVG geojson={bundle.geo3D} replayKey={replayKey} reduced={reduced} />
            </div>
          </div>
        )}

        {/* SCENE 2 — A CITY HEATING UNEVENLY */}
        {scene === 2 && thermalStats && (
          <div className="h-full w-full grid grid-cols-1 lg:grid-cols-[400px_1fr] gap-6 p-6 lg:p-10 items-center">
            <div className="flex flex-col gap-5">
              <p className="text-[13px] text-[#54D6F5]">A city heating unevenly</p>
              <h2 className="font-display text-[32px] lg:text-[38px] font-medium tracking-[-0.02em] leading-tight">
                {thermalStats.minC.toFixed(1)}°C to {thermalStats.maxC.toFixed(1)}°C across one summer.
              </h2>
              <p className="text-[15px] text-[#CBD5E1]/85 leading-relaxed">
                March–May 2025 Landsat daytime surface temperatures reveal sharp inequality across all 225 historical BBMP wards.
              </p>
              <div className="grid grid-cols-2 gap-4 pt-3 border-t border-slate-800 tabular-nums">
                <div>
                  <div className="text-[12px] text-[#94A3B8]">Area-weighted mean</div>
                  <div className="font-display text-[26px] text-[#E09153]">{thermalStats.areaMeanC.toFixed(2)}°C</div>
                </div>
                <div>
                  <div className="text-[12px] text-[#94A3B8]">Ward average mean</div>
                  <div className="font-display text-[26px] text-[#F1F5F9]">{thermalStats.wardMeanC.toFixed(2)}°C</div>
                </div>
              </div>
              <div className="pt-2 border-t border-slate-800 flex flex-col gap-1.5 text-[13px]">
                <span className="text-[#94A3B8]">Warmest wards (2025 surface temp.)</span>
                {thermalStats.hottest.map((w) => (
                  <div key={w.ward_id} className="flex justify-between tabular-nums">
                    <span className="text-[#F1F5F9]">{w.ward_name}</span>
                    <span className="text-[#E09153]">{w.lst_c_mean?.toFixed(2)}°C</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="h-full min-h-[340px] relative border border-slate-800/80 bg-[#050C18]">
              <BengaluruMap2D
                geojson={bundle.geoMap}
                layer="thermal"
                customStops={s2Revealed ? COMMAND_LAYER_SPECS.thermal.stops : neutralStops}
                missingColor={MISSING_DATA_COLOR}
                heightClass="h-full w-full"
              />
              <div className="absolute bottom-3 left-3 bg-[#07152B]/92 border border-slate-800 px-3 py-2 w-[215px]">
                <div className="text-[11px] text-[#F1F5F9] mb-1">Surface temperature (°C)</div>
                <div
                  className="h-1.5 w-full"
                  style={{ background: buildLinearGradient(COMMAND_LAYER_SPECS.thermal.stops) }}
                />
                <div className="flex justify-between text-[10px] text-[#94A3B8] tabular-nums mt-1">
                  <span>{thermalStats.minC.toFixed(1)}°</span>
                  <span>{thermalStats.maxC.toFixed(1)}°</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SCENE 3 — HEAT ALONE IS NOT THE COMPLETE PROBLEM */}
        {scene === 3 && thermalStats && (
          <div className="h-full w-full grid grid-cols-1 lg:grid-cols-[420px_1fr] gap-6 p-6 lg:p-10 items-center">
            <div className="flex flex-col gap-5">
              <p className="text-[13px] text-[#54D6F5]">Heat alone is not the complete problem</p>
              <h2 className="font-display text-[32px] lg:text-[38px] font-medium tracking-[-0.02em] leading-tight">
                Where should Bengaluru intervene first?
              </h2>
              <div className="flex flex-wrap gap-2 pt-1">
                {(["thermal", "vegetation", "population"] as LayerKey[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setS3Layer(k)}
                    className={`px-3 py-1.5 text-[13px] border transition-colors ${
                      s3Layer === k
                        ? "border-[#54D6F5] bg-[#54D6F5]/14 text-[#F1F5F9]"
                        : "border-slate-800 text-[#94A3B8] hover:text-[#F1F5F9]"
                    }`}
                  >
                    {COMMAND_LAYER_SPECS[k].label}
                  </button>
                ))}
              </div>
              <p className="text-[14px] text-[#CBD5E1]/85 leading-relaxed">
                {COMMAND_LAYER_SPECS[s3Layer].summary}
              </p>
              <div className="pt-3 border-t border-slate-800 grid grid-cols-2 gap-4 text-[13px] tabular-nums">
                <div>
                  <div className="text-[#94A3B8]">HAL Airport (#96)</div>
                  <div className="text-[#F1F5F9] font-medium mt-0.5">36.7% hotspot · Rank #132</div>
                  <div className="text-[12px] text-[#94A3B8]">
                    {Math.round(hal?.population_density ?? 370).toLocaleString("en-IN")} ppl/km²
                  </div>
                </div>
                <div>
                  <div className="text-[#94A3B8]">Padarayanapura (#153)</div>
                  <div className="text-[#54D6F5] font-medium mt-0.5">9.7% hotspot · Rank #1</div>
                  <div className="text-[12px] text-[#94A3B8]">
                    {Math.round(pad?.population_density ?? 102079).toLocaleString("en-IN")} ppl/km²
                  </div>
                </div>
              </div>
            </div>
            <div className="h-full min-h-[340px] relative border border-slate-800/80 bg-[#050C18]">
              <BengaluruMap2D
                geojson={bundle.geoMap}
                layer={s3Layer}
                customStops={COMMAND_LAYER_SPECS[s3Layer].stops}
                missingColor={MISSING_DATA_COLOR}
                selectedWardId={153}
                heightClass="h-full w-full"
              />
            </div>
          </div>
        )}

        {/* SCENE 4 — OBSERVING BENGALURU */}
        {scene === 4 && (
          <div className="h-full w-full flex flex-col justify-center px-8 lg:px-16 gap-8 max-w-[1320px] mx-auto">
            <div>
              <p className="text-[13px] text-[#54D6F5]">Act II — Observing Bengaluru</p>
              <h2 className="font-display text-[36px] lg:text-[44px] font-medium tracking-[-0.02em] mt-1">
                Seven public datasets. One unified ward matrix.
              </h2>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_auto_1fr] gap-8 items-center">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {DATA_SOURCE_LAYERS.map((d, idx) => (
                  <div
                    key={d.name}
                    className={`p-3.5 border transition-all duration-500 ${
                      idx < s4VisibleCount
                        ? "opacity-100 translate-y-0 border-slate-700/80 bg-[#07152B]/60"
                        : "opacity-0 translate-y-2 border-transparent"
                    }`}
                  >
                    <div className="text-[15px] font-medium text-[#F1F5F9]">{d.name}</div>
                    <div className="text-[12px] text-[#CBD5E1]/80 mt-0.5">{d.role}</div>
                    <div className="text-[11px] text-[#94A3B8] mt-1">{d.detail}</div>
                  </div>
                ))}
              </div>
              <ArrowRight className="hidden lg:block w-6 h-6 text-[#54D6F5]" />
              <div className="p-6 border border-[#54D6F5]/45 bg-[#040A15] flex flex-col gap-3">
                <div className="text-[12px] text-[#54D6F5]">Unified analytical output</div>
                <div className="font-display text-[32px] font-medium tabular-nums">225 wards</div>
                <p className="text-[13px] text-[#CBD5E1]/85 leading-relaxed">
                  Historical 2023 BBMP polygons in EPSG:32643 (716.96 km²), combining surface temperature, vegetation, land cover, exposure, infrastructure, and validation metadata.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* SCENE 5 — FIVE YEARS OF EVIDENCE */}
        {scene === 5 && (
          <div className="h-full w-full grid grid-cols-1 lg:grid-cols-[400px_1fr] gap-6 p-6 lg:p-10 items-center">
            <div className="flex flex-col gap-5">
              <p className="text-[13px] text-[#54D6F5]">Five years of evidence</p>
              <div className="font-display text-[64px] font-medium tracking-[-0.03em] leading-none tabular-nums text-[#F1F5F9]">
                {s5HotspotMode ? "2022–26" : s5Year}
              </div>
              <p className="text-[15px] text-[#CBD5E1]/85 leading-relaxed">
                {s5HotspotMode
                  ? "Persistent hotspots measure how often a ward ranked in the city's hottest 10% across 31 clear summer scenes (≥80% coverage) — separating recurring heat from single-year spikes."
                  : `March–May ${s5Year} seasonal ward average: ${s5YearAvg != null ? `${s5YearAvg.toFixed(2)}°C` : "—"}. Step through each summer or toggle persistent hotspots.`}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[2022, 2023, 2024, 2025, 2026].map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => {
                      setS5HotspotMode(false);
                      setS5Year(yr);
                    }}
                    className={`px-3 py-1.5 text-[13px] border tabular-nums ${
                      !s5HotspotMode && s5Year === yr
                        ? "border-[#54D6F5] bg-[#54D6F5]/14 text-[#F1F5F9]"
                        : "border-slate-800 text-[#94A3B8] hover:text-[#F1F5F9]"
                    }`}
                  >
                    {yr}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setS5HotspotMode((m) => !m)}
                className={`self-start px-4 py-2 text-[13px] border transition-colors ${
                  s5HotspotMode
                    ? "border-[#C97A40] bg-[#C97A40]/15 text-[#F1F5F9]"
                    : "border-slate-700 text-[#CBD5E1] hover:border-[#C97A40]"
                }`}
              >
                {s5HotspotMode ? "Back to annual timeline" : "Show persistent hotspots (31 scenes)"}
              </button>
            </div>
            <div className="h-full min-h-[340px] relative border border-slate-800/80 bg-[#050C18]">
              <BengaluruMap2D
                geojson={bundle.geoMap}
                layer={s5HotspotMode ? "hotspot" : "thermal"}
                customValues={s5HotspotMode ? undefined : yearLstMap}
                customStops={
                  s5HotspotMode
                    ? COMMAND_LAYER_SPECS.hotspot.stops
                    : COMMAND_LAYER_SPECS.thermal.stops
                }
                missingColor={MISSING_DATA_COLOR}
                heightClass="h-full w-full"
              />
            </div>
          </div>
        )}

        {/* SCENE 6 — SCIENTIFIC RELIABILITY */}
        {scene === 6 && (
          <div className="h-full w-full grid grid-cols-1 lg:grid-cols-[1.05fr_1fr] gap-8 p-6 lg:p-12 items-center max-w-[1380px] mx-auto">
            <div className="flex flex-col gap-5">
              <p className="text-[13px] text-[#54D6F5]">Scientific reliability</p>
              <h2 className="font-display text-[32px] lg:text-[40px] font-medium tracking-[-0.02em] leading-tight">
                Validated transparently — including known offsets.
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4 pt-2 border-t border-slate-800 tabular-nums">
                <div>
                  <div className="font-display text-[26px]">225</div>
                  <div className="text-[12px] text-[#94A3B8]">valid study wards</div>
                </div>
                <div>
                  <div className="font-display text-[26px]">2,382</div>
                  <div className="text-[12px] text-[#94A3B8]">matched MODIS pixels</div>
                </div>
                <div>
                  <div className="font-display text-[26px]">7 dates</div>
                  <div className="text-[12px] text-[#94A3B8]">≥80% coverage</div>
                </div>
                <div>
                  <div className="font-display text-[26px]">0.0411%</div>
                  <div className="text-[12px] text-[#94A3B8]">pop. discrepancy</div>
                </div>
                <div>
                  <div className="font-display text-[26px] text-[#7DA88A]">25/25</div>
                  <div className="text-[12px] text-[#94A3B8]">automated checks</div>
                </div>
                <div>
                  <div className="font-display text-[26px] text-[#E28A78]">
                    +{Number(modisM.bias ?? 6.543).toFixed(2)}°C
                  </div>
                  <div className="text-[12px] text-[#94A3B8]">systematic offset</div>
                </div>
              </div>
              <p className="text-[13px] text-[#CBD5E1]/85 leading-relaxed border-l-2 border-[#C9B27C] pl-3.5">
                MODIS is an independent satellite reference, not ground truth. No bias subtraction is applied to Landsat. Automated consistency checks passed; manual imagery and field verification remain pending.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <div className="text-[13px] font-medium text-[#F1F5F9]">
                Landsat vs MODIS date-level means (1:1 reference line)
              </div>
              <div className="h-[320px] border border-slate-800/80 bg-[#040A15] p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 10, right: 16, bottom: 18, left: 0 }}>
                    <CartesianGrid stroke="rgba(148,163,184,0.12)" />
                    <XAxis type="number" dataKey="modis" domain={[28, 42]} stroke="#94A3B8" fontSize={11} unit="°" />
                    <YAxis type="number" dataKey="landsat" domain={[28, 42]} stroke="#94A3B8" fontSize={11} unit="°" />
                    <ZAxis type="number" dataKey="n" range={[70, 220]} />
                    <ReferenceLine segment={[{ x: 28, y: 28 }, { x: 42, y: 42 }]} stroke="#94A3B8" strokeDasharray="4 4" />
                    <Tooltip
                      contentStyle={{ background: "#07152B", border: "1px solid rgba(148,163,184,0.3)", fontSize: 12 }}
                    />
                    <Scatter data={modisDailyScatter} fill="#54D6F5" />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[11px] text-[#94A3B8]">
                r = {Number(modisM.pearson_r ?? 0.683).toFixed(3)} · centered RMSE = {Number(modisM.centered_rmse ?? 1.606).toFixed(3)}°C · raw RMSE = {Number(modisM.rmse ?? 6.737).toFixed(3)}°C
              </p>
            </div>
          </div>
        )}

        {/* SCENE 7 — PRIORITISING NEIGHBOURHOODS (3D extrusion) */}
        {scene === 7 && (
          <div className="h-full w-full grid grid-cols-1 lg:grid-cols-[400px_1fr] gap-6 p-6 lg:p-10 items-center">
            <div className="flex flex-col gap-5">
              <p className="text-[13px] text-[#54D6F5]">Act III — Prioritising neighbourhoods</p>
              <h2 className="font-display text-[32px] lg:text-[38px] font-medium tracking-[-0.02em] leading-tight">
                Composite Priority Model
              </h2>
              <div className="flex flex-col gap-3 pt-1">
                {[
                  { label: "Heat hazard", w: 45, color: "#C85A32" },
                  { label: "Vegetation deficit", w: 25, color: "#4E8A63" },
                  { label: "Population exposure", w: 30, color: "#6FA8C8" },
                ].map((c) => (
                  <div key={c.label} className="flex flex-col gap-1">
                    <div className="flex justify-between text-[13px] tabular-nums">
                      <span className="text-[#CBD5E1]">{c.label}</span>
                      <span className="text-[#F1F5F9] font-medium">{c.w}%</span>
                    </div>
                    <div className="h-2 bg-slate-800">
                      <div className="h-full transition-all duration-700" style={{ width: `${c.w}%`, backgroundColor: c.color }} />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[12px] text-[#94A3B8] leading-snug pt-2 border-t border-slate-800">
                Extrusion height represents normalized priority score (0–100), <strong className="text-[#CBD5E1]">not physical building height</strong>.
              </p>
              <button
                type="button"
                onClick={() => setS7Mode((m) => (m === "3d" ? "weights" : "3d"))}
                className="self-start px-3.5 py-1.5 text-[12px] border border-slate-700 text-[#CBD5E1] hover:border-[#54D6F5]"
              >
                {s7Mode === "3d" ? "Show 2D composite map" : "Elevate 3D priority model"}
              </button>
            </div>
            <div className="h-full min-h-[340px] relative border border-slate-800/80 bg-[#030711]">
              {s7Mode === "3d" ? (
                <Suspense fallback={<div className="h-full flex items-center justify-center text-[13px] text-[#94A3B8]">Initializing 3D model…</div>}>
                  <BengaluruCity3D
                    geojson={bundle.geo3D}
                    layer="priority"
                    cinematic
                    skipIntro={reduced}
                    customLayerSpecs={DEMO_3D_SPECS}
                    maxExtrusionHeight={1.05}
                    baseExtrusionHeight={0.05}
                    subtleGrid
                    cameraPosition={[9.2, 10.6, 11.4]}
                    cameraTarget={[0, 0.2, 0]}
                    missingColor={MISSING_DATA_COLOR}
                    heightClass="h-full w-full"
                  />
                </Suspense>
              ) : (
                <BengaluruMap2D
                  geojson={bundle.geoMap}
                  layer="priority"
                  customStops={COMMAND_LAYER_SPECS.priority.stops}
                  missingColor={MISSING_DATA_COLOR}
                  heightClass="h-full w-full"
                />
              )}
            </div>
          </div>
        )}

        {/* SCENE 8 — UNDERSTANDING A NEIGHBOURHOOD (Padarayanapura) */}
        {scene === 8 && pad && (
          <div className="h-full w-full grid grid-cols-1 lg:grid-cols-[440px_1fr] gap-6 p-6 lg:p-10 items-center">
            <div className="flex flex-col gap-5">
              <p className="text-[13px] text-[#54D6F5]">Understanding a neighbourhood</p>
              <div>
                <div className="text-[13px] text-[#94A3B8]">Ward {pad.ward_id} · Rank #{pad.priority_rank} of 225</div>
                <h2 className="font-display text-[36px] lg:text-[42px] font-medium tracking-[-0.025em] leading-tight mt-0.5">
                  {pad.ward_name}
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-4 py-4 border-t border-b border-slate-800 tabular-nums">
                <div>
                  <div className="text-[12px] text-[#94A3B8]">Priority score</div>
                  <div className="font-display text-[28px] text-[#F1F5F9]">{pad.priority_score?.toFixed(1)}<span className="text-[14px] text-[#94A3B8]"> / 100</span></div>
                </div>
                <div>
                  <div className="text-[12px] text-[#94A3B8]">Surface temp. (2025)</div>
                  <div className="font-display text-[28px] text-[#E09153]">{pad.lst_c_mean?.toFixed(2)}°C</div>
                </div>
                <div>
                  <div className="text-[12px] text-[#94A3B8]">Residential density</div>
                  <div className="font-display text-[24px] text-[#7FB2D4]">{Math.round(pad.population_density ?? 0).toLocaleString("en-IN")}<span className="text-[12px] text-[#94A3B8]"> / km²</span></div>
                </div>
                <div>
                  <div className="text-[12px] text-[#94A3B8]">Vegetation (NDVI)</div>
                  <div className="font-display text-[24px] text-[#7DA88A]">{pad.ndvi_primary?.toFixed(3)}</div>
                </div>
              </div>
              <p className="text-[14px] text-[#CBD5E1]/85 leading-relaxed">
                Padarayanapura ranks highest because intense daytime heat overlaps with very low tree cover and one of Bengaluru&apos;s highest residential densities — meaning every degree of surface warming affects far more residents.
              </p>
            </div>
            <div className="h-full min-h-[340px] relative border border-slate-800/80 bg-[#050C18]">
              <BengaluruMap2D
                geojson={bundle.geoMap}
                layer="priority"
                customStops={COMMAND_LAYER_SPECS.priority.stops}
                missingColor={MISSING_DATA_COLOR}
                selectedWardId={153}
                heightClass="h-full w-full"
              />
            </div>
          </div>
        )}

        {/* SCENE 9 — CHOOSING AN APPROPRIATE INTERVENTION */}
        {scene === 9 && (
          <div className="h-full w-full grid grid-cols-1 lg:grid-cols-[440px_1fr] gap-6 p-6 lg:p-10 items-center">
            <div className="flex flex-col gap-5">
              <p className="text-[13px] text-[#54D6F5]">Choosing an appropriate intervention</p>
              <h2 className="font-display text-[32px] lg:text-[36px] font-medium tracking-[-0.02em] leading-tight">
                Seven cooling actions matched to local conditions.
              </h2>
              <div className="flex flex-wrap gap-1.5 text-[11px] text-[#94A3B8]">
                {ALL_7_IVS.map((label) => (
                  <span key={label} className="px-2 py-0.5 border border-slate-800">
                    {label}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {IV_SHOWCASE.map((iv) => (
                  <button
                    key={iv.key}
                    type="button"
                    onClick={() => setS9IvKey(iv.key)}
                    className={`px-3 py-1.5 text-[13px] border transition-colors ${
                      s9IvKey === iv.key
                        ? "border-[#54D6F5] bg-[#54D6F5]/14 text-[#F1F5F9]"
                        : "border-slate-800 text-[#94A3B8] hover:text-[#F1F5F9]"
                    }`}
                  >
                    {iv.label}
                  </button>
                ))}
              </div>
              {ivTopPad && (
                <div className="pt-3 border-t border-slate-800 grid grid-cols-3 gap-3 text-[13px] tabular-nums">
                  <div>
                    <div className="text-[11px] text-[#94A3B8]">Need (Priority)</div>
                    <div className="text-[#F1F5F9] font-medium mt-0.5">{ivTopPad.priority_score.toFixed(1)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#94A3B8]">Fit (Suitability)</div>
                    <div className="text-[#7DA88A] font-medium mt-0.5">{ivTopPad.suitability_score.toFixed(1)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#94A3B8]">Capacity proxy</div>
                    <div className="text-[#CBD5E1] font-medium mt-0.5">
                      {ivTopPad.capacity_proxy >= 50 ? Math.round(ivTopPad.capacity_proxy).toLocaleString("en-IN") : ivTopPad.capacity_proxy.toFixed(1)}
                    </div>
                  </div>
                </div>
              )}
              <p className="text-[12px] text-[#94A3B8] leading-snug">
                Suitability scores reflect contextual fit, not predicted temperature reductions (°C). Capacities require site-level verification.
              </p>
            </div>
            <div className="h-full min-h-[340px] relative border border-slate-800/80 bg-[#050C18]">
              <BengaluruMap2D
                geojson={bundle.geoMap}
                customValues={ivSuitabilityMap}
                customStops={SUIT_STOPS}
                missingColor={MISSING_DATA_COLOR}
                selectedWardId={153}
                heightClass="h-full w-full"
              />
            </div>
          </div>
        )}

        {/* SCENE 10 — THE BUDGET PROBLEM */}
        {scene === 10 && (
          <div className="h-full w-full flex flex-col justify-center px-8 lg:px-16 gap-8 max-w-[1220px] mx-auto">
            <p className="text-[13px] text-[#54D6F5]">Act IV — Municipal Action</p>
            <h2 className="font-display text-[38px] lg:text-[50px] font-medium tracking-[-0.025em] leading-[1.1] max-w-3xl">
              How should Bengaluru allocate a limited cooling budget?
            </h2>
            <div className="flex flex-wrap items-baseline gap-4 pt-2 border-t border-slate-800">
              <span className="font-display text-[48px] text-[#54D6F5] tabular-nums">₹100 crore</span>
              <span className="text-[15px] text-[#94A3B8]">illustrative planning scenario</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 text-[14px]">
              {[
                { t: "Maximum per ward", d: "10% budget ceiling prevents one ward from capturing all funds." },
                { t: "Minimum ward coverage", d: "At least 20 distinct wards must receive funding." },
                { t: "Eligible interventions", d: "All 7 cooling categories constrained by capacity proxies." },
                { t: "Illustrative unit costs", d: "Configurable planning placeholders, not tender rates." },
              ].map((c) => (
                <div key={c.t} className="pt-3 border-t border-slate-700/80">
                  <div className="font-medium text-[#F1F5F9]">{c.t}</div>
                  <p className="text-[13px] text-[#94A3B8] mt-1 leading-snug">{c.d}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SCENE 11 — OPTIMISATION IN ACTION */}
        {scene === 11 && activeOpt && (
          <div className="h-full w-full flex flex-col gap-5 p-6 lg:p-10">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[13px] text-[#54D6F5]">
                  Optimisation in action · {s11LiveOpt ? "Live HiGHS solve" : "Verified static snapshot"}
                </p>
                <div className="flex flex-wrap gap-8 mt-2 tabular-nums">
                  <div>
                    <span className="font-display text-[28px] text-[#F1F5F9]">
                      ₹{((activeOpt.total_expenditure_lakh ?? 0) / 100).toFixed(2)} Cr
                    </span>
                    <span className="block text-[12px] text-[#94A3B8]">allocated expenditure</span>
                  </div>
                  <div>
                    <span className="font-display text-[28px] text-[#F1F5F9]">
                      {activeOpt.selected_ward_count ?? 0}
                    </span>
                    <span className="block text-[12px] text-[#94A3B8]">wards funded</span>
                  </div>
                  <div>
                    <span className="font-display text-[28px] text-[#F1F5F9]">
                      {activeOpt.selected_action_count ?? activeOpt.allocations.length}
                    </span>
                    <span className="block text-[12px] text-[#94A3B8]">funded projects</span>
                  </div>
                </div>
              </div>
              <div className="flex flex-col items-end gap-1">
                <button
                  type="button"
                  onClick={runLiveOptimizer}
                  disabled={s11LiveBusy}
                  className="px-3.5 py-1.5 text-[12px] border border-[#54D6F5]/60 text-[#F1F5F9] hover:bg-[#54D6F5]/14 disabled:opacity-50"
                >
                  {s11LiveBusy ? "Solving live…" : "Run live optimiser"}
                </button>
                {s11LiveErr && <span className="text-[11px] text-[#C9B27C]">{s11LiveErr}</span>}
              </div>
            </div>

            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-6">
              <div className="h-full min-h-[260px] border border-slate-800/80 bg-[#050C18] relative">
                <BengaluruMap2D
                  geojson={bundle.geoMap}
                  customValues={optWardSpendMap}
                  customStops={RUPEE_STOPS}
                  missingColor={MISSING_DATA_COLOR}
                  heightClass="h-full w-full"
                />
              </div>
              <div className="h-full min-h-[260px] border border-slate-800/80 bg-[#040A15] p-4 flex flex-col">
                <div className="text-[13px] font-medium text-[#F1F5F9] mb-2">
                  Spending by intervention type (₹ crore, illustrative)
                </div>
                <div className="flex-1 min-h-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={optByType} layout="vertical" margin={{ left: 10, right: 20 }}>
                      <CartesianGrid stroke="rgba(148,163,184,0.1)" horizontal={false} />
                      <XAxis type="number" stroke="#94A3B8" fontSize={11} unit=" Cr" />
                      <YAxis type="category" dataKey="name" width={115} stroke="#CBD5E1" fontSize={11} />
                      <Tooltip
                        contentStyle={{ background: "#07152B", border: "1px solid rgba(148,163,184,0.3)", fontSize: 12 }}
                        formatter={(v: number) => [`₹${v.toFixed(2)} crore`, "Allocated"]}
                      />
                      <Bar dataKey="cr" fill="#54D6F5" barSize={18} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SCENE 12 — FROM INTELLIGENCE TO ACTION */}
        {scene === 12 && (
          <div className="h-full w-full grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-8 p-6 lg:p-12 items-center max-w-[1380px] mx-auto">
            <div className="flex flex-col gap-6">
              <div className="flex flex-wrap items-center gap-2 text-[14px] text-[#54D6F5]">
                {WORKFLOW_WORDS.map((w, i) => (
                  <span key={w} className="inline-flex items-center gap-2">
                    <span>{w}</span>
                    {i < WORKFLOW_WORDS.length - 1 && <ArrowRight className="w-3.5 h-3.5 text-slate-600" />}
                  </span>
                ))}
              </div>
              <h2 className="font-display text-[34px] lg:text-[44px] font-medium tracking-[-0.025em] leading-[1.12]">
                Making urban heat mitigation measurable, targeted and financially actionable.
              </h2>
              <div className="pt-4 border-t border-slate-800/80 flex flex-col gap-2 text-[13px] text-[#94A3B8]">
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-[#CBD5E1]">
                  {TEAM_CREDITS.map((name) => (
                    <span key={name}>{name}</span>
                  ))}
                </div>
                <div>Batch 13 | CSE7</div>
                <div>Under the guidance of Dr Ravi Kumar BN, Associate Professor</div>
                <div>BMS Institute of Technology and Management</div>
              </div>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setScene(1)}
                  className="px-4 py-2 text-[13px] border border-slate-700 text-[#CBD5E1] hover:border-[#54D6F5]"
                >
                  Restart presentation
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/command-centre")}
                  className="px-4 py-2 text-[13px] bg-[#54D6F5]/14 border border-[#54D6F5]/70 text-[#F1F5F9] hover:bg-[#54D6F5]/22"
                >
                  Open live application
                </button>
              </div>
            </div>
            <div className="h-[360px] lg:h-[460px] border border-slate-800/80 bg-[#050C18]">
              <BengaluruMap2D
                geojson={bundle.geoMap}
                layer="priority"
                customStops={COMMAND_LAYER_SPECS.priority.stops}
                missingColor={MISSING_DATA_COLOR}
                heightClass="h-full w-full"
              />
            </div>
          </div>
        )}
      </main>

      {/* Bottom Discreet Progress Bar & Manual Controls */}
      <footer className="h-12 shrink-0 px-5 border-t border-slate-800/60 bg-[#030711]/95 flex items-center justify-between gap-4 z-30">
        <button
          type="button"
          onClick={goPrev}
          disabled={scene <= 1}
          className="inline-flex items-center gap-1 text-[13px] text-[#CBD5E1] hover:text-[#54D6F5] disabled:opacity-30"
        >
          <ChevronLeft className="w-4 h-4" /> Previous
        </button>

        <div className="flex-1 max-w-md flex flex-col gap-1">
          <div className="h-0.5 w-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-[#54D6F5] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="text-[11px] text-center text-[#94A3B8] truncate">
            {sceneMeta.title}
          </div>
        </div>

        <button
          type="button"
          onClick={goNext}
          disabled={scene >= 12}
          className="inline-flex items-center gap-1 text-[13px] text-[#CBD5E1] hover:text-[#54D6F5] disabled:opacity-30"
        >
          Next <ChevronRight className="w-4 h-4" />
        </button>
      </footer>

      {/* Presenter-only Scene Index Drawer (shortcut: G) */}
      {indexOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/55"
          role="dialog"
          aria-modal="true"
          aria-label="Presenter scene index"
          onClick={() => setIndexOpen(false)}
        >
          <div
            className="w-full max-w-[400px] h-full bg-[#07152B] border-l border-slate-700/80 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 h-12 shrink-0 border-b border-slate-800 flex items-center justify-between">
              <span className="text-[14px] font-medium text-[#F1F5F9]">Presenter index (G)</span>
              <button
                type="button"
                onClick={() => setIndexOpen(false)}
                aria-label="Close presenter index"
                className="text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
              {DEMO_SCENES.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setScene(s.id);
                      setIndexOpen(false);
                    }}
                    className={`w-full px-5 py-3 text-left transition-colors ${
                      scene === s.id ? "bg-[#54D6F5]/12" : "hover:bg-slate-800/40"
                    }`}
                  >
                    <div className="flex justify-between text-[11px] text-[#94A3B8]">
                      <span>{s.act} · {s.presenter}</span>
                      <span className="tabular-nums">{s.durationHint}</span>
                    </div>
                    <div className="text-[14px] text-[#F1F5F9] mt-0.5">
                      {String(s.id).padStart(2, "0")}. {s.title}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] mt-0.5">{s.cue}</div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
