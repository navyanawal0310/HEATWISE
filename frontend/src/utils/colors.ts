import type { LayerKey, WardFeatureProperties } from "@/types/api";

export interface LayerSpec {
  key: LayerKey;
  label: string;
  shortLabel: string;
  unit: string;
  min: number;
  max: number;
  stops: Array<[number, string]>;
  description: string;
  extrusionNote: string;
  ticks: string[];
}

export const LAYER_SPECS: Record<LayerKey, LayerSpec> = {
  priority: {
    key: "priority",
    label: "Composite Priority Score",
    shortLabel: "Priority",
    unit: "0–100 index",
    min: 10,
    max: 95,
    stops: [
      [10, "#0E3468"],
      [35, "#1E6091"],
      [50, "#54D6F5"],
      [62, "#FACC15"],
      [75, "#F97316"],
      [95, "#DC2626"],
    ],
    description: "Provisional P = 100 × (0.45H + 0.25V + 0.30E); not a medical risk score.",
    extrusionNote: "Extrusion encodes normalized priority index (analytical, not building height).",
    ticks: ["≤20", "40", "55", "70", "≥90"],
  },
  thermal: {
    key: "thermal",
    label: "Seasonal Mean LST (2025)",
    shortLabel: "Thermal LST",
    unit: "°C (surface)",
    min: 35.8,
    max: 40.8,
    stops: [
      [35.8, "#0F3D6E"],
      [37.0, "#1D7896"],
      [38.0, "#54D6F5"],
      [38.8, "#FACC15"],
      [39.8, "#F97316"],
      [40.8, "#DC2626"],
    ],
    description: "Landsat 8/9 C2 L2SP median daytime skin temperature (100 m native, ward mean).",
    extrusionNote: "Extrusion encodes normalized seasonal LST relative to citywide range.",
    ticks: ["35.8°", "37.0°", "38.3°", "39.5°", "40.8°"],
  },
  vegetation: {
    key: "vegetation",
    label: "Sentinel-2 NDVI (2025)",
    shortLabel: "Vegetation",
    unit: "NDVI",
    min: 0.08,
    max: 0.48,
    stops: [
      [0.08, "#991B1B"],
      [0.16, "#F97316"],
      [0.24, "#FACC15"],
      [0.34, "#4ADE80"],
      [0.48, "#15803D"],
    ],
    description: "Cloud/shadow-masked Sentinel-2 SR seasonal median NDVI (higher = greener).",
    extrusionNote: "Extrusion encodes vegetation deficit (1 − NDVI); taller = less canopy.",
    ticks: ["0.08", "0.18", "0.28", "0.38", "0.48"],
  },
  population: {
    key: "population",
    label: "Residential Density (2025)",
    shortLabel: "Exposure",
    unit: "persons/km²",
    min: 0,
    max: 85000,
    stops: [
      [0, "#0A2540"],
      [12000, "#1D4E89"],
      [30000, "#54D6F5"],
      [52000, "#FACC15"],
      [70000, "#F97316"],
      [85000, "#DC2626"],
    ],
    description: "GHSL 2025 residential exposure proxy (not individual vulnerability).",
    extrusionNote: "Extrusion encodes normalized residential population density.",
    ticks: ["0", "20k", "40k", "60k", "85k+"],
  },
  hotspot: {
    key: "hotspot",
    label: "Hotspot Persistence (2022–26)",
    shortLabel: "Hotspots",
    unit: "% scenes ≥ P90",
    min: 0,
    max: 37,
    stops: [
      [0, "#0C2D57"],
      [5, "#1E6091"],
      [12, "#54D6F5"],
      [20, "#FACC15"],
      [28, "#F97316"],
      [37, "#DC2626"],
    ],
    description: "Pooled share of 31 clear scenes (≥80% cov.) where pixels exceeded citywide P90 LST.",
    extrusionNote: "Extrusion encodes 5-summer hotspot persistence percentage.",
    ticks: ["0%", "9%", "18%", "27%", "37%"],
  },
};

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const to = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function interpolateColor(value: number, stops: Array<[number, string]>): string {
  if (!Number.isFinite(value)) return "#1E293B";
  if (value <= stops[0][0]) return stops[0][1];
  const last = stops[stops.length - 1];
  if (value >= last[0]) return last[1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [v0, c0] = stops[i];
    const [v1, c1] = stops[i + 1];
    if (value >= v0 && value <= v1) {
      const t = (value - v0) / Math.max(1e-9, v1 - v0);
      const [r0, g0, b0] = hexToRgb(c0);
      const [r1, g1, b1] = hexToRgb(c1);
      return rgbToHex(r0 + (r1 - r0) * t, g0 + (g1 - g0) * t, b0 + (b1 - b0) * t);
    }
  }
  return last[1];
}

export function getMetricValue(props: WardFeatureProperties, layer: LayerKey): number {
  switch (layer) {
    case "priority":
      return Number(props.priority_score ?? 0);
    case "thermal":
      return Number(props.LST_C_mean ?? 0);
    case "vegetation":
      return Number(props.ndvi_primary ?? props.NDVI_mean ?? 0);
    case "population":
      return Number(props.population_density ?? 0);
    case "hotspot":
      return Number(props.hotspot_persistence_pct ?? 0);
  }
}

export function getNormalizedHeight(props: WardFeatureProperties, layer: LayerKey): number {
  const spec = LAYER_SPECS[layer];
  const v = getMetricValue(props, layer);
  let t = (v - spec.min) / Math.max(1e-9, spec.max - spec.min);
  if (layer === "vegetation") t = 1 - t; // taller = greater vegetation deficit
  return Math.max(0.04, Math.min(1.0, t));
}

export function categoryBadgeClass(cat?: string | null): string {
  switch ((cat || "").toLowerCase()) {
    case "critical":
      return "text-[#FCA5A5] border-[#DC2626]/50 bg-[#DC2626]/15";
    case "high":
      return "text-[#FDBA74] border-[#F97316]/50 bg-[#F97316]/15";
    case "moderate":
      return "text-[#FDE047] border-[#FACC15]/45 bg-[#FACC15]/12";
    default:
      return "text-[#54D6F5] border-[#54D6F5]/40 bg-[#54D6F5]/10";
  }
}

export function buildLinearGradient(stops: Array<[number, string]>): string {
  const lo = stops[0][0];
  const hi = stops[stops.length - 1][0];
  const parts = stops.map(([v, c]) => `${c} ${(((v - lo) / Math.max(1e-9, hi - lo)) * 100).toFixed(1)}%`);
  return `linear-gradient(to right, ${parts.join(", ")})`;
}
