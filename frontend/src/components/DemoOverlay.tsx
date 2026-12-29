import { useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, X } from "lucide-react";

export interface DemoStep {
  title: string;
  route: string;
  tag: string;
  body: string;
  takeaway: string;
}

export const DEMO_STEPS: DemoStep[] = [
  {
    tag: "01 · THE LIVING CITY",
    title: "Real 225-Ward Geometry in Motion",
    route: "/",
    body: "All 225 historical 2023 BBMP wards (716.96 km²) are projected from GeoJSON into planar coordinates and extruded by normalized priority score — an analytical representation, not building height.",
    takeaway: "Use the layer selector or orbit controls to inspect spatial clustering across Bengaluru's urban core.",
  },
  {
    tag: "02 · HEAT INTELLIGENCE",
    title: "Identify Persistent Thermal Hotspots",
    route: "/heat-intelligence",
    body: "Across 31 clear Landsat 8/9 summer scenes (2022–2026, ≥80% coverage), HAL Airport (36.7%) and Kaveripura (33.6%) lead persistent P90 hotspot rankings — invariant (10/10 Top-10) across six tested threshold and year-balance variants.",
    takeaway: "Thermal skin temperature (LST) differs from 2 m air temperature; ERA5-Land provides regional context only.",
  },
  {
    tag: "03 · HAZARD ≠ PRIORITY",
    title: "Compare HAL Airport vs. Padarayanapura",
    route: "/ward-explorer?compare=96,153",
    body: "HAL Airport (#96) is Bengaluru's #1 persistent thermal hotspot (36.7%) yet ranks #132 in priority (P = 47.1) because residential density is only 370 ppl/km². Padarayanapura (#153) combines 40.05°C LST, NDVI 0.099, and 102,079 ppl/km² — ranking #1 (P = 97.0).",
    takeaway: "Separating hazard, vegetation deficit, and population exposure prevents misallocating scarce cooling funds.",
  },
  {
    tag: "04 · WARD DIAGNOSTICS",
    title: "Examine Vegetation & Land-Cover Context",
    route: "/ward-explorer?ward=153",
    body: "Inspect Padarayanapura's Sentinel-2 optical indices, Google Dynamic World 9-class probabilities (with entropy uncertainty), historical LST curve, and OSM public-infrastructure proxies.",
    takeaway: "Population density measures residential exposure, not individual heat vulnerability.",
  },
  {
    tag: "05 · INTERVENTION LAB",
    title: "Contextual Fit Across Seven Actions",
    route: "/intervention-lab",
    body: "Explore rule-based suitability across Urban Tree Planting, Cool Roofs, Cool Pavements, Shaded Pedestrian Corridors, Green Spaces, Public Cooling Facilities, and WSUD.",
    takeaway: "Suitability indicates contextual fit — not demonstrated °C cooling. All capacities are planning proxies.",
  },
  {
    tag: "06 · BUDGET ALLOCATOR",
    title: "Allocate an Illustrative ₹100 Crore Portfolio",
    route: "/budget-allocator?preset=100",
    body: "Run the live SciPy MILP (HiGHS) optimizer via POST /api/v1/optimize with a 10% per-ward equity cap, compare against a greedy baseline, and export ward-level allocations to CSV.",
    takeaway: "Default unit costs are illustrative placeholders — not verified BBMP tender schedules.",
  },
  {
    tag: "07 · SCIENTIFIC EVIDENCE",
    title: "Audit Provenance, MODIS Bias & Limitations",
    route: "/scientific-evidence",
    body: "Review strict MODIS cross-sensor validation (n = 2,382 pixels, 7 dates, bias +6.543°C, cRMSE 1.606°C, r = 0.683), spatial block-bootstrap CIs, sensitivity matrices, and the manual spatial verification checklist.",
    takeaway: "Scientific credibility comes from reporting unresolved uncertainty transparently — never hiding it.",
  },
];

export function DemoOverlay({
  stepIndex,
  onStepChange,
  onClose,
}: {
  stepIndex: number;
  onStepChange: (next: number) => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const step = DEMO_STEPS[stepIndex];

  const go = (idx: number) => {
    const clamped = Math.max(0, Math.min(DEMO_STEPS.length - 1, idx));
    onStepChange(clamped);
    navigate(DEMO_STEPS[clamped].route);
  };

  return (
    <aside
      aria-label="Guided demonstration overlay"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:bottom-5 sm:w-[410px] z-[60] hairline-panel border-[#54D6F5]/45 p-4 shadow-2xl"
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#54D6F5]">
          Guided Tour · {step.tag}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Exit guided tour"
          className="text-[#94A3B8] hover:text-[#F1F5F9] p-0.5"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <h3 className="font-display text-base font-medium text-[#F1F5F9] mb-1.5">
        {step.title}
      </h3>
      <p className="text-xs text-[#94A3B8] leading-relaxed mb-2">{step.body}</p>
      <p className="text-[11px] text-[#54D6F5]/90 border-l-2 border-[#54D6F5]/50 pl-2.5 mb-3">
        {step.takeaway}
      </p>

      <div className="flex items-center justify-between gap-2 pt-2 hairline-t">
        <div className="flex gap-1">
          {DEMO_STEPS.map((_, idx) => (
            <button
              key={idx}
              type="button"
              aria-label={`Go to step ${idx + 1}`}
              onClick={() => go(idx)}
              className={`h-1.5 transition-all ${
                idx === stepIndex ? "w-5 bg-[#54D6F5]" : "w-1.5 bg-slate-700 hover:bg-slate-500"
              }`}
            />
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => go(stepIndex - 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider border border-slate-700 text-[#F1F5F9] disabled:opacity-35 hover:border-[#54D6F5]"
          >
            <ArrowLeft className="w-3 h-3" /> Prev
          </button>
          {stepIndex < DEMO_STEPS.length - 1 ? (
            <button
              type="button"
              onClick={() => go(stepIndex + 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider bg-[#54D6F5]/15 border border-[#54D6F5]/60 text-[#54D6F5] hover:bg-[#54D6F5]/25"
            >
              Next <ArrowRight className="w-3 h-3" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider bg-[#22C55E]/15 border border-[#22C55E]/60 text-[#22C55E]"
            >
              Finish
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
