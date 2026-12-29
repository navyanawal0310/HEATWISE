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
  SlidersHorizontal,
  X,
} from "lucide-react";
import { staticData } from "@/api/staticData";
import type { Custom3DLayerSpec } from "@/components/BengaluruCity3D";
import {
  CoolRoadSurfacesSVG,
  ReflectiveRoofsSVG,
  TreeLinedStreetsSVG,
} from "@/components/InterventionIllustrations";
import {
  prepareCityGeometry,
  WardCanvasMap,
  type CanvasCallout,
  type PreparedCityGeometry,
} from "@/components/WardCanvasMap";
import {
  DATA_INTEGRATION_LAYERS,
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
import { interpolateColor } from "@/utils/colors";
import {
  COMMAND_LAYER_ORDER,
  COMMAND_LAYER_SPECS,
  getCommandMetricFromProps,
  MISSING_DATA_COLOR,
} from "@/utils/commandLayers";
import { prefersReducedMotion } from "@/utils/webgl";

const BengaluruCity3D = lazy(() =>
  import("@/components/BengaluruCity3D").then((m) => ({ default: m.BengaluruCity3D }))
);

type QualityMode = "high" | "standard" | "low";

interface DemoBundle {
  geoMap: WardGeoJSON;
  geo3D: WardGeoJSON;
  geometry: PreparedCityGeometry;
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
const OTHER_4_IVS = ["Shaded walkways", "Green spaces", "Public cooling stations", "Water-sensitive design"];

function buildColorMap(
  geometry: PreparedCityGeometry,
  stops: Array<[number, string]>,
  getter: (id: number) => number | null
): Record<number, string> {
  const out: Record<number, string> = {};
  for (const w of geometry.wards) {
    const v = getter(w.id);
    out[w.id] = v != null && Number.isFinite(v) ? interpolateColor(v, stops) : MISSING_DATA_COLOR;
  }
  return out;
}

/** Smooth animated scatter chart (SVG, zero Recharts resize observer overhead). */
function AnimatedModisScatter({
  points,
  progress,
}: {
  points: Array<{ date: string; modis: number; landsat: number; n: number; bias: number }>;
  progress: number;
}) {
  const minT = 28;
  const maxT = 43;
  const padL = 56;
  const padB = 46;
  const padT = 20;
  const padR = 24;
  const W = 540;
  const H = 380;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const toX = (t: number) => padL + ((t - minT) / (maxT - minT)) * plotW;
  const toY = (t: number) => padT + plotH - ((t - minT) / (maxT - minT)) * plotH;
  const ticks = [28, 32, 36, 40];
  const visibleCount = Math.ceil(progress * points.length);
  const lineLen = Math.hypot(plotW, plotH);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full max-w-[560px]" role="img" aria-label="Landsat versus MODIS matched mean surface temperatures with 1:1 reference line">
      {/* Subtle axes & gridlines */}
      {ticks.map((t) => (
        <g key={t}>
          <line x1={padL} y1={toY(t)} x2={W - padR} y2={toY(t)} stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
          <line x1={toX(t)} y1={padT} x2={toX(t)} y2={H - padB} stroke="rgba(148,163,184,0.10)" strokeWidth="1" />
          <text x={padL - 10} y={toY(t) + 5} textAnchor="end" fill="#94A3B8" fontSize="16">
            {t}°
          </text>
          <text x={toX(t)} y={H - padB + 22} textAnchor="middle" fill="#94A3B8" fontSize="16">
            {t}°
          </text>
        </g>
      ))}
      <text x={padL + plotW / 2} y={H - 4} textAnchor="middle" fill="#CBD5E1" fontSize="16">
        MODIS temperature (°C)
      </text>
      <text
        x={18}
        y={padT + plotH / 2}
        textAnchor="middle"
        fill="#CBD5E1"
        fontSize="16"
        transform={`rotate(-90 18 ${padT + plotH / 2})`}
      >
        Landsat temperature (°C)
      </text>

      {/* 1:1 reference line */}
      <line
        x1={toX(minT)}
        y1={toY(minT)}
        x2={toX(maxT)}
        y2={toY(maxT)}
        stroke="#94A3B8"
        strokeWidth="1.8"
        strokeDasharray="6 6"
        strokeOpacity={0.75}
        style={{
          strokeDashoffset: (1 - Math.min(1, progress * 1.4)) * lineLen,
        }}
      />
      <text x={toX(38.5)} y={toY(37.1)} fill="#94A3B8" fontSize="16">
        1:1 line
      </text>

      {/* Animated matched date points */}
      {points.slice(0, visibleCount).map((pt) => {
        const r = 7 + Math.min(8, Math.sqrt(pt.n) / 3.2);
        return (
          <g key={pt.date}>
            <circle cx={toX(pt.modis)} cy={toY(pt.landsat)} r={r} fill="#54D6F5" fillOpacity={0.9} stroke="#030711" strokeWidth="1.5" />
          </g>
        );
      })}
    </svg>
  );
}

export default function VisualDemoPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const reduced = useMemo(() => prefersReducedMotion(), []);

  const [bundle, setBundle] = useState<DemoBundle | null>(null);
  const [loadCount, setLoadCount] = useState(0);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [started, setStarted] = useState<boolean>(() => {
    const sc = Number(params.get("scene"));
    return Number.isInteger(sc) && sc >= 1 && sc <= 12;
  });

  const initialScene = (() => {
    const sc = Number(params.get("scene"));
    return Number.isInteger(sc) && sc >= 1 && sc <= 12 ? sc : 1;
  })();

  const [scene, setScene] = useState<number>(initialScene);
  const [replayKey, setReplayKey] = useState<number>(0);
  const [indexOpen, setIndexOpen] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [quality, setQuality] = useState<QualityMode>(reduced ? "low" : "high");
  const [qualityMenuOpen, setQualityMenuOpen] = useState<boolean>(false);
  const [autoDowngraded, setAutoDowngraded] = useState<boolean>(false);

  // Scene-specific animation states (low-frequency discrete steps, never 60fps React loops!)
  const [s1Progress, setS1Progress] = useState<number>(reduced ? 1 : 0);
  const [s2ShowThermal, setS2ShowThermal] = useState<boolean>(reduced);
  const [s3Exploded, setS3Exploded] = useState<boolean>(false);
  const [s4Step, setS4Step] = useState<number>(reduced ? 5 : 0);
  const [s5Year, setS5Year] = useState<number>(2025);
  const [s5Hotspots, setS5Hotspots] = useState<boolean>(false);
  const [s6Stage, setS6Stage] = useState<number>(reduced ? 3 : 0);
  const [s7Mode, setS7Mode] = useState<"weights" | "3d">(reduced ? "3d" : "weights");
  const [s9Key, setS9Key] = useState<"cool_roofs" | "urban_tree_planting" | "cool_pavements">("cool_roofs");
  const [s10Step, setS10Step] = useState<number>(reduced ? 3 : 1);
  const [s11Progress, setS11Progress] = useState<number>(reduced ? 1 : 0);

  const TOTAL_ASSETS = 7;

  // Load all verified static assets ONCE and precompute Path2D geometry once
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
      const geometry = prepareCityGeometry(geo3D);
      setBundle({ geoMap, geo3D, geometry, wards, history, interventions, validation, opt100 });
    } catch (err) {
      setLoadErr(err instanceof Error ? err.message : "Unable to preload presentation datasets.");
    }
  }, []);

  useEffect(() => {
    preloadAssets();
  }, [preloadAssets]);

  // Adaptive quality monitor: detects sustained frame drops during active sessions only
  useEffect(() => {
    if (!started || quality === "low") return;
    let rafId = 0;
    let last = performance.now();
    let slowFrames = 0;
    let sampled = 0;
    const sampleWindow = 40;
    const check = (now: number) => {
      const dt = now - last;
      last = now;
      sampled += 1;
      if (dt > 42) slowFrames += 1;
      if (sampled >= sampleWindow) {
        if (slowFrames >= 14) {
          setQuality((prev) => (prev === "high" ? "standard" : "low"));
          setAutoDowngraded(true);
        }
        return; // stop monitoring after check window (0% idle CPU)
      }
      rafId = requestAnimationFrame(check);
    };
    rafId = requestAnimationFrame(check);
    return () => cancelAnimationFrame(rafId);
  }, [scene, started, quality]);

  // Keep ?scene=N synced for refresh safety
  useEffect(() => {
    if (!started) return;
    setParams({ scene: String(scene) }, { replace: true });
  }, [scene, started, setParams]);

  // Discrete, low-overhead scene entrance timers (clears immediately on scene leave!)
  useEffect(() => {
    if (!started) return;
    const timers: number[] = [];
    const instant = reduced;

    if (scene === 1) {
      if (instant) setS1Progress(1);
      else {
        setS1Progress(0);
        for (let i = 1; i <= 10; i++) {
          timers.push(window.setTimeout(() => setS1Progress(i / 10), i * 180));
        }
      }
    } else if (scene === 2) {
      setS2ShowThermal(instant);
      if (!instant) timers.push(window.setTimeout(() => setS2ShowThermal(true), 550));
    } else if (scene === 3) {
      setS3Exploded(!instant);
      if (!instant) {
        timers.push(window.setTimeout(() => setS3Exploded(false), 3200));
      }
    } else if (scene === 4) {
      if (instant) setS4Step(5);
      else {
        setS4Step(0);
        [1, 2, 3, 4, 5].forEach((st, i) => {
          timers.push(window.setTimeout(() => setS4Step(st), 300 + i * 500));
        });
      }
    } else if (scene === 5) {
      setS5Hotspots(false);
      if (instant) setS5Year(2025);
      else {
        setS5Year(2022);
        [2023, 2024, 2025, 2026].forEach((yr, i) => {
          timers.push(window.setTimeout(() => setS5Year(yr), (i + 1) * 1100));
        });
      }
    } else if (scene === 6) {
      if (instant) setS6Stage(3);
      else {
        setS6Stage(0);
        timers.push(window.setTimeout(() => setS6Stage(1), 250));
        timers.push(window.setTimeout(() => setS6Stage(2), 1150));
        timers.push(window.setTimeout(() => setS6Stage(3), 2100));
      }
    } else if (scene === 7) {
      if (quality === "low" || instant) {
        setS7Mode("weights");
      } else {
        setS7Mode("weights");
        timers.push(window.setTimeout(() => setS7Mode("3d"), 2000));
      }
    } else if (scene === 10) {
      if (instant) setS10Step(3);
      else {
        setS10Step(1);
        timers.push(window.setTimeout(() => setS10Step(2), 850));
        timers.push(window.setTimeout(() => setS10Step(3), 1700));
      }
    } else if (scene === 11) {
      if (instant) setS11Progress(1);
      else {
        setS11Progress(0);
        for (let i = 1; i <= 12; i++) {
          timers.push(window.setTimeout(() => setS11Progress(i / 12), i * 190));
        }
      }
    }

    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [scene, replayKey, started, reduced, quality]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) stageRef.current?.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  }, []);

  const goNext = useCallback(() => setScene((s) => Math.min(12, s + 1)), []);
  const goPrev = useCallback(() => setScene((s) => Math.max(1, s - 1)), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "Escape") {
        if (indexOpen) setIndexOpen(false);
        else if (qualityMenuOpen) setQualityMenuOpen(false);
        else navigate("/");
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
  }, [started, indexOpen, qualityMenuOpen, goNext, goPrev, toggleFullscreen, navigate]);

  // Precomputed color maps (computed ONCE per bundle — zero recomputation on frame ticks!)
  const colorMaps = useMemo(() => {
    if (!bundle) return null;
    const g = bundle.geometry;
    const neutral: Record<number, string> = {};
    for (const w of g.wards) neutral[w.id] = "#0D1B2E";

    const thermal = buildColorMap(g, COMMAND_LAYER_SPECS.thermal.stops, (id) => g.byId.get(id)?.lst ?? null);
    const vegetation = buildColorMap(g, COMMAND_LAYER_SPECS.vegetation.stops, (id) => g.byId.get(id)?.ndvi ?? null);
    const population = buildColorMap(g, COMMAND_LAYER_SPECS.population.stops, (id) => g.byId.get(id)?.popDensity ?? null);
    const hotspot = buildColorMap(g, COMMAND_LAYER_SPECS.hotspot.stops, (id) => g.byId.get(id)?.hotspotPct ?? null);
    const priority = buildColorMap(g, COMMAND_LAYER_SPECS.priority.stops, (id) => g.byId.get(id)?.priorityScore ?? null);

    const byYear: Record<number, Record<number, string>> = {};
    for (const yr of [2022, 2023, 2024, 2025, 2026]) {
      const m = new Map<number, number | null>();
      for (const r of bundle.history.records) {
        if (r.year === yr) m.set(r.ward_id, r.LST_C ?? null);
      }
      byYear[yr] = buildColorMap(g, COMMAND_LAYER_SPECS.thermal.stops, (id) => m.get(id) ?? null);
    }

    const byIv: Record<string, Record<number, string>> = {};
    for (const key of ["cool_roofs", "urban_tree_planting", "cool_pavements"]) {
      const m = new Map<number, number>();
      for (const r of bundle.interventions.records) {
        if (r.intervention_type === key) m.set(r.ward_id, r.suitability_score);
      }
      byIv[key] = buildColorMap(g, SUIT_STOPS, (id) => m.get(id) ?? null);
    }

    const spendMap = new Map<number, number>();
    for (const a of bundle.opt100.allocations) {
      spendMap.set(a.ward_id, (spendMap.get(a.ward_id) ?? 0) + a.expenditure_lakh_illustrative);
    }
    const optColors = buildColorMap(g, RUPEE_STOPS, (id) => spendMap.get(id) ?? null);
    const optOrder = [...spendMap.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);

    return { neutral, thermal, vegetation, population, hotspot, priority, byYear, byIv, optColors, optOrder };
  }, [bundle]);

  const optByType = useMemo(() => {
    if (!bundle) return [];
    const m: Record<string, number> = {};
    for (const a of bundle.opt100.allocations) {
      m[a.intervention_type] = (m[a.intervention_type] ?? 0) + a.expenditure_lakh_illustrative;
    }
    return Object.entries(m)
      .map(([k, v]) => ({ key: k, name: SHORT_IV_LABELS[k] ?? k, cr: v / 100 }))
      .sort((a, b) => b.cr - a.cr);
  }, [bundle]);

  const modisScatter = useMemo(() => {
    if (!bundle) return [];
    return (bundle.validation.modis_daily_strict ?? []).map((d: any) => ({
      date: String(d.date),
      modis: Number(Number(d.modis_mean_c).toFixed(2)),
      landsat: Number(Number(d.landsat_mean_c).toFixed(2)),
      n: Number(d.n_samples),
      bias: Number(Number(d.bias).toFixed(2)),
    }));
  }, [bundle]);

  const extremes = useMemo(() => {
    if (!bundle) return null;
    const sorted = [...bundle.wards].sort((a, b) => (b.lst_c_mean ?? 0) - (a.lst_c_mean ?? 0));
    const hottest = sorted[0];
    const coolest = sorted[sorted.length - 1];
    const pad = bundle.wards.find((w) => w.ward_id === 153);
    const hal = bundle.wards.find((w) => w.ward_id === 96);
    const diff = (hottest?.lst_c_mean ?? 0) - (coolest?.lst_c_mean ?? 0);
    return { hottest, coolest, pad, hal, diff };
  }, [bundle]);

  const maxDpr = quality === "high" ? 1.5 : 1.0;
  const tweenMs = quality === "low" ? 0 : 650;

  // Preparation screen
  if (!bundle || !colorMaps || !started) {
    return (
      <div
        ref={stageRef}
        className="min-h-screen w-full bg-[#030711] text-[#F1F5F9] flex flex-col items-center justify-center px-6 relative"
      >
        <button
          type="button"
          onClick={() => navigate("/")}
          className="absolute top-6 left-6 inline-flex items-center gap-1.5 text-[14px] text-[#94A3B8] hover:text-[#F1F5F9]"
        >
          <ArrowLeft className="w-4 h-4" /> Home
        </button>

        <div className="max-w-xl w-full flex flex-col items-center text-center gap-6">
          <h1 className="font-display text-[52px] sm:text-[68px] font-medium tracking-[-0.03em] leading-none">
            HEATWISE
          </h1>
          <p className="text-[20px] sm:text-[24px] text-[#CBD5E1]/85 leading-snug">
            A cooler Bengaluru begins with better decisions.
          </p>

          {loadErr ? (
            <div className="pt-2 flex flex-col items-center gap-3 text-[14px] text-[#FCA5A5]">
              <span>{loadErr}</span>
              <button
                type="button"
                onClick={preloadAssets}
                className="inline-flex items-center gap-2 px-5 py-2 border border-[#54D6F5]/60 text-[#F1F5F9]"
              >
                <RefreshCw className="w-4 h-4" /> Retry
              </button>
            </div>
          ) : !bundle ? (
            <div className="w-full max-w-xs flex flex-col gap-2 pt-2">
              <div className="h-1 bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#54D6F5] transition-all duration-300"
                  style={{ width: `${(loadCount / TOTAL_ASSETS) * 100}%` }}
                />
              </div>
              <p className="text-[13px] text-[#94A3B8] tabular-nums">
                Preparing city geometry… {loadCount}/{TOTAL_ASSETS}
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 pt-3">
              <button
                type="button"
                onClick={() => setStarted(true)}
                className="inline-flex items-center gap-2.5 px-8 py-3.5 text-[16px] font-medium bg-[#54D6F5] text-[#030711] hover:bg-[#7CE1F8] transition-colors"
              >
                <Play className="w-4 h-4" /> Start presentation
              </button>
              <p className="text-[13px] text-[#94A3B8]">
                ← / → or Space · F fullscreen · G scene index · R replay
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const sceneMeta = DEMO_SCENES[scene - 1];
  const modisM = bundle.validation.validation_metrics?.modis_validation?.strict_ge80_metrics ?? {};
  const maxSpendCr = Math.max(...optByType.map((b) => b.cr), 1);

  const s2Callouts: CanvasCallout[] =
    s2ShowThermal && extremes
      ? [
          {
            wardId: extremes.hottest.ward_id,
            label: `${extremes.hottest.ward_name} · ${extremes.hottest.lst_c_mean?.toFixed(1)}°C`,
            sublabel: "Warmest ward",
            color: "#E07A5F",
            align: "left",
          },
          {
            wardId: extremes.coolest.ward_id,
            label: `${extremes.coolest.ward_name} · ${extremes.coolest.lst_c_mean?.toFixed(1)}°C`,
            sublabel: "Coolest ward",
            color: "#6FA8C8",
            align: "right",
          },
        ]
      : [];

  return (
    <div
      ref={stageRef}
      className="h-screen w-full bg-[#030711] text-[#F1F5F9] flex flex-col overflow-hidden relative select-none"
    >
      {/* Main Full-Bleed Keynote Stage (NO presenter names at top!) */}
      <main className="flex-1 min-h-0 relative overflow-hidden">
        {/* SCENE 1 — BENGALURU FROM ABOVE */}
        {scene === 1 && (
          <div className="h-full w-full relative flex items-center justify-center">
            <div
              className="absolute inset-0 transition-transform duration-[2200ms] ease-out"
              style={{
                transform: s1Progress > 0.1 || reduced ? "scale(1)" : "scale(0.84)",
              }}
            >
              <WardCanvasMap
                geometry={bundle.geometry}
                colors={colorMaps.neutral}
                outlineOnly
                outlineProgress={s1Progress}
                transitionMs={0}
                maxDpr={maxDpr}
              />
            </div>
            <div
              className="relative z-10 text-center px-6 transition-opacity duration-1000 pointer-events-none"
              style={{ opacity: s1Progress >= 0.45 || reduced ? 1 : 0 }}
            >
              <h1
                className="font-display font-medium tracking-[-0.03em] leading-none text-[#F1F5F9]"
                style={{ fontSize: "clamp(3.2rem, 7.5vw, 6rem)" }}
              >
                HEATWISE
              </h1>
              <p
                className="text-[#CBD5E1] mt-4 font-light"
                style={{ fontSize: "clamp(1.25rem, 2.2vw, 1.85rem)" }}
              >
                A cooler Bengaluru begins with better decisions.
              </p>
            </div>
          </div>
        )}

        {/* SCENE 2 — ONE CITY. DIFFERENT TEMPERATURES. */}
        {scene === 2 && extremes && (
          <div className="h-full w-full relative flex items-center">
            <div className="absolute inset-0">
              <WardCanvasMap
                geometry={bundle.geometry}
                colors={s2ShowThermal ? colorMaps.thermal : colorMaps.neutral}
                transitionMs={tweenMs}
                callouts={s2Callouts}
                maxDpr={maxDpr}
              />
            </div>
            <div className="relative z-10 pl-8 lg:pl-14 max-w-md pointer-events-none">
              <div
                className="font-display font-medium tracking-[-0.03em] leading-none text-[#F1F5F9] tabular-nums"
                style={{ fontSize: "clamp(3.5rem, 7vw, 6rem)" }}
              >
                {extremes.diff.toFixed(1)}°C
              </div>
              <p
                className="text-[#CBD5E1] mt-3 leading-snug"
                style={{ fontSize: "clamp(1.2rem, 2vw, 1.7rem)" }}
              >
                difference across Bengaluru in the same summer.
              </p>
            </div>
          </div>
        )}

        {/* SCENE 3 — HEAT IS ONLY PART OF THE PROBLEM (SIGNATURE MOMENT 1) */}
        {scene === 3 && extremes && (
          <div className="h-full w-full relative flex flex-col items-center justify-center px-6 py-4">
            <div className="text-center mb-3 z-20">
              <h2
                className="font-display font-medium tracking-[-0.025em] leading-tight text-[#F1F5F9]"
                style={{ fontSize: "clamp(2rem, 4vw, 3.6rem)" }}
              >
                Heat is only part of the problem.
              </h2>
              <p
                className="text-[#CBD5E1]/85 mt-1"
                style={{ fontSize: "clamp(1.05rem, 1.6vw, 1.4rem)" }}
              >
                {s3Exploded
                  ? "Three aligned layers reveal where heat meets people."
                  : "Kaveripura is hottest (40.8°C) · HAL Airport repeats most · Padarayanapura ranks #1."}
              </p>
            </div>

            {/* Aligned CSS 3D exploded layer stack (ZERO extra WebGL contexts!) */}
            <div
              className="relative w-full max-w-[920px] h-[380px] sm:h-[440px] flex items-center justify-center"
              style={{ perspective: "1200px" }}
            >
              {[
                { key: "pop", label: "Population exposure", color: colorMaps.population, shift: -185, z: 3 },
                { key: "veg", label: "Vegetation deficit", color: colorMaps.vegetation, shift: 0, z: 2 },
                { key: "heat", label: "Surface heat", color: colorMaps.thermal, shift: 185, z: 1 },
              ].map((layer) => (
                <div
                  key={layer.key}
                  className="absolute w-[310px] h-[310px] sm:w-[370px] sm:h-[370px] transition-transform duration-[1400ms] ease-out"
                  style={{
                    zIndex: layer.z,
                    transform: s3Exploded
                      ? `translateX(${layer.shift}px) rotateX(48deg) rotateZ(-22deg)`
                      : `translateX(0px) rotateX(0deg) rotateZ(0deg)`,
                    opacity: !s3Exploded && layer.key !== "heat" ? 0.35 : 0.96,
                  }}
                >
                  <WardCanvasMap
                    geometry={bundle.geometry}
                    colors={layer.color}
                    transitionMs={0}
                    maxDpr={1}
                    strokeColor="rgba(148,163,184,0.28)"
                    callouts={
                      !s3Exploded && layer.key === "heat"
                        ? [
                            { wardId: 138, label: "Kaveripura · 40.8°C", sublabel: "Hottest", color: "#E07A5F", align: "right" },
                            { wardId: 153, label: "Padarayanapura", sublabel: "Rank #1 priority", color: "#54D6F5", align: "left" },
                          ]
                        : []
                    }
                  />
                  {s3Exploded && (
                    <div
                      className="absolute -bottom-8 left-1/2 -translate-x-1/2 whitespace-nowrap text-[#F1F5F9] font-medium"
                      style={{ fontSize: "18px" }}
                    >
                      {layer.label}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setS3Exploded((e) => !e)}
              className="mt-4 text-[15px] text-[#54D6F5] hover:underline z-20"
            >
              {s3Exploded ? "Converge layers" : "Separate layers"}
            </button>
          </div>
        )}

        {/* SCENE 4 — OBSERVING THE CITY */}
        {scene === 4 && (
          <div className="h-full w-full relative flex items-center justify-center px-8">
            <div className="absolute inset-0 opacity-65">
              <WardCanvasMap
                geometry={bundle.geometry}
                colors={
                  s4Step >= 5
                    ? colorMaps.priority
                    : s4Step >= 3
                      ? colorMaps.population
                      : s4Step >= 2
                        ? colorMaps.vegetation
                        : s4Step >= 1
                          ? colorMaps.thermal
                          : colorMaps.neutral
                }
                transitionMs={tweenMs}
                maxDpr={maxDpr}
              />
            </div>

            <div className="relative z-10 w-full max-w-[1160px] flex flex-col gap-6 pointer-events-none">
              <h2
                className="font-display font-medium tracking-[-0.025em] leading-tight text-[#F1F5F9]"
                style={{ fontSize: "clamp(2.2rem, 4.5vw, 4rem)" }}
              >
                Seven public sources.<br />One city model.
              </h2>

              <div className="flex flex-wrap gap-x-8 gap-y-4 pt-2 max-w-3xl">
                {DATA_INTEGRATION_LAYERS.map((d, i) => (
                  <div
                    key={d.label}
                    className="transition-all duration-700"
                    style={{
                      opacity: i < s4Step ? 1 : 0,
                      transform: i < s4Step ? "translateY(0)" : "translateY(14px)",
                    }}
                  >
                    <div className="text-[22px] sm:text-[26px] font-display font-medium text-[#F1F5F9]">
                      {d.label}
                    </div>
                    <div className="text-[16px] text-[#54D6F5]">{d.source}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SCENE 5 — FIVE SUMMERS */}
        {scene === 5 && (
          <div className="h-full w-full relative flex items-center">
            <div className="absolute inset-0">
              <WardCanvasMap
                geometry={bundle.geometry}
                colors={s5Hotspots ? colorMaps.hotspot : colorMaps.byYear[s5Year]}
                transitionMs={tweenMs}
                maxDpr={maxDpr}
              />
            </div>
            <div className="relative z-10 pl-8 lg:pl-14 max-w-md flex flex-col gap-3">
              <div
                className="font-display font-medium tracking-[-0.03em] leading-none text-[#F1F5F9] tabular-nums"
                style={{ fontSize: "clamp(3.6rem, 7.5vw, 6.2rem)" }}
              >
                {s5Hotspots ? "31" : s5Year}
              </div>
              <p
                className="text-[#CBD5E1] leading-snug"
                style={{ fontSize: "clamp(1.15rem, 1.9vw, 1.6rem)" }}
              >
                {s5Hotspots
                  ? "clear summer scenes reveal neighbourhoods that overheat year after year."
                  : "March–May surface heat observations across Bengaluru."}
              </p>
              {!s5Hotspots && quality !== "low" && (
                <p className="text-[14px] text-[#94A3B8]">
                  Colour fades between annual observations are visual transitions only.
                </p>
              )}
              <div className="flex flex-wrap gap-2 pt-2">
                {[2022, 2023, 2024, 2025, 2026].map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => {
                      setS5Hotspots(false);
                      setS5Year(yr);
                    }}
                    className={`px-3 py-1 text-[16px] tabular-nums border-b-2 transition-colors ${
                      !s5Hotspots && s5Year === yr
                        ? "border-[#54D6F5] text-[#F1F5F9]"
                        : "border-transparent text-[#94A3B8] hover:text-[#F1F5F9]"
                    }`}
                  >
                    {yr}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setS5Hotspots((h) => !h)}
                  className={`ml-2 px-3 py-1 text-[16px] border-b-2 transition-colors ${
                    s5Hotspots
                      ? "border-[#C97A40] text-[#F1F5F9]"
                      : "border-transparent text-[#C97A40] hover:text-[#F1F5F9]"
                  }`}
                >
                  Persistent hotspots
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SCENE 6 — CAN WE TRUST THE DATA? */}
        {scene === 6 && (
          <div className="h-full w-full flex items-center justify-center px-8 lg:px-14">
            <div className="w-full max-w-[1280px] grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-10 items-center">
              <div className="flex items-center justify-center h-[360px] sm:h-[420px]">
                <AnimatedModisScatter points={modisScatter} progress={Math.min(1, s6Stage / 2)} />
              </div>
              <div className="flex flex-col gap-6">
                <h2
                  className="font-display font-medium tracking-[-0.025em] leading-tight text-[#F1F5F9]"
                  style={{ fontSize: "clamp(2rem, 3.8vw, 3.4rem)" }}
                >
                  Independent cross-check.
                </h2>
                <div className="grid grid-cols-2 gap-x-8 gap-y-5 tabular-nums">
                  <div className="transition-opacity duration-500" style={{ opacity: s6Stage >= 1 ? 1 : 0.15 }}>
                    <div className="font-display text-[40px] sm:text-[52px] leading-none text-[#54D6F5]">
                      {Number(modisM.pearson_r ?? 0.683).toFixed(2)}
                    </div>
                    <div className="text-[16px] text-[#CBD5E1] mt-1">spatial correlation</div>
                  </div>
                  <div className="transition-opacity duration-500" style={{ opacity: s6Stage >= 2 ? 1 : 0.15 }}>
                    <div className="font-display text-[40px] sm:text-[52px] leading-none text-[#E28A78]">
                      +{Number(modisM.bias ?? 6.543).toFixed(2)}°C
                    </div>
                    <div className="text-[16px] text-[#CBD5E1] mt-1">systematic offset</div>
                  </div>
                  <div className="transition-opacity duration-500" style={{ opacity: s6Stage >= 3 ? 1 : 0.15 }}>
                    <div className="font-display text-[36px] sm:text-[44px] leading-none text-[#F1F5F9]">
                      2,382
                    </div>
                    <div className="text-[16px] text-[#CBD5E1] mt-1">matched pixels · 7 dates</div>
                  </div>
                  <div className="transition-opacity duration-500" style={{ opacity: s6Stage >= 3 ? 1 : 0.15 }}>
                    <div className="font-display text-[36px] sm:text-[44px] leading-none text-[#7DA88A]">
                      25 / 25
                    </div>
                    <div className="text-[16px] text-[#CBD5E1] mt-1">automated checks</div>
                  </div>
                </div>
                <p className="text-[17px] text-[#CBD5E1]/85 leading-snug">
                  Correlation does not mean absolute accuracy. MODIS is not ground truth, and manual field verification remains pending.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* SCENE 7 — TURNING EVIDENCE INTO PRIORITY (SIGNATURE MOMENT 2) */}
        {scene === 7 && (
          <div className="h-full w-full relative flex items-center">
            <div className="absolute inset-0">
              {s7Mode === "3d" && quality !== "low" ? (
                <Suspense fallback={<div className="h-full w-full bg-[#030711]" />}>
                  <BengaluruCity3D
                    geojson={bundle.geo3D}
                    layer="priority"
                    cinematic={quality === "high"}
                    skipIntro={reduced || quality !== "high"}
                    customLayerSpecs={DEMO_3D_SPECS}
                    maxExtrusionHeight={1.15}
                    baseExtrusionHeight={0.05}
                    subtleGrid
                    cameraPosition={[9.2, 10.6, 11.4]}
                    cameraTarget={[0, 0.25, 0]}
                    missingColor={MISSING_DATA_COLOR}
                    heightClass="h-full w-full"
                  />
                </Suspense>
              ) : (
                <WardCanvasMap
                  geometry={bundle.geometry}
                  colors={colorMaps.priority}
                  transitionMs={tweenMs}
                  maxDpr={maxDpr}
                  callouts={[
                    { wardId: 153, label: "Padarayanapura · 97.0", color: "#54D6F5", align: "left" },
                    { wardId: 53, label: "Vrisabhavathi Nagar · 95.1", color: "#E07A5F", align: "right" },
                  ]}
                />
              )}
            </div>

            <div className="relative z-10 pl-8 lg:pl-14 max-w-sm flex flex-col gap-5">
              <h2
                className="font-display font-medium tracking-[-0.025em] leading-tight text-[#F1F5F9]"
                style={{ fontSize: "clamp(2rem, 3.6vw, 3.1rem)" }}
              >
                From evidence to priority.
              </h2>
              <div className="flex flex-col gap-3.5 text-[20px]">
                <div className="flex justify-between items-baseline border-b border-[#C85A32]/60 pb-1">
                  <span className="text-[#CBD5E1]">Heat hazard</span>
                  <span className="font-display font-medium text-[#F1F5F9] text-[28px]">45%</span>
                </div>
                <div className="flex justify-between items-baseline border-b border-[#4E8A63]/60 pb-1">
                  <span className="text-[#CBD5E1]">Vegetation deficit</span>
                  <span className="font-display font-medium text-[#F1F5F9] text-[28px]">25%</span>
                </div>
                <div className="flex justify-between items-baseline border-b border-[#6FA8C8]/60 pb-1">
                  <span className="text-[#CBD5E1]">Population exposure</span>
                  <span className="font-display font-medium text-[#F1F5F9] text-[28px]">30%</span>
                </div>
              </div>
              {quality !== "low" && (
                <button
                  type="button"
                  onClick={() => setS7Mode((m) => (m === "3d" ? "weights" : "3d"))}
                  className="self-start text-[15px] text-[#54D6F5] hover:underline"
                >
                  {s7Mode === "3d" ? "Show flat priority map" : "Elevate to 3D model"}
                </button>
              )}
              <p className="text-[14px] text-[#94A3B8]">
                {s7Mode === "3d" && quality !== "low"
                  ? "Height represents priority score, not buildings."
                  : "All 225 wards scored from 0 to 100."}
              </p>
            </div>
          </div>
        )}

        {/* SCENE 8 — INSIDE A NEIGHBOURHOOD (Smooth Canvas zoom into Padarayanapura!) */}
        {scene === 8 && extremes?.pad && (
          <div className="h-full w-full relative flex items-center">
            <div className="absolute inset-0">
              <WardCanvasMap
                geometry={bundle.geometry}
                colors={colorMaps.priority}
                focusWardId={153}
                focusPadding={3.2}
                dimOthersAlpha={0.14}
                highlightStroke="#54D6F5"
                transitionMs={tweenMs}
                maxDpr={maxDpr}
              />
            </div>

            <div className="relative z-10 w-full h-full flex flex-col justify-between p-8 lg:p-14 pointer-events-none">
              <div>
                <h2
                  className="font-display font-medium tracking-[-0.03em] leading-none text-[#F1F5F9]"
                  style={{ fontSize: "clamp(2.4rem, 5vw, 4.4rem)" }}
                >
                  Padarayanapura
                </h2>
                <p className="text-[22px] text-[#54D6F5] mt-2">
                  Rank #1 of 225 wards
                </p>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 max-w-4xl tabular-nums">
                <div>
                  <div className="font-display text-[36px] sm:text-[50px] leading-none text-[#F1F5F9]">
                    {extremes.pad.priority_score?.toFixed(1)}
                  </div>
                  <div className="text-[16px] text-[#CBD5E1] mt-1">priority score</div>
                </div>
                <div>
                  <div className="font-display text-[36px] sm:text-[50px] leading-none text-[#E09153]">
                    {extremes.pad.lst_c_mean?.toFixed(1)}°C
                  </div>
                  <div className="text-[16px] text-[#CBD5E1] mt-1">surface temp.</div>
                </div>
                <div>
                  <div className="font-display text-[36px] sm:text-[50px] leading-none text-[#7FB2D4]">
                    102k
                  </div>
                  <div className="text-[16px] text-[#CBD5E1] mt-1">residents / km²</div>
                </div>
                <div>
                  <div className="font-display text-[36px] sm:text-[50px] leading-none text-[#7DA88A]">
                    {extremes.pad.ndvi_primary?.toFixed(2)}
                  </div>
                  <div className="text-[16px] text-[#CBD5E1] mt-1">vegetation index</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SCENE 9 — DIFFERENT PLACES NEED DIFFERENT SOLUTIONS */}
        {scene === 9 && (
          <div className="h-full w-full grid grid-cols-1 lg:grid-cols-[1fr_1.15fr] items-center px-8 lg:px-14 gap-8">
            <div className="flex flex-col gap-6">
              <h2
                className="font-display font-medium tracking-[-0.025em] leading-tight text-[#F1F5F9]"
                style={{ fontSize: "clamp(2rem, 3.6vw, 3.2rem)" }}
              >
                Different places need different solutions.
              </h2>
              <div className="grid grid-cols-3 gap-4">
                {[
                  { key: "cool_roofs" as const, label: "Reflective roofs", El: ReflectiveRoofsSVG },
                  { key: "urban_tree_planting" as const, label: "Tree-lined streets", El: TreeLinedStreetsSVG },
                  { key: "cool_pavements" as const, label: "Cool road surfaces", El: CoolRoadSurfacesSVG },
                ].map(({ key, label, El }) => {
                  const active = s9Key === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setS9Key(key)}
                      className={`flex flex-col items-center gap-2 pb-2 border-b-2 transition-colors ${
                        active ? "border-[#54D6F5] text-[#F1F5F9]" : "border-transparent text-[#94A3B8] hover:text-[#CBD5E1]"
                      }`}
                    >
                      <El active={active} />
                      <span className="text-[15px] text-center">{label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[15px] text-[#94A3B8]">
                Plus four more options: {OTHER_4_IVS.join(" · ")}.
              </p>
              <p className="text-[14px] text-[#94A3B8]">
                Suitability maps show contextual fit — not measured °C cooling predictions.
              </p>
            </div>
            <div className="h-[360px] lg:h-[520px]">
              <WardCanvasMap
                geometry={bundle.geometry}
                colors={colorMaps.byIv[s9Key]}
                transitionMs={tweenMs}
                maxDpr={maxDpr}
              />
            </div>
          </div>
        )}

        {/* SCENE 10 — THE ₹100 CRORE QUESTION */}
        {scene === 10 && (
          <div className="h-full w-full flex flex-col justify-center items-center text-center px-8 gap-8">
            <h2
              className="font-display font-medium tracking-[-0.03em] leading-[1.05] text-[#F1F5F9]"
              style={{ fontSize: "clamp(3rem, 6.8vw, 5.8rem)" }}
            >
              ₹100 crore.<br />Where should it go?
            </h2>
            <div className="flex flex-wrap justify-center gap-10 pt-4 text-[20px] sm:text-[24px]">
              <div className="transition-opacity duration-500" style={{ opacity: s10Step >= 1 ? 1 : 0 }}>
                <span className="text-[#54D6F5] font-display font-medium text-[32px]">10%</span>
                <span className="block text-[#CBD5E1] text-[16px]">max per ward</span>
              </div>
              <div className="transition-opacity duration-500" style={{ opacity: s10Step >= 2 ? 1 : 0 }}>
                <span className="text-[#54D6F5] font-display font-medium text-[32px]">≥ 20 wards</span>
                <span className="block text-[#CBD5E1] text-[16px]">minimum coverage</span>
              </div>
              <div className="transition-opacity duration-500" style={{ opacity: s10Step >= 3 ? 1 : 0 }}>
                <span className="text-[#54D6F5] font-display font-medium text-[32px]">7 actions</span>
                <span className="block text-[#CBD5E1] text-[16px]">illustrative costs</span>
              </div>
            </div>
          </div>
        )}

        {/* SCENE 11 — OPTIMISING BENGALURU (SIGNATURE MOMENT 3) */}
        {scene === 11 && (
          <div className="h-full w-full grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] items-center px-8 lg:px-14 gap-8">
            <div className="h-[360px] lg:h-[560px]">
              <WardCanvasMap
                geometry={bundle.geometry}
                colors={colorMaps.optColors}
                revealOrder={colorMaps.optOrder}
                revealProgress={s11Progress}
                transitionMs={0}
                maxDpr={maxDpr}
              />
            </div>
            <div className="flex flex-col gap-6">
              <div>
                <div
                  className="font-display font-medium leading-none text-[#54D6F5] tabular-nums"
                  style={{ fontSize: "clamp(2.8rem, 5vw, 4.4rem)" }}
                >
                  ₹{(100 * s11Progress).toFixed(1)} Cr
                </div>
                <div className="text-[20px] text-[#CBD5E1] mt-2 tabular-nums">
                  {Math.round((bundle.opt100.selected_ward_count ?? 55) * s11Progress)} wards ·{" "}
                  {Math.round((bundle.opt100.selected_action_count ?? 106) * s11Progress)} projects
                </div>
              </div>

              <div className="flex flex-col gap-3.5 pt-2">
                {optByType.map((b) => (
                  <div key={b.key} className="flex flex-col gap-1">
                    <div className="flex justify-between text-[16px] tabular-nums">
                      <span className="text-[#CBD5E1]">{b.name}</span>
                      <span className="text-[#F1F5F9]">₹{(b.cr * s11Progress).toFixed(1)} Cr</span>
                    </div>
                    <div className="h-2.5 bg-slate-800/90 overflow-hidden">
                      <div
                        className="h-full bg-[#54D6F5] transition-all duration-200"
                        style={{ width: `${(b.cr / maxSpendCr) * 100 * s11Progress}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[14px] text-[#94A3B8]">
                Progressive reveal of the verified precomputed ₹100 Cr allocation (illustrative costs).
              </p>
            </div>
          </div>
        )}

        {/* SCENE 12 — THE COMPLETE SYSTEM & CREDITS */}
        {scene === 12 && (
          <div className="h-full w-full relative flex items-center justify-center px-8">
            <div className="absolute inset-0 opacity-35">
              <WardCanvasMap
                geometry={bundle.geometry}
                colors={colorMaps.priority}
                transitionMs={0}
                maxDpr={maxDpr}
              />
            </div>
            <div className="relative z-10 max-w-4xl text-center flex flex-col items-center gap-7">
              <div className="flex flex-wrap justify-center items-center gap-3 text-[18px] sm:text-[22px] text-[#54D6F5]">
                {WORKFLOW_WORDS.map((w, i) => (
                  <span key={w} className="inline-flex items-center gap-3">
                    <span>{w}</span>
                    {i < WORKFLOW_WORDS.length - 1 && <ArrowRight className="w-4 h-4 text-slate-500" />}
                  </span>
                ))}
              </div>
              <h2
                className="font-display font-medium tracking-[-0.03em] leading-[1.08] text-[#F1F5F9]"
                style={{ fontSize: "clamp(2.2rem, 4.8vw, 4.2rem)" }}
              >
                From identifying urban heat<br />to deciding what to do about it.
              </h2>

              <div className="pt-6 border-t border-slate-700/70 flex flex-col items-center gap-1.5 text-[16px] text-[#CBD5E1]">
                <div className="flex flex-wrap justify-center gap-x-6 gap-y-1">
                  {TEAM_CREDITS.map((name) => (
                    <span key={name}>{name}</span>
                  ))}
                </div>
                <div className="text-[14px] text-[#94A3B8]">
                  Batch 13 | CSE7 · Guided by Dr Ravi Kumar BN, Associate Professor
                </div>
                <div className="text-[14px] text-[#94A3B8]">
                  BMS Institute of Technology and Management
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Discreet Bottom Control Bar (no presenter names!) */}
      <footer className="h-11 shrink-0 px-5 flex items-center justify-between gap-4 bg-[#030711]/90 z-30 border-t border-slate-800/40 opacity-80 hover:opacity-100 transition-opacity">
        <div className="flex items-center gap-2">
          <button type="button" onClick={goPrev} disabled={scene <= 1} aria-label="Previous scene" className="p-1.5 text-[#CBD5E1] hover:text-[#54D6F5] disabled:opacity-30">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-[12px] text-[#94A3B8] tabular-nums">
            {String(scene).padStart(2, "0")} / 12
          </span>
          <button type="button" onClick={goNext} disabled={scene >= 12} aria-label="Next scene" className="p-1.5 text-[#CBD5E1] hover:text-[#54D6F5] disabled:opacity-30">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 max-w-sm h-0.5 bg-slate-800 overflow-hidden">
          <div className="h-full bg-[#54D6F5] transition-all duration-300" style={{ width: `${(scene / 12) * 100}%` }} />
        </div>

        <div className="flex items-center gap-1.5 text-[12px] relative">
          <button
            type="button"
            onClick={() => setQualityMenuOpen((o) => !o)}
            title="Rendering quality"
            className="inline-flex items-center gap-1 px-2 py-1 text-[#94A3B8] hover:text-[#F1F5F9]"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline capitalize">{quality}</span>
          </button>
          {qualityMenuOpen && (
            <div className="absolute bottom-9 right-16 bg-[#07152B] border border-slate-700 p-1.5 flex flex-col gap-0.5 min-w-[140px] shadow-xl">
              {(["high", "standard", "low"] as QualityMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setQuality(m);
                    setAutoDowngraded(false);
                    setQualityMenuOpen(false);
                  }}
                  className={`px-3 py-1.5 text-left text-[12px] capitalize ${
                    quality === m ? "bg-[#54D6F5]/18 text-[#54D6F5]" : "text-[#CBD5E1] hover:bg-slate-800"
                  }`}
                >
                  {m} quality
                </button>
              ))}
              {autoDowngraded && (
                <div className="px-2 pt-1 text-[10px] text-[#C9B27C]">Auto-adjusted for smoothness</div>
              )}
            </div>
          )}
          <button type="button" onClick={() => setReplayKey((k) => k + 1)} title="Replay (R)" aria-label="Replay scene" className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9]">
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setIndexOpen((o) => !o)} title="Scenes (G)" aria-label="Scene index" className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9]">
            <List className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={toggleFullscreen} title="Fullscreen (F)" aria-label="Toggle fullscreen" className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9]">
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button type="button" onClick={() => navigate("/")} title="Exit (Esc)" aria-label="Exit demo" className="p-1.5 text-[#94A3B8] hover:text-[#F1F5F9]">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </footer>

      {/* Scene Index Drawer */}
      {indexOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/55"
          role="dialog"
          aria-modal="true"
          aria-label="Scene index"
          onClick={() => setIndexOpen(false)}
        >
          <div className="w-full max-w-[380px] h-full bg-[#07152B] border-l border-slate-700/80 flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 h-12 shrink-0 border-b border-slate-800 flex items-center justify-between">
              <span className="text-[14px] font-medium text-[#F1F5F9]">Scenes (G)</span>
              <button type="button" onClick={() => setIndexOpen(false)} aria-label="Close scene index" className="text-[#94A3B8] hover:text-[#F1F5F9]">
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
                      scene === s.id ? "bg-[#54D6F5]/14" : "hover:bg-slate-800/40"
                    }`}
                  >
                    <div className="flex justify-between text-[13px]">
                      <span className="text-[#F1F5F9]">
                        {String(s.id).padStart(2, "0")}. {s.title}
                      </span>
                      <span className="text-[#94A3B8] tabular-nums">{s.durationHint}</span>
                    </div>
                    <div className="text-[11px] text-[#94A3B8] mt-0.5">{s.cue}</div>
                  </button>
                </li>
              ))}
            </ul>
            <div className="px-5 py-3 border-t border-slate-800 flex justify-between text-[12px]">
              <button
                type="button"
                onClick={() => {
                  setScene(1);
                  setIndexOpen(false);
                }}
                className="text-[#54D6F5] hover:underline"
              >
                Restart from Scene 1
              </button>
              <span className="text-[#94A3B8]">{sceneMeta.title}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
