import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowUpRight,
  Building2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Download,
  Droplets,
  Info,
  RotateCcw,
  Route,
  SlidersHorizontal,
  Snowflake,
  Sprout,
  Square,
  Trash2,
  Trees,
  Umbrella,
  X,
} from "lucide-react";
import { useAllInterventions, useWardGeoJSON, useWards } from "@/api/hooks";
import { BengaluruMap2D } from "@/components/BengaluruMap2D";
import { WardSearchSelect } from "@/components/WardSearchSelect";
import { ApiErrorPanel, LoadingState } from "@/components/LoadingState";
import { buildLinearGradient } from "@/utils/colors";
import { MISSING_DATA_COLOR } from "@/utils/commandLayers";
import { downloadCsv } from "@/utils/format";

interface InterventionDef {
  key: string;
  label: string;
  shortDesc: string;
  icon: typeof Building2;
  unitLabel: string;
  unitShort: string;
  isInteger: boolean;
  defaultCostLakh: number;
  whatItDoes: string;
  whereAppropriate: string;
  requirementsSummary: string;
  checklist: string[];
}

const INTERVENTIONS: InterventionDef[] = [
  {
    key: "cool_roofs",
    label: "Cool roofs",
    shortDesc: "Reflective coatings for exposed flat roofs.",
    icon: Building2,
    unitLabel: "hectares of roof",
    unitShort: "ha",
    isInteger: false,
    defaultCostLakh: 12.0,
    whatItDoes:
      "Applies high-reflectance coatings to flat roofs to lower surface heating and reduce indoor heat gain.",
    whereAppropriate:
      "Densely built wards with high daytime surface temperatures and substantial exposed roof area.",
    requirementsSummary:
      "Owner consent, sound waterproofing, periodic dust cleaning, and site access.",
    checklist: [
      "Building ownership and consent verification",
      "Roof condition and waterproofing assessment",
      "Site inspection for shading and solar exposure",
      "Material reflectance specification",
      "Dust cleaning and maintenance planning",
    ],
  },
  {
    key: "urban_tree_planting",
    label: "Tree planting",
    shortDesc: "Street and open-land canopy expansion.",
    icon: Trees,
    unitLabel: "trees",
    unitShort: "trees",
    isInteger: true,
    defaultCostLakh: 0.08,
    whatItDoes:
      "Adds shade and evapotranspiration along streets, campuses, and open margins with drought-tolerant species.",
    whereAppropriate:
      "Hot wards with sparse vegetation and available unpaved planting pits or roadside margins.",
    requirementsSummary:
      "Utility clearances, soil volume checks, dry-summer irrigation, and multi-year sapling care.",
    checklist: [
      "Planting pit and soil depth survey",
      "Overhead and underground utility clearance",
      "Native species selection and spacing plan",
      "Summer irrigation and water-source planning",
      "Three-year sapling survival and maintenance plan",
    ],
  },
  {
    key: "cool_pavements",
    label: "Cool pavements",
    shortDesc: "Light-toned surfacing for exposed roads.",
    icon: Route,
    unitLabel: "kilometres of road",
    unitShort: "km",
    isInteger: false,
    defaultCostLakh: 45.0,
    whatItDoes:
      "Uses lighter-coloured or permeable materials on roads and plazas to reduce heat storage in asphalt.",
    whereAppropriate:
      "Wide, unshaded arterial roads, public plazas, and parking areas with intense daytime exposure.",
    requirementsSummary:
      "Axle-load review, glare and pedestrian-comfort check, durability testing, and drainage coordination.",
    checklist: [
      "Traffic volume and axle-load review",
      "Glare and pedestrian comfort consideration",
      "Existing pavement condition survey",
      "Drainage and runoff compatibility check",
      "Resurfacing and traffic-management plan",
    ],
  },
  {
    key: "shaded_pedestrian_corridors",
    label: "Shaded walkways",
    shortDesc: "Continuous shade along busy footpaths.",
    icon: Umbrella,
    unitLabel: "kilometres of walkway",
    unitShort: "km",
    isInteger: false,
    defaultCostLakh: 60.0,
    whatItDoes:
      "Provides tree lines or lightweight shade canopies along high-footfall routes to shelter pedestrians from direct sun.",
    whereAppropriate:
      "Transit access streets, market corridors, school zones, and dense walking areas.",
    requirementsSummary:
      "Footpath width survey, obstruction clearance, universal accessibility, and wind-safe detailing.",
    checklist: [
      "Pedestrian footfall and route verification",
      "Footpath width and accessibility survey",
      "Utility and shopfront clearance check",
      "Shade structure or canopy design review",
      "Upkeep and lighting coordination plan",
    ],
  },
  {
    key: "green_spaces",
    label: "Green spaces",
    shortDesc: "Pocket parks and neighbourhood commons.",
    icon: Sprout,
    unitLabel: "hectares of park",
    unitShort: "ha",
    isInteger: false,
    defaultCostLakh: 80.0,
    whatItDoes:
      "Creates or upgrades pocket parks and planted commons for local shade, permeable soil, and accessible relief.",
    whereAppropriate:
      "Dense wards with limited park access where small vacant parcels or degraded grounds exist.",
    requirementsSummary:
      "Land tenure confirmation, inclusive public access, water supply, and ongoing grounds upkeep.",
    checklist: [
      "Land ownership and availability verification",
      "Current site condition and access survey",
      "Community consultation and accessibility check",
      "Planting, soil and irrigation layout",
      "Ongoing grounds maintenance agreement",
    ],
  },
  {
    key: "public_cooling_facilities",
    label: "Public cooling stations",
    shortDesc: "Shaded rest and drinking-water shelters.",
    icon: Snowflake,
    unitLabel: "facilities",
    unitShort: "facilities",
    isInteger: true,
    defaultCostLakh: 25.0,
    whatItDoes:
      "Equips community halls, transit hubs, or kiosks with cooled rest space, shaded seating, and safe drinking water.",
    whereAppropriate:
      "High-density wards, bus hubs, and areas serving outdoor workers and vulnerable residents.",
    requirementsSummary:
      "Power backup, potable water, daytime staffing, clear signage, and accessible entry.",
    checklist: [
      "Host building or site suitability check",
      "Power backup and water supply verification",
      "Proximity to outdoor workers and transit stops",
      "Accessibility and public signage planning",
      "Summer staffing and operating-hours schedule",
    ],
  },
  {
    key: "water_sensitive_urban_design",
    label: "Water-sensitive design",
    shortDesc: "Bioswales, rain gardens and buffers.",
    icon: Droplets,
    unitLabel: "hectares",
    unitShort: "ha",
    isInteger: false,
    defaultCostLakh: 50.0,
    whatItDoes:
      "Uses rain gardens, bioswales, and permeable verges to retain runoff and support local evaporative cooling.",
    whereAppropriate:
      "Open soil margins, existing parks, and drainage corridors suited for low-impact water capture.",
    requirementsSummary:
      "Drainage slope review, soil infiltration testing, dry-season resilience, and silt-trap clearing.",
    checklist: [
      "Site topography and drainage flow review",
      "Soil permeability and infiltration check",
      "Stormwater channel encroachment check",
      "Dry-season vegetation resilience planning",
      "Silt-trap and seasonal clearing schedule",
    ],
  },
];

const DEF_BY_KEY = new Map(INTERVENTIONS.map((m) => [m.key, m]));

const SUITABILITY_STOPS: Array<[number, string]> = [
  [0, "#102136"],
  [30, "#2B5074"],
  [52, "#4F8C84"],
  [72, "#C9B27C"],
  [100, "#2F6B4F"],
];

interface ShortlistItem {
  id: string;
  ward_id: number;
  ward_name: string;
  intervention_type: string;
  intervention_label: string;
  suitability_score: number;
  priority_score: number;
  quantity: number;
  unit_label: string;
  unit_short: string;
  is_integer: boolean;
  capacity_proxy: number;
  unit_cost_lakh: number;
  estimated_expenditure_lakh: number;
  planning_assumptions: string;
  checked_requirements: string[];
  total_requirements: number;
}

const STORAGE_KEY = "heatwise_intervention_plan_v1";

function loadShortlist(): ShortlistItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ShortlistItem[]) : [];
  } catch {
    return [];
  }
}

export default function InterventionLabPage() {
  const [params] = useSearchParams();
  const { data: geojson, error: geoErr, refetch } = useWardGeoJSON(0.0004);
  const { data: wards = [] } = useWards();
  const { data: allIv, isLoading } = useAllInterventions();

  const initialWard = (() => {
    const w = Number(params.get("ward"));
    return Number.isInteger(w) && w >= 1 && w <= 225 ? w : 153;
  })();

  const initialIntervention = (() => {
    const iv = params.get("intervention");
    return iv && DEF_BY_KEY.has(iv) ? iv : "cool_roofs";
  })();

  const [activeKey, setActiveKey] = useState<string>(initialIntervention);
  const [selectedWardId, setSelectedWardId] = useState<number>(initialWard);
  const [mapResetKey, setMapResetKey] = useState<number>(0);

  // Compact UI popovers & drawers
  const [infoOpen, setInfoOpen] = useState<boolean>(false);
  const [filtersOpen, setFiltersOpen] = useState<boolean>(false);
  const [locationsOpen, setLocationsOpen] = useState<boolean>(false);
  const [configOpen, setConfigOpen] = useState<boolean>(false);
  const [planOpen, setPlanOpen] = useState<boolean>(false);
  const [checksOpen, setChecksOpen] = useState<boolean>(true);
  const [assumptionsOpen, setAssumptionsOpen] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  // Filters & sorting
  const [minSuitability, setMinSuitability] = useState<number>(0);
  const [minPriority, setMinPriority] = useState<number>(0);
  const [sortBy, setSortBy] = useState<"suitability" | "priority">("suitability");

  // Project configuration
  const [qtyStr, setQtyStr] = useState<string>("");
  const [unitCostStr, setUnitCostStr] = useState<string>("12");
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [formMsg, setFormMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Persisted shortlist
  const [shortlist, setShortlist] = useState<ShortlistItem[]>(loadShortlist);

  const filterRef = useRef<HTMLDivElement | null>(null);
  const infoRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const w = Number(params.get("ward"));
    if (Number.isInteger(w) && w >= 1 && w <= 225) {
      setSelectedWardId(w);
    }
    const iv = params.get("intervention");
    if (iv && DEF_BY_KEY.has(iv)) {
      setActiveKey(iv);
    }
  }, [params]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(shortlist));
    } catch {
      // ignore storage errors
    }
  }, [shortlist]);

  // Close popovers on outside click / Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFiltersOpen(false);
        setInfoOpen(false);
        setConfigOpen(false);
        setPlanOpen(false);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setFiltersOpen(false);
      }
      if (infoRef.current && !infoRef.current.contains(e.target as Node)) {
        setInfoOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, []);

  const activeDef = DEF_BY_KEY.get(activeKey) ?? INTERVENTIONS[0];

  const activeRecords = useMemo(
    () => (allIv?.records ?? []).filter((r) => r.intervention_type === activeKey),
    [allIv, activeKey]
  );

  const selectedRecord = useMemo(
    () => activeRecords.find((r) => r.ward_id === selectedWardId) ?? null,
    [activeRecords, selectedWardId]
  );

  const filteredRecords = useMemo(() => {
    const list = activeRecords.filter(
      (r) =>
        Number.isFinite(r.suitability_score) &&
        r.suitability_score >= minSuitability &&
        r.priority_score >= minPriority
    );
    return [...list].sort((a, b) =>
      sortBy === "suitability"
        ? b.suitability_score - a.suitability_score
        : b.priority_score - a.priority_score
    );
  }, [activeRecords, minSuitability, minPriority, sortBy]);

  const mapValues = useMemo(() => {
    const out: Record<number, number | null> = {};
    for (const r of activeRecords) {
      const ok =
        Number.isFinite(r.suitability_score) &&
        r.suitability_score >= minSuitability &&
        r.priority_score >= minPriority;
      out[r.ward_id] = ok ? r.suitability_score : null;
    }
    return out;
  }, [activeRecords, minSuitability, minPriority]);

  // Combined shortlisted quantity already reserved for the active (ward, intervention) pair
  const proposalId = selectedRecord ? `${selectedRecord.ward_id}__${activeKey}` : "";
  const alreadyShortlistedQty = useMemo(() => {
    return shortlist
      .filter((item) => item.id === proposalId)
      .reduce((sum, item) => sum + item.quantity, 0);
  }, [shortlist, proposalId]);

  const rawCapacity = selectedRecord?.capacity_proxy;
  const maxCapacity =
    rawCapacity != null && Number.isFinite(rawCapacity) && rawCapacity > 0
      ? activeDef.isInteger
        ? Math.floor(rawCapacity)
        : Number(rawCapacity.toFixed(2))
      : 0;

  const remainingCapacity = Math.max(
    0,
    activeDef.isInteger
      ? Math.floor(maxCapacity - alreadyShortlistedQty)
      : Number((maxCapacity - alreadyShortlistedQty).toFixed(2))
  );

  // Sync defaults when intervention or ward changes
  useEffect(() => {
    setUnitCostStr(String(activeDef.defaultCostLakh));
    setCheckedSteps({});
    setFormMsg(null);
  }, [activeKey, activeDef.defaultCostLakh]);

  useEffect(() => {
    setFormMsg(null);
  }, [selectedWardId, activeKey]);

  useEffect(() => {
    if (remainingCapacity <= 0) {
      setQtyStr("0");
      return;
    }
    const minStep = activeDef.isInteger ? 1 : Math.min(0.1, remainingCapacity);
    const rawSuggested = activeDef.isInteger
      ? Math.round(maxCapacity * 0.25)
      : Number((maxCapacity * 0.25).toFixed(remainingCapacity < 1 ? 2 : 1));
    const suggested = Math.min(remainingCapacity, Math.max(minStep, rawSuggested));
    setQtyStr(String(suggested));
  }, [selectedWardId, activeKey, maxCapacity, remainingCapacity, activeDef.isInteger]);

  const parsedQty = Number(qtyStr);
  const parsedCost = Number(unitCostStr);
  const qtyValid =
    Number.isFinite(parsedQty) &&
    parsedQty > 0 &&
    parsedQty <= remainingCapacity + 1e-9 &&
    (!activeDef.isInteger || Number.isInteger(parsedQty));
  const costValid = Number.isFinite(parsedCost) && parsedCost > 0;
  const preliminaryLakh =
    Number.isFinite(parsedQty) && Number.isFinite(parsedCost) && parsedQty > 0 && parsedCost > 0
      ? parsedQty * parsedCost
      : 0;

  const handleAddToPlan = () => {
    setFormMsg(null);
    if (!selectedRecord) {
      setFormMsg({ kind: "err", text: "Select a ward first." });
      return;
    }
    if (maxCapacity <= 0) {
      setFormMsg({ kind: "err", text: "This ward has zero estimated planning capacity for this intervention." });
      return;
    }
    if (remainingCapacity <= 0) {
      setFormMsg({ kind: "err", text: "Full estimated capacity is already allocated in your plan." });
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setFormMsg({ kind: "err", text: "Enter a quantity greater than zero." });
      return;
    }
    if (activeDef.isInteger && !Number.isInteger(parsedQty)) {
      setFormMsg({ kind: "err", text: `Quantity must be a whole number of ${activeDef.unitShort}.` });
      return;
    }
    if (parsedQty > remainingCapacity + 1e-9) {
      setFormMsg({
        kind: "err",
        text: `Combined quantity cannot exceed ${maxCapacity} ${activeDef.unitShort} (${remainingCapacity} ${activeDef.unitShort} remaining).`,
      });
      return;
    }
    if (!costValid) {
      setFormMsg({ kind: "err", text: "Enter an indicative unit cost greater than zero." });
      return;
    }

    const checkedList = activeDef.checklist.filter((c) => checkedSteps[c]);

    setShortlist((prev) => {
      const existing = prev.find((item) => item.id === proposalId);
      if (existing) {
        const mergedQty = activeDef.isInteger
          ? existing.quantity + parsedQty
          : Number((existing.quantity + parsedQty).toFixed(2));
        const cappedQty = Math.min(maxCapacity, mergedQty);
        const mergedChecks = Array.from(new Set([...existing.checked_requirements, ...checkedList]));
        return prev.map((item) =>
          item.id === proposalId
            ? {
                ...item,
                quantity: cappedQty,
                unit_cost_lakh: parsedCost,
                estimated_expenditure_lakh: Number((cappedQty * parsedCost).toFixed(2)),
                checked_requirements: mergedChecks,
              }
            : item
        );
      }
      return [
        ...prev,
        {
          id: proposalId,
          ward_id: selectedRecord.ward_id,
          ward_name: selectedRecord.ward_name,
          intervention_type: activeKey,
          intervention_label: activeDef.label,
          suitability_score: selectedRecord.suitability_score,
          priority_score: selectedRecord.priority_score,
          quantity: parsedQty,
          unit_label: activeDef.unitLabel,
          unit_short: activeDef.unitShort,
          is_integer: activeDef.isInteger,
          capacity_proxy: maxCapacity,
          unit_cost_lakh: parsedCost,
          estimated_expenditure_lakh: Number((parsedQty * parsedCost).toFixed(2)),
          planning_assumptions:
            "Illustrative planning proxy capacity and editable indicative unit cost — not approved budget or verified engineering capacity.",
          checked_requirements: checkedList,
          total_requirements: activeDef.checklist.length,
        },
      ];
    });

    setFormMsg({
      kind: "ok",
      text: `Added to plan (${selectedRecord.ward_name}).`,
    });
  };

  const updateShortlistQty = (id: string, nextVal: number) => {
    if (!Number.isFinite(nextVal)) return;
    setShortlist((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const minVal = item.is_integer ? 1 : Math.min(0.1, item.capacity_proxy);
        const clamped = Math.min(
          item.capacity_proxy,
          Math.max(minVal, item.is_integer ? Math.round(nextVal) : Number(nextVal.toFixed(2)))
        );
        return {
          ...item,
          quantity: clamped,
          estimated_expenditure_lakh: Number((clamped * item.unit_cost_lakh).toFixed(2)),
        };
      })
    );
  };

  const removeShortlistItem = (id: string) => {
    setShortlist((prev) => prev.filter((item) => item.id !== id));
  };

  const totalPlanLakh = shortlist.reduce((sum, item) => sum + item.estimated_expenditure_lakh, 0);
  const roundedBudgetCr = Math.max(5, Math.round(totalPlanLakh / 100));
  const activeFilterCount = (minSuitability > 0 ? 1 : 0) + (minPriority > 0 ? 1 : 0);

  const exportCsv = () => {
    downloadCsv(
      "heatwise_intervention_plan.csv",
      shortlist.map((item) => ({
        ward_id: item.ward_id,
        ward_name: item.ward_name,
        intervention: item.intervention_label,
        suitability_score: item.suitability_score.toFixed(1),
        priority_score: item.priority_score.toFixed(1),
        quantity: item.quantity,
        unit: item.unit_label,
        capacity_proxy: item.capacity_proxy,
        unit_cost_inr_lakh: item.unit_cost_lakh,
        estimated_expenditure_inr_lakh: item.estimated_expenditure_lakh.toFixed(2),
        checks_completed: `${item.checked_requirements.length}/${item.total_requirements}`,
        planning_assumptions: item.planning_assumptions,
      }))
    );
  };

  if (geoErr) {
    return (
      <div className="p-8 max-w-2xl mx-auto">
        <ApiErrorPanel title="Intervention Lab unavailable" error={geoErr} onRetry={() => refetch()} />
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col lg:h-[calc(100vh-3.5rem)] lg:overflow-hidden bg-[#030711]">
      {/* Slim page header bar */}
      <div className="h-14 shrink-0 px-4 sm:px-5 border-b border-slate-800/80 flex items-center justify-between gap-4 bg-[#030711]">
        <div className="flex items-baseline gap-3 min-w-0">
          <h1 className="font-display text-[20px] font-medium text-[#F1F5F9] tracking-[-0.015em] shrink-0">
            Intervention Lab
          </h1>
          <span className="hidden md:inline text-[13px] text-[#94A3B8] truncate">
            Select an action, inspect suitable wards, and assemble preliminary proposals.
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((o) => !o)}
            className="lg:hidden px-2.5 py-1.5 text-[12px] border border-slate-700/80 text-[#CBD5E1]"
          >
            Actions
          </button>
          <button
            type="button"
            onClick={() => setPlanOpen(true)}
            className="inline-flex items-center gap-2 px-3 py-1.5 text-[13px] font-medium border border-[#54D6F5]/55 bg-[#54D6F5]/10 text-[#F1F5F9] hover:bg-[#54D6F5]/18 transition-colors"
          >
            <ClipboardList className="w-3.5 h-3.5 text-[#54D6F5]" />
            <span>View plan ({shortlist.length})</span>
          </button>
        </div>
      </div>

      {/* Three-column viewport-locked GIS planning workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[232px_1fr_360px]">
        {/* ---------------- LEFT SIDEBAR: Intervention list ---------------- */}
        <aside
          aria-label="Intervention categories"
          className={`${
            mobileMenuOpen ? "flex" : "hidden"
          } lg:flex flex-col border-b lg:border-b-0 lg:border-r border-slate-800/80 bg-[#040A15] p-3 gap-4 overflow-y-auto`}
        >
          <nav aria-label="Cooling interventions" className="flex flex-col gap-0.5">
            {INTERVENTIONS.map((item) => {
              const Icon = item.icon;
              const active = activeKey === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setActiveKey(item.key);
                    setMobileMenuOpen(false);
                  }}
                  aria-current={active ? "true" : undefined}
                  className={`flex items-center gap-2.5 px-2.5 py-2 text-[13px] text-left border-l-2 transition-colors ${
                    active
                      ? "border-[#54D6F5] bg-[#54D6F5]/10 text-[#F1F5F9] font-medium"
                      : "border-transparent text-[#CBD5E1]/80 hover:text-[#F1F5F9] hover:bg-slate-800/40"
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? "text-[#54D6F5]" : "text-[#94A3B8]"}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Single short description + info popover */}
          <div className="pt-3 border-t border-slate-800/80 px-2 flex flex-col gap-2" ref={infoRef}>
            <p className="text-[12px] text-[#CBD5E1]/85 leading-relaxed">
              {activeDef.shortDesc}
            </p>
            <div className="relative">
              <button
                type="button"
                onClick={() => setInfoOpen((o) => !o)}
                aria-expanded={infoOpen}
                className="inline-flex items-center gap-1.5 text-[12px] text-[#54D6F5] hover:underline"
              >
                <Info className="w-3.5 h-3.5" />
                About this intervention
              </button>

              {infoOpen && (
                <div
                  role="dialog"
                  aria-label={`About ${activeDef.label}`}
                  className="mt-2 p-3 bg-[#07152B] border border-slate-700/80 shadow-xl text-[12px] leading-relaxed flex flex-col gap-2"
                >
                  <div>
                    <span className="text-[#94A3B8] block">What it does</span>
                    <span className="text-[#E2E8F0]">{activeDef.whatItDoes}</span>
                  </div>
                  <div>
                    <span className="text-[#94A3B8] block">Where it fits</span>
                    <span className="text-[#E2E8F0]">{activeDef.whereAppropriate}</span>
                  </div>
                  <div>
                    <span className="text-[#94A3B8] block">Typical requirements</span>
                    <span className="text-[#E2E8F0]">{activeDef.requirementsSummary}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* ---------------- CENTRAL WORKSPACE: Dominant map + collapsible drawer ---------------- */}
        <section
          aria-label="Bengaluru suitability map"
          className="relative flex flex-col min-h-[460px] lg:min-h-0 lg:border-r border-slate-800/80 bg-[#050C18] overflow-hidden"
        >
          {/* Floating compact map toolbar */}
          <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
            <div className="flex items-center gap-2 pointer-events-auto">
              <WardSearchSelect
                wards={wards}
                selectedId={selectedWardId}
                onSelect={(id) => setSelectedWardId(id)}
                placeholder="Find a ward…"
                className="w-48 sm:w-56"
              />

              <div className="relative" ref={filterRef}>
                <button
                  type="button"
                  onClick={() => setFiltersOpen((o) => !o)}
                  aria-expanded={filtersOpen}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] bg-[#07152B]/90 border transition-colors ${
                    activeFilterCount > 0 || filtersOpen
                      ? "border-[#54D6F5]/65 text-[#F1F5F9]"
                      : "border-slate-700/80 text-[#CBD5E1] hover:text-[#F1F5F9]"
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}</span>
                </button>

                {filtersOpen && (
                  <div className="absolute left-0 mt-1.5 w-64 bg-[#07152B] border border-slate-700/80 shadow-2xl p-3.5 flex flex-col gap-3">
                    <div>
                      <label htmlFor="filter-suit" className="block text-[12px] text-[#94A3B8] mb-1">
                        Minimum suitability
                      </label>
                      <select
                        id="filter-suit"
                        value={minSuitability}
                        onChange={(e) => setMinSuitability(Number(e.target.value))}
                        className="w-full bg-[#030711] border border-slate-700 text-[#F1F5F9] text-[13px] px-2.5 py-1.5 outline-none focus:border-[#54D6F5]"
                      >
                        <option value={0}>Any suitability</option>
                        <option value={60}>Suitability 60+</option>
                        <option value={75}>Suitability 75+</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="filter-prio" className="block text-[12px] text-[#94A3B8] mb-1">
                        Overall ward priority
                      </label>
                      <select
                        id="filter-prio"
                        value={minPriority}
                        onChange={(e) => setMinPriority(Number(e.target.value))}
                        className="w-full bg-[#030711] border border-slate-700 text-[#F1F5F9] text-[13px] px-2.5 py-1.5 outline-none focus:border-[#54D6F5]"
                      >
                        <option value={0}>Any priority</option>
                        <option value={55}>High &amp; critical (55+)</option>
                        <option value={70}>Critical only (70+)</option>
                      </select>
                    </div>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setMinSuitability(0);
                          setMinPriority(0);
                        }}
                        className="self-start text-[12px] text-[#54D6F5] hover:underline"
                      >
                        Clear filters
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMapResetKey((k) => k + 1)}
              title="Reset map view"
              aria-label="Reset map view"
              className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] bg-[#07152B]/90 border border-slate-700/80 text-[#CBD5E1] hover:text-[#54D6F5] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          </div>

          {/* Interactive map */}
          <div className="flex-1 min-h-[340px] relative">
            {isLoading || !geojson ? (
              <LoadingState label="Loading suitability map…" />
            ) : (
              <>
                <BengaluruMap2D
                  key={mapResetKey}
                  geojson={geojson}
                  selectedWardId={selectedWardId}
                  onSelectWard={setSelectedWardId}
                  customValues={mapValues}
                  customStops={SUITABILITY_STOPS}
                  missingColor={MISSING_DATA_COLOR}
                  customFormatter={(val, props) =>
                    val == null
                      ? "Filtered out or no data"
                      : `${activeDef.label} suitability: ${val.toFixed(1)} · Priority: ${Number(props.priority_score).toFixed(1)}`
                  }
                  heightClass="h-full w-full"
                />

                {/* Minimal bottom-left legend */}
                <div className="absolute bottom-3 left-3 z-10 hairline-panel px-3 py-2 w-[235px]">
                  <div className="flex items-baseline justify-between text-[11px] mb-1">
                    <span className="text-[#F1F5F9] font-medium">Suitability</span>
                    <span className="font-mono text-[#94A3B8]">0–100 fit</span>
                  </div>
                  <div
                    className="h-1.5 w-full rounded-[1px]"
                    style={{ background: buildLinearGradient(SUITABILITY_STOPS) }}
                  />
                  <div className="flex justify-between text-[10px] font-mono text-[#94A3B8] mt-1 tabular">
                    <span>0</span>
                    <span>50</span>
                    <span>100</span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-1 text-[10px] text-[#94A3B8]">
                    <span
                      className="inline-block w-2.5 h-2 border border-slate-600"
                      style={{ backgroundColor: MISSING_DATA_COLOR }}
                    />
                    <span>Filtered out or no data</span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Collapsible Recommended Locations Drawer directly beneath map */}
          <div className="shrink-0 border-t border-slate-800/80 bg-[#040A15]">
            <div className="h-10 px-4 flex items-center justify-between gap-3">
              <button
                type="button"
                aria-expanded={locationsOpen}
                onClick={() => setLocationsOpen((o) => !o)}
                className="flex items-center gap-2 text-[13px] font-medium text-[#F1F5F9] hover:text-[#54D6F5] transition-colors"
              >
                {locationsOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#94A3B8]" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5 text-[#94A3B8]" />
                )}
                <span>Recommended locations</span>
                <span className="text-[12px] font-normal text-[#94A3B8]">
                  ({filteredRecords.length} matching)
                </span>
              </button>

              {locationsOpen && (
                <div className="flex items-center gap-2 text-[12px]">
                  <span className="text-[#94A3B8] hidden sm:inline">Sort</span>
                  <button
                    type="button"
                    onClick={() => setSortBy("suitability")}
                    className={sortBy === "suitability" ? "text-[#54D6F5]" : "text-[#94A3B8] hover:text-[#F1F5F9]"}
                  >
                    Suitability
                  </button>
                  <span className="text-slate-700">·</span>
                  <button
                    type="button"
                    onClick={() => setSortBy("priority")}
                    className={sortBy === "priority" ? "text-[#54D6F5]" : "text-[#94A3B8] hover:text-[#F1F5F9]"}
                  >
                    Priority
                  </button>
                </div>
              )}
            </div>

            {locationsOpen && (
              <div className="border-t border-slate-800/60 max-h-[200px] overflow-y-auto px-4 pb-2">
                {filteredRecords.length === 0 ? (
                  <p className="py-3 text-[13px] text-[#94A3B8]">
                    No wards match the active suitability and priority filters.
                  </p>
                ) : (
                  <table className="w-full text-[12px]">
                    <thead>
                      <tr className="text-[11px] text-[#94A3B8] border-b border-slate-800/70">
                        <th className="py-1.5 text-left font-normal">Ward</th>
                        <th className="py-1.5 text-right font-normal">Suitability</th>
                        <th className="py-1.5 text-right font-normal">Priority</th>
                        <th className="py-1.5 text-right font-normal hidden sm:table-cell">Capacity proxy</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50">
                      {filteredRecords.slice(0, 5).map((r) => {
                        const sel = r.ward_id === selectedWardId;
                        const capDisp = activeDef.isInteger
                          ? `${Math.floor(r.capacity_proxy).toLocaleString("en-IN")} ${activeDef.unitShort}`
                          : `${r.capacity_proxy.toFixed(1)} ${activeDef.unitShort}`;
                        return (
                          <tr
                            key={r.ward_id}
                            onClick={() => setSelectedWardId(r.ward_id)}
                            className={`cursor-pointer transition-colors ${
                              sel ? "bg-[#54D6F5]/10" : "hover:bg-slate-800/40"
                            }`}
                          >
                            <td className="py-1.5 text-[#F1F5F9]">{r.ward_name}</td>
                            <td className="py-1.5 text-right font-mono text-[#7DA88A] tabular">
                              {r.suitability_score.toFixed(1)}
                            </td>
                            <td className="py-1.5 text-right font-mono text-[#CBD5E1] tabular">
                              {r.priority_score.toFixed(1)}
                            </td>
                            <td className="py-1.5 text-right font-mono text-[#94A3B8] tabular hidden sm:table-cell">
                              {capDisp}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        </section>

        {/* ---------------- RIGHT PANEL: Location assessment (configuration moved to drawer) ---------------- */}
        <aside
          aria-label="Location assessment"
          className="bg-[#040A15] p-5 flex flex-col gap-5 overflow-y-auto border-t lg:border-t-0 border-slate-800/80"
        >
          {!selectedRecord ? (
            <div className="text-[13px] text-[#94A3B8] py-8">
              Select a ward on the map or search to assess suitability.
            </div>
          ) : (
            <>
              <div>
                <div className="text-[12px] text-[#94A3B8]">
                  Ward {selectedRecord.ward_id} · Citywide rank #{selectedRecord.priority_rank}
                </div>
                <h2 className="font-display text-[22px] font-medium text-[#F1F5F9] leading-tight mt-0.5">
                  {selectedRecord.ward_name}
                </h2>
              </div>

              <div className="grid grid-cols-2 gap-4 py-3 border-t border-b border-slate-800/80 tabular-nums">
                <div>
                  <div className="text-[12px] text-[#94A3B8]">Intervention suitability</div>
                  <div className="font-display text-[22px] font-medium text-[#7DA88A] mt-0.5">
                    {Number.isFinite(selectedRecord.suitability_score)
                      ? selectedRecord.suitability_score.toFixed(1)
                      : "No data"}
                    <span className="text-[12px] text-[#94A3B8] font-normal"> / 100</span>
                  </div>
                </div>
                <div>
                  <div className="text-[12px] text-[#94A3B8]">Overall ward priority</div>
                  <div className="font-display text-[22px] font-medium text-[#F1F5F9] mt-0.5">
                    {Number.isFinite(selectedRecord.priority_score)
                      ? selectedRecord.priority_score.toFixed(1)
                      : "No data"}
                    <span className="text-[12px] text-[#94A3B8] font-normal"> / 100</span>
                  </div>
                </div>
              </div>

              <p className="text-[13px] text-[#CBD5E1] leading-relaxed">
                {selectedRecord.rationale}
              </p>

              <div className="border-t border-slate-800/80 pt-4 flex flex-col gap-2.5 text-[13px]">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[#94A3B8]">Estimated planning capacity</span>
                  <span className="text-[#F1F5F9] font-medium tabular-nums">
                    {maxCapacity > 0
                      ? `${maxCapacity.toLocaleString("en-IN")} ${activeDef.unitShort}`
                      : "Zero capacity"}
                  </span>
                </div>
                {alreadyShortlistedQty > 0 && (
                  <div className="flex items-baseline justify-between gap-2 text-[12px]">
                    <span className="text-[#94A3B8]">Remaining unallocated</span>
                    <span className="text-[#54D6F5] tabular-nums">
                      {remainingCapacity.toLocaleString("en-IN")} {activeDef.unitShort}
                    </span>
                  </div>
                )}
                <p className="text-[12px] text-[#94A3B8] leading-snug">
                  Unverified planning proxy — confirm capacity on site before procurement.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setFormMsg(null);
                  setConfigOpen(true);
                }}
                className="w-full py-2.5 text-[14px] font-medium bg-[#54D6F5]/14 border border-[#54D6F5]/70 text-[#F1F5F9] hover:bg-[#54D6F5]/24 transition-colors"
              >
                Configure project
              </button>

              {formMsg && (
                <p
                  role="status"
                  className={`text-[12px] ${
                    formMsg.kind === "ok" ? "text-[#7DA88A]" : "text-[#E28A78]"
                  }`}
                >
                  {formMsg.text}
                </p>
              )}

              <div className="border-t border-slate-800/80 pt-3 mt-auto">
                <button
                  type="button"
                  aria-expanded={assumptionsOpen}
                  onClick={() => setAssumptionsOpen((o) => !o)}
                  className="w-full flex items-center justify-between text-[13px] font-medium text-[#CBD5E1] hover:text-[#F1F5F9]"
                >
                  <span>Assumptions &amp; evidence</span>
                  {assumptionsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>

                {assumptionsOpen && (
                  <div className="mt-2.5 flex flex-col gap-2 text-[12px] text-[#94A3B8] leading-relaxed">
                    <p>Suitability reflects contextual fit, not demonstrated temperature reduction.</p>
                    <p>
                      Evidence: <span className="text-[#CBD5E1]">{selectedRecord.evidence_quality}</span> · Uncertainty:{" "}
                      <span className="text-[#CBD5E1]">{selectedRecord.uncertainty_level}</span>.
                    </p>
                    <Link
                      to={`/ward-explorer?ward=${selectedRecord.ward_id}`}
                      className="inline-flex items-center gap-1 text-[#54D6F5] hover:underline"
                    >
                      Open full ward profile <ArrowUpRight className="w-3 h-3" />
                    </Link>
                    <Link
                      to="/scientific-evidence"
                      className="inline-flex items-center gap-1 text-[#CBD5E1] hover:text-[#54D6F5]"
                    >
                      View methodology &amp; sources <ArrowUpRight className="w-3 h-3" />
                    </Link>
                  </div>
                )}
              </div>
            </>
          )}
        </aside>
      </div>

      {/* ---------------- RIGHT-SIDE DRAWER: Dedicated Project Configuration ---------------- */}
      {configOpen && selectedRecord && (
        <div
          className="fixed inset-0 z-[70] flex justify-end bg-black/55"
          role="dialog"
          aria-modal="true"
          aria-label="Configure project proposal"
          onClick={() => setConfigOpen(false)}
        >
          <div
            className="w-full max-w-[420px] h-full bg-[#07152B] border-l border-slate-700/80 flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 h-14 shrink-0 border-b border-slate-800 flex items-center justify-between">
              <div className="min-w-0">
                <h2 className="font-display text-[17px] font-medium text-[#F1F5F9] truncate">
                  Configure {activeDef.label.toLowerCase()}
                </h2>
                <div className="text-[12px] text-[#94A3B8] truncate">
                  {selectedRecord.ward_name} · Ward {selectedRecord.ward_id}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfigOpen(false)}
                aria-label="Close configuration drawer"
                className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-5 flex flex-col gap-5">
              <div className="flex flex-col gap-1.5 text-[13px] pb-3 border-b border-slate-800/80">
                <div className="flex justify-between">
                  <span className="text-[#94A3B8]">Estimated capacity proxy</span>
                  <span className="text-[#F1F5F9] tabular-nums">
                    {maxCapacity > 0
                      ? `${maxCapacity.toLocaleString("en-IN")} ${activeDef.unitShort}`
                      : "Zero capacity"}
                  </span>
                </div>
                {alreadyShortlistedQty > 0 && (
                  <div className="flex justify-between text-[12px]">
                    <span className="text-[#94A3B8]">Already shortlisted</span>
                    <span className="text-[#54D6F5] tabular-nums">
                      {alreadyShortlistedQty.toLocaleString("en-IN")} · {remainingCapacity.toLocaleString("en-IN")} {activeDef.unitShort} left
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="cfg-qty" className="block text-[13px] text-[#CBD5E1] mb-1.5">
                  Proposed quantity ({activeDef.unitLabel})
                </label>
                <input
                  id="cfg-qty"
                  type="number"
                  disabled={remainingCapacity <= 0}
                  min={activeDef.isInteger ? 1 : 0.01}
                  max={remainingCapacity > 0 ? remainingCapacity : undefined}
                  step={activeDef.isInteger ? 1 : "any"}
                  value={qtyStr}
                  onChange={(e) => {
                    setQtyStr(e.target.value);
                    setFormMsg(null);
                  }}
                  className="w-full bg-[#030711] border border-slate-700/80 focus:border-[#54D6F5] disabled:opacity-45 px-3 py-2 text-[15px] text-[#F1F5F9] tabular-nums outline-none"
                />
                <p className={`text-[11px] mt-1 ${qtyStr !== "" && !qtyValid ? "text-[#E28A78]" : "text-[#94A3B8]"}`}>
                  {remainingCapacity <= 0
                    ? "Full estimated planning capacity is already allocated."
                    : qtyStr !== "" && (!Number.isFinite(parsedQty) || parsedQty <= 0)
                      ? "Enter a quantity greater than zero."
                      : qtyStr !== "" && activeDef.isInteger && !Number.isInteger(parsedQty)
                        ? `Quantity must be a whole number of ${activeDef.unitShort}.`
                        : qtyStr !== "" && parsedQty > remainingCapacity + 1e-9
                          ? `Exceeds remaining capacity (${remainingCapacity.toLocaleString("en-IN")} ${activeDef.unitShort}).`
                          : activeDef.isInteger
                            ? "Enter a whole number within remaining estimated capacity."
                            : "Decimal values supported (up to remaining estimated capacity)."}
                </p>
              </div>

              <div>
                <label htmlFor="cfg-cost" className="block text-[13px] text-[#CBD5E1] mb-1.5">
                  Indicative unit cost (₹ lakh /{" "}
                  {activeDef.unitShort === "facilities"
                    ? "facility"
                    : activeDef.unitShort === "trees"
                      ? "tree"
                      : activeDef.unitShort}
                  )
                </label>
                <input
                  id="cfg-cost"
                  type="number"
                  min={0.01}
                  step="any"
                  value={unitCostStr}
                  onChange={(e) => {
                    setUnitCostStr(e.target.value);
                    setFormMsg(null);
                  }}
                  className="w-full bg-[#030711] border border-slate-700/80 focus:border-[#54D6F5] px-3 py-2 text-[15px] text-[#F1F5F9] tabular-nums outline-none"
                />
                <p className={`text-[11px] mt-1 ${unitCostStr !== "" && !costValid ? "text-[#E28A78]" : "text-[#94A3B8]"}`}>
                  {unitCostStr !== "" && !costValid
                    ? "Unit cost must be greater than zero."
                    : "Illustrative planning estimate — not a verified tender rate."}
                </p>
              </div>

              <div className="flex items-baseline justify-between py-3 border-t border-b border-slate-800/80">
                <span className="text-[13px] text-[#CBD5E1]">Estimated expenditure</span>
                <span className="font-display text-[22px] font-medium text-[#F1F5F9] tabular-nums">
                  ₹{preliminaryLakh.toFixed(2)} lakh
                </span>
              </div>

              <div>
                <button
                  type="button"
                  aria-expanded={checksOpen}
                  onClick={() => setChecksOpen((o) => !o)}
                  className="w-full flex items-center justify-between text-[13px] font-medium text-[#CBD5E1] hover:text-[#F1F5F9]"
                >
                  <span>Implementation requirements</span>
                  {checksOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {checksOpen && (
                  <ul className="mt-2.5 flex flex-col gap-1.5">
                    {activeDef.checklist.map((step) => {
                      const done = Boolean(checkedSteps[step]);
                      return (
                        <li key={step}>
                          <button
                            type="button"
                            onClick={() => setCheckedSteps((p) => ({ ...p, [step]: !p[step] }))}
                            className="w-full flex items-start gap-2 text-left text-[12px] text-[#CBD5E1] hover:text-[#F1F5F9] py-0.5"
                          >
                            {done ? (
                              <CheckSquare className="w-3.5 h-3.5 text-[#7DA88A] shrink-0 mt-0.5" />
                            ) : (
                              <Square className="w-3.5 h-3.5 text-[#94A3B8] shrink-0 mt-0.5" />
                            )}
                            <span>{step}</span>
                          </button>
                        </li>
                      );
                    })}
                    <li className="text-[11px] text-[#94A3B8] pt-1">
                      Preliminary site checks only — not formal approvals.
                    </li>
                  </ul>
                )}
              </div>

              {formMsg && (
                <p
                  role="status"
                  className={`text-[12px] ${
                    formMsg.kind === "ok" ? "text-[#7DA88A]" : "text-[#E28A78]"
                  }`}
                >
                  {formMsg.text}
                </p>
              )}
            </div>

            <div className="shrink-0 px-5 py-4 border-t border-slate-800 bg-[#050E1E] flex flex-col gap-2">
              <button
                type="button"
                onClick={handleAddToPlan}
                disabled={remainingCapacity <= 0 || !qtyValid || !costValid}
                className="w-full py-2.5 text-[14px] font-medium bg-[#54D6F5]/16 border border-[#54D6F5]/75 text-[#F1F5F9] hover:bg-[#54D6F5]/26 disabled:opacity-40 transition-colors"
              >
                {remainingCapacity <= 0 ? "Capacity allocated" : "Add to plan"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfigOpen(false);
                  setPlanOpen(true);
                }}
                className="text-[12px] text-[#CBD5E1] hover:text-[#54D6F5] py-1"
              >
                View shortlisted projects ({shortlist.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- RIGHT-SIDE DRAWER: Proposed intervention plan ---------------- */}
      {planOpen && (
        <div
          className="fixed inset-0 z-[70] flex justify-end bg-black/55"
          role="dialog"
          aria-modal="true"
          aria-label="Proposed intervention plan"
          onClick={() => setPlanOpen(false)}
        >
          <div
            className="w-full max-w-[440px] h-full bg-[#07152B] border-l border-slate-700/80 flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 h-14 shrink-0 border-b border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-[18px] font-medium text-[#F1F5F9]">
                Proposed plan ({shortlist.length})
              </h2>
              <button
                type="button"
                onClick={() => setPlanOpen(false)}
                aria-label="Close plan drawer"
                className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {shortlist.length === 0 ? (
                <p className="text-[13px] text-[#94A3B8] py-8">
                  Your shortlist is empty. Select a ward and click &ldquo;Add to plan&rdquo; in the inspector.
                </p>
              ) : (
                <ul className="divide-y divide-slate-800/80">
                  {shortlist.map((item) => (
                    <li key={item.id} className="py-3.5 flex flex-col gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[14px] font-medium text-[#F1F5F9]">
                            {item.ward_name} <span className="text-[12px] font-normal text-[#94A3B8]">#{item.ward_id}</span>
                          </div>
                          <div className="text-[12px] text-[#94A3B8]">{item.intervention_label}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeShortlistItem(item.id)}
                          aria-label={`Remove ${item.ward_name} proposal`}
                          className="p-1 text-[#94A3B8] hover:text-[#E28A78]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-3 text-[12px]">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            aria-label={`Quantity for ${item.ward_name}`}
                            min={item.is_integer ? 1 : 0.01}
                            max={item.capacity_proxy}
                            step={item.is_integer ? 1 : "any"}
                            value={item.quantity}
                            onChange={(e) => updateShortlistQty(item.id, Number(e.target.value))}
                            className="w-20 bg-[#030711] border border-slate-700 px-2 py-1 text-right font-mono text-[#F1F5F9]"
                          />
                          <span className="text-[#94A3B8]">{item.unit_short}</span>
                          <span className="text-[#94A3B8] text-[11px]">/ {item.capacity_proxy}</span>
                        </div>
                        <span className="font-mono text-[#F1F5F9] tabular">
                          ₹{item.estimated_expenditure_lakh.toFixed(1)} L
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {shortlist.length > 0 && (
              <div className="shrink-0 px-5 py-4 border-t border-slate-800 flex flex-col gap-3 bg-[#050E1E]">
                <div className="flex items-baseline justify-between">
                  <span className="text-[13px] text-[#CBD5E1]">Total preliminary estimate</span>
                  <span className="font-mono text-[20px] text-[#F1F5F9] tabular">
                    ₹{(totalPlanLakh / 100).toFixed(2)} cr
                  </span>
                </div>
                <p className="text-[11px] text-[#94A3B8] leading-snug">
                  Opening Budget Allocator carries forward only the rounded total budget (₹{roundedBudgetCr} cr). Individual shortlisted proposals are not enforced by the optimizer.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={exportCsv}
                    className="inline-flex items-center justify-center gap-1.5 py-2 text-[13px] border border-slate-700 text-[#CBD5E1] hover:border-[#54D6F5] hover:text-[#F1F5F9]"
                  >
                    <Download className="w-3.5 h-3.5" /> Export CSV
                  </button>
                  <Link
                    to={`/budget-allocator?preset=${roundedBudgetCr}`}
                    onClick={() => setPlanOpen(false)}
                    className="inline-flex items-center justify-center gap-1.5 py-2 text-[13px] bg-[#54D6F5]/14 border border-[#54D6F5]/65 text-[#F1F5F9] hover:bg-[#54D6F5]/22"
                  >
                    Budget Allocator <ArrowUpRight className="w-3.5 h-3.5 text-[#54D6F5]" />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
