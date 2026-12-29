"""Phase H — FastAPI backend serving precomputed HEATWISE analytical outputs."""

from __future__ import annotations

import json
import os
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from api.data_store import HeatwiseDataStore, _clean_record
from api.schemas import (
    HealthResponse,
    HotspotsResponse,
    InterventionItem,
    MetadataResponse,
    OptimizeRequest,
    OptimizeResponse,
    RankingsResponse,
    ValidationResponse,
    WardDetailResponse,
    WardHistoryRecord,
    WardHistoryResponse,
    WardInterventionsResponse,
    WardSummary,
)
from pipeline.config import (
    ANALYTICAL_CRS,
    PIPELINE_VERSION,
    PROJECT_CODE,
    PROJECT_TITLE,
    WEIGHT_SCENARIOS,
)
from pipeline.core.landsat import LANDSAT_RESOLUTION_METADATA
from pipeline.optimizer import solve_budget_optimization

app = FastAPI(
    title="HEATWISE API",
    version=PIPELINE_VERSION,
    description=(
        "Decision-support REST API for Bengaluru Urban Heat Intelligence (IEEE BMSITM "
        "Winter of Projects 2026, GRSS-SW-02). Serves precomputed analytical outputs "
        "without executing live Earth Engine jobs."
    ),
    docs_url="/docs",
    redoc_url="/redoc",
)

_default_origins = [
    "http://localhost",
    "http://localhost:3000",
    "http://localhost:4173",
    "http://localhost:5173",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:4173",
    "http://127.0.0.1:5173",
]
_env_origins = os.getenv("HEATWISE_ALLOWED_ORIGINS", "")
_allowed_origins = (
    [o.strip() for o in _env_origins.split(",") if o.strip()] + _default_origins
    if _env_origins.strip()
    else _default_origins
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

store = HeatwiseDataStore()


@app.exception_handler(ValueError)
async def value_error_handler(_request: Request, exc: ValueError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"error": "bad_request", "detail": str(exc)})


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": f"http_{exc.status_code}", "detail": exc.detail},
    )


def _require_master():
    store.load()
    if store.master_df is None or store.master_df.empty:
        raise HTTPException(status_code=503, detail="Precomputed ward_master_2025.csv is not available.")
    return store.master_df


@app.get("/api/v1/health", response_model=HealthResponse, tags=["System"])
def get_health() -> HealthResponse:
    avail = store.availability()
    wards_loaded = int(len(store.master_df)) if store.master_df is not None else 0
    ready = avail["ward_master_2025"] and avail["intervention_recommendations"]
    return HealthResponse(
        status="ok" if ready else "degraded",
        service="HEATWISE Backend API",
        pipeline_version=PIPELINE_VERSION,
        data_ready=ready,
        wards_loaded=wards_loaded,
        available_datasets=avail,
    )


@app.get("/api/v1/metadata", response_model=MetadataResponse, tags=["System"])
def get_metadata() -> MetadataResponse:
    master = _require_master()
    return MetadataResponse(
        project_code=PROJECT_CODE,
        project_title=PROJECT_TITLE,
        pipeline_version=PIPELINE_VERSION,
        study_area="Historical 2023 BBMP 225-ward geography, Bengaluru (may not reflect subsequent administrative restructuring)",
        analytical_crs=ANALYTICAL_CRS,
        baseline_period="March–May 2025",
        historical_period="March–May 2022–2026",
        ward_count=int(len(master)),
        priority_formula="P = 100 * (0.45 * H + 0.25 * V + 0.30 * E)",
        disclaimers=[
            "Composite priority index P is a provisional decision-support metric, NOT a medical or mortality risk score.",
            "Population density is a residential exposure proxy, NOT individual heat vulnerability.",
            "MODIS MOD11A1 is an independent satellite reference product, NOT ground truth; no empirical bias subtraction is applied to Landsat.",
            "Intervention suitability scores reflect contextual fit, NOT demonstrated °C cooling effectiveness.",
            "Optimizer unit costs and utility weights are illustrative scenario assumptions, NOT verified BBMP tender rates.",
        ],
        resolution_notes=LANDSAT_RESOLUTION_METADATA,
        manifest_updated_at_utc=store.manifest.get("updated_at_utc"),
        dataset_count=len(store.manifest.get("datasets", {})),
    )


@app.get("/api/v1/wards", response_model=List[WardSummary], tags=["Wards"])
def list_wards(
    category: Optional[str] = Query(None, description="Filter by priority category (Critical/High/Moderate/Lower)"),
    limit: int = Query(225, ge=1, le=225),
    offset: int = Query(0, ge=0),
) -> List[WardSummary]:
    df = _require_master()
    if category:
        df = df[df["priority_category"].str.lower() == category.strip().lower()]
    subset = df.iloc[offset : offset + limit]
    return [WardSummary(**store.ward_summary_dict(row)) for _, row in subset.iterrows()]


@app.get("/api/v1/wards/{ward_id}", response_model=WardDetailResponse, tags=["Wards"])
def get_ward(ward_id: int) -> WardDetailResponse:
    if not (1 <= ward_id <= 225):
        raise HTTPException(status_code=404, detail=f"ward_id must be between 1 and 225, got {ward_id}.")
    attrs = store.get_ward_attributes(ward_id)
    if attrs is None:
        raise HTTPException(status_code=404, detail=f"Ward {ward_id} not found.")
    return WardDetailResponse(
        ward_id=ward_id,
        ward_name=str(attrs["ward_name"]),
        attributes=attrs,
        explanation=attrs.get("priority_explanation"),
    )


@app.get("/api/v1/wards/{ward_id}/history", response_model=WardHistoryResponse, tags=["Wards"])
def get_ward_history(ward_id: int) -> WardHistoryResponse:
    attrs = store.get_ward_attributes(ward_id)
    if attrs is None:
        raise HTTPException(status_code=404, detail=f"Ward {ward_id} not found.")
    if store.historical_df is None:
        raise HTTPException(status_code=503, detail="Historical dataset not available.")
    sub = store.historical_df[store.historical_df["ward_id"] == ward_id].sort_values("year")
    records = [
        WardHistoryRecord(
            year=int(r["year"]),
            lst_c=_clean_record({"v": r.get("LST_C")})["v"],
            ndvi=_clean_record({"v": r.get("NDVI")})["v"],
            obs_count=_clean_record({"v": r.get("OBS_COUNT")})["v"],
            valid_fraction=_clean_record({"v": r.get("VALID_FRACTION")})["v"],
            eligible=bool(r["eligible"]) if "eligible" in r and r["eligible"] is not None else None,
            scene_count_year=int(r["scene_count_year"]) if "scene_count_year" in r and r["scene_count_year"] == r["scene_count_year"] else None,
        )
        for _, r in sub.iterrows()
    ]
    return WardHistoryResponse(
        ward_id=ward_id,
        ward_name=str(attrs["ward_name"]),
        records=records,
        era5_regional_context=store.get_era5_seasonal_records(),
    )


@app.get("/api/v1/wards/{ward_id}/interventions", response_model=WardInterventionsResponse, tags=["Interventions"])
def get_ward_interventions(ward_id: int) -> WardInterventionsResponse:
    attrs = store.get_ward_attributes(ward_id)
    if attrs is None:
        raise HTTPException(status_code=404, detail=f"Ward {ward_id} not found.")
    if store.interventions_df is None:
        raise HTTPException(status_code=503, detail="Intervention recommendations not available.")
    sub = store.interventions_df[store.interventions_df["ward_id"] == ward_id].sort_values("suitability_score", ascending=False)
    items = []
    for _, r in sub.iterrows():
        raw_ind = r.get("supporting_indicators_json", "{}")
        ind = json.loads(raw_ind) if isinstance(raw_ind, str) else {}
        items.append(
            InterventionItem(
                intervention_type=str(r["intervention_type"]),
                intervention_name=str(r["intervention_name"]),
                suitability_score=float(r["suitability_score"]),
                ward_intervention_rank=int(r["ward_intervention_rank"]),
                capacity_proxy=float(r["capacity_proxy"]),
                capacity_unit=str(r["capacity_unit"]),
                capacity_is_proxy=bool(r["capacity_is_proxy"]),
                supporting_indicators=ind,
                constraints=str(r["constraints"]),
                rationale=str(r["rationale"]),
                evidence_quality=str(r["evidence_quality"]),
                uncertainty_level=str(r["uncertainty_level"]),
                site_feasibility_required=bool(r["site_feasibility_required"]),
                literature_source=str(r["literature_source"]),
                cooling_effectiveness_note=str(r["cooling_effectiveness_note"]),
            )
        )
    return WardInterventionsResponse(
        ward_id=ward_id,
        ward_name=str(attrs["ward_name"]),
        priority_rank=attrs.get("priority_rank"),
        priority_score=attrs.get("priority_score"),
        disclaimer=(
            "Suitability scores reflect contextual fit, NOT demonstrated °C cooling effectiveness. "
            "All implementation capacities are planning proxies requiring site-level feasibility assessment."
        ),
        interventions=items,
    )


@app.get("/api/v1/rankings", response_model=RankingsResponse, tags=["Priority"])
def get_rankings(
    category: Optional[str] = Query(None, description="Optional category filter"),
    scenario: str = Query("baseline_45_25_30", description="Weight scenario key"),
    top_n: int = Query(225, ge=1, le=225),
) -> RankingsResponse:
    df = _require_master().copy()
    valid_scenarios = list(WEIGHT_SCENARIOS.keys()) + ["minmax_norm", "rank_norm", "landsat_ndvi"]
    if scenario not in valid_scenarios:
        raise HTTPException(status_code=400, detail=f"Unknown scenario '{scenario}'. Valid: {valid_scenarios}")

    if scenario != "baseline_45_25_30" and store.sensitivity_df is not None:
        sc_col = f"score_{scenario}"
        rk_col = f"rank_{scenario}"
        if sc_col in store.sensitivity_df.columns:
            df = df.drop(columns=["priority_score", "priority_rank"]).merge(
                store.sensitivity_df[["ward_id", sc_col, rk_col]].rename(
                    columns={sc_col: "priority_score", rk_col: "priority_rank"}
                ),
                on="ward_id",
                how="left",
            )

    if category:
        df = df[df["priority_category"].str.lower() == category.strip().lower()]

    df = df.sort_values("priority_rank").head(top_n)
    return RankingsResponse(
        total_wards=int(len(df)),
        category_filter=category,
        weight_scenario=scenario,
        rankings=[WardSummary(**store.ward_summary_dict(row)) for _, row in df.iterrows()],
    )


@app.get("/api/v1/hotspots", response_model=HotspotsResponse, tags=["Hotspots"])
def get_hotspots(top_n: int = Query(20, ge=1, le=225)) -> HotspotsResponse:
    store.load()
    if store.hotspot_80_df is None:
        raise HTTPException(status_code=503, detail="Hotspot persistence data not available.")
    df = store.hotspot_80_df.copy()
    sort_col = "hotspot_persistence_pooled_pct" if "hotspot_persistence_pooled_pct" in df.columns else "hotspot_persistence_pct"
    top_df = df.sort_values(sort_col, ascending=False).head(top_n)
    return HotspotsResponse(
        recommended_threshold=float(store.hotspot_summary.get("recommended_threshold", 0.80)),
        sensitivity_summary=store.hotspot_summary,
        top_wards=[_clean_record(r) for r in top_df.to_dict("records")],
    )


@app.get("/api/v1/history", tags=["Heat Intelligence"])
def get_all_history(
    year: Optional[int] = Query(None, ge=2022, le=2026, description="Optional single summer year filter"),
) -> Dict[str, Any]:
    """Return citywide 2022-2026 historical ward-year thermal/NDVI records and ERA5 regional context."""
    store.load()
    if store.historical_df is None:
        raise HTTPException(status_code=503, detail="Historical dataset not available.")
    df = store.historical_df.copy()
    if year is not None:
        df = df[df["year"] == year]
    yearly_summary = (
        store.historical_df.groupby("year")
        .agg(
            ward_count=("ward_id", "count"),
            lst_mean_c=("LST_C", "mean"),
            lst_min_c=("LST_C", "min"),
            lst_max_c=("LST_C", "max"),
            ndvi_mean=("NDVI", "mean"),
            obs_count_mean=("OBS_COUNT", "mean"),
            valid_fraction_min=("VALID_FRACTION", "min"),
            eligible_wards=("eligible", "sum"),
        )
        .reset_index()
    )
    return {
        "year_filter": year,
        "years": [2022, 2023, 2024, 2025, 2026],
        "record_count": int(len(df)),
        "yearly_summary": [_clean_record(r) for r in yearly_summary.to_dict("records")],
        "era5_regional_context": store.get_era5_seasonal_records(),
        "records": [_clean_record(r) for r in df.to_dict("records")],
    }


@app.get("/api/v1/interventions", tags=["Interventions"])
def get_all_interventions(
    intervention_type: Optional[str] = Query(None, description="Optional intervention_type filter"),
    top_n: Optional[int] = Query(None, ge=1, le=225),
) -> Dict[str, Any]:
    """Return suitability scores across all 225 wards for Intervention Lab mapping & comparisons."""
    store.load()
    if store.interventions_df is None:
        raise HTTPException(status_code=503, detail="Intervention recommendations not available.")
    df = store.interventions_df.copy()
    catalog_types = sorted(df["intervention_type"].unique().tolist())
    if intervention_type is not None:
        if intervention_type not in catalog_types:
            raise HTTPException(status_code=400, detail=f"Unknown intervention_type '{intervention_type}'. Valid: {catalog_types}")
        df = df[df["intervention_type"] == intervention_type].sort_values("suitability_score", ascending=False)
        if top_n is not None:
            df = df.head(top_n)
    return {
        "intervention_types": catalog_types,
        "record_count": int(len(df)),
        "disclaimer": (
            "Suitability scores reflect contextual fit, NOT demonstrated °C cooling effectiveness. "
            "Capacity coefficients are planning proxies; site-level feasibility checks are required."
        ),
        "records": [_clean_record(r) for r in df.to_dict("records")],
    }


@app.get("/api/v1/spatial-checks", tags=["Validation"])
def get_spatial_checks() -> Dict[str, Any]:
    """Return the 25 stratified automated spatial checks for the manual visual verification workflow."""
    store.load()
    rows = []
    if store.spot_checks_rows_df is not None:
        rows = [_clean_record(r) for r in store.spot_checks_rows_df.to_dict("records")]
    return {
        "summary": store.spot_checks,
        "wards": rows,
        "manual_inspection_status": "not_completed_by_automation",
    }


@app.get("/api/v1/validation", response_model=ValidationResponse, tags=["Validation"])
def get_validation() -> ValidationResponse:
    store.load()
    enriched = dict(store.validation_metrics)
    if store.modis_robust_stats:
        enriched["modis_robust_stats"] = store.modis_robust_stats
    if store.priority_sensitivity_summary:
        enriched["priority_sensitivity"] = store.priority_sensitivity_summary
    if store.optimization_scenarios:
        enriched["optimization_scenarios"] = store.optimization_scenarios
    if store.manifest:
        enriched["manifest"] = store.manifest
    return ValidationResponse(
        validation_metrics=enriched,
        modis_daily_strict=store.get_modis_daily_records(),
        spatial_spot_checks=store.spot_checks,
        disclaimer=(
            "MODIS MOD11A1 is an independent satellite reference product, NOT ground truth. "
            "No empirical bias subtraction is applied to Landsat. Tested coverage and QA filters "
            "did not explain the systematic offset; emissivity, viewing geometry, and overpass "
            "timing are plausible contributors rather than established causal explanations."
        ),
    )


@app.get("/api/v1/geojson", tags=["Spatial"])
def get_geojson(
    simplify_tolerance: float = Query(0.0, ge=0.0, le=0.01, description="Optional GeoJSON simplification tolerance (degrees)"),
) -> Dict[str, Any]:
    store.load()
    if not store.geojson_data:
        raise HTTPException(status_code=503, detail="ward_master_2025.geojson is not available.")
    if simplify_tolerance <= 0:
        return store.geojson_data
    import geopandas as gpd
    from pipeline.config import PROCESSED_DIR

    gdf = gpd.read_file(PROCESSED_DIR / "ward_master_2025.geojson")
    gdf["geometry"] = gdf.geometry.simplify(simplify_tolerance, preserve_topology=True)
    return json.loads(gdf.to_json())


@app.post("/api/v1/optimize", response_model=OptimizeResponse, tags=["Optimization"])
def post_optimize(payload: OptimizeRequest) -> OptimizeResponse:
    store.load()
    if store.interventions_df is None or store.interventions_df.empty:
        raise HTTPException(status_code=503, detail="Intervention recommendations not available.")
    result = solve_budget_optimization(
        recommendations=store.interventions_df,
        budget_lakh=payload.budget_lakh,
        unit_costs_lakh=payload.unit_costs_lakh,
        allowed_interventions=payload.allowed_interventions,
        allowed_ward_ids=payload.allowed_ward_ids,
        max_ward_budget_share=payload.max_ward_budget_share,
        min_wards_served=payload.min_wards_served,
        capacity_scale=payload.capacity_scale,
    )
    return OptimizeResponse(**result)
