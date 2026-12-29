"""Pydantic v2 request/response schemas for the HEATWISE REST API."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field, field_validator


class HealthResponse(BaseModel):
    status: str
    service: str
    pipeline_version: str
    data_ready: bool
    wards_loaded: int
    available_datasets: Dict[str, bool]


class MetadataResponse(BaseModel):
    project_code: str
    project_title: str
    pipeline_version: str
    study_area: str
    analytical_crs: str
    baseline_period: str
    historical_period: str
    ward_count: int
    priority_formula: str
    disclaimers: List[str]
    resolution_notes: Dict[str, Any]
    manifest_updated_at_utc: Optional[str] = None
    dataset_count: int


class WardSummary(BaseModel):
    ward_id: int
    ward_name: str
    area_km2: float
    lst_c_mean: Optional[float] = None
    lst_c_p90: Optional[float] = None
    ndvi_primary: Optional[float] = None
    ndvi_primary_source: Optional[str] = None
    estimated_population: Optional[float] = None
    population_density: Optional[float] = None
    built_up_fraction: Optional[float] = None
    hotspot_persistence_pct: Optional[float] = None
    priority_score: Optional[float] = None
    priority_rank: Optional[int] = None
    priority_category: Optional[str] = None
    data_quality_score: Optional[float] = None
    uncertainty_flags: Optional[str] = None
    eligible: Optional[bool] = None


class WardDetailResponse(BaseModel):
    ward_id: int
    ward_name: str
    attributes: Dict[str, Any]
    explanation: Optional[str] = None


class WardHistoryRecord(BaseModel):
    year: int
    lst_c: Optional[float] = None
    ndvi: Optional[float] = None
    obs_count: Optional[float] = None
    valid_fraction: Optional[float] = None
    eligible: Optional[bool] = None
    scene_count_year: Optional[int] = None


class WardHistoryResponse(BaseModel):
    ward_id: int
    ward_name: str
    records: List[WardHistoryRecord]
    era5_regional_context: List[Dict[str, Any]] = Field(default_factory=list)


class InterventionItem(BaseModel):
    intervention_type: str
    intervention_name: str
    suitability_score: float
    ward_intervention_rank: int
    capacity_proxy: float
    capacity_unit: str
    capacity_is_proxy: bool
    supporting_indicators: Dict[str, Any]
    constraints: str
    rationale: str
    evidence_quality: str
    uncertainty_level: str
    site_feasibility_required: bool
    literature_source: str
    cooling_effectiveness_note: str


class WardInterventionsResponse(BaseModel):
    ward_id: int
    ward_name: str
    priority_rank: Optional[int] = None
    priority_score: Optional[float] = None
    disclaimer: str
    interventions: List[InterventionItem]


class RankingsResponse(BaseModel):
    total_wards: int
    category_filter: Optional[str] = None
    weight_scenario: str
    rankings: List[WardSummary]


class HotspotsResponse(BaseModel):
    recommended_threshold: float
    sensitivity_summary: Dict[str, Any]
    top_wards: List[Dict[str, Any]]


class ValidationResponse(BaseModel):
    validation_metrics: Dict[str, Any]
    modis_daily_strict: List[Dict[str, Any]]
    spatial_spot_checks: Dict[str, Any]
    disclaimer: str


class OptimizeRequest(BaseModel):
    budget_lakh: float = Field(..., ge=0.0, le=500000.0, description="Total budget in INR Lakh (100 Lakh = 1 Crore)")
    max_ward_budget_share: float = Field(0.10, gt=0.0, le=1.0, description="Maximum share of total budget allocated to any single ward")
    min_wards_served: int = Field(0, ge=0, le=225, description="Minimum distinct wards receiving positive allocation")
    allowed_interventions: Optional[List[str]] = Field(default=None, description="Optional subset of intervention_type keys")
    allowed_ward_ids: Optional[List[int]] = Field(default=None, description="Optional subset of ward IDs (1..225)")
    unit_costs_lakh: Optional[Dict[str, float]] = Field(default=None, description="Optional override of illustrative unit costs (INR Lakh)")
    capacity_scale: float = Field(1.0, gt=0.0, le=5.0, description="Multiplier for proxy implementation capacities")

    @field_validator("unit_costs_lakh")
    @classmethod
    def check_positive_costs(cls, v: Optional[Dict[str, float]]) -> Optional[Dict[str, float]]:
        if v is not None:
            for k, val in v.items():
                if val <= 0:
                    raise ValueError(f"Unit cost for '{k}' must be strictly positive, got {val}")
        return v


class OptimizeResponse(BaseModel):
    status: str
    solver: Optional[str] = None
    cost_assumptions_label: Optional[str] = None
    utility_label: Optional[str] = None
    budget_lakh: float
    total_expenditure_lakh: Optional[float] = None
    remaining_budget_lakh: Optional[float] = None
    budget_utilization_pct: Optional[float] = None
    objective_value: Optional[float] = None
    selected_ward_count: Optional[int] = None
    selected_action_count: Optional[int] = None
    constraints_satisfied: bool
    constraint_checks: Optional[Dict[str, bool]] = None
    greedy_baseline_summary: Optional[Dict[str, Any]] = None
    milp_gain_over_greedy_pct: Optional[float] = None
    message: Optional[str] = None
    allocations: List[Dict[str, Any]] = Field(default_factory=list)
