import type {
  AllHistoryResponse,
  AllInterventionsResponse,
  HotspotsResponse,
  MetadataResponse,
  SpatialChecksResponse,
  ValidationResponse,
  WardDetailResponse,
  WardGeoJSON,
  WardHistoryResponse,
  WardInterventionsResponse,
  WardSummary,
} from "@/types/api";

// Matches pipeline.config.PIPELINE_VERSION; bump when regenerating public/data/
export const STATIC_DATA_VERSION = "2.0.0";

const STATIC_BASE = "/data";

interface CompactInterventionRecord {
  w: number;
  n: string;
  pr: number;
  ps: number;
  t: string;
  s: number;
  r: number;
  c: number;
  rat: string;
  ind: string;
}

interface CompactInterventionsFile {
  schema: "compact_interventions_v1";
  intervention_types: string[];
  record_count: number;
  disclaimer: string;
  meta: Record<
    string,
    {
      intervention_name: string;
      capacity_unit: string;
      capacity_is_proxy: boolean;
      constraints: string;
      evidence_quality: string;
      uncertainty_level: string;
      site_feasibility_required: boolean;
      literature_source: string;
      cooling_effectiveness_note: string;
    }
  >;
  records: CompactInterventionRecord[];
}

// Shared in-memory promise cache across all routes to prevent duplicate fetches & parses
const jsonPromiseCache = new Map<string, Promise<unknown>>();
let hydratedInterventionsPromise: Promise<AllInterventionsResponse> | null = null;

function fetchStaticJson<T>(filename: string): Promise<T> {
  const existing = jsonPromiseCache.get(filename);
  if (existing) return existing as Promise<T>;

  const url = `${STATIC_BASE}/${filename}?v=${STATIC_DATA_VERSION}`;
  const promise = fetch(url, { cache: "force-cache" })
    .then((res) => {
      if (!res.ok) {
        throw new Error(`Failed to load static dataset ${filename} (${res.status})`);
      }
      return res.json() as Promise<T>;
    })
    .catch((err) => {
      jsonPromiseCache.delete(filename);
      throw err;
    });

  jsonPromiseCache.set(filename, promise);
  return promise;
}

export function clearStaticDataCache(): void {
  jsonPromiseCache.clear();
  hydratedInterventionsPromise = null;
}

export const staticData = {
  metadata: () => fetchStaticJson<MetadataResponse>("metadata.json"),
  wards: () => fetchStaticJson<WardSummary[]>("wards.json"),
  wardDetailsMap: () => fetchStaticJson<Record<string, WardDetailResponse>>("ward_details.json"),
  wardDetail: async (wardId: number): Promise<WardDetailResponse> => {
    const map = await staticData.wardDetailsMap();
    const entry = map[String(wardId)];
    if (!entry) throw new Error(`Ward ${wardId} not found in static dataset.`);
    return entry;
  },
  allHistory: () => fetchStaticJson<AllHistoryResponse>("history.json"),
  wardHistory: async (wardId: number): Promise<WardHistoryResponse> => {
    const all = await staticData.allHistory();
    const rows = all.records
      .filter((r) => r.ward_id === wardId)
      .sort((a, b) => a.year - b.year);
    const name = rows[0]?.ward_name ?? `Ward ${wardId}`;
    return {
      ward_id: wardId,
      ward_name: name,
      records: rows.map((r) => ({
        year: r.year,
        lst_c: r.LST_C ?? null,
        ndvi: r.NDVI ?? null,
        obs_count: r.OBS_COUNT ?? null,
        valid_fraction: r.VALID_FRACTION ?? null,
        eligible: r.eligible ?? null,
        scene_count_year: (r as { scene_count_year?: number | null }).scene_count_year ?? null,
      })),
      era5_regional_context: all.era5_regional_context,
    };
  },
  allInterventions: (interventionType?: string): Promise<AllInterventionsResponse> => {
    if (!hydratedInterventionsPromise) {
      hydratedInterventionsPromise = fetchStaticJson<CompactInterventionsFile>("interventions.json")
        .then((file) => {
          const records = file.records.map((r) => {
            const m = file.meta[r.t];
            return {
              ward_id: r.w,
              ward_name: r.n,
              priority_rank: r.pr,
              priority_score: r.ps,
              intervention_type: r.t,
              intervention_name: m.intervention_name,
              suitability_score: r.s,
              ward_intervention_rank: r.r,
              capacity_proxy: r.c,
              capacity_unit: m.capacity_unit,
              capacity_is_proxy: m.capacity_is_proxy,
              supporting_indicators_json: r.ind,
              constraints: m.constraints,
              rationale: r.rat,
              evidence_quality: m.evidence_quality,
              uncertainty_level: m.uncertainty_level,
              site_feasibility_required: m.site_feasibility_required,
              literature_source: m.literature_source,
              cooling_effectiveness_note: m.cooling_effectiveness_note,
            };
          });
          return {
            intervention_types: file.intervention_types,
            record_count: file.record_count,
            disclaimer: file.disclaimer,
            records,
          };
        })
        .catch((err) => {
          hydratedInterventionsPromise = null;
          throw err;
        });
    }
    if (!interventionType) return hydratedInterventionsPromise;
    return hydratedInterventionsPromise.then((all) => {
      const filtered = all.records
        .filter((r) => r.intervention_type === interventionType)
        .sort((a, b) => b.suitability_score - a.suitability_score);
      return {
        ...all,
        record_count: filtered.length,
        records: filtered,
      };
    });
  },
  wardInterventions: async (wardId: number): Promise<WardInterventionsResponse> => {
    const all = await staticData.allInterventions();
    const rows = all.records
      .filter((r) => r.ward_id === wardId)
      .sort((a, b) => b.suitability_score - a.suitability_score);
    if (!rows.length) throw new Error(`No interventions found for ward ${wardId}.`);
    return {
      ward_id: wardId,
      ward_name: rows[0].ward_name,
      priority_rank: rows[0].priority_rank,
      priority_score: rows[0].priority_score,
      disclaimer: all.disclaimer,
      interventions: rows.map((r) => {
        let ind: Record<string, any> = {};
        try {
          ind = r.supporting_indicators_json ? JSON.parse(r.supporting_indicators_json) : {};
        } catch {
          ind = {};
        }
        return {
          intervention_type: r.intervention_type,
          intervention_name: r.intervention_name,
          suitability_score: r.suitability_score,
          ward_intervention_rank: r.ward_intervention_rank,
          capacity_proxy: r.capacity_proxy,
          capacity_unit: r.capacity_unit,
          capacity_is_proxy: r.capacity_is_proxy,
          supporting_indicators: ind,
          constraints: r.constraints,
          rationale: r.rationale,
          evidence_quality: r.evidence_quality,
          uncertainty_level: r.uncertainty_level,
          site_feasibility_required: r.site_feasibility_required,
          literature_source: r.literature_source,
          cooling_effectiveness_note: r.cooling_effectiveness_note,
        };
      }),
    };
  },
  hotspots: () => fetchStaticJson<HotspotsResponse>("hotspots.json"),
  validation: () => fetchStaticJson<ValidationResponse>("validation.json"),
  spatialChecks: () => fetchStaticJson<SpatialChecksResponse>("spatial_checks.json"),
  geojsonMap: () => fetchStaticJson<WardGeoJSON>("wards_geo.json"),
  geojson3D: () => fetchStaticJson<WardGeoJSON>("wards_geo_3d.json"),
  demoOptimization100Cr: () =>
    fetchStaticJson<import("@/types/api").OptimizeResponse & {
      cost_assumptions_lakh_per_unit?: Record<string, number>;
      snapshot_source?: string;
    }>("demo_optimization_100cr.json"),
};
