import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Download,
  GitCompareArrows,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useOptimizeMutation, useWardGeoJSON } from "@/api/hooks";
import type { OptimizationAllocation, OptimizeResponse } from "@/types/api";
import { BengaluruMap2D } from "@/components/BengaluruMap2D";
import { MISSING_DATA_COLOR } from "@/utils/commandLayers";
import { buildLinearGradient } from "@/utils/colors";
import { downloadCsv } from "@/utils/format";

interface InterventionMeta {
  key: string;
  label: string;
  shortLabel: string;
  unit: string;
  unitPlural: string;
  isInteger: boolean;
  defaultCostLakh: number;
  step: number;
}

const INTERVENTION_META: InterventionMeta[] = [
  {
    key: "cool_roofs",
    label: "Cool roofs",
    shortLabel: "Cool roofs",
    unit: "ha roof",
    unitPlural: "ha",
    isInteger: false,
    defaultCostLakh: 12.0,
    step: 1,
  },
  {
    key: "urban_tree_planting",
    label: "Tree planting",
    shortLabel: "Tree planting",
    unit: "tree",
    unitPlural: "trees",
    isInteger: true,
    defaultCostLakh: 0.08,
    step: 0.01,
  },
  {
    key: "cool_pavements",
    label: "Cool pavements",
    shortLabel: "Cool pavements",
    unit: "km road",
    unitPlural: "km",
    isInteger: false,
    defaultCostLakh: 45.0,
    step: 1,
  },
  {
    key: "shaded_pedestrian_corridors",
    label: "Shaded walkways",
    shortLabel: "Shaded walkways",
    unit: "km corridor",
    unitPlural: "km",
    isInteger: false,
    defaultCostLakh: 60.0,
    step: 1,
  },
  {
    key: "green_spaces",
    label: "Green spaces",
    shortLabel: "Green spaces",
    unit: "ha park",
    unitPlural: "ha",
    isInteger: false,
    defaultCostLakh: 80.0,
    step: 1,
  },
  {
    key: "public_cooling_facilities",
    label: "Public cooling stations",
    shortLabel: "Cooling stations",
    unit: "facility",
    unitPlural: "facilities",
    isInteger: true,
    defaultCostLakh: 25.0,
    step: 1,
  },
  {
    key: "water_sensitive_urban_design",
    label: "Water-sensitive design",
    shortLabel: "Water-sensitive",
    unit: "ha",
    unitPlural: "ha",
    isInteger: false,
    defaultCostLakh: 50.0,
    step: 1,
  },
];

const META_BY_KEY = new Map(INTERVENTION_META.map((m) => [m.key, m]));
const ALL_KEYS = INTERVENTION_META.map((m) => m.key);
const DEFAULT_COSTS: Record<string, number> = Object.fromEntries(
  INTERVENTION_META.map((m) => [m.key, m.defaultCostLakh])
);
const PRESETS_CR = [25, 50, 100, 250];

const SCENARIOS_STORAGE_KEY = "heatwise_budget_scenarios_v1";
const SHORTLIST_STORAGE_KEY = "heatwise_intervention_plan_v1";

// Restrained sequential rupee allocation palette (lakh INR)
const RUPEE_STOPS: Array<[number, string]> = [
  [0, "#122B49"],
  [100, "#1F567D"],
  [250, "#3D8EA6"],
  [500, "#54D6F5"],
  [1000, "#C9B27C"],
];

export interface SavedScenario {
  id: string;
  name: string;
  savedAt: string;
  budgetCr: number;
  maxWardSharePct: number;
  minWards: number;
  selectedTypes: string[];
  costs: Record<string, number>;
  totalAllocatedLakh: number;
  remainingLakh: number;
  wardsCovered: number;
  projectsFunded: number;
  objectiveValue: number;
  spendByTypeLakh: Record<string, number>;
}

interface ShortlistItem {
  id: string;
  ward_id: number;
  ward_name: string;
  intervention_type: string;
  intervention_label: string;
  suitability_score: number;
  priority_score: number;
  quantity: number;
  unit_short: string;
  unit_cost_lakh: number;
  estimated_expenditure_lakh: number;
}

export interface PortfolioConfig {
  budgetCr: number;
  maxWardSharePct: number;
  minWards: number;
  selectedTypes: string[];
  costs: Record<string, number>;
}

export interface ConstraintVerification {
  budgetOk: boolean;
  wardCapOk: boolean;
  minWardsOk: boolean;
  capacityOk: boolean;
  allOk: boolean;
  maxWardSpendLakh: number;
  wardCapLakh: number;
  distinctWards: number;
  totalSpendLakh: number;
  capacityViolations: number;
}

export function buildConfigSignature(cfg: PortfolioConfig): string {
  const sortedTypes = [...cfg.selectedTypes].sort();
  const normalizedCosts = Object.fromEntries(
    ALL_KEYS.map((k) => [k, Number((cfg.costs[k] ?? 0).toFixed(4))])
  );
  return JSON.stringify({
    budgetCr: Number(cfg.budgetCr.toFixed(4)),
    maxWardSharePct: Number(cfg.maxWardSharePct.toFixed(4)),
    minWards: Math.round(cfg.minWards),
    selectedTypes: sortedTypes,
    costs: normalizedCosts,
  });
}

export function verifyPortfolioConstraints(
  response: OptimizeResponse,
  cfg: PortfolioConfig
): ConstraintVerification {
  const budgetLakh = cfg.budgetCr * 100;
  const wardCapLakh = budgetLakh * (cfg.maxWardSharePct / 100);
  const wardSpend = new Map<number, number>();
  let totalSpendLakh = 0;
  let capacityViolations = 0;

  for (const a of response.allocations) {
    totalSpendLakh += a.expenditure_lakh_illustrative;
    wardSpend.set(a.ward_id, (wardSpend.get(a.ward_id) ?? 0) + a.expenditure_lakh_illustrative);
    if (a.allocated_quantity > a.max_capacity_proxy + 1e-2) {
      capacityViolations += 1;
    }
  }

  let maxWardSpendLakh = 0;
  for (const val of wardSpend.values()) {
    if (val > maxWardSpendLakh) maxWardSpendLakh = val;
  }

  const distinctWards = wardSpend.size;
  const budgetOk = totalSpendLakh <= budgetLakh + 0.05;
  const wardCapOk = maxWardSpendLakh <= wardCapLakh + 0.05;
  const minWardsOk = distinctWards >= cfg.minWards;
  const capacityOk = capacityViolations === 0;

  return {
    budgetOk,
    wardCapOk,
    minWardsOk,
    capacityOk,
    allOk: budgetOk && wardCapOk && minWardsOk && capacityOk,
    maxWardSpendLakh,
    wardCapLakh,
    distinctWards,
    totalSpendLakh,
    capacityViolations,
  };
}

function formatInrCompact(lakh: number | null | undefined, digits = 2): string {
  if (lakh == null || !Number.isFinite(lakh)) return "—";
  if (Math.abs(lakh) >= 100) {
    return `₹${(lakh / 100).toLocaleString("en-IN", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })} crore`;
  }
  return `₹${lakh.toLocaleString("en-IN", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} lakh`;
}

function formatCr(lakh: number | null | undefined, digits = 2): string {
  if (lakh == null || !Number.isFinite(lakh)) return "—";
  return `₹${(lakh / 100).toLocaleString("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} crore`;
}

function formatQty(qty: number, unit: string, isInteger?: boolean): string {
  const formatted = isInteger
    ? Math.round(qty).toLocaleString("en-IN")
    : qty.toLocaleString("en-IN", {
        minimumFractionDigits: qty >= 100 ? 0 : 1,
        maximumFractionDigits: qty >= 100 ? 0 : 2,
      });
  return `${formatted} ${unit}`;
}

function friendlyUnit(key: string, fallback: string): string {
  const meta = META_BY_KEY.get(key);
  if (meta) return meta.unitPlural;
  return fallback.replace(/\s*\(proxy\)\s*/i, "").replace(/\s*proxy\s*/i, "").trim();
}

function loadSavedScenarios(): SavedScenario[] {
  try {
    const raw = window.localStorage.getItem(SCENARIOS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedScenario[]) : [];
  } catch {
    return [];
  }
}

function loadShortlist(): ShortlistItem[] {
  try {
    const raw = window.localStorage.getItem(SHORTLIST_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ShortlistItem[]) : [];
  } catch {
    return [];
  }
}

function getInitialBudgetCr(paramValue: string | null): number {
  const n = Number(paramValue);
  return Number.isFinite(n) && n > 0 && n <= 5000 ? n : 100;
}

export default function BudgetAllocatorPage() {
  const [params] = useSearchParams();
  const { data: geojson } = useWardGeoJSON(0.00045);
  const mutation = useOptimizeMutation();

  const initialBudget = getInitialBudgetCr(params.get("preset"));

  // Form state
  const [budgetCr, setBudgetCr] = useState<number>(initialBudget);
  const [maxWardSharePct, setMaxWardSharePct] = useState<number>(10);
  const [minWards, setMinWards] = useState<number>(20);
  const [selectedTypes, setSelectedTypes] = useState<string[]>(ALL_KEYS);
  const [costs, setCosts] = useState<Record<string, number>>(DEFAULT_COSTS);
  const [costsOpen, setCostsOpen] = useState<boolean>(false);

  // Results & stale-state tracking
  const [activeResult, setActiveResult] = useState<OptimizeResponse | null>(null);
  const [lastRunConfig, setLastRunConfig] = useState<PortfolioConfig | null>(null);
  const [lastRunSignature, setLastRunSignature] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);

  // Map & table interaction
  const [selectedWardId, setSelectedWardId] = useState<number | null>(null);
  const [mapResetKey, setMapResetKey] = useState<number>(0);
  const [showAllRows, setShowAllRows] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<"funding" | "priority" | "suitability">("funding");
  const [tableFilterType, setTableFilterType] = useState<string>("all");
  const [tableSearch, setTableSearch] = useState<string>("");

  // Panels: method, scenarios, shortlist
  const [methodOpen, setMethodOpen] = useState<boolean>(false);
  const [savedScenarios, setSavedScenarios] = useState<SavedScenario[]>(loadSavedScenarios);
  const [saveDialogOpen, setSaveDialogOpen] = useState<boolean>(false);
  const [scenarioName, setScenarioName] = useState<string>("");
  const [compareOpen, setCompareOpen] = useState<boolean>(false);
  const [compareIdA, setCompareIdA] = useState<string>("");
  const [compareIdB, setCompareIdB] = useState<string>("");
  const [shortlistOpen, setShortlistOpen] = useState<boolean>(false);
  const [shortlistItems, setShortlistItems] = useState<ShortlistItem[]>([]);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  const initialRunStarted = useRef(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(SCENARIOS_STORAGE_KEY, JSON.stringify(savedScenarios));
    } catch {
      // ignore storage quota errors
    }
  }, [savedScenarios]);

  useEffect(() => {
    if (!saveToast) return;
    const t = window.setTimeout(() => setSaveToast(null), 3000);
    return () => window.clearTimeout(t);
  }, [saveToast]);

  const currentConfig: PortfolioConfig = useMemo(
    () => ({
      budgetCr,
      maxWardSharePct,
      minWards,
      selectedTypes,
      costs,
    }),
    [budgetCr, maxWardSharePct, minWards, selectedTypes, costs]
  );

  const currentSignature = useMemo(() => buildConfigSignature(currentConfig), [currentConfig]);
  const isStale = lastRunSignature != null && currentSignature !== lastRunSignature;

  const validateConfig = (cfg: PortfolioConfig): string | null => {
    if (!Number.isFinite(cfg.budgetCr) || cfg.budgetCr <= 0 || cfg.budgetCr > 5000) {
      return "Enter a total budget between ₹0.1 crore and ₹5,000 crore.";
    }
    if (!Number.isFinite(cfg.maxWardSharePct) || cfg.maxWardSharePct < 1 || cfg.maxWardSharePct > 100) {
      return "Maximum funding per ward must be between 1% and 100%.";
    }
    if (!Number.isFinite(cfg.minWards) || !Number.isInteger(cfg.minWards) || cfg.minWards < 0 || cfg.minWards > 225) {
      return "Minimum wards to cover must be a whole number from 0 to 225.";
    }
    if (cfg.selectedTypes.length === 0) {
      return "Select at least one eligible project type.";
    }
    for (const k of cfg.selectedTypes) {
      const c = cfg.costs[k];
      if (!Number.isFinite(c) || c <= 0) {
        const label = META_BY_KEY.get(k)?.label ?? k;
        return `Unit cost for ${label} must be greater than zero.`;
      }
    }
    return null;
  };

  const executeOptimization = useCallback(
    (override?: Partial<PortfolioConfig>) => {
      const cfg: PortfolioConfig = {
        budgetCr: override?.budgetCr ?? budgetCr,
        maxWardSharePct: override?.maxWardSharePct ?? maxWardSharePct,
        minWards: override?.minWards ?? minWards,
        selectedTypes: override?.selectedTypes ?? selectedTypes,
        costs: override?.costs ?? costs,
      };
      setFormError(null);
      setRequestError(null);

      const err = validateConfig(cfg);
      if (err) {
        setFormError(err);
        return;
      }

      const sig = buildConfigSignature(cfg);
      mutation.mutate(
        {
          budget_lakh: cfg.budgetCr * 100,
          max_ward_budget_share: cfg.maxWardSharePct / 100,
          min_wards_served: cfg.minWards,
          allowed_interventions: cfg.selectedTypes,
          unit_costs_lakh: cfg.costs,
        },
        {
          onSuccess: (res) => {
            setActiveResult(res);
            setLastRunConfig(cfg);
            setLastRunSignature(sig);
            setSelectedWardId(null);
            setShowAllRows(false);
          },
          onError: (error) => {
            const msg = error instanceof Error ? error.message : "Could not reach the planning service.";
            const isTimeout = /timeout|abort/i.test(msg);
            setRequestError(
              isTimeout
                ? "The planning calculation timed out. Try again or simplify the selected constraints."
                : msg
            );
          },
        }
      );
    },
    [budgetCr, maxWardSharePct, minWards, selectedTypes, costs, mutation]
  );

  // Auto-generate the default ₹100 crore (or ?preset) scenario once on mount
  useEffect(() => {
    if (initialRunStarted.current) return;
    initialRunStarted.current = true;
    executeOptimization({ budgetCr: initialBudget });
  }, [executeOptimization, initialBudget]);

  const isOptimal = activeResult?.status === "optimal" && activeResult.constraints_satisfied;
  const hasAllocations = isOptimal && (activeResult?.allocations?.length ?? 0) > 0;

  const clientVerification = useMemo(() => {
    if (!activeResult || !lastRunConfig || activeResult.status !== "optimal") return null;
    return verifyPortfolioConstraints(activeResult, lastRunConfig);
  }, [activeResult, lastRunConfig]);

  const wardSpendMap = useMemo(() => {
    const out: Record<number, number | null> = {};
    if (!hasAllocations || !activeResult) return out;
    for (const a of activeResult.allocations) {
      out[a.ward_id] = (out[a.ward_id] ?? 0) + a.expenditure_lakh_illustrative;
    }
    return out;
  }, [activeResult, hasAllocations]);

  const dynamicRupeeStops: Array<[number, string]> = useMemo(() => {
    const vals = Object.values(wardSpendMap).filter((v): v is number => v != null && v > 0);
    if (!vals.length) return RUPEE_STOPS;
    const maxVal = Math.max(...vals);
    if (maxVal <= 10) return [[0, "#122B49"], [maxVal * 0.35, "#3D8EA6"], [maxVal, "#54D6F5"]];
    return [
      [0, "#122B49"],
      [Math.round(maxVal * 0.25), "#1F567D"],
      [Math.round(maxVal * 0.5), "#3D8EA6"],
      [Math.round(maxVal * 0.78), "#54D6F5"],
      [Math.ceil(maxVal), "#C9B27C"],
    ];
  }, [wardSpendMap]);

  const spendByIntervention = useMemo(() => {
    const map: Record<string, number> = {};
    for (const a of activeResult?.allocations ?? []) {
      map[a.intervention_type] = (map[a.intervention_type] ?? 0) + a.expenditure_lakh_illustrative;
    }
    return Object.entries(map)
      .map(([k, v]) => ({
        key: k,
        name: META_BY_KEY.get(k)?.shortLabel ?? k,
        cr: Number((v / 100).toFixed(2)),
        lakh: v,
      }))
      .sort((a, b) => b.cr - a.cr);
  }, [activeResult]);

  const sortedAllocations = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const rows = (activeResult?.allocations ?? []).filter((a) => {
      if (tableFilterType !== "all" && a.intervention_type !== tableFilterType) return false;
      if (q && !a.ward_name.toLowerCase().includes(q) && !String(a.ward_id).includes(q)) return false;
      return true;
    });
    rows.sort((a, b) => {
      if (sortBy === "priority") return b.priority_score - a.priority_score || b.expenditure_lakh_illustrative - a.expenditure_lakh_illustrative;
      if (sortBy === "suitability") return b.suitability_score - a.suitability_score || b.expenditure_lakh_illustrative - a.expenditure_lakh_illustrative;
      return b.expenditure_lakh_illustrative - a.expenditure_lakh_illustrative;
    });
    return rows;
  }, [activeResult, sortBy, tableFilterType, tableSearch]);

  const selectedWardAllocations = useMemo(() => {
    if (selectedWardId == null || !activeResult) return [];
    return activeResult.allocations
      .filter((a) => a.ward_id === selectedWardId)
      .sort((a, b) => b.expenditure_lakh_illustrative - a.expenditure_lakh_illustrative);
  }, [activeResult, selectedWardId]);

  const selectedWardName = useMemo(() => {
    if (selectedWardId == null) return null;
    if (selectedWardAllocations.length > 0) return selectedWardAllocations[0].ward_name;
    const feat = geojson?.features.find((f) => f.properties.ward_id === selectedWardId);
    return feat?.properties.ward_name ?? `Ward ${selectedWardId}`;
  }, [selectedWardId, selectedWardAllocations, geojson]);

  const fundedPairLookup = useMemo(() => {
    const map = new Map<string, OptimizationAllocation>();
    for (const a of activeResult?.allocations ?? []) {
      map.set(`${a.ward_id}__${a.intervention_type}`, a);
    }
    return map;
  }, [activeResult]);

  const toggleType = (key: string) => {
    setSelectedTypes((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handlePresetClick = (cr: number) => {
    setBudgetCr(cr);
    executeOptimization({ budgetCr: cr });
  };

  const handleSaveScenario = () => {
    if (!activeResult || !isOptimal || !lastRunConfig) return;
    const defaultLabel = `₹${lastRunConfig.budgetCr} crore · ${activeResult.selected_ward_count ?? 0} wards`;
    const cleanName = scenarioName.trim() || defaultLabel;
    const spendByTypeLakh: Record<string, number> = {};
    for (const a of activeResult.allocations) {
      spendByTypeLakh[a.intervention_type] =
        (spendByTypeLakh[a.intervention_type] ?? 0) + a.expenditure_lakh_illustrative;
    }
    const entry: SavedScenario = {
      id: `scn_${Date.now()}`,
      name: cleanName,
      savedAt: new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
      budgetCr: lastRunConfig.budgetCr,
      maxWardSharePct: lastRunConfig.maxWardSharePct,
      minWards: lastRunConfig.minWards,
      selectedTypes: [...lastRunConfig.selectedTypes],
      costs: { ...lastRunConfig.costs },
      totalAllocatedLakh: activeResult.total_expenditure_lakh ?? 0,
      remainingLakh: activeResult.remaining_budget_lakh ?? 0,
      wardsCovered: activeResult.selected_ward_count ?? 0,
      projectsFunded: activeResult.selected_action_count ?? activeResult.allocations.length,
      objectiveValue: activeResult.objective_value ?? 0,
      spendByTypeLakh,
    };
    setSavedScenarios((prev) => {
      const next = [entry, ...prev].slice(0, 12);
      if (!compareIdA) setCompareIdA(entry.id);
      else if (!compareIdB) setCompareIdB(entry.id);
      return next;
    });
    setScenarioName("");
    setSaveDialogOpen(false);
    setSaveToast(`Saved “${cleanName}”`);
  };

  const handleDeleteScenario = (id: string) => {
    setSavedScenarios((prev) => prev.filter((s) => s.id !== id));
    if (compareIdA === id) setCompareIdA("");
    if (compareIdB === id) setCompareIdB("");
  };

  const handleOpenShortlist = () => {
    setShortlistItems(loadShortlist());
    setShortlistOpen(true);
  };

  const handleExportCsv = () => {
    if (!hasAllocations || !activeResult || !lastRunConfig) return;
    downloadCsv(
      `heatwise_investment_plan_${lastRunConfig.budgetCr}cr.csv`,
      sortedAllocations.map((a) => ({
        ward_id: a.ward_id,
        ward_name: a.ward_name,
        intervention: META_BY_KEY.get(a.intervention_type)?.label ?? a.intervention_name,
        proposed_quantity: a.allocated_quantity,
        unit: friendlyUnit(a.intervention_type, a.capacity_unit),
        allocated_funding_inr_lakh_illustrative: a.expenditure_lakh_illustrative.toFixed(2),
        unit_cost_inr_lakh_illustrative: a.unit_cost_lakh_illustrative.toFixed(3),
        ward_priority_score: a.priority_score.toFixed(1),
        intervention_suitability_score: a.suitability_score.toFixed(1),
        planning_benefit_index_not_celsius: a.scenario_utility_value.toFixed(3),
      }))
    );
  };

  const scenarioA = savedScenarios.find((s) => s.id === compareIdA) ?? savedScenarios[0] ?? null;
  const scenarioB =
    savedScenarios.find((s) => s.id === compareIdB) ??
    savedScenarios.find((s) => s.id !== scenarioA?.id) ??
    null;

  const comparisonRows = useMemo(() => {
    if (!scenarioA || !scenarioB) return [];
    const keys = Array.from(
      new Set([...Object.keys(scenarioA.spendByTypeLakh), ...Object.keys(scenarioB.spendByTypeLakh)])
    );
    return keys
      .map((k) => ({
        key: k,
        name: META_BY_KEY.get(k)?.shortLabel ?? k,
        aCr: Number(((scenarioA.spendByTypeLakh[k] ?? 0) / 100).toFixed(2)),
        bCr: Number(((scenarioB.spendByTypeLakh[k] ?? 0) / 100).toFixed(2)),
      }))
      .sort((x, y) => Math.max(y.aCr, y.bCr) - Math.max(x.aCr, x.bCr));
  }, [scenarioA, scenarioB]);

  const shortlistTotalLakh = shortlistItems.reduce((s, item) => s + item.estimated_expenditure_lakh, 0);

  return (
    <div className="flex-1 bg-[#030711] text-[#F1F5F9]">
      <div className="max-w-[1440px] w-full mx-auto px-5 sm:px-8 py-6 flex flex-col gap-6">
        {/* Clean editorial page header */}
        <header className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-800/80">
          <div>
            <h1 className="font-display text-[28px] sm:text-[32px] font-medium tracking-[-0.02em] text-[#F1F5F9] leading-tight">
              Plan your cooling budget
            </h1>
            <p className="text-[15px] text-[#CBD5E1]/80 mt-1.5">
              Allocate available funding across Bengaluru&rsquo;s wards and heat mitigation projects.
            </p>
          </div>
          <span className="text-[12px] text-[#94A3B8] border border-slate-800 px-3 py-1">
            Illustrative planning scenario
          </span>
        </header>

        {/* Two-column workspace: 320px sidebar + results workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-7 items-start">
          {/* ---------------- LEFT CONFIGURATION SIDEBAR ---------------- */}
          <aside
            aria-label="Budget configuration"
            className="flex flex-col gap-5 lg:border-r lg:border-slate-800/80 lg:pr-7"
          >
            {/* Total available budget */}
            <div className="flex flex-col gap-2.5">
              <label htmlFor="budget-cr-input" className="text-[14px] font-medium text-[#F1F5F9]">
                Total available budget
              </label>
              <div className="flex items-center bg-[#07152B] border border-slate-700/80 focus-within:border-[#54D6F5] transition-colors">
                <span className="pl-3 text-[15px] text-[#94A3B8]">₹</span>
                <input
                  id="budget-cr-input"
                  type="number"
                  min={0.1}
                  max={5000}
                  step={5}
                  value={budgetCr}
                  onChange={(e) => setBudgetCr(Number(e.target.value))}
                  className="w-full bg-transparent px-2 py-2.5 text-[18px] font-medium text-[#F1F5F9] tabular-nums outline-none"
                />
                <span className="pr-3 text-[13px] text-[#94A3B8] shrink-0">crore</span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {PRESETS_CR.map((cr) => {
                  const active = budgetCr === cr;
                  return (
                    <button
                      key={cr}
                      type="button"
                      onClick={() => handlePresetClick(cr)}
                      disabled={mutation.isPending}
                      className={`py-1.5 px-2.5 text-[13px] border transition-colors tabular-nums ${
                        active
                          ? "border-[#54D6F5]/75 bg-[#54D6F5]/12 text-[#F1F5F9] font-medium"
                          : "border-slate-800 text-[#CBD5E1] hover:border-slate-600 hover:text-[#F1F5F9]"
                      }`}
                    >
                      ₹{cr} crore
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Funding rules */}
            <div className="pt-4 border-t border-slate-800/80 flex flex-col gap-3.5">
              <h2 className="text-[14px] font-medium text-[#F1F5F9]">Funding rules</h2>

              <div>
                <label htmlFor="max-ward-share" className="block text-[13px] text-[#CBD5E1] mb-1">
                  Maximum funding per ward (%)
                </label>
                <input
                  id="max-ward-share"
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={maxWardSharePct}
                  onChange={(e) => setMaxWardSharePct(Number(e.target.value))}
                  className="w-full bg-[#07152B] border border-slate-700/80 focus:border-[#54D6F5] px-3 py-1.5 text-[14px] text-[#F1F5F9] tabular-nums outline-none"
                />
                <p className="text-[12px] text-[#94A3B8] mt-1 leading-snug">
                  Caps how much of the total budget any single ward can receive.
                </p>
              </div>

              <div>
                <label htmlFor="min-wards" className="block text-[13px] text-[#CBD5E1] mb-1">
                  Minimum wards to cover
                </label>
                <input
                  id="min-wards"
                  type="number"
                  min={0}
                  max={225}
                  step={1}
                  value={minWards}
                  onChange={(e) => setMinWards(Number(e.target.value))}
                  className="w-full bg-[#07152B] border border-slate-700/80 focus:border-[#54D6F5] px-3 py-1.5 text-[14px] text-[#F1F5F9] tabular-nums outline-none"
                />
                <p className="text-[12px] text-[#94A3B8] mt-1 leading-snug">
                  Spreads investment across at least this many wards.
                </p>
              </div>
            </div>

            {/* Eligible projects */}
            <div className="pt-4 border-t border-slate-800/80 flex flex-col gap-2.5">
              <div className="flex items-baseline justify-between">
                <h2 className="text-[14px] font-medium text-[#F1F5F9]">Eligible projects</h2>
                <button
                  type="button"
                  onClick={() => setSelectedTypes(selectedTypes.length === ALL_KEYS.length ? [] : ALL_KEYS)}
                  className="text-[12px] text-[#54D6F5] hover:underline"
                >
                  {selectedTypes.length === ALL_KEYS.length ? "Clear all" : "Select all"}
                </button>
              </div>
              <div className="flex flex-col gap-1.5">
                {INTERVENTION_META.map((item) => {
                  const checked = selectedTypes.includes(item.key);
                  return (
                    <label
                      key={item.key}
                      className="flex items-center gap-2.5 py-0.5 text-[13px] cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleType(item.key)}
                        className="accent-[#54D6F5] w-3.5 h-3.5"
                      />
                      <span className={checked ? "text-[#F1F5F9]" : "text-[#94A3B8]"}>
                        {item.label}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Collapsed Cost assumptions */}
            <div className="pt-4 border-t border-slate-800/80">
              <button
                type="button"
                aria-expanded={costsOpen}
                onClick={() => setCostsOpen((o) => !o)}
                className="w-full flex items-center justify-between text-[14px] font-medium text-[#F1F5F9] hover:text-[#54D6F5] transition-colors"
              >
                <span>Advanced cost assumptions</span>
                {costsOpen ? <ChevronUp className="w-4 h-4 text-[#94A3B8]" /> : <ChevronDown className="w-4 h-4 text-[#94A3B8]" />}
              </button>

              {costsOpen && (
                <div className="mt-3 flex flex-col gap-2.5">
                  <p className="text-[12px] text-[#94A3B8] leading-snug">
                    Default unit costs are illustrative planning assumptions, not verified tender rates.
                  </p>
                  {INTERVENTION_META.map((item) => (
                    <div key={item.key} className="flex items-center justify-between gap-2 text-[12px]">
                      <label htmlFor={`cost-${item.key}`} className="text-[#CBD5E1] min-w-0">
                        <span className="block truncate">{item.label}</span>
                        <span className="text-[11px] text-[#94A3B8]">₹ lakh / {item.unit}</span>
                      </label>
                      <input
                        id={`cost-${item.key}`}
                        type="number"
                        min={0.01}
                        step={item.step}
                        value={costs[item.key]}
                        onChange={(e) =>
                          setCosts((prev) => ({
                            ...prev,
                            [item.key]: Number(e.target.value),
                          }))
                        }
                        className="w-20 bg-[#07152B] border border-slate-700/80 focus:border-[#54D6F5] px-2 py-1 text-right text-[13px] text-[#F1F5F9] tabular-nums outline-none"
                      />
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setCosts(DEFAULT_COSTS)}
                    className="self-start text-[12px] text-[#54D6F5] hover:underline mt-1"
                  >
                    Reset to default estimates
                  </button>
                </div>
              )}
            </div>

            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 p-3 border border-[#DC2626]/50 bg-[#DC2626]/10 text-[13px] text-[#FCA5A5]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => executeOptimization()}
              disabled={mutation.isPending}
              className="w-full py-2.5 px-4 text-[14px] font-medium bg-[#54D6F5]/14 border border-[#54D6F5]/75 text-[#F1F5F9] hover:bg-[#54D6F5]/22 disabled:opacity-50 transition-colors"
            >
              {mutation.isPending ? "Generating allocation…" : "Generate allocation"}
            </button>
          </aside>

          {/* ---------------- RIGHT RESULTS WORKSPACE ---------------- */}
          <main className="flex flex-col gap-6 min-w-0">
            {/* Request failure banner */}
            {requestError && (
              <div
                role="alert"
                className="p-4 border border-[#DC2626]/50 bg-[#DC2626]/10 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 text-[14px] text-[#FCA5A5]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-medium">Unable to generate investment plan</p>
                    <p className="text-[13px] text-[#CBD5E1] mt-0.5">{requestError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => executeOptimization()}
                  className="text-[13px] px-3 py-1 border border-slate-700 text-[#F1F5F9] hover:border-[#54D6F5]"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Stale configuration notice */}
            {isStale && activeResult && (
              <div
                role="status"
                className="px-4 py-2.5 border border-[#C9B27C]/45 bg-[#C9B27C]/8 text-[13px] text-[#E6D6B0] flex flex-wrap items-center justify-between gap-2"
              >
                <span>
                  Settings changed since this plan was generated. Figures below reflect the previous run (₹{lastRunConfig?.budgetCr} crore).
                </span>
                <button
                  type="button"
                  onClick={() => executeOptimization()}
                  disabled={mutation.isPending}
                  className="text-[13px] font-medium text-[#F1F5F9] underline underline-offset-4 hover:text-[#54D6F5]"
                >
                  Update plan
                </button>
              </div>
            )}

            {/* Initial loading skeleton */}
            {!activeResult && mutation.isPending && (
              <div className="py-12 border-t border-b border-slate-800/80 text-[14px] text-[#94A3B8]">
                Generating the illustrative ₹{initialBudget} crore investment plan…
              </div>
            )}

            {/* Empty initial error fallback */}
            {!activeResult && !mutation.isPending && !requestError && (
              <div className="py-10 border-t border-b border-slate-800/80 text-[14px] text-[#94A3B8]">
                Adjust your budget and funding rules on the left, then select &ldquo;Generate investment plan&rdquo;.
              </div>
            )}

            {/* Non-optimal / infeasible / failed constraint result */}
            {activeResult && !isOptimal && (
              <div
                role="alert"
                className="p-5 border border-[#DC2626]/45 bg-[#DC2626]/8 flex flex-col gap-2"
              >
                <h2 className="font-display text-[20px] font-medium text-[#FCA5A5]">
                  No feasible plan found for these rules
                </h2>
                <p className="text-[14px] text-[#CBD5E1] leading-relaxed">
                  {activeResult.status === "empty_candidate_set"
                    ? "No candidate projects matched the selected project types."
                    : activeResult.message ||
                      "The budget, per-ward cap, and minimum ward coverage cannot all be satisfied simultaneously."}
                </p>
                <p className="text-[13px] text-[#94A3B8]">
                  Try lowering the minimum wards to cover, raising the maximum funding per ward, increasing the budget, or enabling more project types.
                </p>
              </div>
            )}

            {/* Valid optimal portfolio */}
            {activeResult && isOptimal && (
              <>
                {/* Four prominent summary metrics */}
                <section aria-label="Plan summary" className="grid grid-cols-2 xl:grid-cols-4 gap-5 pb-5 border-b border-slate-800/80">
                  <div>
                    <div className="text-[13px] text-[#94A3B8]">Total allocated funding</div>
                    <div className="font-display text-[26px] font-medium text-[#F1F5F9] tabular-nums mt-1 leading-tight">
                      {formatCr(activeResult.total_expenditure_lakh, 2)}
                    </div>
                    <div className="text-[12px] text-[#94A3B8] mt-1 tabular-nums">
                      {activeResult.budget_utilization_pct != null
                        ? `${activeResult.budget_utilization_pct.toFixed(1)}% of ₹${lastRunConfig?.budgetCr ?? budgetCr} crore budget`
                        : "Within available budget"}
                    </div>
                  </div>

                  <div>
                    <div className="text-[13px] text-[#94A3B8]">Unallocated funding</div>
                    <div className="font-display text-[26px] font-medium text-[#F1F5F9] tabular-nums mt-1 leading-tight">
                      {formatInrCompact(activeResult.remaining_budget_lakh, 2)}
                    </div>
                    <div className="text-[12px] text-[#94A3B8] mt-1">
                      Retained within ceiling
                    </div>
                  </div>

                  <div>
                    <div className="text-[13px] text-[#94A3B8]">Wards receiving funding</div>
                    <div className="font-display text-[26px] font-medium text-[#F1F5F9] tabular-nums mt-1 leading-tight">
                      {activeResult.selected_ward_count ?? 0}
                    </div>
                    <div className="text-[12px] text-[#94A3B8] mt-1 tabular-nums">
                      of 225 historical BBMP wards
                    </div>
                  </div>

                  <div>
                    <div className="text-[13px] text-[#94A3B8]">Funded projects</div>
                    <div className="font-display text-[26px] font-medium text-[#F1F5F9] tabular-nums mt-1 leading-tight">
                      {activeResult.selected_action_count ?? activeResult.allocations.length}
                    </div>
                    <div className="text-[12px] text-[#94A3B8] mt-1">
                      {spendByIntervention.length} project {spendByIntervention.length === 1 ? "category" : "categories"}
                    </div>
                  </div>
                </section>

                {!hasAllocations ? (
                  <div className="py-8 text-[14px] text-[#94A3B8] border-b border-slate-800/80">
                    The plan returned zero funded projects for this configuration. Try increasing the total budget or lowering unit cost assumptions.
                  </div>
                ) : (
                  <>
                    {/* Two-column visualization area */}
                    <section aria-label="Geographic and category allocation" className="grid grid-cols-1 xl:grid-cols-[1.2fr_1fr] gap-6">
                      {/* Left: Interactive Bengaluru funding allocation map */}
                      <div className="flex flex-col gap-3 min-w-0">
                        <div className="flex items-center justify-between">
                          <h2 className="text-[15px] font-medium text-[#F1F5F9]">
                            Funding by ward
                          </h2>
                          <button
                            type="button"
                            onClick={() => {
                              setMapResetKey((k) => k + 1);
                              setSelectedWardId(null);
                            }}
                            className="inline-flex items-center gap-1 text-[12px] text-[#94A3B8] hover:text-[#54D6F5] transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Reset map
                          </button>
                        </div>

                        <div className="relative h-[380px] border border-slate-800/80 bg-[#050C18] overflow-hidden">
                          {geojson ? (
                            <>
                              <BengaluruMap2D
                                key={mapResetKey}
                                geojson={geojson}
                                selectedWardId={selectedWardId}
                                onSelectWard={setSelectedWardId}
                                customValues={wardSpendMap}
                                customStops={dynamicRupeeStops}
                                missingColor={MISSING_DATA_COLOR}
                                customFormatter={(val) =>
                                  val != null && val > 0
                                    ? `Allocated funding: ${formatInrCompact(val, 2)}`
                                    : "No funding allocated in this plan"
                                }
                                heightClass="h-full w-full"
                              />
                              <div className="absolute bottom-3 left-3 z-10 hairline-panel px-3 py-2 w-[230px]">
                                <div className="flex items-baseline justify-between text-[11px] mb-1">
                                  <span className="text-[#F1F5F9] font-medium">Ward allocation</span>
                                  <span className="text-[#94A3B8]">₹ lakh</span>
                                </div>
                                <div
                                  className="h-1.5 w-full rounded-[1px]"
                                  style={{ background: buildLinearGradient(dynamicRupeeStops) }}
                                />
                                <div className="flex justify-between text-[10px] text-[#94A3B8] tabular-nums mt-1">
                                  <span>₹0</span>
                                  <span>
                                    ₹{Math.round(dynamicRupeeStops[Math.floor(dynamicRupeeStops.length / 2)][0]).toLocaleString("en-IN")} L
                                  </span>
                                  <span>
                                    ₹{Math.round(dynamicRupeeStops[dynamicRupeeStops.length - 1][0]).toLocaleString("en-IN")} L
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 mt-1 text-[10px] text-[#94A3B8]">
                                  <span
                                    className="inline-block w-2.5 h-2 border border-slate-600"
                                    style={{ backgroundColor: MISSING_DATA_COLOR }}
                                  />
                                  <span>Not funded in this plan</span>
                                </div>
                              </div>
                            </>
                          ) : (
                            <div className="h-full flex items-center justify-center text-[13px] text-[#94A3B8]">
                              Loading Bengaluru ward map…
                            </div>
                          )}
                        </div>

                        {/* Ward click detail strip */}
                        {selectedWardId != null && (
                          <div className="pt-3 border-t border-slate-800/80">
                            <div className="flex items-center justify-between mb-2">
                              <div className="text-[14px] font-medium text-[#F1F5F9]">
                                {selectedWardName}{" "}
                                <span className="text-[12px] font-normal text-[#94A3B8]">
                                  Ward {selectedWardId}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setSelectedWardId(null)}
                                className="text-[12px] text-[#94A3B8] hover:text-[#F1F5F9]"
                              >
                                Clear
                              </button>
                            </div>
                            {selectedWardAllocations.length === 0 ? (
                              <p className="text-[13px] text-[#94A3B8]">
                                No funding is allocated to {selectedWardName} under this scenario.
                              </p>
                            ) : (
                              <ul className="divide-y divide-slate-800/70 text-[13px]">
                                {selectedWardAllocations.map((a) => (
                                  <li
                                    key={`${a.ward_id}-${a.intervention_type}`}
                                    className="py-1.5 flex items-center justify-between gap-3"
                                  >
                                    <div>
                                      <span className="text-[#F1F5F9]">
                                        {META_BY_KEY.get(a.intervention_type)?.label ?? a.intervention_name}
                                      </span>
                                      <span className="text-[#94A3B8] ml-2">
                                        {formatQty(
                                          a.allocated_quantity,
                                          friendlyUnit(a.intervention_type, a.capacity_unit),
                                          META_BY_KEY.get(a.intervention_type)?.isInteger
                                        )}
                                      </span>
                                    </div>
                                    <span className="text-[#F1F5F9] tabular-nums shrink-0">
                                      {formatInrCompact(a.expenditure_lakh_illustrative, 2)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Right: Horizontal bar chart of expenditure by intervention type */}
                      <div className="flex flex-col gap-3 min-w-0">
                        <h2 className="text-[15px] font-medium text-[#F1F5F9]">
                          Spending by project type
                        </h2>
                        <div className="h-[380px] border border-slate-800/80 bg-[#040A15] p-4 flex flex-col">
                          <div className="flex-1 min-h-0">
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart
                                data={spendByIntervention}
                                layout="vertical"
                                margin={{ top: 8, right: 20, left: 8, bottom: 8 }}
                              >
                                <CartesianGrid stroke="rgba(148,163,184,0.1)" horizontal={false} />
                                <XAxis
                                  type="number"
                                  stroke="#94A3B8"
                                  fontSize={12}
                                  tickFormatter={(v) => `₹${v}`}
                                  axisLine={{ stroke: "rgba(148,163,184,0.2)" }}
                                  tickLine={false}
                                />
                                <YAxis
                                  type="category"
                                  dataKey="name"
                                  width={120}
                                  stroke="#CBD5E1"
                                  fontSize={12}
                                  axisLine={false}
                                  tickLine={false}
                                />
                                <Tooltip
                                  cursor={{ fill: "rgba(84,214,245,0.06)" }}
                                  contentStyle={{
                                    background: "#07152B",
                                    border: "1px solid rgba(148,163,184,0.3)",
                                    fontSize: 13,
                                    color: "#F1F5F9",
                                  }}
                                  formatter={(value: number) => [`₹${value.toFixed(2)} crore`, "Allocated"]}
                                />
                                <Bar dataKey="cr" fill="#54D6F5" barSize={20} radius={[0, 2, 2, 0]} />
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                          <div className="text-[12px] text-[#94A3B8] pt-2 text-right">
                            Allocated expenditure in ₹ crore (illustrative unit costs)
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* Actions toolbar */}
                    <section aria-label="Plan actions" className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-800/80">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleExportCsv}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] border border-slate-700/80 text-[#CBD5E1] hover:border-[#54D6F5] hover:text-[#F1F5F9] transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" /> Export CSV
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setScenarioName("");
                            setSaveDialogOpen((o) => !o);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] border border-slate-700/80 text-[#CBD5E1] hover:border-[#54D6F5] hover:text-[#F1F5F9] transition-colors"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" /> Save scenario
                        </button>
                        <button
                          type="button"
                          onClick={() => setCompareOpen((o) => !o)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] border transition-colors ${
                            compareOpen
                              ? "border-[#54D6F5]/70 bg-[#54D6F5]/10 text-[#F1F5F9]"
                              : "border-slate-700/80 text-[#CBD5E1] hover:border-[#54D6F5] hover:text-[#F1F5F9]"
                          }`}
                        >
                          <GitCompareArrows className="w-3.5 h-3.5" /> Compare scenarios ({savedScenarios.length})
                        </button>
                        <button
                          type="button"
                          onClick={handleOpenShortlist}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] border border-slate-700/80 text-[#CBD5E1] hover:border-[#54D6F5] hover:text-[#F1F5F9] transition-colors"
                        >
                          <ClipboardList className="w-3.5 h-3.5" /> Review shortlist
                        </button>
                      </div>

                      {saveToast && (
                        <span role="status" className="text-[13px] text-[#7DA88A]">
                          {saveToast}
                        </span>
                      )}
                    </section>

                    {/* Inline save scenario prompt */}
                    {saveDialogOpen && (
                      <div className="p-4 border border-slate-700/80 bg-[#07152B] flex flex-wrap items-center gap-3">
                        <label htmlFor="scenario-name" className="text-[13px] text-[#CBD5E1]">
                          Scenario name
                        </label>
                        <input
                          id="scenario-name"
                          type="text"
                          placeholder={`e.g. ₹${lastRunConfig?.budgetCr ?? budgetCr} crore balanced plan`}
                          value={scenarioName}
                          onChange={(e) => setScenarioName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleSaveScenario();
                          }}
                          className="flex-1 min-w-[200px] bg-[#030711] border border-slate-700 px-3 py-1.5 text-[13px] text-[#F1F5F9] outline-none focus:border-[#54D6F5]"
                        />
                        <button
                          type="button"
                          onClick={handleSaveScenario}
                          className="px-3.5 py-1.5 text-[13px] font-medium bg-[#54D6F5]/14 border border-[#54D6F5]/70 text-[#F1F5F9] hover:bg-[#54D6F5]/24"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setSaveDialogOpen(false)}
                          className="text-[13px] text-[#94A3B8] hover:text-[#F1F5F9]"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    {/* Scenario comparison panel */}
                    {compareOpen && (
                      <section aria-label="Saved scenario comparison" className="p-5 border border-slate-800/80 bg-[#040A15] flex flex-col gap-4">
                        <div className="flex items-center justify-between">
                          <h3 className="text-[15px] font-medium text-[#F1F5F9]">
                            Compare saved scenarios
                          </h3>
                          <button
                            type="button"
                            onClick={() => setCompareOpen(false)}
                            aria-label="Close comparison"
                            className="text-[#94A3B8] hover:text-[#F1F5F9]"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        {savedScenarios.length < 2 ? (
                          <p className="text-[13px] text-[#94A3B8]">
                            Save at least two scenarios (for example, ₹50 crore and ₹100 crore) to compare spending, ward coverage, project mix, and planning benefit scores side by side.
                          </p>
                        ) : (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div className="flex items-center gap-2">
                                <label htmlFor="cmp-a" className="text-[12px] text-[#94A3B8] shrink-0">
                                  Scenario A
                                </label>
                                <select
                                  id="cmp-a"
                                  value={scenarioA?.id ?? ""}
                                  onChange={(e) => setCompareIdA(e.target.value)}
                                  className="flex-1 bg-[#030711] border border-slate-700 px-2.5 py-1.5 text-[13px] text-[#F1F5F9]"
                                >
                                  {savedScenarios.map((s) => (
                                    <option key={s.id} value={s.id}>{s.name}</option>
                                  ))}
                                </select>
                                {scenarioA && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteScenario(scenarioA.id)}
                                    aria-label={`Delete ${scenarioA.name}`}
                                    className="p-1 text-[#94A3B8] hover:text-[#E28A78]"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              <div className="flex items-center gap-2">
                                <label htmlFor="cmp-b" className="text-[12px] text-[#94A3B8] shrink-0">
                                  Scenario B
                                </label>
                                <select
                                  id="cmp-b"
                                  value={scenarioB?.id ?? ""}
                                  onChange={(e) => setCompareIdB(e.target.value)}
                                  className="flex-1 bg-[#030711] border border-slate-700 px-2.5 py-1.5 text-[13px] text-[#F1F5F9]"
                                >
                                  {savedScenarios.map((s) => (
                                    <option key={s.id} value={s.id}>{s.name}</option>
                                  ))}
                                </select>
                                {scenarioB && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteScenario(scenarioB.id)}
                                    aria-label={`Delete ${scenarioB.name}`}
                                    className="p-1 text-[#94A3B8] hover:text-[#E28A78]"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {scenarioA && scenarioB && (
                              <div className="overflow-x-auto">
                                <table className="w-full text-[13px] tabular-nums">
                                  <thead>
                                    <tr className="text-[12px] text-[#94A3B8] border-b border-slate-800">
                                      <th className="py-2 text-left font-normal">Metric</th>
                                      <th className="py-2 text-right font-normal">{scenarioA.name}</th>
                                      <th className="py-2 text-right font-normal">{scenarioB.name}</th>
                                      <th className="py-2 text-right font-normal">Difference (A − B)</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-800/60">
                                    <tr>
                                      <td className="py-2 text-[#CBD5E1]">Allocated funding</td>
                                      <td className="py-2 text-right text-[#F1F5F9]">{formatCr(scenarioA.totalAllocatedLakh)}</td>
                                      <td className="py-2 text-right text-[#F1F5F9]">{formatCr(scenarioB.totalAllocatedLakh)}</td>
                                      <td className="py-2 text-right text-[#54D6F5]">
                                        {(scenarioA.totalAllocatedLakh - scenarioB.totalAllocatedLakh) >= 0 ? "+" : ""}
                                        {((scenarioA.totalAllocatedLakh - scenarioB.totalAllocatedLakh) / 100).toFixed(2)} crore
                                      </td>
                                    </tr>
                                    <tr>
                                      <td className="py-2 text-[#CBD5E1]">Wards covered</td>
                                      <td className="py-2 text-right text-[#F1F5F9]">{scenarioA.wardsCovered}</td>
                                      <td className="py-2 text-right text-[#F1F5F9]">{scenarioB.wardsCovered}</td>
                                      <td className="py-2 text-right text-[#54D6F5]">
                                        {scenarioA.wardsCovered - scenarioB.wardsCovered >= 0 ? "+" : ""}
                                        {scenarioA.wardsCovered - scenarioB.wardsCovered}
                                      </td>
                                    </tr>
                                    <tr>
                                      <td className="py-2 text-[#CBD5E1]">Funded projects</td>
                                      <td className="py-2 text-right text-[#F1F5F9]">{scenarioA.projectsFunded}</td>
                                      <td className="py-2 text-right text-[#F1F5F9]">{scenarioB.projectsFunded}</td>
                                      <td className="py-2 text-right text-[#54D6F5]">
                                        {scenarioA.projectsFunded - scenarioB.projectsFunded >= 0 ? "+" : ""}
                                        {scenarioA.projectsFunded - scenarioB.projectsFunded}
                                      </td>
                                    </tr>
                                    <tr>
                                      <td className="py-2 text-[#CBD5E1]">Planning benefit score (not °C)</td>
                                      <td className="py-2 text-right text-[#F1F5F9]">{scenarioA.objectiveValue.toFixed(1)}</td>
                                      <td className="py-2 text-right text-[#F1F5F9]">{scenarioB.objectiveValue.toFixed(1)}</td>
                                      <td className="py-2 text-right text-[#54D6F5]">
                                        {scenarioA.objectiveValue - scenarioB.objectiveValue >= 0 ? "+" : ""}
                                        {(scenarioA.objectiveValue - scenarioB.objectiveValue).toFixed(1)}
                                      </td>
                                    </tr>
                                    {comparisonRows.map((row) => (
                                      <tr key={row.key} className="text-[12px]">
                                        <td className="py-1.5 text-[#94A3B8] pl-3">{row.name}</td>
                                        <td className="py-1.5 text-right text-[#CBD5E1]">₹{row.aCr.toFixed(2)} crore</td>
                                        <td className="py-1.5 text-right text-[#CBD5E1]">₹{row.bCr.toFixed(2)} crore</td>
                                        <td className="py-1.5 text-right text-[#94A3B8]">
                                          {row.aCr - row.bCr >= 0 ? "+" : ""}₹{(row.aCr - row.bCr).toFixed(2)} crore
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </>
                        )}
                      </section>
                    )}

                    {/* Recommended investments table (5 rows by default) */}
                    <section aria-label="Recommended investments" className="flex flex-col gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-[15px] font-medium text-[#F1F5F9]">
                          Recommended investments
                          <span className="text-[13px] font-normal text-[#94A3B8] ml-2">
                            ({sortedAllocations.length}
                            {sortedAllocations.length !== (activeResult?.allocations.length ?? 0)
                              ? ` of ${activeResult?.allocations.length ?? 0}`
                              : " total"}
                            )
                          </span>
                        </h2>

                        <div className="flex flex-wrap items-center gap-2 text-[13px]">
                          <input
                            type="search"
                            aria-label="Filter allocations by ward"
                            placeholder="Filter by ward…"
                            value={tableSearch}
                            onChange={(e) => setTableSearch(e.target.value)}
                            className="w-40 bg-[#07152B] border border-slate-700/80 px-2.5 py-1 text-[13px] text-[#F1F5F9] outline-none focus:border-[#54D6F5]"
                          />
                          <select
                            aria-label="Filter allocations by intervention"
                            value={tableFilterType}
                            onChange={(e) => setTableFilterType(e.target.value)}
                            className="bg-[#07152B] border border-slate-700/80 px-2.5 py-1 text-[13px] text-[#F1F5F9] outline-none focus:border-[#54D6F5]"
                          >
                            <option value="all">All project types</option>
                            {spendByIntervention.map((s) => (
                              <option key={s.key} value={s.key}>
                                {META_BY_KEY.get(s.key)?.label ?? s.name}
                              </option>
                            ))}
                          </select>
                          <label htmlFor="alloc-sort" className="text-[#94A3B8] ml-1">Sort</label>
                          <select
                            id="alloc-sort"
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value as "funding" | "priority" | "suitability")}
                            className="bg-[#07152B] border border-slate-700/80 px-2.5 py-1 text-[13px] text-[#F1F5F9] outline-none focus:border-[#54D6F5]"
                          >
                            <option value="funding">Allocated funding</option>
                            <option value="priority">Ward priority</option>
                            <option value="suitability">Suitability</option>
                          </select>
                        </div>
                      </div>

                      <div className="overflow-x-auto border-t border-b border-slate-800/80">
                        <table className="w-full text-[13px]">
                          <thead>
                            <tr className="text-[12px] text-[#94A3B8] border-b border-slate-800/80">
                              <th className="py-2.5 pr-3 text-left font-normal">Ward</th>
                              <th className="py-2.5 px-3 text-left font-normal">Recommended intervention</th>
                              <th className="py-2.5 px-3 text-right font-normal">Proposed quantity</th>
                              <th className="py-2.5 px-3 text-right font-normal">Allocated funding</th>
                              <th className="py-2.5 px-3 text-right font-normal">Ward priority</th>
                              <th className="py-2.5 pl-3 text-right font-normal">Suitability</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60 tabular-nums">
                            {(showAllRows ? sortedAllocations : sortedAllocations.slice(0, 5)).map((a) => {
                              const meta = META_BY_KEY.get(a.intervention_type);
                              const active = selectedWardId === a.ward_id;
                              return (
                                <tr
                                  key={`${a.ward_id}-${a.intervention_type}`}
                                  onClick={() => setSelectedWardId(a.ward_id)}
                                  className={`cursor-pointer transition-colors ${
                                    active ? "bg-[#54D6F5]/10" : "hover:bg-slate-800/35"
                                  }`}
                                >
                                  <td className="py-2.5 pr-3 text-[#F1F5F9]">
                                    {a.ward_name}
                                    <span className="text-[#94A3B8] text-[12px] ml-1.5">
                                      #{a.ward_id}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-[#CBD5E1]">
                                    {meta?.label ?? a.intervention_name}
                                  </td>
                                  <td className="py-2.5 px-3 text-right text-[#CBD5E1]">
                                    {formatQty(
                                      a.allocated_quantity,
                                      friendlyUnit(a.intervention_type, a.capacity_unit),
                                      meta?.isInteger
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right text-[#F1F5F9] font-medium">
                                    {formatInrCompact(a.expenditure_lakh_illustrative, 2)}
                                  </td>
                                  <td className="py-2.5 px-3 text-right text-[#CBD5E1]">
                                    {a.priority_score.toFixed(1)}
                                  </td>
                                  <td className="py-2.5 pl-3 text-right text-[#7DA88A]">
                                    {a.suitability_score.toFixed(1)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {sortedAllocations.length > 5 && (
                        <button
                          type="button"
                          onClick={() => setShowAllRows((s) => !s)}
                          className="self-start text-[13px] text-[#54D6F5] hover:underline"
                        >
                          {showAllRows
                            ? "Show top 5 investments"
                            : `Show all ${sortedAllocations.length} investments`}
                        </button>
                      )}
                    </section>
                  </>
                )}

                {/* Essential visible caveats */}
                <div className="pt-4 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-[12px] text-[#94A3B8]">
                  <p>• Unit costs are indicative planning assumptions, not tender rates.</p>
                  <p>• Planning capacities require site-level engineering verification.</p>
                  <p>• Planning benefit scores do not represent measured temperature reductions.</p>
                  <p>• Generated portfolios are recommendations, not approved municipal expenditure.</p>
                </div>

                {/* Expandable "How this plan was generated" */}
                <section className="border-t border-slate-800/80 pt-4">
                  <button
                    type="button"
                    aria-expanded={methodOpen}
                    onClick={() => setMethodOpen((o) => !o)}
                    className="w-full flex items-center justify-between text-[14px] font-medium text-[#CBD5E1] hover:text-[#F1F5F9]"
                  >
                    <span>How this plan was generated</span>
                    {methodOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>

                  {methodOpen && (
                    <div className="mt-4 flex flex-col gap-4 text-[13px] text-[#94A3B8] leading-relaxed">
                      <p>
                        This portfolio is solved using a constrained mixed-integer linear program (SciPy HiGHS solver). For every candidate ward and project pair, the model selects an implementation quantity that maximizes an illustrative planning benefit score — weighted by ward priority score (0–100), intervention suitability score (0–100), and relative intervention weights — without exceeding the total budget, the per-ward funding ceiling, or estimated ward capacities.
                      </p>

                      {clientVerification && (
                        <div className="border border-slate-800/80 bg-[#040A15] p-4 flex flex-col gap-2">
                          <div className="text-[13px] font-medium text-[#F1F5F9] flex items-center gap-2">
                            <CheckCircle2 className={`w-4 h-4 ${clientVerification.allOk ? "text-[#7DA88A]" : "text-[#E28A78]"}`} />
                            Independent constraint check ({activeResult.status})
                          </div>
                          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[12px] tabular-nums">
                            <li>
                              Budget limit:{" "}
                              <span className={clientVerification.budgetOk ? "text-[#7DA88A]" : "text-[#E28A78]"}>
                                {clientVerification.budgetOk ? "Pass" : "Fail"}
                              </span>{" "}
                              ({formatCr(clientVerification.totalSpendLakh)} / ₹{lastRunConfig?.budgetCr} crore)
                            </li>
                            <li>
                              Per-ward ceiling:{" "}
                              <span className={clientVerification.wardCapOk ? "text-[#7DA88A]" : "text-[#E28A78]"}>
                                {clientVerification.wardCapOk ? "Pass" : "Fail"}
                              </span>{" "}
                              (max {formatInrCompact(clientVerification.maxWardSpendLakh)} / {formatInrCompact(clientVerification.wardCapLakh)})
                            </li>
                            <li>
                              Minimum ward coverage:{" "}
                              <span className={clientVerification.minWardsOk ? "text-[#7DA88A]" : "text-[#E28A78]"}>
                                {clientVerification.minWardsOk ? "Pass" : "Fail"}
                              </span>{" "}
                              ({clientVerification.distinctWards} / {lastRunConfig?.minWards ?? 0} wards)
                            </li>
                            <li>
                              Capacity limits:{" "}
                              <span className={clientVerification.capacityOk ? "text-[#7DA88A]" : "text-[#E28A78]"}>
                                {clientVerification.capacityOk ? "Pass" : `${clientVerification.capacityViolations} exceeded`}
                              </span>
                            </li>
                          </ul>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-[12px] tabular-nums">
                        <div>
                          <div className="text-[#CBD5E1] font-medium">Solver status</div>
                          <div className="mt-0.5">{activeResult.status} ({activeResult.solver ?? "HiGHS"})</div>
                        </div>
                        <div>
                          <div className="text-[#CBD5E1] font-medium">Planning benefit index</div>
                          <div className="mt-0.5">{activeResult.objective_value?.toFixed(2) ?? "—"} (ordinal, not °C)</div>
                        </div>
                        <div>
                          <div className="text-[#CBD5E1] font-medium">vs greedy baseline</div>
                          <div className="mt-0.5">
                            {activeResult.milp_gain_over_greedy_pct == null
                              ? "—"
                              : Math.abs(activeResult.milp_gain_over_greedy_pct) < 0.01
                                ? "Effectively identical (±0.00%)"
                                : `${activeResult.milp_gain_over_greedy_pct > 0 ? "+" : ""}${activeResult.milp_gain_over_greedy_pct.toFixed(2)}%`}
                          </div>
                        </div>
                      </div>

                      <p className="text-[12px]">
                        Analysis covers the historical 2023 BBMP 225-ward boundary. Tree planting and cooling station quantities are constrained to whole numbers.
                      </p>
                    </div>
                  )}
                </section>
              </>
            )}
          </main>
        </div>
      </div>

      {/* Review Intervention Lab Shortlist drawer */}
      {shortlistOpen && (
        <div
          className="fixed inset-0 z-[70] flex justify-end bg-black/55"
          role="dialog"
          aria-modal="true"
          aria-label="Intervention Lab shortlist review"
          onClick={() => setShortlistOpen(false)}
        >
          <div
            className="w-full max-w-[460px] h-full bg-[#07152B] border-l border-slate-700/80 flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 h-14 shrink-0 border-b border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-[18px] font-medium text-[#F1F5F9]">
                Intervention Lab shortlist ({shortlistItems.length})
              </h2>
              <button
                type="button"
                onClick={() => setShortlistOpen(false)}
                aria-label="Close shortlist review"
                className="p-1 text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
              <p className="text-[12px] text-[#E6D6B0] bg-[#C9B27C]/8 border border-[#C9B27C]/35 p-3 leading-relaxed">
                Imported for side-by-side review only. Shortlisted projects are not guaranteed funding because the current allocation model does not lock individual projects.
              </p>

              {shortlistItems.length === 0 ? (
                <p className="text-[13px] text-[#94A3B8] py-4">
                  No shortlisted projects found in Intervention Lab yet. Add proposals there to review them against your budget plan.
                </p>
              ) : (
                <ul className="divide-y divide-slate-800/80">
                  {shortlistItems.map((item) => {
                    const match = fundedPairLookup.get(`${item.ward_id}__${item.intervention_type}`);
                    return (
                      <li key={item.id} className="py-3 flex flex-col gap-1 text-[13px]">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-[#F1F5F9] font-medium">
                              {item.ward_name} <span className="text-[12px] font-normal text-[#94A3B8]">#{item.ward_id}</span>
                            </div>
                            <div className="text-[12px] text-[#94A3B8]">
                              {item.intervention_label} · {item.quantity} {item.unit_short}
                            </div>
                          </div>
                          <span className="text-[#F1F5F9] tabular-nums shrink-0">
                            {formatInrCompact(item.estimated_expenditure_lakh, 2)}
                          </span>
                        </div>
                        <div className="text-[12px]">
                          {match ? (
                            <span className="text-[#7DA88A]">
                              Funded in current plan ({formatInrCompact(match.expenditure_lakh_illustrative, 2)})
                            </span>
                          ) : (
                            <span className="text-[#94A3B8]">Not selected in current plan</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {shortlistItems.length > 0 && (
              <div className="shrink-0 px-5 py-4 border-t border-slate-800 bg-[#050E1E] flex flex-col gap-3">
                <div className="flex items-baseline justify-between text-[13px]">
                  <span className="text-[#CBD5E1]">Total shortlist estimate</span>
                  <span className="text-[18px] font-medium text-[#F1F5F9] tabular-nums">
                    {formatCr(shortlistTotalLakh, 2)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const roundedCr = Math.max(5, Math.round(shortlistTotalLakh / 100));
                    setBudgetCr(roundedCr);
                    setShortlistOpen(false);
                    executeOptimization({ budgetCr: roundedCr });
                  }}
                  className="w-full py-2 text-[13px] font-medium bg-[#54D6F5]/14 border border-[#54D6F5]/70 text-[#F1F5F9] hover:bg-[#54D6F5]/22"
                >
                  Run plan using ₹{Math.max(5, Math.round(shortlistTotalLakh / 100))} crore budget
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
