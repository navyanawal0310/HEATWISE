export type LayerKey =
  | "priority"
  | "thermal"
  | "vegetation"
  | "population"
  | "hotspot";

export interface HealthResponse {
  status: string;
  service: string;
  pipeline_version: string;
  data_ready: boolean;
  wards_loaded: number;
  available_datasets: Record<string, boolean>;
}

export interface MetadataResponse {
  project_code: string;
  project_title: string;
  pipeline_version: string;
  study_area: string;
  analytical_crs: string;
  baseline_period: string;
  historical_period: string;
  ward_count: number;
  priority_formula: string;
  disclaimers: string[];
  resolution_notes: Record<string, any>;
  manifest_updated_at_utc?: string | null;
  dataset_count: number;
}

export interface WardSummary {
  ward_id: number;
  ward_name: string;
  area_km2: number;
  lst_c_mean?: number | null;
  lst_c_p90?: number | null;
  ndvi_primary?: number | null;
  ndvi_primary_source?: string | null;
  estimated_population?: number | null;
  population_density?: number | null;
  built_up_fraction?: number | null;
  hotspot_persistence_pct?: number | null;
  priority_score?: number | null;
  priority_rank?: number | null;
  priority_category?: string | null;
  data_quality_score?: number | null;
  uncertainty_flags?: string | null;
  eligible?: boolean | null;
}

export interface WardDetailResponse {
  ward_id: number;
  ward_name: string;
  attributes: Record<string, any>;
  explanation?: string | null;
}

export interface WardHistoryRecord {
  year: number;
  lst_c?: number | null;
  ndvi?: number | null;
  obs_count?: number | null;
  valid_fraction?: number | null;
  eligible?: boolean | null;
  scene_count_year?: number | null;
}

export interface Era5SeasonalRecord {
  year: number;
  n_days: number;
  t2m_mean_c: number;
  t2m_max_mean_c: number;
  t2m_max_peak_c: number;
  t2m_min_mean_c: number;
  dewpoint_mean_c: number;
  rh_mean_pct: number;
  precip_total_mm: number;
  wind_speed_mean_ms: number;
  solar_rad_mean_mj_m2: number;
}

export interface WardHistoryResponse {
  ward_id: number;
  ward_name: string;
  records: WardHistoryRecord[];
  era5_regional_context: Era5SeasonalRecord[];
}

export interface AllHistoryResponse {
  year_filter: number | null;
  years: number[];
  record_count: number;
  yearly_summary: Array<{
    year: number;
    ward_count: number;
    lst_mean_c: number;
    lst_min_c: number;
    lst_max_c: number;
    ndvi_mean: number;
    obs_count_mean: number;
    valid_fraction_min: number;
    eligible_wards: number;
  }>;
  era5_regional_context: Era5SeasonalRecord[];
  records: Array<{
    ward_id: number;
    ward_name: string;
    year: number;
    LST_C: number;
    NDVI: number;
    OBS_COUNT: number;
    VALID_FRACTION: number;
    eligible: boolean;
  }>;
}

export interface InterventionItem {
  intervention_type: string;
  intervention_name: string;
  suitability_score: number;
  ward_intervention_rank: number;
  capacity_proxy: number;
  capacity_unit: string;
  capacity_is_proxy: boolean;
  supporting_indicators: Record<string, any>;
  constraints: string;
  rationale: string;
  evidence_quality: string;
  uncertainty_level: string;
  site_feasibility_required: boolean;
  literature_source: string;
  cooling_effectiveness_note: string;
}

export interface WardInterventionsResponse {
  ward_id: number;
  ward_name: string;
  priority_rank?: number | null;
  priority_score?: number | null;
  disclaimer: string;
  interventions: InterventionItem[];
}

export interface AllInterventionsResponse {
  intervention_types: string[];
  record_count: number;
  disclaimer: string;
  records: Array<{
    ward_id: number;
    ward_name: string;
    priority_rank: number;
    priority_score: number;
    intervention_type: string;
    intervention_name: string;
    suitability_score: number;
    ward_intervention_rank: number;
    capacity_proxy: number;
    capacity_unit: string;
    capacity_is_proxy: boolean;
    supporting_indicators_json: string;
    constraints: string;
    rationale: string;
    evidence_quality: string;
    uncertainty_level: string;
    site_feasibility_required: boolean;
    literature_source: string;
    cooling_effectiveness_note: string;
  }>;
}

export interface RankingsResponse {
  total_wards: number;
  category_filter?: string | null;
  weight_scenario: string;
  rankings: WardSummary[];
}

export interface HotspotsResponse {
  recommended_threshold: number;
  sensitivity_summary: Record<string, any>;
  top_wards: Array<Record<string, any>>;
}

export interface ValidationResponse {
  validation_metrics: Record<string, any>;
  modis_daily_strict: Array<Record<string, any>>;
  spatial_spot_checks: Record<string, any>;
  disclaimer: string;
}

export interface SpatialChecksResponse {
  summary: Record<string, any>;
  wards: Array<{
    ward_id: number;
    ward_name: string;
    selection_stratum: string;
    rep_lon: number;
    rep_lat: number;
    area_km2: number;
    area_recalc_match: boolean;
    rep_point_contained: boolean;
    lst_c_mean: number;
    lst_range_ok: boolean;
    ndvi_primary: number;
    ndvi_range_ok: boolean;
    pop_density: number;
    pop_ok: boolean;
    dw_prob_sum: number | null;
    dw_reconciled: boolean;
    priority_score: number;
    score_recalc_ok: boolean;
    all_checks_passed: boolean;
  }>;
  manual_inspection_status: string;
}

export interface OptimizeRequest {
  budget_lakh: number;
  max_ward_budget_share: number;
  min_wards_served: number;
  allowed_interventions?: string[] | null;
  allowed_ward_ids?: number[] | null;
  unit_costs_lakh?: Record<string, number> | null;
  capacity_scale?: number;
}

export interface OptimizationAllocation {
  ward_id: number;
  ward_name: string;
  priority_rank: number;
  priority_score: number;
  intervention_type: string;
  intervention_name: string;
  suitability_score: number;
  allocated_quantity: number;
  capacity_unit: string;
  max_capacity_proxy: number;
  unit_cost_lakh_illustrative: number;
  expenditure_lakh_illustrative: number;
  scenario_utility_value: number;
}

export interface OptimizeResponse {
  status: string;
  solver?: string | null;
  cost_assumptions_label?: string | null;
  utility_label?: string | null;
  budget_lakh: number;
  total_expenditure_lakh?: number | null;
  remaining_budget_lakh?: number | null;
  budget_utilization_pct?: number | null;
  objective_value?: number | null;
  selected_ward_count?: number | null;
  selected_action_count?: number | null;
  constraints_satisfied: boolean;
  constraint_checks?: Record<string, boolean> | null;
  greedy_baseline_summary?: {
    objective_value: number;
    total_expenditure_lakh: number;
    selected_ward_count: number;
  } | null;
  milp_gain_over_greedy_pct?: number | null;
  message?: string | null;
  allocations: OptimizationAllocation[];
}

export interface WardFeatureProperties {
  ward_id: number;
  ward_name: string;
  area_km2: number;
  LST_C_mean: number;
  LST_C_p90: number;
  NDVI_mean: number;
  S2_NDVI?: number;
  S2_NDWI?: number;
  S2_NDBI?: number;
  ndvi_primary: number;
  estimated_population: number;
  population_density: number;
  built_up_fraction: number;
  hotspot_persistence_pct: number;
  hotspot_persistence_year_balanced_pct?: number;
  priority_score: number;
  priority_rank: number;
  priority_category: string;
  H_score: number;
  V_score: number;
  E_score: number;
  data_quality_score: number;
  uncertainty_flags: string;
  [key: string]: any;
}

export interface WardGeoJSON {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    properties: WardFeatureProperties;
    geometry: {
      type: "Polygon" | "MultiPolygon";
      coordinates: any;
    };
  }>;
}
