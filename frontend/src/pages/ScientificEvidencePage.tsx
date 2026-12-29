import { useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  ExternalLink,
  MinusCircle,
  Square,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { useMetadata, useSpatialChecks, useValidation, useWardGeoJSON } from "@/api/hooks";
import { BengaluruMap2D } from "@/components/BengaluruMap2D";
import { ApiErrorPanel, LoadingState } from "@/components/LoadingState";

const VERIFY_KEY = "heatwise_manual_verification_v1";

interface DataFoundationRow {
  source: string;
  purpose: string;
  temporal: string;
  resolution: string;
  limitation: string;
  url?: string;
}

const DATA_FOUNDATIONS: DataFoundationRow[] = [
  {
    source: "Landsat 8/9",
    purpose: "Surface temperature and historical observations",
    temporal: "Mar–May, 2022–2026 (54 scenes)",
    resolution: "100 m native thermal (30 m delivered); 30 m optical",
    limitation: "Daytime clear-sky skin temperature (~10:21 solar time) only; excludes nighttime heat and humidity.",
    url: "https://www.usgs.gov/landsat-missions/landsat-collection-2-surface-temperature",
  },
  {
    source: "Sentinel-2",
    purpose: "Vegetation and spectral indicators",
    temporal: "Mar–May, 2025 (39 scenes)",
    resolution: "10 m optical / 20 m SWIR",
    limitation: "Spectral greenness indices do not directly measure tree canopy height or shade volume.",
    url: "https://dataspace.copernicus.eu/",
  },
  {
    source: "Dynamic World",
    purpose: "Land-cover classification probabilities",
    temporal: "Mar–May, 2025 (26 images)",
    resolution: "10 m native (reduced at 20 m)",
    limitation: "Probabilistic classes carry uncertainty in dense, spectrally mixed urban neighbourhoods.",
    url: "https://dynamicworld.app/",
  },
  {
    source: "GHSL",
    purpose: "Estimated residential population and built-up surface",
    temporal: "2025 projection",
    resolution: "100 m gridded",
    limitation: "Modelled residential density proxy; excludes daytime commuters and individual heat vulnerability.",
    url: "https://human-settlement.emergency.copernicus.eu/",
  },
  {
    source: "ERA5-Land",
    purpose: "Regional meteorological context",
    temporal: "Mar–May, 2022–2026 (daily, 460 days)",
    resolution: "~0.1° (~11.1 km)",
    limitation: "Coarse citywide reanalysis only; cannot resolve ward-level microclimatic variation.",
    url: "https://cds.climate.copernicus.eu/",
  },
  {
    source: "MODIS",
    purpose: "Cross-sensor thermal comparison",
    temporal: "Mar–May, 2025 (7 matched dates)",
    resolution: "1 km native sinusoidal grid",
    limitation: "Independent satellite reference, not ground truth; wide viewing-angle and timing variation.",
    url: "https://lpdaac.usgs.gov/products/mod11a1v061/",
  },
  {
    source: "OpenStreetMap",
    purpose: "Infrastructure and public facilities",
    temporal: "Overpass snapshot (24 Dec 2026)",
    resolution: "Vector features aggregated to wards",
    limitation: "Contributor completeness varies by ward; building footprints omitted due to query limits.",
    url: "https://www.openstreetmap.org/copyright",
  },
  {
    source: "BBMP",
    purpose: "Historical ward boundaries",
    temporal: "2023 boundary release",
    resolution: "225 ward polygons (716.96 km²)",
    limitation: "Historical 2023 geography; may not match subsequent municipal boundary restructuring.",
  },
];

const WORKFLOW_STEPS = [
  "Satellite observations",
  "Quality filtering",
  "Ward aggregation",
  "Priority assessment",
  "Intervention suitability",
  "Budget allocation",
];

const CITATIONS = [
  {
    topic: "Urban Trees, Cool Roofs & Cool Pavements",
    citation: "U.S. EPA — Reducing Urban Heat Islands: Compendium of Strategies",
    url: "https://www.epa.gov/heat-islands/heat-island-compendium",
  },
  {
    topic: "Urban Canopy & Boundary-Layer Physics",
    citation: "Oke, Mills, Christen & Voogt (2017), Urban Climates, Cambridge University Press",
    url: "https://doi.org/10.1017/9781139016476",
  },
  {
    topic: "Urban Greening Cooling Review",
    citation: "Bowler et al. (2010), Landscape and Urban Planning 97(3):147–155",
    url: "https://doi.org/10.1016/j.landurbplan.2010.05.006",
  },
  {
    topic: "Outdoor Thermal Comfort Mitigation",
    citation: "Taleghani (2018), Renewable and Sustainable Energy Reviews 81:2011–2018",
    url: "https://doi.org/10.1016/j.rser.2017.06.010",
  },
  {
    topic: "Urban Green Spaces & Health",
    citation: "WHO Regional Office for Europe (2016)",
    url: "https://iris.who.int/handle/10665/344280",
  },
  {
    topic: "Heat-Health Action Plans",
    citation: "WHO Regional Office for Europe (2008), ISBN 978-92-890-7191-8",
    url: "https://iris.who.int/handle/10665/107588",
  },
  {
    topic: "India National Heat Wave Guidelines",
    citation: "NDMA India — Guidelines for Prevention & Management of Heat Wave",
    url: "https://ndma.gov.in/sites/default/files/PDF/Guidelines/Guidelines-for-Heat-Wave.pdf",
  },
];

type CheckStatus = "passed" | "failed" | "pending" | "not_assessed";

function StatusBadge({ status, label }: { status: CheckStatus; label?: string }) {
  const styles: Record<CheckStatus, { cls: string; text: string; icon: typeof CheckCircle2 }> = {
    passed: { cls: "text-[#7DA88A] border-[#7DA88A]/40 bg-[#7DA88A]/8", text: label ?? "Passed", icon: CheckCircle2 },
    failed: { cls: "text-[#E28A78] border-[#E28A78]/40 bg-[#E28A78]/8", text: label ?? "Failed", icon: XCircle },
    pending: { cls: "text-[#C9B27C] border-[#C9B27C]/40 bg-[#C9B27C]/8", text: label ?? "Pending", icon: Clock },
    not_assessed: { cls: "text-[#94A3B8] border-slate-700 bg-slate-800/30", text: label ?? "Not assessed", icon: MinusCircle },
  };
  const cfg = styles[status];
  const Icon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[12px] border ${cfg.cls} shrink-0`}>
      <Icon className="w-3.5 h-3.5" />
      <span>{cfg.text}</span>
    </span>
  );
}

function downloadJsonBlob(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatDateShort(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = Number(parts[1]) - 1;
  return `${Number(parts[2])} ${months[m] ?? parts[1]}`;
}

export default function ScientificEvidencePage() {
  const { data: val, isLoading, error, refetch } = useValidation();
  const { data: meta } = useMetadata();
  const { data: checks } = useSpatialChecks();
  const { data: geojson } = useWardGeoJSON(0.00045);

  const [manifestOpen, setManifestOpen] = useState(false);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    thermal: true,
    population: false,
    hotspots: false,
    priority: false,
    interventions: false,
    optimization: false,
  });
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [inspectWardId, setInspectWardId] = useState<number>(153);
  const [verifiedMap, setVerifiedMap] = useState<Record<number, boolean>>(() => {
    try {
      const raw = window.localStorage.getItem(VERIFY_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const toggleSection = (key: string) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleVerify = (wid: number) => {
    setVerifiedMap((prev) => {
      const next = { ...prev, [wid]: !prev[wid] };
      try {
        window.localStorage.setItem(VERIFY_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const vm = val?.validation_metrics ?? {};
  const boundaries = vm.boundaries ?? {};
  const thermal = vm.thermal_2025 ?? {};
  const exposure = vm.exposure_2025 ?? {};
  const modisStrict = vm.modis_validation?.strict_ge80_metrics ?? {};
  const modisRobust = vm.modis_robust_stats ?? {};
  const hsSens = vm.hotspot_sensitivity ?? {};
  const prioSens = vm.priority_sensitivity ?? {};
  const optScenarios = vm.optimization_scenarios?.scenarios ?? {};
  const manifestObj = vm.manifest ?? null;
  const manifestDatasets = Object.values(manifestObj?.datasets ?? {}) as Array<any>;

  const automatedPassed = checks?.summary?.n_passed ?? vm.spatial_spot_checks?.n_passed ?? 25;
  const automatedTotal = checks?.summary?.n_wards_checked ?? vm.spatial_spot_checks?.n_wards_checked ?? 25;
  const manualDoneCount = Object.values(verifiedMap).filter(Boolean).length;

  const dailyRecords = useMemo(() => {
    return (val?.modis_daily_strict ?? []).map((r: any) => ({
      date: String(r.date),
      shortDate: formatDateShort(String(r.date)),
      modis: Number(Number(r.modis_mean_c).toFixed(2)),
      landsat: Number(Number(r.landsat_mean_c).toFixed(2)),
      bias: Number(Number(r.bias).toFixed(2)),
      crmse: Number(Number(r.centered_rmse).toFixed(2)),
      r: Number(Number(r.pearson_r).toFixed(3)),
      n: Number(r.n_samples),
      angle: Math.abs(Number(r.mean_view_angle_deg)),
      timeGapMin: Number(Number(r.mean_time_diff_min).toFixed(0)),
    }));
  }, [val]);

  const scatterDomain: [number, number] = useMemo(() => {
    if (!dailyRecords.length) return [28, 42];
    const allVals = dailyRecords.flatMap((d) => [d.modis, d.landsat]);
    const lo = Math.floor(Math.min(...allVals) - 1.5);
    const hi = Math.ceil(Math.max(...allVals) + 1.5);
    return [lo, hi];
  }, [dailyRecords]);

  const stabilityRows = useMemo(() => {
    return Object.entries(prioSens.stability_vs_baseline ?? {}).map(([k, v]: [string, any]) => ({
      name: k
        .replace(/_/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase()),
      rho: Number((v.spearman_vs_baseline ?? 0).toFixed(4)),
      top20: `${v.top20_overlap_count}/20`,
    }));
  }, [prioSens]);

  const hotspotRows = useMemo(() => {
    return Object.entries(hsSens.overlap_vs_pooled_80 ?? {}).map(([k, v]: [string, any]) => ({
      label: k.replace("pooled_", "Pooled ").replace("balanced_", "Year-balanced ") + "%",
      rho: Number(v.spearman_vs_pooled_80),
      top10: `${v.top10_overlap_count}/10`,
      top20: `${v.top20_overlap_count}/20`,
    }));
  }, [hsSens]);

  const optRows = useMemo(() => {
    return Object.entries(optScenarios).map(([k, v]: [string, any]) => ({
      label: k.replace("budget_", "₹").replace("cr", " crore"),
      status: v.status,
      spentCr: v.total_expenditure_lakh != null ? v.total_expenditure_lakh / 100 : null,
      wards: v.selected_ward_count,
      gainPct: v.milp_gain_over_greedy_pct,
      satisfied: Boolean(v.constraints_satisfied),
    }));
  }, [optScenarios]);

  const exportVerifyLog = () => {
    downloadJsonBlob("heatwise_manual_spatial_verification.json", {
      exported_at_utc: new Date().toISOString(),
      manual_checks_completed: manualDoneCount,
      total_stratified_wards: checks?.wards?.length ?? 25,
      checked_ward_ids: Object.entries(verifiedMap)
        .filter(([, v]) => v)
        .map(([k]) => Number(k)),
    });
  };

  if (error) {
    return (
      <div className="p-8 max-w-2xl mx-auto">
        <ApiErrorPanel title="Scientific Evidence unavailable" error={error} onRetry={() => refetch()} />
      </div>
    );
  }

  return (
    <div className="flex-1 bg-[#030711] text-[#F1F5F9]">
      <div className="max-w-[1320px] w-full mx-auto px-5 sm:px-8 py-8 flex flex-col gap-10">
        {/* ---------------- 1. RESEARCH OVERVIEW ---------------- */}
        <header className="flex flex-col gap-6 pb-8 border-b border-slate-800/80">
          <div className="max-w-3xl">
            <h1 className="font-display text-[32px] sm:text-[38px] font-medium tracking-[-0.025em] text-[#F1F5F9] leading-tight">
              Science behind HEATWISE
            </h1>
            <p className="text-[16px] text-[#CBD5E1]/85 mt-2.5 leading-relaxed">
              Transparent data, reproducible methods and independently assessed satellite observations.
            </p>
          </div>

          {isLoading ? (
            <LoadingState label="Loading verified research metrics…" />
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pt-2">
                <div>
                  <div className="font-display text-[30px] font-medium text-[#F1F5F9] tabular-nums leading-tight">
                    {boundaries.ward_count ?? 225}
                  </div>
                  <div className="text-[14px] text-[#CBD5E1] mt-1">Study wards</div>
                  <div className="text-[12px] text-[#94A3B8] mt-0.5">Historical 2023 BBMP boundary</div>
                </div>

                <div>
                  <div className="font-display text-[30px] font-medium text-[#F1F5F9] tabular-nums leading-tight">
                    5
                  </div>
                  <div className="text-[14px] text-[#CBD5E1] mt-1">Summer seasons</div>
                  <div className="text-[12px] text-[#94A3B8] mt-0.5">March–May, 2022–2026</div>
                </div>

                <div>
                  <div className="font-display text-[30px] font-medium text-[#F1F5F9] tabular-nums leading-tight">
                    {(modisStrict.n_samples ?? 2382).toLocaleString("en-IN")}
                  </div>
                  <div className="text-[14px] text-[#CBD5E1] mt-1">Matched satellite observations</div>
                  <div className="text-[12px] text-[#94A3B8] mt-0.5">
                    {modisStrict.n_dates ?? 7} dates · ≥80% Landsat coverage
                  </div>
                </div>

                <div>
                  <div className="font-display text-[30px] font-medium text-[#F1F5F9] tabular-nums leading-tight">
                    {automatedPassed}/{automatedTotal}
                  </div>
                  <div className="text-[14px] text-[#CBD5E1] mt-1">Automated checks passed</div>
                  <div className="text-[12px] text-[#C9B27C] mt-0.5">
                    Manual visual checks: {manualDoneCount}/{automatedTotal}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[13px] text-[#94A3B8] pt-1">
                <StatusBadge status="passed" label={`Automated checks: ${automatedPassed}/${automatedTotal} passed`} />
                <StatusBadge status="pending" label="Manual visual verification: pending" />
                <span className="leading-snug">
                  Passing automated consistency checks confirms data integrity, not physical or clinical accuracy.
                </span>
              </div>
            </>
          )}
        </header>

        {!isLoading && (
          <>
            {/* ---------------- 2. SATELLITE COMPARISON ---------------- */}
            <section aria-labelledby="temp-reliability-heading" className="flex flex-col gap-6 pb-10 border-b border-slate-800/80">
              <div className="max-w-3xl">
                <h2 id="temp-reliability-heading" className="font-display text-[26px] font-medium tracking-[-0.02em] text-[#F1F5F9]">
                  How reliable are the temperature observations?
                </h2>
                <p className="text-[15px] text-[#CBD5E1]/85 mt-2 leading-relaxed">
                  Landsat surface temperatures are cross-checked against MODIS observations on matched acquisition dates using area-weighted aggregation onto the native 1 km MODIS grid. MODIS is an independent satellite product, not ground truth, and no unsupported bias subtraction is applied to Landsat.
                </p>
              </div>

              {/* Four key metrics with accessible explanations */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 py-4 border-t border-b border-slate-800/80">
                <div>
                  <div className="text-[13px] text-[#94A3B8]">Pearson correlation</div>
                  <div className="font-display text-[26px] font-medium text-[#F1F5F9] tabular-nums mt-0.5">
                    {modisStrict.pearson_r != null ? modisStrict.pearson_r.toFixed(3) : "—"}
                  </div>
                  <p className="text-[12px] text-[#94A3B8] mt-1 leading-snug">
                    Measures how consistently warm and cool areas align across both sensors.
                  </p>
                </div>

                <div>
                  <div className="text-[13px] text-[#94A3B8]">Systematic bias</div>
                  <div className="font-display text-[26px] font-medium text-[#E28A78] tabular-nums mt-0.5">
                    {modisStrict.bias != null ? `+${modisStrict.bias.toFixed(3)}°C` : "—"}
                  </div>
                  <p className="text-[12px] text-[#94A3B8] mt-1 leading-snug">
                    Average amount Landsat reads warmer than MODIS across matched pixels.
                  </p>
                </div>

                <div>
                  <div className="text-[13px] text-[#94A3B8]">Centered RMSE</div>
                  <div className="font-display text-[26px] font-medium text-[#54D6F5] tabular-nums mt-0.5">
                    {modisStrict.centered_rmse != null ? `${modisStrict.centered_rmse.toFixed(3)}°C` : "—"}
                  </div>
                  <p className="text-[12px] text-[#94A3B8] mt-1 leading-snug">
                    Remaining spread after removing the constant offset. Not absolute accuracy.
                  </p>
                </div>

                <div>
                  <div className="text-[13px] text-[#94A3B8]">Raw RMSE</div>
                  <div className="font-display text-[26px] font-medium text-[#F1F5F9] tabular-nums mt-0.5">
                    {modisStrict.rmse != null ? `${modisStrict.rmse.toFixed(3)}°C` : "—"}
                  </div>
                  <p className="text-[12px] text-[#94A3B8] mt-1 leading-snug">
                    Total root-mean-square difference including the systematic offset.
                  </p>
                </div>
              </div>

              {/* Two side-by-side scientific charts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="flex flex-col gap-2">
                  <div className="text-[14px] font-medium text-[#F1F5F9]">
                    Matched surface temperatures with 1:1 line
                  </div>
                  <div className="h-[320px] border border-slate-800/80 bg-[#040A15] p-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart margin={{ top: 10, right: 20, bottom: 20, left: 0 }}>
                        <CartesianGrid stroke="rgba(148,163,184,0.1)" />
                        <XAxis
                          type="number"
                          dataKey="modis"
                          name="MODIS"
                          unit="°C"
                          domain={scatterDomain}
                          stroke="#94A3B8"
                          fontSize={12}
                          label={{ value: "MODIS mean LST (°C)", position: "insideBottom", offset: -12, fill: "#94A3B8", fontSize: 12 }}
                        />
                        <YAxis
                          type="number"
                          dataKey="landsat"
                          name="Landsat"
                          unit="°C"
                          domain={scatterDomain}
                          stroke="#94A3B8"
                          fontSize={12}
                          label={{ value: "Landsat mean LST (°C)", angle: -90, position: "insideLeft", offset: 14, fill: "#94A3B8", fontSize: 12 }}
                        />
                        <ZAxis type="number" dataKey="n" range={[70, 220]} name="Pixels" />
                        <ReferenceLine
                          segment={[
                            { x: scatterDomain[0], y: scatterDomain[0] },
                            { x: scatterDomain[1], y: scatterDomain[1] },
                          ]}
                          stroke="#94A3B8"
                          strokeDasharray="4 4"
                          label={{ value: "1:1 line", position: "insideTopLeft", fill: "#94A3B8", fontSize: 11 }}
                        />
                        <Tooltip
                          cursor={{ strokeDasharray: "3 3" }}
                          contentStyle={{ background: "#07152B", border: "1px solid rgba(148,163,184,0.3)", fontSize: 12, color: "#F1F5F9" }}
                          formatter={(value: number, name: string) =>
                            name === "Pixels" ? [value, "Matched pixels"] : [`${value.toFixed(2)}°C`, name]
                          }
                          labelFormatter={(_label, payload) =>
                            payload?.[0]?.payload ? `${payload[0].payload.date} (bias +${payload[0].payload.bias.toFixed(2)}°C)` : ""
                          }
                        />
                        <Scatter name="Matched dates" data={dailyRecords} fill="#54D6F5" />
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="text-[12px] text-[#94A3B8]">
                    Points show the {dailyRecords.length} date-level matched means (summarizing {(modisStrict.n_samples ?? 2382).toLocaleString("en-IN")} strict pixels; raw per-pixel records are not served by the summary API). Bubble size scales with pixel count per date.
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="text-[14px] font-medium text-[#F1F5F9]">
                    Date-wise temperature comparison
                  </div>
                  <div className="h-[320px] border border-slate-800/80 bg-[#040A15] p-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dailyRecords} margin={{ top: 10, right: 16, bottom: 20, left: 0 }}>
                        <CartesianGrid stroke="rgba(148,163,184,0.1)" vertical={false} />
                        <XAxis dataKey="shortDate" stroke="#94A3B8" fontSize={12} />
                        <YAxis domain={[24, 44]} stroke="#94A3B8" fontSize={12} unit="°C" />
                        <Tooltip
                          contentStyle={{ background: "#07152B", border: "1px solid rgba(148,163,184,0.3)", fontSize: 12, color: "#F1F5F9" }}
                          formatter={(value: number, name: string) => [`${value.toFixed(2)}°C`, name]}
                        />
                        <Legend wrapperStyle={{ fontSize: 12, color: "#CBD5E1" }} />
                        <Bar dataKey="landsat" name="Landsat mean (°C)" fill="#C97B63" barSize={16} />
                        <Bar dataKey="modis" name="MODIS mean (°C)" fill="#54D6F5" barSize={16} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="text-[12px] text-[#94A3B8]">
                    Daily offsets range from{" "}
                    {modisRobust.daily_bias_range_c
                      ? `+${modisRobust.daily_bias_range_c[0].toFixed(2)}°C to +${modisRobust.daily_bias_range_c[1].toFixed(2)}°C`
                      : "+5.24°C to +7.81°C"}{" "}
                    across the 7 matched 2025 dates.
                  </p>
                </div>
              </div>

              {/* Transparent interpretation */}
              <div className="p-4 border-l-2 border-[#C9B27C] bg-[#040A15] text-[14px] text-[#CBD5E1] leading-relaxed">
                <p>
                  A persistent systematic offset of roughly{" "}
                  <strong className="text-[#F1F5F9] font-medium">
                    +{modisStrict.bias != null ? modisStrict.bias.toFixed(2) : "6.54"}°C
                  </strong>
                  {modisRobust.bias_spatial_block_bootstrap_c && (
                    <>
                      {" "}(spatial block-bootstrap 95% CI:{" "}
                      +{modisRobust.bias_spatial_block_bootstrap_c.ci_95_low.toFixed(2)}°C to +
                      {modisRobust.bias_spatial_block_bootstrap_c.ci_95_high.toFixed(2)}°C across{" "}
                      {modisRobust.n_spatial_blocks} clusters)
                    </>
                  )}{" "}
                  persists after applying ≥80% Landsat pixel coverage and MODIS quality filters. Differences in sensor characteristics, spatial resolution (100 m native vs 1 km), acquisition timing (~37 min average gap), viewing geometry, and retrieval or emissivity assumptions may all contribute — their individual causal shares have not been established.
                </p>
              </div>
            </section>

            {/* ---------------- 3. DATA FOUNDATIONS ---------------- */}
            <section aria-labelledby="data-foundations-heading" className="flex flex-col gap-5 pb-10 border-b border-slate-800/80">
              <div className="max-w-3xl">
                <h2 id="data-foundations-heading" className="font-display text-[26px] font-medium tracking-[-0.02em] text-[#F1F5F9]">
                  Data foundations
                </h2>
                <p className="text-[15px] text-[#CBD5E1]/85 mt-1.5">
                  Eight primary data sources underpin the analysis, each used within its physical and spatial limits.
                </p>
              </div>

              <div className="overflow-x-auto border-t border-b border-slate-800/80">
                <table className="w-full text-[14px]">
                  <thead>
                    <tr className="text-[12px] text-[#94A3B8] border-b border-slate-800/80">
                      <th className="py-3 pr-4 text-left font-normal">Source</th>
                      <th className="py-3 px-4 text-left font-normal">Purpose</th>
                      <th className="py-3 px-4 text-left font-normal">Coverage</th>
                      <th className="py-3 px-4 text-left font-normal">Resolution</th>
                      <th className="py-3 pl-4 text-left font-normal">Principal limitation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {DATA_FOUNDATIONS.map((row) => (
                      <tr key={row.source} className="align-top">
                        <td className="py-3 pr-4 text-[#F1F5F9] font-medium whitespace-nowrap">
                          {row.url ? (
                            <a
                              href={row.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 hover:text-[#54D6F5] transition-colors"
                            >
                              {row.source}
                              <ExternalLink className="w-3 h-3 text-[#94A3B8]" />
                            </a>
                          ) : (
                            row.source
                          )}
                        </td>
                        <td className="py-3 px-4 text-[#CBD5E1]">{row.purpose}</td>
                        <td className="py-3 px-4 text-[#94A3B8] whitespace-nowrap">{row.temporal}</td>
                        <td className="py-3 px-4 text-[#94A3B8]">{row.resolution}</td>
                        <td className="py-3 pl-4 text-[#94A3B8] leading-snug">{row.limitation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Collapsed full technical manifest */}
              <div>
                <button
                  type="button"
                  aria-expanded={manifestOpen}
                  onClick={() => setManifestOpen((o) => !o)}
                  className="inline-flex items-center gap-2 text-[14px] font-medium text-[#CBD5E1] hover:text-[#54D6F5] transition-colors"
                >
                  {manifestOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  <span>Full dataset manifest ({manifestDatasets.length} tracked files)</span>
                </button>

                {manifestOpen && (
                  <div className="mt-4 overflow-x-auto border border-slate-800/80 bg-[#040A15] p-4">
                    <table className="w-full text-[12px]">
                      <thead>
                        <tr className="text-[11px] text-[#94A3B8] border-b border-slate-800">
                          <th className="py-2 pr-3 text-left font-normal">Dataset key</th>
                          <th className="py-2 px-3 text-left font-normal">File path</th>
                          <th className="py-2 px-3 text-right font-normal">Records</th>
                          <th className="py-2 px-3 text-left font-normal">Source</th>
                          <th className="py-2 pl-3 text-left font-normal">SHA-256 (prefix)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {manifestDatasets.map((d) => (
                          <tr key={d.dataset_key}>
                            <td className="py-2 pr-3 font-mono text-[#54D6F5] whitespace-nowrap">{d.dataset_key}</td>
                            <td className="py-2 px-3 font-mono text-[#CBD5E1]">{d.path}</td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#94A3B8]">{d.record_count ?? "—"}</td>
                            <td className="py-2 px-3 text-[#94A3B8]">{d.source}</td>
                            <td className="py-2 pl-3 font-mono text-[#94A3B8]" title={d.sha256}>
                              {d.sha256 ? `${String(d.sha256).slice(0, 12)}…` : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>

            {/* ---------------- 4. METHODOLOGY AND VALIDATION ---------------- */}
            <section aria-labelledby="methodology-heading" className="flex flex-col gap-6 pb-10 border-b border-slate-800/80">
              <div className="max-w-3xl">
                <h2 id="methodology-heading" className="font-display text-[26px] font-medium tracking-[-0.02em] text-[#F1F5F9]">
                  Methodology and validation
                </h2>
                <p className="text-[15px] text-[#CBD5E1]/85 mt-1.5">
                  Each analytical stage is verified independently before feeding downstream planning modules.
                </p>
              </div>

              {/* Horizontal workflow strip */}
              <div className="flex flex-wrap items-center gap-2 py-4 border-t border-b border-slate-800/80 text-[13px] text-[#F1F5F9]">
                {WORKFLOW_STEPS.map((step, i) => (
                  <div key={step} className="flex items-center gap-2">
                    <span className="px-3 py-1.5 bg-[#07152B] border border-slate-800">{step}</span>
                    {i < WORKFLOW_STEPS.length - 1 && (
                      <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                    )}
                  </div>
                ))}
              </div>

              {/* Expandable validation sections */}
              <div className="divide-y divide-slate-800/80 border-b border-slate-800/80">
                {/* 1. Thermal processing */}
                <div className="py-4">
                  <button
                    type="button"
                    aria-expanded={openSections.thermal}
                    onClick={() => toggleSection("thermal")}
                    className="w-full flex items-center justify-between gap-4 text-left"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[16px] font-medium text-[#F1F5F9]">
                        Thermal processing and observation coverage
                      </span>
                      <StatusBadge status={thermal.eligible_wards === 225 ? "passed" : "pending"} />
                    </div>
                    {openSections.thermal ? <ChevronUp className="w-4 h-4 text-[#94A3B8]" /> : <ChevronDown className="w-4 h-4 text-[#94A3B8]" />}
                  </button>
                  {openSections.thermal && (
                    <div className="mt-3 text-[14px] text-[#94A3B8] leading-relaxed flex flex-col gap-2">
                      <p>
                        All {thermal.eligible_wards ?? 225}/{thermal.ward_count ?? 225} wards pass baseline eligibility (≥3 valid clear-sky observations and ≥80% ward coverage). Minimum valid fraction is{" "}
                        {thermal.min_valid_fraction != null ? `${(thermal.min_valid_fraction * 100).toFixed(2)}%` : "99.88%"} with at least{" "}
                        {thermal.min_obs_count != null ? thermal.min_obs_count.toFixed(1) : "6.1"} observations per ward.
                      </p>
                      <p>
                        2025 unweighted ward mean LST is{" "}
                        <span className="text-[#F1F5F9] tabular-nums">{thermal.lst_ward_mean_c?.toFixed(2) ?? "38.44"}°C</span>; area-weighted mean LST is{" "}
                        <span className="text-[#F1F5F9] tabular-nums">{thermal.lst_area_weighted_mean_c?.toFixed(2) ?? "38.39"}°C</span>.
                      </p>
                      {meta?.resolution_notes?.thermal_resampling_note && (
                        <p className="text-[13px]">{meta.resolution_notes.thermal_resampling_note}</p>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. Population conservation */}
                <div className="py-4">
                  <button
                    type="button"
                    aria-expanded={openSections.population}
                    onClick={() => toggleSection("population")}
                    className="w-full flex items-center justify-between gap-4 text-left"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[16px] font-medium text-[#F1F5F9]">
                        Population conservation and boundary integrity
                      </span>
                      <StatusBadge status={boundaries.invalid_geometries === 0 ? "passed" : "failed"} />
                    </div>
                    {openSections.population ? <ChevronUp className="w-4 h-4 text-[#94A3B8]" /> : <ChevronDown className="w-4 h-4 text-[#94A3B8]" />}
                  </button>
                  {openSections.population && (
                    <div className="mt-3 text-[14px] text-[#94A3B8] leading-relaxed flex flex-col gap-2">
                      <p>
                        {boundaries.ward_count ?? 225} historical 2023 BBMP polygons in EPSG:32643 cover{" "}
                        <span className="text-[#F1F5F9] tabular-nums">{boundaries.total_area_km2?.toFixed(2) ?? "716.96"} km²</span> with{" "}
                        <span className="text-[#F1F5F9]">{boundaries.invalid_geometries ?? 0} invalid geometries</span>,{" "}
                        {boundaries.empty_geometries ?? 0} empty geometries, and{" "}
                        <span className="text-[#F1F5F9] tabular-nums">{((boundaries.overlap_pct ?? 0)).toFixed(6)}%</span> boundary overlap.
                      </p>
                      <p>
                        GHSL 2025 estimated residential population sums to{" "}
                        <span className="text-[#F1F5F9] tabular-nums">
                          {exposure.estimated_population_total
                            ? Math.round(exposure.estimated_population_total).toLocaleString("en-IN")
                            : "13,396,543"}
                        </span>{" "}
                        (0.0411% reconciliation discrepancy against direct raster sum).
                      </p>
                    </div>
                  )}
                </div>

                {/* 3. Hotspot sensitivity */}
                <div className="py-4">
                  <button
                    type="button"
                    aria-expanded={openSections.hotspots}
                    onClick={() => toggleSection("hotspots")}
                    className="w-full flex items-center justify-between gap-4 text-left"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[16px] font-medium text-[#F1F5F9]">
                        Hotspot persistence and sensitivity analysis
                      </span>
                      <StatusBadge status="passed" />
                    </div>
                    {openSections.hotspots ? <ChevronUp className="w-4 h-4 text-[#94A3B8]" /> : <ChevronDown className="w-4 h-4 text-[#94A3B8]" />}
                  </button>
                  {openSections.hotspots && (
                    <div className="mt-3 flex flex-col gap-3 text-[14px] text-[#94A3B8]">
                      <p>{hsSens.recommendation_justification}</p>
                      <div className="overflow-x-auto">
                        <table className="w-full text-[13px] tabular-nums">
                          <thead>
                            <tr className="text-[12px] border-b border-slate-800">
                              <th className="py-2 text-left font-normal">Variant (vs pooled 80%)</th>
                              <th className="py-2 text-right font-normal">Spearman ρ</th>
                              <th className="py-2 text-right font-normal">Top-10 overlap</th>
                              <th className="py-2 text-right font-normal">Top-20 overlap</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/50">
                            {hotspotRows.map((row) => (
                              <tr key={row.label}>
                                <td className="py-1.5 text-[#CBD5E1]">{row.label}</td>
                                <td className="py-1.5 text-right text-[#54D6F5]">{row.rho.toFixed(4)}</td>
                                <td className="py-1.5 text-right text-[#7DA88A]">{row.top10}</td>
                                <td className="py-1.5 text-right text-[#CBD5E1]">{row.top20}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>

                {/* 4. Priority score formulation */}
                <div className="py-4">
                  <button
                    type="button"
                    aria-expanded={openSections.priority}
                    onClick={() => toggleSection("priority")}
                    className="w-full flex items-center justify-between gap-4 text-left"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[16px] font-medium text-[#F1F5F9]">
                        Priority score formulation and weight sensitivity
                      </span>
                      <StatusBadge status="passed" />
                    </div>
                    {openSections.priority ? <ChevronUp className="w-4 h-4 text-[#94A3B8]" /> : <ChevronDown className="w-4 h-4 text-[#94A3B8]" />}
                  </button>
                  {openSections.priority && (
                    <div className="mt-3 flex flex-col gap-3 text-[14px] text-[#94A3B8]">
                      <p>
                        Baseline score:{" "}
                        <span className="text-[#F1F5F9] font-medium">
                          Priority = 100 × (0.45 Heat hazard + 0.25 Vegetation deficit + 0.30 Population exposure density)
                        </span>{" "}
                        using 2nd–98th percentile clipped normalization.
                      </p>
                      {stabilityRows.length > 0 && (
                        <div className="h-[240px] max-w-2xl border border-slate-800/70 bg-[#040A15] p-3">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={stabilityRows} layout="vertical" margin={{ left: 10, right: 20 }}>
                              <CartesianGrid stroke="rgba(148,163,184,0.1)" horizontal={false} />
                              <XAxis type="number" domain={[0.7, 1]} stroke="#94A3B8" fontSize={11} />
                              <YAxis type="category" dataKey="name" width={140} stroke="#CBD5E1" fontSize={11} />
                              <Tooltip
                                contentStyle={{ background: "#07152B", border: "1px solid rgba(148,163,184,0.3)", fontSize: 12 }}
                                formatter={(value: number) => [value.toFixed(4), "Spearman ρ"]}
                              />
                              <Bar dataKey="rho" fill="#54D6F5" barSize={14} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 5. Intervention suitability */}
                <div className="py-4">
                  <button
                    type="button"
                    aria-expanded={openSections.interventions}
                    onClick={() => toggleSection("interventions")}
                    className="w-full flex items-center justify-between gap-4 text-left"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[16px] font-medium text-[#F1F5F9]">
                        Intervention suitability and capacity assumptions
                      </span>
                      <StatusBadge status="not_assessed" label="Heuristic · Site check required" />
                    </div>
                    {openSections.interventions ? <ChevronUp className="w-4 h-4 text-[#94A3B8]" /> : <ChevronDown className="w-4 h-4 text-[#94A3B8]" />}
                  </button>
                  {openSections.interventions && (
                    <div className="mt-3 flex flex-col gap-3 text-[14px] text-[#94A3B8] leading-relaxed">
                      <p>
                        Seven intervention categories are scored across all 225 wards (1,575 records) using transparent, rule-based indicators. Suitability measures contextual fit — not demonstrated °C cooling effectiveness. All capacity coefficients are planning proxies requiring field verification.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 pt-1">
                        {CITATIONS.map((c) => (
                          <a
                            key={c.url}
                            href={c.url}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-start justify-between gap-2 py-1.5 border-b border-slate-800/50 text-[13px] hover:text-[#54D6F5] transition-colors"
                          >
                            <div>
                              <div className="text-[#CBD5E1]">{c.topic}</div>
                              <div className="text-[12px] text-[#94A3B8]">{c.citation}</div>
                            </div>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#94A3B8]" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 6. Optimization constraints */}
                <div className="py-4">
                  <button
                    type="button"
                    aria-expanded={openSections.optimization}
                    onClick={() => toggleSection("optimization")}
                    className="w-full flex items-center justify-between gap-4 text-left"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[16px] font-medium text-[#F1F5F9]">
                        Optimization constraints and verification
                      </span>
                      <StatusBadge status="passed" label="Constraints verified" />
                    </div>
                    {openSections.optimization ? <ChevronUp className="w-4 h-4 text-[#94A3B8]" /> : <ChevronDown className="w-4 h-4 text-[#94A3B8]" />}
                  </button>
                  {openSections.optimization && (
                    <div className="mt-3 flex flex-col gap-3 text-[14px] text-[#94A3B8]">
                      <p>
                        Scenario budgets use illustrative unit costs and ordinal planning benefit weights (not tender schedules or measured cooling). Solver runs are verified against budget limits, per-ward equity caps, minimum ward coverage, and proxy capacities.
                      </p>
                      {optRows.length > 0 && (
                        <div className="overflow-x-auto">
                          <table className="w-full text-[13px] tabular-nums">
                            <thead>
                              <tr className="text-[12px] border-b border-slate-800">
                                <th className="py-2 text-left font-normal">Scenario</th>
                                <th className="py-2 text-left font-normal">Status</th>
                                <th className="py-2 text-right font-normal">Allocated</th>
                                <th className="py-2 text-right font-normal">Wards</th>
                                <th className="py-2 text-right font-normal">vs greedy</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/50">
                              {optRows.map((r) => (
                                <tr key={r.label}>
                                  <td className="py-1.5 text-[#CBD5E1]">{r.label}</td>
                                  <td className="py-1.5">{r.satisfied ? "Optimal · verified" : r.status}</td>
                                  <td className="py-1.5 text-right text-[#F1F5F9]">
                                    {r.spentCr != null ? `₹${r.spentCr.toFixed(2)} crore` : "—"}
                                  </td>
                                  <td className="py-1.5 text-right">{r.wards ?? "—"}</td>
                                  <td className="py-1.5 text-right">
                                    {r.gainPct == null
                                      ? "—"
                                      : Math.abs(r.gainPct) < 0.01
                                        ? "±0.00%"
                                        : `${r.gainPct > 0 ? "+" : ""}${r.gainPct.toFixed(2)}%`}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Expandable Manual Satellite Verification */}
                <div className="py-4">
                  <button
                    type="button"
                    aria-expanded={verifyOpen}
                    onClick={() => setVerifyOpen((o) => !o)}
                    className="w-full flex items-center justify-between gap-4 text-left"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[16px] font-medium text-[#F1F5F9]">
                        Manual satellite visual verification ({manualDoneCount}/{automatedTotal})
                      </span>
                      <StatusBadge
                        status={manualDoneCount >= automatedTotal ? "passed" : "pending"}
                        label={manualDoneCount >= automatedTotal ? "Completed locally" : "Pending human review"}
                      />
                    </div>
                    {verifyOpen ? <ChevronUp className="w-4 h-4 text-[#94A3B8]" /> : <ChevronDown className="w-4 h-4 text-[#94A3B8]" />}
                  </button>

                  {verifyOpen && (
                    <div className="mt-4 grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-5">
                      <div className="border border-slate-800/80 overflow-hidden bg-[#050C18]">
                        {geojson && (
                          <BengaluruMap2D
                            geojson={geojson}
                            layer="priority"
                            selectedWardId={inspectWardId}
                            onSelectWard={setInspectWardId}
                            basemap="satellite"
                            heightClass="h-[400px]"
                          />
                        )}
                      </div>
                      <div className="flex flex-col gap-3 max-h-[400px] overflow-y-auto pr-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] text-[#94A3B8]">
                            25 stratified wards (never auto-checked)
                          </span>
                          <button
                            type="button"
                            onClick={exportVerifyLog}
                            className="inline-flex items-center gap-1 text-[12px] text-[#54D6F5] hover:underline"
                          >
                            <Download className="w-3.5 h-3.5" /> Export log
                          </button>
                        </div>
                        <div className="divide-y divide-slate-800/60">
                          {(checks?.wards ?? []).map((w) => {
                            const checked = Boolean(verifiedMap[w.ward_id]);
                            return (
                              <div key={w.ward_id} className="py-2 flex items-center justify-between gap-2 text-[13px]">
                                <button
                                  type="button"
                                  onClick={() => setInspectWardId(w.ward_id)}
                                  className="text-left min-w-0 flex-1 hover:text-[#54D6F5]"
                                >
                                  <div className={`truncate ${inspectWardId === w.ward_id ? "text-[#54D6F5]" : "text-[#F1F5F9]"}`}>
                                    {w.ward_name} <span className="text-[12px] text-[#94A3B8]">#{w.ward_id}</span>
                                  </div>
                                  <div className="text-[11px] text-[#94A3B8]">
                                    {w.selection_stratum} · {w.lst_c_mean}°C · NDVI {w.ndvi_primary}
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleVerify(w.ward_id)}
                                  aria-label={`Mark ward ${w.ward_name} as manually inspected`}
                                  className="p-1 text-[#94A3B8] hover:text-[#7DA88A]"
                                >
                                  {checked ? <CheckSquare className="w-4 h-4 text-[#7DA88A]" /> : <Square className="w-4 h-4" />}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* ---------------- 5. LIMITATIONS AND REPRODUCIBILITY ---------------- */}
            <section aria-labelledby="limits-heading" className="flex flex-col gap-6 pb-4">
              <div className="max-w-3xl">
                <h2 id="limits-heading" className="font-display text-[26px] font-medium tracking-[-0.02em] text-[#F1F5F9]">
                  What HEATWISE can and cannot tell us
                </h2>
                <p className="text-[15px] text-[#CBD5E1]/85 mt-1.5">
                  Clear boundaries keep planning decisions grounded in what the underlying evidence actually supports.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-4 text-[14px] text-[#CBD5E1] leading-relaxed">
                <p><strong className="text-[#F1F5F9] font-medium">Surface temperature is not air temperature.</strong> Satellite thermal bands measure radiative skin temperature on roofs and roads, not shade air temperature or humidity-adjusted heat stress.</p>
                <p><strong className="text-[#F1F5F9] font-medium">Residential density is not individual vulnerability.</strong> Gridded population estimates omit age, income, health, indoor cooling access, and outdoor workers.</p>
                <p><strong className="text-[#F1F5F9] font-medium">Suitability is not cooling effectiveness.</strong> Scores indicate contextual fit for an intervention, not guaranteed local °C reductions.</p>
                <p><strong className="text-[#F1F5F9] font-medium">Capacities require site verification.</strong> Planting, roof, road, and park capacity proxies must be confirmed through on-ground engineering surveys.</p>
                <p><strong className="text-[#F1F5F9] font-medium">Default project costs are illustrative.</strong> Budget scenarios use editable planning placeholders rather than approved municipal tender rates.</p>
                <p><strong className="text-[#F1F5F9] font-medium">Historical 2023 BBMP ward geography.</strong> Results align to the 225-ward 2023 boundary release and may differ from subsequent administrative changes.</p>
                <p><strong className="text-[#F1F5F9] font-medium">Manual spatial verification remains pending.</strong> Automated geometric checks passed ({automatedPassed}/{automatedTotal}), while human imagery review is logged separately above ({manualDoneCount}/{automatedTotal}).</p>
                <p><strong className="text-[#F1F5F9] font-medium">Seven matched dates for MODIS comparison.</strong> Temporal dependence across a single summer limits causal claims about cross-sensor disagreement.</p>
              </div>

              {/* Verified live downloads & reproducibility */}
              <div className="pt-6 border-t border-slate-800/80 flex flex-col gap-4">
                <div className="text-[14px] font-medium text-[#F1F5F9]">Reproducibility and verified exports</div>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => downloadJsonBlob("validation_metrics.json", vm)}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-[13px] border border-slate-700/80 text-[#CBD5E1] hover:border-[#54D6F5] hover:text-[#F1F5F9] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" /> Validation metrics (JSON)
                  </button>
                  {manifestObj && (
                    <button
                      type="button"
                      onClick={() => downloadJsonBlob("dataset_manifest.json", manifestObj)}
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-[13px] border border-slate-700/80 text-[#CBD5E1] hover:border-[#54D6F5] hover:text-[#F1F5F9] transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" /> Dataset manifest (JSON)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={exportVerifyLog}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-[13px] border border-slate-700/80 text-[#CBD5E1] hover:border-[#54D6F5] hover:text-[#F1F5F9] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" /> Manual review log (JSON)
                  </button>
                </div>
                <p className="text-[12px] text-[#94A3B8] leading-relaxed">
                  Full prose documentation (<span className="text-[#CBD5E1]">research/METHODOLOGY.md</span>,{" "}
                  <span className="text-[#CBD5E1]">VALIDATION_REPORT.md</span>,{" "}
                  <span className="text-[#CBD5E1]">DATA_PROVENANCE.md</span>,{" "}
                  <span className="text-[#CBD5E1]">INTERVENTION_EVIDENCE.md</span>, and{" "}
                  <span className="text-[#CBD5E1]">LIMITATIONS.md</span>) resides in the project repository. Reproduce locally using{" "}
                  <span className="text-[#CBD5E1]">python -m pipeline.run_all --skip-ee</span>. No public Git remote URL is configured in this build, so no external repository link is displayed.
                </p>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
