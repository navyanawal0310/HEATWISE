import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUpRight, RotateCcw, SkipForward } from "lucide-react";
import { useMetadata, useValidation, useWardGeoJSON3D } from "@/api/hooks";
import type { LayerKey } from "@/types/api";
import { buildLinearGradient } from "@/utils/colors";
import {
  COMMAND_LAYER_ORDER,
  COMMAND_LAYER_SPECS,
  getCommandMetricFromProps,
  MISSING_DATA_COLOR,
} from "@/utils/commandLayers";
import type { Custom3DLayerSpec } from "@/components/BengaluruCity3D";
import { ApiErrorPanel, LoadingState } from "@/components/LoadingState";
import { prefersReducedMotion } from "@/utils/webgl";

const BengaluruCity3D = lazy(() =>
  import("@/components/BengaluruCity3D").then((m) => ({ default: m.BengaluruCity3D }))
);

const LANDING_3D_SPECS = Object.fromEntries(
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

const PRIORITY_SPEC = COMMAND_LAYER_SPECS.priority;
const SESSION_KEY = "heatwise_intro_played_v4";

const WORKFLOW_STAGES = [
  {
    step: "01",
    title: "Observe",
    body: "Identify surface heat patterns and persistent hotspots using satellite observations from 2022–2026.",
  },
  {
    step: "02",
    title: "Prioritise",
    body: "Determine which neighbourhoods require attention based on surface heat, vegetation deficit and residential population density.",
  },
  {
    step: "03",
    title: "Act",
    body: "Evaluate suitable cooling interventions and generate investment plans within municipal budget constraints.",
  },
];

const MODULES = [
  {
    title: "Command Centre",
    description: "Explore citywide heat priorities.",
    route: "/command-centre",
  },
  {
    title: "Heat Intelligence",
    description: "Understand historical temperature patterns.",
    route: "/heat-intelligence",
  },
  {
    title: "Ward Explorer",
    description: "Examine individual neighbourhoods.",
    route: "/ward-explorer",
  },
  {
    title: "Intervention Lab",
    description: "Identify suitable cooling projects.",
    route: "/intervention-lab",
  },
  {
    title: "Budget Allocator",
    description: "Generate funding recommendations.",
    route: "/budget-allocator",
  },
  {
    title: "Scientific Evidence",
    description: "Review datasets, validation and limitations.",
    route: "/scientific-evidence",
  },
];

function HeatwiseMark() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M12 3L21 8L12 13L3 8L12 3Z" stroke="#54D6F5" strokeWidth="1.5" />
      <path d="M3 12.5L12 17.5L21 12.5" stroke="#94A3B8" strokeWidth="1.3" opacity="0.7" />
      <path d="M3 16.8L12 21.8L21 16.8" stroke="#54D6F5" strokeWidth="1.2" opacity="0.4" />
    </svg>
  );
}

export default function LandingPage({ onStartDemo }: { onStartDemo: () => void }) {
  const navigate = useNavigate();
  const { data: geojson, isLoading, error, refetch } = useWardGeoJSON3D();
  const { data: meta } = useMetadata();
  const { data: validation } = useValidation();

  const [resetKey, setResetKey] = useState(0);
  const [skipIntro, setSkipIntro] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    if (prefersReducedMotion()) return true;
    return window.sessionStorage.getItem(SESSION_KEY) === "1";
  });
  const [introDone, setIntroDone] = useState<boolean>(skipIntro);

  useEffect(() => {
    if (introDone) {
      try {
        window.sessionStorage.setItem(SESSION_KEY, "1");
      } catch {
        // ignore storage errors
      }
    }
  }, [introDone]);

  const wardCount = meta?.ward_count ?? 225;
  const popTotal = validation?.validation_metrics?.exposure_2025?.estimated_population_total;
  const popMillions =
    popTotal != null && Number.isFinite(popTotal)
      ? `${(popTotal / 1_000_000).toFixed(2)} million`
      : "13.40 million";

  const scrollToWorkflow = () => {
    const el = document.getElementById("how-it-works");
    el?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };

  return (
    <div className="min-h-screen bg-[#030711] text-[#F1F5F9] flex flex-col">
      {/* Minimal top header */}
      <header className="sticky top-0 z-40 h-14 border-b border-slate-800/80 bg-[#030711]">
        <div className="max-w-[1360px] mx-auto h-full px-5 sm:px-8 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5 shrink-0" aria-label="HEATWISE home">
            <HeatwiseMark />
            <span className="font-display font-medium tracking-[0.18em] text-[15px] text-[#F1F5F9]">
              HEATWISE
            </span>
          </Link>

          <nav aria-label="Homepage navigation" className="flex items-center gap-5 text-[13px]">
            <button
              type="button"
              onClick={scrollToWorkflow}
              className="hidden sm:inline text-[#CBD5E1]/80 hover:text-[#F1F5F9] transition-colors"
            >
              How it works
            </button>
            <Link
              to="/scientific-evidence"
              className="hidden sm:inline text-[#CBD5E1]/80 hover:text-[#F1F5F9] transition-colors"
            >
              Evidence
            </Link>
            <Link
              to="/visual-demo"
              className="hidden sm:inline text-[#CBD5E1]/80 hover:text-[#54D6F5] transition-colors"
            >
              Visual Demo
            </Link>
            <button
              type="button"
              onClick={onStartDemo}
              className="hidden md:inline text-[#CBD5E1]/80 hover:text-[#54D6F5] transition-colors"
            >
              Guided tour
            </button>
            <Link
              to="/command-centre"
              className="px-3.5 py-1.5 border border-[#54D6F5]/60 text-[#F1F5F9] hover:bg-[#54D6F5]/12 transition-colors"
            >
              Explore Bengaluru
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Two-column hero: 40% introduction, 60% interactive 3D ward model */}
        <section className="max-w-[1360px] mx-auto px-5 sm:px-8 pt-10 pb-10 lg:pt-12 lg:pb-12">
          <div className="grid grid-cols-1 lg:grid-cols-[2fr_3fr] gap-10 lg:gap-12 items-center">
            {/* Left side (~40%): clear product introduction */}
            <div className="flex flex-col items-start gap-5">
              <p className="text-[14px] font-medium text-[#54D6F5]">
                Urban heat planning for Bengaluru
              </p>

              <h1 className="font-display text-[38px] sm:text-[48px] lg:text-[52px] font-medium tracking-[-0.025em] leading-[1.08] text-[#F1F5F9]">
                Identify urban heat. Prioritise action.
              </h1>

              <p className="text-[16px] text-[#CBD5E1]/85 leading-relaxed max-w-[46ch]">
                HEATWISE combines satellite observations, population estimates and urban infrastructure data to identify heat-priority neighbourhoods, recommend suitable cooling interventions and allocate municipal funding.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  to="/command-centre"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-[14px] font-medium bg-[#54D6F5] text-[#030711] hover:bg-[#7CE1F8] transition-colors"
                >
                  <span>Explore Bengaluru</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>

                <button
                  type="button"
                  onClick={scrollToWorkflow}
                  className="px-5 py-2.5 text-[14px] font-medium border border-slate-700 text-[#F1F5F9] hover:border-[#54D6F5]/65 transition-colors"
                >
                  How it works
                </button>
                <Link
                  to="/visual-demo"
                  className="px-4 py-2.5 text-[14px] text-[#CBD5E1] hover:text-[#54D6F5] transition-colors"
                >
                  Visual Demo
                </Link>
              </div>

              <p className="text-[12px] text-[#94A3B8] pt-2">
                Research prototype · IEEE BMSITM Winter of Projects 2026
              </p>
            </div>

            {/* Right side (~60%): real 3D Bengaluru ward visualization */}
            <div className="flex flex-col gap-3 min-w-0">
              <div className="relative h-[400px] sm:h-[460px] lg:h-[520px] w-full bg-[#030711] border border-slate-800/80 overflow-hidden">
                {isLoading && (
                  <div className="h-full flex items-center justify-center">
                    <LoadingState label="Loading Bengaluru ward geometry…" />
                  </div>
                )}

                {error && (
                  <div className="h-full flex items-center justify-center p-6">
                    <ApiErrorPanel
                      title="Cannot load Bengaluru 3D model"
                      error={error}
                      onRetry={() => refetch()}
                    />
                  </div>
                )}

                {geojson && (
                  <Suspense fallback={<LoadingState label="Initializing 3D view…" />}>
                    <BengaluruCity3D
                      geojson={geojson}
                      layer="priority"
                      cinematic
                      skipIntro={skipIntro}
                      resetCameraKey={resetKey}
                      onIntroComplete={() => setIntroDone(true)}
                      onSelectWard={(wardId) => navigate(`/ward-explorer?ward=${wardId}`)}
                      customLayerSpecs={LANDING_3D_SPECS}
                      maxExtrusionHeight={0.85}
                      baseExtrusionHeight={0.05}
                      subtleGrid
                      cameraPosition={[9.6, 11.4, 12.2]}
                      cameraTarget={[0, 0.15, 0]}
                      missingColor={MISSING_DATA_COLOR}
                      outlineColor="#0E223D"
                      heightClass="h-full w-full"
                    />
                  </Suspense>
                )}

                {/* Minimal top-right camera control */}
                {geojson && (
                  <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
                    {!introDone && (
                      <button
                        type="button"
                        onClick={() => {
                          setSkipIntro(true);
                          setIntroDone(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] bg-[#07152B]/90 border border-slate-700/80 text-[#CBD5E1] hover:text-[#F1F5F9] transition-colors"
                      >
                        <SkipForward className="w-3.5 h-3.5" /> Skip
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setResetKey((k) => k + 1)}
                      aria-label="Reset camera view"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] bg-[#07152B]/90 border border-slate-700/80 text-[#CBD5E1] hover:text-[#54D6F5] transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Reset view
                    </button>
                  </div>
                )}

                {/* Compact priority colour legend */}
                {geojson && (
                  <div className="absolute bottom-3 left-3 z-20 bg-[#07152B]/92 border border-slate-800 px-3 py-2 w-[236px]">
                    <div className="flex items-baseline justify-between text-[11px] mb-1">
                      <span className="text-[#F1F5F9] font-medium">Intervention priority</span>
                      <span className="text-[#94A3B8]">0–100</span>
                    </div>
                    <div
                      className="h-1.5 w-full rounded-[1px]"
                      style={{ background: buildLinearGradient(PRIORITY_SPEC.stops) }}
                    />
                    <div className="flex justify-between text-[10px] text-[#94A3B8] tabular-nums mt-1">
                      <span>10 (lower)</span>
                      <span>55</span>
                      <span>95+ (higher)</span>
                    </div>
                    <p className="text-[10px] text-[#94A3B8] mt-1 leading-snug">
                      Extrusion mirrors priority score, not building height.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#94A3B8]">
                <span>Drag to orbit · Scroll to zoom · Click any ward to inspect</span>
                <span>Historical 2023 BBMP 225-ward boundaries</span>
              </div>
            </div>
          </div>
        </section>

        {/* Single understated metrics strip */}
        <section aria-label="Research scope" className="border-t border-b border-slate-800/80 bg-[#040A15]">
          <div className="max-w-[1360px] mx-auto px-5 sm:px-8 py-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <div className="font-display text-[26px] font-medium text-[#F1F5F9] tabular-nums">
                {wardCount}
              </div>
              <div className="text-[13px] text-[#94A3B8] mt-0.5">wards analysed</div>
            </div>
            <div>
              <div className="font-display text-[26px] font-medium text-[#F1F5F9] tabular-nums">
                5
              </div>
              <div className="text-[13px] text-[#94A3B8] mt-0.5">summer seasons studied</div>
            </div>
            <div>
              <div className="font-display text-[26px] font-medium text-[#F1F5F9] tabular-nums">
                7
              </div>
              <div className="text-[13px] text-[#94A3B8] mt-0.5">cooling interventions</div>
            </div>
            <div>
              <div className="font-display text-[26px] font-medium text-[#F1F5F9] tabular-nums">
                {popMillions}
              </div>
              <div className="text-[13px] text-[#94A3B8] mt-0.5">estimated residents</div>
            </div>
          </div>
        </section>

        {/* Product workflow */}
        <section id="how-it-works" className="max-w-[1360px] mx-auto px-5 sm:px-8 py-16">
          <h2 className="font-display text-[28px] sm:text-[32px] font-medium tracking-[-0.02em] text-[#F1F5F9] max-w-2xl">
            From satellite observations to municipal action
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mt-10 pt-8 border-t border-slate-800/80">
            {WORKFLOW_STAGES.map((stage) => (
              <div key={stage.step} className="flex flex-col gap-2.5">
                <span className="text-[12px] text-[#54D6F5] tabular-nums">{stage.step}</span>
                <h3 className="font-display text-[22px] font-medium text-[#F1F5F9]">
                  {stage.title}
                </h3>
                <p className="text-[14px] text-[#CBD5E1]/80 leading-relaxed max-w-[38ch]">
                  {stage.body}
                </p>
              </div>
            ))}
          </div>

          {/* Six compact module links */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-2 mt-14 pt-8 border-t border-slate-800/80">
            {MODULES.map((mod) => (
              <Link
                key={mod.route}
                to={mod.route}
                className="group py-4 border-b border-slate-800/70 flex items-start justify-between gap-4 hover:border-[#54D6F5]/60 transition-colors"
              >
                <div>
                  <div className="text-[15px] font-medium text-[#F1F5F9] group-hover:text-[#54D6F5] transition-colors">
                    {mod.title}
                  </div>
                  <div className="text-[13px] text-[#94A3B8] mt-1">
                    {mod.description}
                  </div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#54D6F5] shrink-0 mt-1 transition-colors" />
              </Link>
            ))}
          </div>
        </section>
      </main>

      {/* Minimal footer */}
      <footer className="border-t border-slate-800/80 bg-[#030711]">
        <div className="max-w-[1360px] mx-auto px-5 sm:px-8 py-8 flex flex-col gap-4 text-[13px] text-[#94A3B8]">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div className="text-[#CBD5E1]">
              HEATWISE · IEEE BMSITM Winter of Projects 2026
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <Link to="/scientific-evidence" className="hover:text-[#F1F5F9] transition-colors">
                Methodology &amp; validation
              </Link>
              <span>Repository: local workspace (no remote configured)</span>
            </div>
          </div>

          <p className="text-[12px] leading-relaxed max-w-4xl">
            Data sources: USGS Landsat 8/9 Collection 2 L2, Copernicus Sentinel-2 SR &amp; ERA5-Land, Google/WRI Dynamic World V1, JRC GHSL 2025, NASA MODIS MOD11A1 v6.1, OpenStreetMap contributors (ODbL), and historical 2023 BBMP ward boundaries.
          </p>

          <p className="text-[12px] text-[#CBD5E1]/75">
            HEATWISE is a research prototype developed for urban climate planning analysis, not an official government platform.
          </p>
        </div>
      </footer>
    </div>
  );
}
