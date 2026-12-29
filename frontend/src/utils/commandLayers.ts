import type { LayerKey, WardFeatureProperties, WardSummary } from "@/types/api";

export const MISSING_DATA_COLOR = "#26303D";

export interface CommandLayerSpec {
  key: LayerKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  stops: Array<[number, string]>;
  ticks: string[];
  invertHeight?: boolean;
  descendingRank: boolean;
  summary: string;
  scientificNote: string;
  colorMeaning: string;
  extrusionMeaning: string;
  missingMeaning: string;
  formatValue: (value: number | null) => string;
  binLabels: string[];
  binThresholds: number[]; // length = binLabels.length - 1
  chartColor: string;
}

export const COMMAND_LAYER_ORDER: LayerKey[] = [
  "priority",
  "thermal",
  "vegetation",
  "population",
  "hotspot",
];

/**
 * Restrained, scientifically appropriate sequential color scales for Command Centre.
 * Designed to avoid oversaturated rainbow gradients while preserving clear perceptual ordering.
 */
export const COMMAND_LAYER_SPECS: Record<LayerKey, CommandLayerSpec> = {
  priority: {
    key: "priority",
    label: "Intervention priority",
    unit: "0–100 index",
    min: 10,
    max: 95,
    stops: [
      [10, "#12263F"],
      [35, "#274C77"],
      [52, "#6B8EAE"],
      [65, "#D9A05B"],
      [78, "#C85A32"],
      [95, "#9E2A2B"],
    ],
    ticks: ["10", "35", "55", "75", "95+"],
    descendingRank: true,
    summary:
      "Combines surface heat, vegetation deficit, and residential population density into a single planning score. Higher values highlight wards where elevated heat and exposure overlap.",
    scientificNote:
      "Priority score is a provisional planning index — not a measured temperature or medical risk score.",
    colorMeaning: "Color shows priority score (0–100).",
    extrusionMeaning: "Height mirrors normalized priority — not building height.",
    missingMeaning: "No data",
    formatValue: (v) => (v == null || !Number.isFinite(v) ? "No data" : `${v.toFixed(1)} / 100`),
    binLabels: ["0–25", "25–40", "40–55", "55–70", "70–85", "85+"],
    binThresholds: [25, 40, 55, 70, 85],
    chartColor: "#C85A32",
  },
  thermal: {
    key: "thermal",
    label: "Surface temperature",
    unit: "°C (surface)",
    min: 35.8,
    max: 40.8,
    stops: [
      [35.8, "#1B365D"],
      [37.2, "#456990"],
      [38.2, "#D4B483"],
      [39.2, "#D97736"],
      [40.0, "#B33A2E"],
      [40.8, "#7C1D1A"],
    ],
    ticks: ["35.8°", "37.0°", "38.3°", "39.5°", "40.8°"],
    descendingRank: true,
    summary:
      "Median daytime land surface temperature across March–May 2025, aggregated from Landsat 8/9 imagery (100 m native thermal resolution) to each ward.",
    scientificNote:
      "Measures ground and roof radiative skin temperature — not 2 m sheltered air temperature.",
    colorMeaning: "Color shows mean ward surface temperature (°C).",
    extrusionMeaning: "Height scales with surface temperature — not building height.",
    missingMeaning: "No data",
    formatValue: (v) => (v == null || !Number.isFinite(v) ? "No data" : `${v.toFixed(2)}°C`),
    binLabels: ["<37°", "37–38°", "38–39°", "39–40°", "≥40°"],
    binThresholds: [37, 38, 39, 40],
    chartColor: "#D97736",
  },
  vegetation: {
    key: "vegetation",
    label: "Vegetation",
    unit: "NDVI index",
    min: 0.08,
    max: 0.48,
    stops: [
      [0.08, "#5C4033"],
      [0.16, "#856E52"],
      [0.24, "#8CA884"],
      [0.34, "#4E8A63"],
      [0.48, "#1F6040"],
    ],
    ticks: ["0.08", "0.18", "0.28", "0.38", "0.48"],
    invertHeight: true,
    descendingRank: false, // Lowest vegetation highlighted first as highest deficit
    summary:
      "Normalized Difference Vegetation Index (NDVI) from cloud-masked Sentinel-2 imagery (March–May 2025). Lower values indicate sparser tree canopy and green cover.",
    scientificNote:
      "Top wards below are ranked from lowest to highest vegetation cover to highlight canopy gaps.",
    colorMeaning: "Color shows vegetation index (green = denser canopy).",
    extrusionMeaning: "Height shows vegetation deficit — taller means less green cover.",
    missingMeaning: "No data",
    formatValue: (v) => (v == null || !Number.isFinite(v) ? "No data" : v.toFixed(3)),
    binLabels: ["<0.15", "0.15–.22", "0.22–.29", "0.29–.36", "≥0.36"],
    binThresholds: [0.15, 0.22, 0.29, 0.36],
    chartColor: "#4E8A63",
  },
  population: {
    key: "population",
    label: "Population density",
    unit: "residents/km²",
    min: 0,
    max: 85000,
    stops: [
      [0, "#0D1F33"],
      [15000, "#1D3F61"],
      [35000, "#3A6F96"],
      [58000, "#6FA8C8"],
      [85000, "#A9D6E5"],
    ],
    ticks: ["0", "20k", "40k", "60k", "85k+"],
    descendingRank: true,
    summary:
      "Modeled 2025 residential population density from the Global Human Settlement Layer (GHSL), indicating how many people live within each square kilometre.",
    scientificNote:
      "Represents residential exposure only — not individual heat vulnerability, income, or daytime workers.",
    colorMeaning: "Color shows estimated residents per km².",
    extrusionMeaning: "Height scales with residential density — not building height.",
    missingMeaning: "No data",
    formatValue: (v) =>
      v == null || !Number.isFinite(v)
        ? "No data"
        : `${Math.round(v).toLocaleString("en-IN")} / km²`,
    binLabels: ["<15k", "15–30k", "30–45k", "45–60k", "≥60k"],
    binThresholds: [15000, 30000, 45000, 60000],
    chartColor: "#6FA8C8",
  },
  hotspot: {
    key: "hotspot",
    label: "Persistent hotspots",
    unit: "% of scenes",
    min: 0,
    max: 37,
    stops: [
      [0, "#102136"],
      [6, "#2F3E5C"],
      [14, "#8F6558"],
      [24, "#C97A40"],
      [37, "#A63429"],
    ],
    ticks: ["0%", "9%", "18%", "27%", "37%"],
    descendingRank: true,
    summary:
      "Share of 31 clear summer scenes (2022–2026, ≥80% citywide coverage) where a ward's surface temperature ranked in the city's hottest 10%.",
    scientificNote:
      "Captures recurring heat intensity over five summers — independent of how many residents live there.",
    colorMeaning: "Color shows percentage of summers/scenes in top 10% heat.",
    extrusionMeaning: "Height scales with hotspot persistence — not building height.",
    missingMeaning: "No data",
    formatValue: (v) => (v == null || !Number.isFinite(v) ? "No data" : `${v.toFixed(1)}%`),
    binLabels: ["0–5%", "5–10%", "10–15%", "15–25%", "≥25%"],
    binThresholds: [5, 10, 15, 25],
    chartColor: "#C97A40",
  },
};

export function getCommandMetricFromProps(
  props: WardFeatureProperties,
  layer: LayerKey
): number | null {
  const raw =
    layer === "priority"
      ? props.priority_score
      : layer === "thermal"
        ? props.LST_C_mean
        : layer === "vegetation"
          ? props.ndvi_primary ?? props.NDVI_mean
          : layer === "population"
            ? props.population_density
            : props.hotspot_persistence_pct;
  if (raw == null) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

export function getCommandMetricFromSummary(
  ward: WardSummary,
  layer: LayerKey
): number | null {
  const raw =
    layer === "priority"
      ? ward.priority_score
      : layer === "thermal"
        ? ward.lst_c_mean
        : layer === "vegetation"
          ? ward.ndvi_primary
          : layer === "population"
            ? ward.population_density
            : ward.hotspot_persistence_pct;
  if (raw == null) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

export function buildLayerDistribution(wards: WardSummary[], layer: LayerKey) {
  const spec = COMMAND_LAYER_SPECS[layer];
  const counts = spec.binLabels.map(() => 0);
  let missing = 0;

  for (const w of wards) {
    const v = getCommandMetricFromSummary(w, layer);
    if (v == null) {
      missing += 1;
      continue;
    }
    let idx = spec.binThresholds.length;
    for (let i = 0; i < spec.binThresholds.length; i++) {
      if (v < spec.binThresholds[i]) {
        idx = i;
        break;
      }
    }
    counts[idx] += 1;
  }

  return {
    bins: spec.binLabels.map((label, i) => ({ label, count: counts[i] })),
    missing,
  };
}

export function buildWardExplanation(
  ward: WardSummary,
  layer: LayerKey,
  rank: number | null,
  total: number
): string {
  const lst = ward.lst_c_mean != null ? `${ward.lst_c_mean.toFixed(1)}°C surface temperature` : "unavailable temperature";
  const ndvi = ward.ndvi_primary != null ? `vegetation index ${ward.ndvi_primary.toFixed(2)}` : "unavailable vegetation data";
  const pop = ward.population_density != null ? `${Math.round(ward.population_density).toLocaleString("en-IN")} residents/km²` : "unavailable population data";
  const hs = ward.hotspot_persistence_pct != null ? `${ward.hotspot_persistence_pct.toFixed(1)}% of clear scenes in the hottest decile` : "unavailable hotspot history";

  if (layer === "priority") {
    return `${ward.ward_name} ranks ${rank ? `#${rank} of ${total}` : "unranked"} for intervention priority because it pairs ${lst} with ${ndvi} and ${pop}.`;
  }
  if (layer === "thermal") {
    return `In March–May 2025, ${ward.ward_name} recorded a ward mean of ${lst} (ranking ${rank ? `#${rank} of ${total}` : "unranked"} warmest). Over 2022–2026, it appeared in the hottest decile in ${hs}.`;
  }
  if (layer === "vegetation") {
    return `${ward.ward_name} has a Sentinel-2 seasonal median ${ndvi} (${rank ? `#${rank} lowest canopy of ${total}` : "unranked"}), alongside ${lst} and ${pop}.`;
  }
  if (layer === "population") {
    return `An estimated ${pop} live in ${ward.ward_name} (${rank ? `#${rank} densest of ${total}` : "unranked"}), meaning local surface heat (${lst}) affects a larger residential concentration.`;
  }
  return `Across 2022–2026 summer scenes, ${ward.ward_name} fell in Bengaluru's hottest 10% in ${hs} (${rank ? `#${rank} most persistent of ${total}` : "unranked"}), with ${pop}.`;
}
