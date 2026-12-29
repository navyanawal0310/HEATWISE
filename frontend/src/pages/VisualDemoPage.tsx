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
  bakeLayerBitmap,
  buildStageGeometry,
  CachedBitmapCanvas,
  CinematicCamera,
  FocusedWardOverlay,
  ProgressiveAllocationCanvas,
  type CameraTarget,
  type LayerBitmaps,
  type StageGeometry,
} from "@/components/CinematicStage";
import {
  CoolRoadSurfacesSVG,
  ReflectiveRoofsSVG,
  TreeLinedStreetsSVG,
} from "@/components/InterventionIllustrations";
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

const loadCity3D = () => import("@/components/BengaluruCity3D");
const BengaluruCity3D = lazy(() =>
  loadCity3D().then((m) => ({ default: m.BengaluruCity3D }))
);

type QualityMode = "high" | "standard" | "low";

interface DemoBundle {
  geo3D: WardGeoJSON;
  geometry: StageGeometry;
  bitmaps: LayerBitmaps;
  optColors: Record<number, string>;
  optOrder: number[];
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

function mapColors(
  geom: StageGeometry,
  stops: Array<[number, string]>,
  getVal: (id: number) => number | null
): Record<number, string> {
  const out: Record<number, string> = {};
  for (const w of geom.wards) {
    const v = getVal(w.id);
    out[w.id] = v != null && Number.isFinite(v) ? interpolateColor(v, stops) : MISSING_DATA_COLOR;
  }
  return out;
}

function AnimatedModisScatter({
  points,
  progress,
}: {
  points: Array<{ date: string; modis: number; landsat: number; n: number; bias: number }>;
  progress: number;
}) {
  const minT = 28;
  const maxT = 43;
  const padL = 78;
  const padB = 48;
  const padT = 20;
  const padR = 24;
  const W = 560;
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
      {ticks.map((t) => (
        <g key={t}>
          <line x1={padL} y1={toY(t)} x2={W - padR} y2={toY(t)} stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
          <line x1={toX(t)} y1={padT} x2={toX(t)} y2={H - padB} stroke="rgba(148,163,184,0.10)" strokeWidth="1" />
          <text x={padL - 10} y={toY(t) + 5} textAnchor="end" fill="#94A3B8" fontSize="16">{t}°</text>
          <text x={toX(t)} y={H - padB + 22} textAnchor="middle" fill="#94A3B8" fontSize="16">{t}°</text>
        </g>
      ))}
      <text x={padL + plotW / 2} y={H - 4} textAnchor="middle" fill="#CBD5E1" fontSize="16">MODIS mean (°C)</text>
      <text x={16} y={padT + plotH / 2} textAnchor="middle" fill="#CBD5E1" fontSize="16" transform={`rotate(-90 16 ${padT + plotH / 2})`}>
        Landsat mean (°C)
      </text>
      <line
        x1={toX(minT)}
        y1={toY(minT)}
        x2={toX(maxT)}
        y2={toY(maxT)}
        stroke="#94A3B8"
        strokeWidth="2"
        strokeDasharray="6 6"
        strokeOpacity={0.8}
        style={{ strokeDashoffset: (1 - Math.min(1, progress * 1.4)) * lineLen }}
      />
      <text x={toX(38.2)} y={toY(36.7)} fill="#94A3B8" fontSize="16">1:1 line</text>
      {points.slice(0, visibleCount).map((pt) => {
        const r = 8 + Math.min(8, Math.sqrt(pt.n) / 3.2);
        return (
          <circle key={pt.date} cx={toX(pt.modis)} cy={toY(pt.landsat)} r={r} fill="#54D6F5" fillOpacity={0.92} stroke="#030711" strokeWidth="1.5" />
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
  const [loadPct, setLoadPct] = useState(0);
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
  // Standard quality is the requested default for smooth laptop playback
  const [quality, setQuality] = useState<QualityMode>(reduced ? "low" : "standard");
  const [qualityMenuOpen, setQualityMenuOpen] = useState<boolean>(false);

  // Scene sub-phases (discrete low-frequency triggers — NEVER 60fps React loops!)
  const [s1Entered, setS1Entered] = useState<boolean>(reduced);
  const [s2Focus, setS2Focus] = useState<"city" | "kaveripura" | "ulsoor" | "gap">("city");
  const [s3Exploded, setS3Exploded] = useState<boolean>(false);
  const [s3Orbit, setS3Orbit] = useState<number>(0);
  const [s4Step, setS4Step] = useState<number>(reduced ? 5 : 0);
  const [s5Year, setS5Year] = useState<number>(2025);
  const [s5Hotspots, setS5Hotspots] = useState<boolean>(false);
  const [s6Stage, setS6Stage] = useState<number>(reduced ? 3 : 0);
  const [s7Elevated, setS7Elevated] = useState<boolean>(reduced);
  const [s9Key, setS9Key] = useState<"cool_roofs" | "urban_tree_planting" | "cool_pavements">("cool_roofs");
  const [s10Step, setS10Step] = useState<number>(reduced ? 3 : 1);
  const [s11Progress, setS11Progress] = useState<number>(reduced ? 1 : 0);
  const [s12ZoomedOut, setS12ZoomedOut] = useState<boolean>(reduced);

  // Load verified static data ONCE and pre-bake reusable offscreen bitmaps ONCE
  const preload = useCallback(async () => {
    setLoadErr(null);
    setLoadPct(10);
    try {
      const [geo3D, wards, history, interventions, validation, opt100] = await Promise.all([
        staticData.geojson3D(),
        staticData.wards(),
        staticData.allHistory(),
        staticData.allInterventions(),
        staticData.validation(),
        staticData.demoOptimization100Cr(),
      ]);
      setLoadPct(65);

      const geometry = buildStageGeometry(geo3D, 1000);
      const res = 1024;
      const neutralColors: Record<number, string> = {};
      for (const w of geometry.wards) neutralColors[w.id] = "#0C192C";

      const bitmaps: LayerBitmaps = {
        neutral: bakeLayerBitmap(geometry, neutralColors, { res, stroke: "rgba(148,163,184,0.22)", lineWidth: 0.7 }),
        outline: bakeLayerBitmap(geometry, neutralColors, { res, outlineOnly: true, stroke: "rgba(84,214,245,0.78)", lineWidth: 1.25 }),
        thermal: bakeLayerBitmap(geometry, mapColors(geometry, COMMAND_LAYER_SPECS.thermal.stops, (id) => geometry.byId.get(id)?.lst ?? null), { res }),
        vegetation: bakeLayerBitmap(geometry, mapColors(geometry, COMMAND_LAYER_SPECS.vegetation.stops, (id) => geometry.byId.get(id)?.ndvi ?? null), { res }),
        population: bakeLayerBitmap(geometry, mapColors(geometry, COMMAND_LAYER_SPECS.population.stops, (id) => geometry.byId.get(id)?.popDensity ?? null), { res }),
        hotspot: bakeLayerBitmap(geometry, mapColors(geometry, COMMAND_LAYER_SPECS.hotspot.stops, (id) => geometry.byId.get(id)?.hotspotPct ?? null), { res }),
        priority: bakeLayerBitmap(geometry, mapColors(geometry, COMMAND_LAYER_SPECS.priority.stops, (id) => geometry.byId.get(id)?.priorityScore ?? null), { res }),
        byYear: {},
        byIv: {},
      };

      for (const yr of [2022, 2023, 2024, 2025, 2026]) {
        const m = new Map<number, number | null>();
        for (const r of history.records) if (r.year === yr) m.set(r.ward_id, r.LST_C ?? null);
        bitmaps.byYear[yr] = bakeLayerBitmap(geometry, mapColors(geometry, COMMAND_LAYER_SPECS.thermal.stops, (id) => m.get(id) ?? null), { res });
      }

      for (const key of ["cool_roofs", "urban_tree_planting", "cool_pavements"]) {
        const m = new Map<number, number>();
        for (const r of interventions.records) if (r.intervention_type === key) m.set(r.ward_id, r.suitability_score);
        bitmaps.byIv[key] = bakeLayerBitmap(geometry, mapColors(geometry, SUIT_STOPS, (id) => m.get(id) ?? null), { res });
      }

      const spendMap = new Map<number, number>();
      for (const a of opt100.allocations) {
        spendMap.set(a.ward_id, (spendMap.get(a.ward_id) ?? 0) + a.expenditure_lakh_illustrative);
      }
      const optColors = mapColors(geometry, RUPEE_STOPS, (id) => spendMap.get(id) ?? null);
      const optOrder = [...spendMap.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);

      setLoadPct(100);
      setBundle({ geo3D, geometry, bitmaps, optColors, optOrder, wards, history, interventions, validation, opt100 });
    } catch (err) {
      setLoadErr(err instanceof Error ? err.message : "Unable to load presentation data.");
    }
  }, []);

  useEffect(() => {
    preload();
  }, [preload]);

  // Pre-warm the Three.js chunk silently on Scene 6 so Scene 7 3D elevates instantaneously
  useEffect(() => {
    if (scene === 6 && quality !== "low") {
      loadCity3D().catch(() => {});
    }
  }, [scene, quality]);

  useEffect(() => {
    if (!started) return;
    setParams({ scene: String(scene) }, { replace: true });
  }, [scene, started, setParams]);

  // Drive coordinated camera & layer choreography per scene (clears timers immediately on leave!)
  useEffect(() => {
    if (!started) return;
    const timers: number[] = [];
    const instant = reduced;

    if (scene === 1) {
      setS1Entered(instant);
      if (!instant) timers.push(window.setTimeout(() => setS1Entered(true), 120));
    } else if (scene === 2) {
      if (instant) setS2Focus("gap");
      else {
        setS2Focus("city");
        timers.push(window.setTimeout(() => setS2Focus("kaveripura"), 900));
        timers.push(window.setTimeout(() => setS2Focus("ulsoor"), 2800));
        timers.push(window.setTimeout(() => setS2Focus("gap"), 4700));
      }
    } else if (scene === 3) {
      setS3Exploded(!instant);
      setS3Orbit(0);
      if (!instant) {
        timers.push(window.setTimeout(() => setS3Orbit(16), 900));
        timers.push(window.setTimeout(() => setS3Orbit(-10), 2600));
        timers.push(window.setTimeout(() => { setS3Exploded(false); setS3Orbit(0); }, 4400));
      }
    } else if (scene === 4) {
      if (instant) setS4Step(5);
      else {
        setS4Step(0);
        [1, 2, 3, 4, 5].forEach((st, i) => {
          timers.push(window.setTimeout(() => setS4Step(st), 300 + i * 520));
        });
      }
    } else if (scene === 5) {
      setS5Hotspots(false);
      if (instant) setS5Year(2025);
      else {
        setS5Year(2022);
        [2023, 2024, 2025, 2026].forEach((yr, i) => {
          timers.push(window.setTimeout(() => setS5Year(yr), (i + 1) * 1050));
        });
      }
    } else if (scene === 6) {
      if (instant) setS6Stage(3);
      else {
        setS6Stage(0);
        timers.push(window.setTimeout(() => setS6Stage(1), 220));
        timers.push(window.setTimeout(() => setS6Stage(2), 1100));
        timers.push(window.setTimeout(() => setS6Stage(3), 2000));
      }
    } else if (scene === 7) {
      setS7Elevated(instant);
      if (!instant) timers.push(window.setTimeout(() => setS7Elevated(true), 1700));
    } else if (scene === 10) {
      if (instant) setS10Step(3);
      else {
        setS10Step(1);
        timers.push(window.setTimeout(() => setS10Step(2), 800));
        timers.push(window.setTimeout(() => setS10Step(3), 1600));
      }
    } else if (scene === 11) {
      if (instant) setS11Progress(1);
      else {
        setS11Progress(0);
        for (let i = 1; i <= 14; i++) {
          timers.push(window.setTimeout(() => setS11Progress(i / 14), i * 180));
        }
      }
    } else if (scene === 12) {
      setS12ZoomedOut(instant);
      if (!instant) timers.push(window.setTimeout(() => setS12ZoomedOut(true), 160));
    }

    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [scene, replayKey, started, reduced]);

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

  const extremes = useMemo(() => {
    if (!bundle) return null;
    const sorted = [...bundle.wards].sort((a, b) => (b.lst_c_mean ?? 0) - (a.lst_c_mean ?? 0));
    const hottest = sorted[0];
    const coolest = sorted[sorted.length - 1];
    const pad = bundle.wards.find((w) => w.ward_id === 153);
    const diff = (hottest?.lst_c_mean ?? 0) - (coolest?.lst_c_mean ?? 0);
    return { hottest, coolest, pad, diff };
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

  // Compute cinematic camera target for the SINGLE persistent stage!
  const cameraTarget: CameraTarget = useMemo(() => {
    const g = bundle?.geometry;
    const kav = g?.byId.get(138);
    const uls = g?.byId.get(121);
    const pad = g?.byId.get(153);

    if (scene === 1) {
      return s1Entered
        ? { cx: 500, cy: 500, zoom: 1.06, rotateZ: 0, rotateX: 0, durationMs: 2200 }
        : { cx: 500, cy: 500, zoom: 0.24, rotateZ: -6, rotateX: 16, durationMs: 0 };
    }
    if (scene === 2) {
      if (s2Focus === "kaveripura" && kav) {
        return { cx: kav.cx, cy: kav.cy, zoom: 2.8, rotateZ: -2, rotateX: 6, durationMs: 1300 };
      }
      if (s2Focus === "ulsoor" && uls) {
        return { cx: uls.cx, cy: uls.cy, zoom: 2.8, rotateZ: 2, rotateX: 6, durationMs: 1400 };
      }
      return { cx: 500, cy: 500, zoom: 1.05, rotateZ: 0, rotateX: 0, durationMs: 1100 };
    }
    if (scene === 3) {
      return { cx: 500, cy: 500, zoom: s3Exploded ? 0.72 : 1.02, rotateZ: 0, rotateX: 0, durationMs: 1200 };
    }
    if (scene === 4) {
      return { cx: 300 + (s4Step - 2.5) * 10, cy: 500, zoom: 0.94 + s4Step * 0.02, rotateZ: 0, rotateX: 0, durationMs: 1000 };
    }
    if (scene === 5) {
      return { cx: 500, cy: 500, zoom: s5Hotspots ? 1.15 : 1.06, rotateZ: s5Hotspots ? 2 : 0, rotateX: 0, durationMs: 1100 };
    }
    if (scene === 6) {
      return { cx: 500, cy: 500, zoom: 0.85, rotateZ: 0, rotateX: 0, durationMs: 900 };
    }
    if (scene === 7) {
      return s7Elevated
        ? { cx: 500, cy: 500, zoom: 1.04, rotateZ: -18, rotateX: 48, durationMs: 1400 }
        : { cx: 500, cy: 500, zoom: 0.96, rotateZ: 0, rotateX: 0, durationMs: 900 };
    }
    if (scene === 8 && pad) {
      // Dramatic city-to-neighbourhood zoom right into Padarayanapura (#153)!
      return { cx: pad.cx, cy: pad.cy, zoom: 6.2, rotateZ: 0, rotateX: 0, durationMs: 1600 };
    }
    if (scene === 9) {
      return { cx: 740, cy: 500, zoom: 0.98, rotateZ: 0, rotateX: 0, durationMs: 1100 };
    }
    if (scene === 10) {
      return { cx: 500, cy: 500, zoom: 0.9, rotateZ: 0, rotateX: 12, durationMs: 1000 };
    }
    if (scene === 11) {
      return { cx: 680, cy: 500, zoom: 0.98, rotateZ: 0, rotateX: 0, durationMs: 1200 };
    }
    // Scene 12: slow cinematic zoom out
    return { cx: 500, cy: 500, zoom: s12ZoomedOut ? 0.72 : 1.06, rotateZ: 0, rotateX: 0, durationMs: 2600 };
  }, [bundle, scene, s1Entered, s2Focus, s3Exploded, s4Step, s5Hotspots, s7Elevated, s12ZoomedOut]);

  // Select active base offscreen bitmap canvas (ZERO PNG encoding overhead!)
  const activeBitmap = useMemo(() => {
    if (!bundle) return null;
    const b = bundle.bitmaps;
    if (scene === 1) return b.outline;
    if (scene === 2) return b.thermal;
    if (scene === 3) return b.thermal;
    if (scene === 4) {
      if (s4Step >= 5) return b.priority;
      if (s4Step >= 3) return b.population;
      if (s4Step >= 2) return b.vegetation;
      if (s4Step >= 1) return b.thermal;
      return b.neutral;
    }
    if (scene === 5) return s5Hotspots ? b.hotspot : b.byYear[s5Year] ?? b.thermal;
    if (scene === 6) return b.thermal;
    if (scene === 7) return b.priority;
    if (scene === 8) return b.priority;
    if (scene === 9) return b.byIv[s9Key] ?? b.priority;
    if (scene === 10) return b.neutral;
    if (scene === 11) return b.neutral;
    return b.priority;
  }, [bundle, scene, s4Step, s5Hotspots, s5Year, s9Key]);

  const stageOpacity =
    scene === 1 ? 0.58 : scene === 6 ? 0.16 : scene === 10 ? 0.28 : scene === 12 ? 0.34 : scene === 3 && s3Exploded ? 0 : 1;

  // Preparation screen
  if (!bundle || !started) {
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
          <h1 className="font-display text-[56px] sm:text-[72px] font-medium tracking-[-0.03em] leading-none">
            HEATWISE
          </h1>
          <p className="text-[20px] sm:text-[24px] text-[#CBD5E1]/85 leading-snug">
            A cooler Bengaluru begins with better decisions.
          </p>

          {loadErr ? (
            <div className="pt-2 flex flex-col items-center gap-3 text-[14px] text-[#FCA5A5]">
              <span>{loadErr}</span>
              <button type="button" onClick={preload} className="inline-flex items-center gap-2 px-5 py-2 border border-[#54D6F5]/60 text-[#F1F5F9]">
                <RefreshCw className="w-4 h-4" /> Retry
              </button>
            </div>
          ) : !bundle ? (
            <div className="w-full max-w-xs flex flex-col gap-2 pt-2">
              <div className="h-1 bg-slate-800 overflow-hidden">
                <div className="h-full bg-[#54D6F5] transition-all duration-300" style={{ width: `${loadPct}%` }} />
              </div>
              <p className="text-[13px] text-[#94A3B8] tabular-nums">
                Preparing offscreen city layers… {loadPct}%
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
                ← / → or Space · F fullscreen · G scenes · R replay · Quality: {quality}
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
  const showWebGL3D = scene === 7 && s7Elevated && quality !== "low";

  return (
    <div
      ref={stageRef}
      className="h-screen w-full bg-[#030711] text-[#F1F5F9] flex flex-col overflow-hidden relative select-none"
    >
      {/* DISCREET MINIMAL TOP BAR — NO presenter names, NO act labels! */}
      <div className="fixed top-4 left-6 right-6 z-40 flex items-center justify-between pointer-events-none">
        <span className="font-display text-[13px] tracking-[0.22em] text-[#CBD5E1]/75">
          HEATWISE
        </span>
        <span className="text-[13px] text-[#94A3B8] tabular-nums">
          {String(scene).padStart(2, "0")} / 12
        </span>
      </div>

      {/* PERSISTENT CINEMATIC STAGE — never remounts between scenes! */}
      <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
        <CinematicCamera
          target={cameraTarget}
          reduced={reduced}
          className="relative w-[min(90vh,90vw)] h-[min(90vh,90vw)] flex items-center justify-center transition-opacity duration-700"
        >
          <div className="relative w-full h-full transition-opacity duration-700" style={{ opacity: stageOpacity }}>
            {/* Cached GPU-composited offscreen bitmap layer */}
            {!showWebGL3D && activeBitmap && scene !== 11 && (
              <CachedBitmapCanvas source={activeBitmap} className="w-full h-full object-contain transition-opacity duration-500" />
            )}

            {/* Scene 2 highlight rings for Kaveripura & Ulsoor */}
            {scene === 2 && (s2Focus === "kaveripura" || s2Focus === "ulsoor") && (
              <div className="absolute inset-0">
                <FocusedWardOverlay
                  geometry={bundle.geometry}
                  wardId={s2Focus === "kaveripura" ? 138 : 121}
                  stroke={s2Focus === "kaveripura" ? "#F97316" : "#54D6F5"}
                  lineWidth={1.8}
                  dimBackground
                />
              </div>
            )}

            {/* Scene 8 dramatic dim-surround + sharp Padarayanapura highlight */}
            {scene === 8 && (
              <div className="absolute inset-0">
                <FocusedWardOverlay
                  geometry={bundle.geometry}
                  wardId={153}
                  stroke="#54D6F5"
                  lineWidth={1.1}
                  dimBackground
                />
              </div>
            )}

            {/* Scene 11 progressive 55-ward funding illumination */}
            {scene === 11 && (
              <div className="absolute inset-0">
                <ProgressiveAllocationCanvas
                  geometry={bundle.geometry}
                  colorById={bundle.optColors}
                  orderedWardIds={bundle.optOrder}
                  progress={s11Progress}
                />
              </div>
            )}
          </div>
        </CinematicCamera>

        {/* Scene 7 optional WebGL 3D priority extrusion (single context, mounted ONLY here!) */}
        {showWebGL3D && (
          <div className="absolute inset-0 z-10">
            <Suspense fallback={null}>
              <BengaluruCity3D
                geojson={bundle.geo3D}
                layer="priority"
                cinematic={quality === "high"}
                skipIntro={reduced || quality !== "high"}
                customLayerSpecs={DEMO_3D_SPECS}
                maxExtrusionHeight={1.2}
                baseExtrusionHeight={0.05}
                subtleGrid
                cameraPosition={[9.0, 10.2, 11.0]}
                cameraTarget={[0, 0.25, 0]}
                missingColor={MISSING_DATA_COLOR}
                heightClass="h-full w-full"
              />
            </Suspense>
          </div>
        )}

        {/* Scene 3 Signature Moment: 3 separated isometric bitmap plates + flat upright labels */}
        {scene === 3 && (
          <div
            className="absolute inset-0 z-10 flex items-center justify-center gap-6 transition-opacity duration-700 pointer-events-none"
            style={{ opacity: s3Exploded ? 1 : 0, perspective: "1400px" }}
          >
            <div
              className="relative w-[380px] h-[380px] sm:w-[460px] sm:h-[460px] transition-transform duration-[1500ms] ease-out"
              style={{
                transform: `rotateX(54deg) rotateZ(${-24 + s3Orbit}deg)`,
                transformStyle: "preserve-3d",
              }}
            >
              {[
                { label: "Population exposure", src: bundle.bitmaps.population, z: 120 },
                { label: "Vegetation deficit", src: bundle.bitmaps.vegetation, z: 0 },
                { label: "Surface heat", src: bundle.bitmaps.thermal, z: -120 },
              ].map((pl) => (
                <div
                  key={pl.label}
                  className="absolute inset-0 transition-transform duration-[1400ms] ease-out"
                  style={{
                    transform: s3Exploded ? `translateZ(${pl.z}px)` : "translateZ(0px)",
                  }}
                >
                  <CachedBitmapCanvas source={pl.src} className="w-full h-full object-contain opacity-92" />
                </div>
              ))}
            </div>
            <div className="hidden sm:flex flex-col gap-12 text-left pl-4">
              <div className="flex items-center gap-3 text-[20px] font-medium text-[#7FB2D4]">
                <span className="w-6 h-px bg-[#7FB2D4]" /> Population exposure
              </div>
              <div className="flex items-center gap-3 text-[20px] font-medium text-[#7DA88A]">
                <span className="w-6 h-px bg-[#7DA88A]" /> Vegetation deficit
              </div>
              <div className="flex items-center gap-3 text-[20px] font-medium text-[#E09153]">
                <span className="w-6 h-px bg-[#E09153]" /> Surface heat
              </div>
            </div>
          </div>
        )}
      </div>

      {/* SCENE STORYTELLING OVERLAYS (Large Keynote Typography — Zero Cards!) */}
      <main className="flex-1 min-h-0 relative z-20 pointer-events-none">
        {/* SCENE 1 */}
        {scene === 1 && (
          <div
            className="h-full flex flex-col items-center justify-center text-center px-6 transition-opacity duration-1000"
            style={{ opacity: s1Entered || reduced ? 1 : 0 }}
          >
            <div
              className="px-10 py-8"
              style={{ background: "radial-gradient(ellipse at center, rgba(3,7,17,0.92) 0%, rgba(3,7,17,0.72) 55%, rgba(3,7,17,0) 82%)" }}
            >
              <h1
                className="font-display font-medium tracking-[-0.03em] leading-none text-[#F1F5F9]"
                style={{ fontSize: "clamp(3.4rem, 7.8vw, 6.2rem)" }}
              >
                HEATWISE
              </h1>
              <p
                className="text-[#E2E8F0] mt-4 font-light"
                style={{ fontSize: "clamp(1.3rem, 2.2vw, 1.9rem)" }}
              >
                A cooler Bengaluru begins with better decisions.
              </p>
            </div>
          </div>
        )}

        {/* SCENE 2 */}
        {scene === 2 && extremes && (
          <div className="h-full flex flex-col justify-between p-10 lg:p-16">
            <div className="pt-6">
              {s2Focus === "kaveripura" ? (
                <div>
                  <div className="font-display font-medium text-[#F97316] tabular-nums leading-none" style={{ fontSize: "clamp(3.2rem, 6.5vw, 5.4rem)" }}>
                    {extremes.hottest.lst_c_mean?.toFixed(1)}°C
                  </div>
                  <div className="text-[24px] text-[#F1F5F9] mt-2">{extremes.hottest.ward_name} — warmest ward</div>
                </div>
              ) : s2Focus === "ulsoor" ? (
                <div>
                  <div className="font-display font-medium text-[#54D6F5] tabular-nums leading-none" style={{ fontSize: "clamp(3.2rem, 6.5vw, 5.4rem)" }}>
                    {extremes.coolest.lst_c_mean?.toFixed(1)}°C
                  </div>
                  <div className="text-[24px] text-[#F1F5F9] mt-2">{extremes.coolest.ward_name} — coolest ward</div>
                </div>
              ) : (
                <div>
                  <div className="font-display font-medium text-[#F1F5F9] tabular-nums leading-none" style={{ fontSize: "clamp(3.6rem, 7vw, 6rem)" }}>
                    {extremes.diff.toFixed(1)}°C
                  </div>
                  <div className="text-[24px] text-[#CBD5E1] mt-2">difference across the same summer</div>
                </div>
              )}
            </div>

            <div className="flex gap-4 pointer-events-auto">
              {(["city", "kaveripura", "ulsoor", "gap"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setS2Focus(k)}
                  className={`text-[15px] border-b-2 pb-0.5 capitalize transition-colors ${
                    s2Focus === k ? "border-[#54D6F5] text-[#F1F5F9]" : "border-transparent text-[#94A3B8] hover:text-[#F1F5F9]"
                  }`}
                >
                  {k === "gap" ? "Compare gap" : k === "city" ? "Full city" : k}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* SCENE 3 */}
        {scene === 3 && (
          <div className="h-full flex flex-col justify-between items-center text-center p-10">
            <h2
              className="font-display font-medium tracking-[-0.025em] text-[#F1F5F9] pt-4"
              style={{ fontSize: "clamp(2.2rem, 4.2vw, 3.8rem)" }}
            >
              Heat is only part of the problem.
            </h2>
            <div className="flex flex-col items-center gap-3">
              <p className="text-[20px] sm:text-[24px] text-[#CBD5E1]">
                {s3Exploded
                  ? "Three aligned layers reveal where heat meets people."
                  : "The hottest neighbourhood is not always priority #1."}
              </p>
              <button
                type="button"
                onClick={() => {
                  setS3Exploded((e) => !e);
                  setS3Orbit((o) => (o === 0 ? 14 : 0));
                }}
                className="pointer-events-auto text-[15px] text-[#54D6F5] hover:underline"
              >
                {s3Exploded ? "Converge layers" : "Separate layers"}
              </button>
            </div>
          </div>
        )}

        {/* SCENE 4 */}
        {scene === 4 && (
          <div
            className="h-full flex flex-col justify-center px-10 lg:px-20"
            style={{ background: "linear-gradient(90deg, rgba(3,7,17,0.92) 0%, rgba(3,7,17,0.72) 48%, rgba(3,7,17,0) 78%)" }}
          >
            <div className="max-w-xl">
              <h2
                className="font-display font-medium tracking-[-0.025em] leading-tight text-[#F1F5F9]"
                style={{ fontSize: "clamp(2.4rem, 4.6vw, 4rem)" }}
              >
                One unified city model.
              </h2>
              <div className="flex flex-col gap-4 mt-8">
                {DATA_INTEGRATION_LAYERS.map((d, i) => (
                  <div
                    key={d.label}
                    className="flex items-baseline gap-4 transition-all duration-700"
                    style={{ opacity: i < s4Step ? 1 : 0, transform: i < s4Step ? "translateX(0)" : "translateX(-14px)" }}
                  >
                    <span className="text-[24px] font-display font-medium text-[#F1F5F9]">{d.label}</span>
                    <span className="text-[16px] text-[#54D6F5]">{d.source}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SCENE 5 */}
        {scene === 5 && (
          <div className="h-full flex flex-col justify-between p-10 lg:p-16">
            <div className="pt-4">
              <div
                className="font-display font-medium tracking-[-0.03em] leading-none text-[#F1F5F9] tabular-nums"
                style={{ fontSize: "clamp(3.8rem, 8vw, 6.4rem)" }}
              >
                {s5Hotspots ? "31 scenes" : s5Year}
              </div>
              <p className="text-[22px] text-[#CBD5E1] mt-2 max-w-lg">
                {s5Hotspots
                  ? "Where extreme heat returns summer after summer."
                  : "Visual transition between annual summer observations."}
              </p>
            </div>
            <div className="flex flex-wrap gap-4 pointer-events-auto">
              {[2022, 2023, 2024, 2025, 2026].map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => { setS5Hotspots(false); setS5Year(yr); }}
                  className={`text-[18px] pb-0.5 border-b-2 tabular-nums ${
                    !s5Hotspots && s5Year === yr ? "border-[#54D6F5] text-[#F1F5F9]" : "border-transparent text-[#94A3B8] hover:text-[#F1F5F9]"
                  }`}
                >
                  {yr}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setS5Hotspots((h) => !h)}
                className={`ml-3 text-[18px] pb-0.5 border-b-2 ${
                  s5Hotspots ? "border-[#C97A40] text-[#F1F5F9]" : "border-transparent text-[#C97A40]"
                }`}
              >
                Persistent hotspots
              </button>
            </div>
          </div>
        )}

        {/* SCENE 6 */}
        {scene === 6 && (
          <div className="h-full flex items-center justify-center px-8 lg:px-16">
            <div className="w-full max-w-[1260px] grid grid-cols-1 lg:grid-cols-[1.05fr_1fr] gap-12 items-center">
              <div className="h-[360px] sm:h-[420px] flex items-center justify-center">
                <AnimatedModisScatter points={modisScatter} progress={Math.min(1, s6Stage / 2)} />
              </div>
              <div className="flex flex-col gap-6">
                <h2 className="font-display font-medium tracking-[-0.025em] leading-tight text-[#F1F5F9]" style={{ fontSize: "clamp(2.2rem, 4vw, 3.6rem)" }}>
                  Can we trust the data?
                </h2>
                <div className="grid grid-cols-2 gap-x-8 gap-y-5 tabular-nums">
                  <div className="transition-opacity duration-500" style={{ opacity: s6Stage >= 1 ? 1 : 0.1 }}>
                    <div className="font-display text-[48px] leading-none text-[#54D6F5]">{Number(modisM.pearson_r ?? 0.683).toFixed(2)}</div>
                    <div className="text-[16px] text-[#CBD5E1] mt-1">spatial correlation</div>
                  </div>
                  <div className="transition-opacity duration-500" style={{ opacity: s6Stage >= 2 ? 1 : 0.1 }}>
                    <div className="font-display text-[48px] leading-none text-[#E28A78]">+{Number(modisM.bias ?? 6.543).toFixed(2)}°C</div>
                    <div className="text-[16px] text-[#CBD5E1] mt-1">systematic offset</div>
                  </div>
                  <div className="transition-opacity duration-500" style={{ opacity: s6Stage >= 3 ? 1 : 0.1 }}>
                    <div className="font-display text-[42px] leading-none text-[#F1F5F9]">2,382</div>
                    <div className="text-[16px] text-[#CBD5E1] mt-1">matched pixels · 7 dates</div>
                  </div>
                  <div className="transition-opacity duration-500" style={{ opacity: s6Stage >= 3 ? 1 : 0.1 }}>
                    <div className="font-display text-[42px] leading-none text-[#7DA88A]">25 / 25</div>
                    <div className="text-[16px] text-[#CBD5E1] mt-1">automated checks</div>
                  </div>
                </div>
                <p className="text-[18px] text-[#CBD5E1]/85 leading-snug">
                  Correlation is not absolute accuracy. Field checks remain pending.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* SCENE 7 */}
        {scene === 7 && (
          <div className="h-full flex flex-col justify-between p-10 lg:p-16">
            <div className="pt-4 max-w-sm flex flex-col gap-4">
              <h2 className="font-display font-medium tracking-[-0.025em] leading-tight text-[#F1F5F9]" style={{ fontSize: "clamp(2rem, 3.6vw, 3.1rem)" }}>
                Turning evidence into priority.
              </h2>
              <div className="flex flex-col gap-2 text-[22px] tabular-nums">
                <div className="flex justify-between"><span className="text-[#E09153]">Heat hazard</span><span>45%</span></div>
                <div className="flex justify-between"><span className="text-[#7DA88A]">Vegetation deficit</span><span>25%</span></div>
                <div className="flex justify-between"><span className="text-[#7FB2D4]">Population exposure</span><span>30%</span></div>
              </div>
              <p className="text-[15px] text-[#CBD5E1]/80">
                {showWebGL3D ? "Height shows priority score, not buildings." : "Weighted across all 225 wards."}
              </p>
            </div>
            {quality !== "low" && (
              <button
                type="button"
                onClick={() => setS7Elevated((e) => !e)}
                className="self-start pointer-events-auto text-[15px] text-[#54D6F5] hover:underline"
              >
                {s7Elevated ? "Return to flat map" : "Elevate to 3D city"}
              </button>
            )}
          </div>
        )}

        {/* SCENE 8 */}
        {scene === 8 && extremes?.pad && (
          <div className="h-full flex flex-col justify-between p-10 lg:p-16">
            <div className="pt-4">
              <h2 className="font-display font-medium tracking-[-0.03em] leading-none text-[#F1F5F9]" style={{ fontSize: "clamp(2.6rem, 5.2vw, 4.6rem)" }}>
                Padarayanapura
              </h2>
              <p className="text-[22px] text-[#54D6F5] mt-2">Priority #1 of 225 wards</p>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-8 max-w-4xl tabular-nums">
              <div>
                <div className="font-display text-[44px] sm:text-[56px] leading-none text-[#F1F5F9]">{extremes.pad.priority_score?.toFixed(1)}</div>
                <div className="text-[16px] text-[#CBD5E1] mt-1">priority score</div>
              </div>
              <div>
                <div className="font-display text-[44px] sm:text-[56px] leading-none text-[#E09153]">{extremes.pad.lst_c_mean?.toFixed(1)}°C</div>
                <div className="text-[16px] text-[#CBD5E1] mt-1">surface temp.</div>
              </div>
              <div>
                <div className="font-display text-[44px] sm:text-[56px] leading-none text-[#7FB2D4]">102k</div>
                <div className="text-[16px] text-[#CBD5E1] mt-1">residents / km²</div>
              </div>
              <div>
                <div className="font-display text-[44px] sm:text-[56px] leading-none text-[#7DA88A]">{extremes.pad.ndvi_primary?.toFixed(2)}</div>
                <div className="text-[16px] text-[#CBD5E1] mt-1">vegetation index</div>
              </div>
            </div>
          </div>
        )}

        {/* SCENE 9 */}
        {scene === 9 && (
          <div className="h-full flex items-center justify-end px-8 lg:px-16">
            <div className="w-full max-w-lg flex flex-col gap-6 pointer-events-auto">
              <h2 className="font-display font-medium tracking-[-0.025em] leading-tight text-[#F1F5F9]" style={{ fontSize: "clamp(2rem, 3.6vw, 3.2rem)" }}>
                Different places need different solutions.
              </h2>
              <div className="grid grid-cols-3 gap-4">
                {[
                  { key: "cool_roofs" as const, label: "Reflective roofs", El: ReflectiveRoofsSVG },
                  { key: "urban_tree_planting" as const, label: "Tree-lined streets", El: TreeLinedStreetsSVG },
                  { key: "cool_pavements" as const, label: "Cool roads", El: CoolRoadSurfacesSVG },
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
              <p className="text-[15px] text-[#94A3B8]">Also evaluated: {OTHER_4_IVS.join(" · ")}.</p>
            </div>
          </div>
        )}

        {/* SCENE 10 */}
        {scene === 10 && (
          <div className="h-full flex flex-col items-center justify-center text-center px-8 gap-10">
            <h2
              className="font-display font-medium tracking-[-0.03em] leading-[1.04] text-[#F1F5F9]"
              style={{ fontSize: "clamp(3.2rem, 7vw, 6rem)" }}
            >
              ₹100 crore.<br />Where should it go?
            </h2>
            <div className="flex flex-wrap justify-center gap-12 tabular-nums">
              <div className="transition-opacity duration-500" style={{ opacity: s10Step >= 1 ? 1 : 0 }}>
                <div className="font-display text-[36px] text-[#54D6F5]">10%</div>
                <div className="text-[18px] text-[#CBD5E1]">max per ward</div>
              </div>
              <div className="transition-opacity duration-500" style={{ opacity: s10Step >= 2 ? 1 : 0 }}>
                <div className="font-display text-[36px] text-[#54D6F5]">≥ 20</div>
                <div className="text-[18px] text-[#CBD5E1]">wards covered</div>
              </div>
              <div className="transition-opacity duration-500" style={{ opacity: s10Step >= 3 ? 1 : 0 }}>
                <div className="font-display text-[36px] text-[#54D6F5]">7</div>
                <div className="text-[18px] text-[#CBD5E1]">eligible actions</div>
              </div>
            </div>
          </div>
        )}

        {/* SCENE 11 */}
        {scene === 11 && (
          <div className="h-full flex items-center justify-end px-8 lg:px-16">
            <div className="w-full max-w-md flex flex-col gap-6">
              <div>
                <div className="font-display font-medium leading-none text-[#54D6F5] tabular-nums" style={{ fontSize: "clamp(3rem, 5.5vw, 4.8rem)" }}>
                  ₹{(100 * s11Progress).toFixed(1)} Cr
                </div>
                <div className="text-[22px] text-[#CBD5E1] mt-2 tabular-nums">
                  {Math.round((bundle.opt100.selected_ward_count ?? 55) * s11Progress)} wards ·{" "}
                  {Math.round((bundle.opt100.selected_action_count ?? 106) * s11Progress)} projects
                </div>
              </div>
              <div className="flex flex-col gap-3.5">
                {optByType.map((b) => (
                  <div key={b.key} className="flex flex-col gap-1">
                    <div className="flex justify-between text-[16px] tabular-nums">
                      <span className="text-[#CBD5E1]">{b.name}</span>
                      <span className="text-[#F1F5F9]">₹{(b.cr * s11Progress).toFixed(1)} Cr</span>
                    </div>
                    <div className="h-2.5 bg-slate-800/90 overflow-hidden">
                      <div className="h-full bg-[#54D6F5] transition-all duration-150" style={{ width: `${(b.cr / maxSpendCr) * 100 * s11Progress}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[14px] text-[#94A3B8]">
                Verified precomputed allocation (illustrative costs).
              </p>
            </div>
          </div>
        )}

        {/* SCENE 12 — CREDITS ONLY HERE */}
        {scene === 12 && (
          <div className="h-full w-full flex flex-col items-center justify-center text-center px-8 gap-8">
            <div
              className="max-w-5xl px-8 py-8 flex flex-col items-center gap-7"
              style={{ background: "radial-gradient(ellipse at center, rgba(3,7,17,0.88) 0%, rgba(3,7,17,0.5) 55%, rgba(3,7,17,0) 80%)" }}
            >
              <div className="flex flex-wrap justify-center items-center gap-3 text-[20px] sm:text-[24px] text-[#54D6F5]">
                {WORKFLOW_WORDS.map((w, i) => (
                  <span key={w} className="inline-flex items-center gap-3">
                    <span>{w}</span>
                    {i < WORKFLOW_WORDS.length - 1 && <ArrowRight className="w-4 h-4 text-slate-500" />}
                  </span>
                ))}
              </div>
              <h2
                className="font-display font-medium tracking-[-0.03em] leading-[1.1] text-[#F1F5F9] max-w-5xl"
                style={{ fontSize: "clamp(2.2rem, 4.3vw, 3.8rem)" }}
              >
                <span className="sm:whitespace-nowrap">From identifying urban heat</span>
                <br />
                <span className="sm:whitespace-nowrap">to deciding what to do about it.</span>
              </h2>
              <div className="pt-6 border-t border-slate-700/70 flex flex-col items-center gap-1.5 text-[16px] text-[#E2E8F0]">
                <div className="flex flex-wrap justify-center gap-x-6 gap-y-1">
                  {TEAM_CREDITS.map((name) => (
                    <span key={name}>{name}</span>
                  ))}
                </div>
                <div className="text-[14px] text-[#94A3B8]">Batch 13 | CSE7 · Guided by Dr Ravi Kumar BN, Associate Professor</div>
                <div className="text-[14px] text-[#94A3B8]">BMS Institute of Technology and Management</div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* DISCREET BOTTOM CONTROLS */}
      <footer className="h-11 shrink-0 px-5 flex items-center justify-between gap-4 bg-[#030711]/70 z-40 opacity-50 hover:opacity-100 transition-opacity">
        <div className="flex items-center gap-2">
          <button type="button" onClick={goPrev} disabled={scene <= 1} aria-label="Previous scene" className="p-1.5 text-[#CBD5E1] hover:text-[#54D6F5] disabled:opacity-30">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button type="button" onClick={goNext} disabled={scene >= 12} aria-label="Next scene" className="p-1.5 text-[#CBD5E1] hover:text-[#54D6F5] disabled:opacity-30">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 max-w-xs h-0.5 bg-slate-800 overflow-hidden">
          <div className="h-full bg-[#54D6F5] transition-all duration-300" style={{ width: `${(scene / 12) * 100}%` }} />
        </div>

        <div className="flex items-center gap-1.5 text-[12px] relative">
          <button type="button" onClick={() => setQualityMenuOpen((o) => !o)} title="Rendering quality" className="inline-flex items-center gap-1 px-2 py-1 text-[#94A3B8] hover:text-[#F1F5F9]">
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline capitalize">{quality}</span>
          </button>
          {qualityMenuOpen && (
            <div className="absolute bottom-9 right-16 bg-[#07152B] border border-slate-700 p-1.5 flex flex-col gap-0.5 min-w-[140px] shadow-xl">
              {(["high", "standard", "low"] as QualityMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setQuality(m); setQualityMenuOpen(false); }}
                  className={`px-3 py-1.5 text-left text-[12px] capitalize ${
                    quality === m ? "bg-[#54D6F5]/18 text-[#54D6F5]" : "text-[#CBD5E1] hover:bg-slate-800"
                  }`}
                >
                  {m} quality
                </button>
              ))}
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
        <div className="fixed inset-0 z-50 flex justify-end bg-black/55" role="dialog" aria-modal="true" aria-label="Scene index" onClick={() => setIndexOpen(false)}>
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
                    onClick={() => { setScene(s.id); setIndexOpen(false); }}
                    className={`w-full px-5 py-3 text-left ${scene === s.id ? "bg-[#54D6F5]/14" : "hover:bg-slate-800/40"}`}
                  >
                    <div className="flex justify-between text-[13px]">
                      <span className="text-[#F1F5F9]">{String(s.id).padStart(2, "0")}. {s.title}</span>
                      <span className="text-[#94A3B8] tabular-nums">{s.durationHint}</span>
                    </div>
                    <div className="text-[11px] text-[#94A3B8] mt-0.5">{s.cue}</div>
                  </button>
                </li>
              ))}
            </ul>
            <div className="px-5 py-3 border-t border-slate-800 flex justify-between text-[12px]">
              <button type="button" onClick={() => { setScene(1); setIndexOpen(false); }} className="text-[#54D6F5] hover:underline">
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
