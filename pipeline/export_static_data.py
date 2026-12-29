"""Export verified precomputed HEATWISE datasets to frontend/public/data/.

Serves read-only geospatial, historical, intervention, and validation assets directly
from Netlify's static CDN while keeping FastAPI strictly for dynamic MILP optimization.

Usage:
    python -m pipeline.export_static_data
"""

from __future__ import annotations

import gzip
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from shapely.geometry import MultiPolygon, Polygon

from api.data_store import HeatwiseDataStore, _clean_record
from pipeline.config import (
    ANALYTICAL_CRS,
    EXPECTED_WARD_COUNT,
    PIPELINE_VERSION,
    PROCESSED_DIR,
    PROJECT_CODE,
    PROJECT_ROOT,
    PROJECT_TITLE,
)
from pipeline.core.landsat import LANDSAT_RESOLUTION_METADATA

OUT_DIR = PROJECT_ROOT / "frontend" / "public" / "data"

# Exact GeoJSON properties consumed by frontend 2D maps and 3D city model.
# Full 90-column ward attributes live in ward_details.json.
GEO_PROP_KEYS = [
    "ward_id",
    "ward_name",
    "area_km2",
    "LST_C_mean",
    "LST_C_p90",
    "NDVI_mean",
    "ndvi_primary",
    "estimated_population",
    "population_density",
    "built_up_fraction",
    "hotspot_persistence_pct",
    "hotspot_persistence_year_balanced_pct",
    "priority_score",
    "priority_rank",
    "priority_category",
    "H_score",
    "V_score",
    "E_score",
    "data_quality_score",
    "uncertainty_flags",
]

# Float rounding for JSON compactness (zero scientific impact at display precision)
FLOAT_ROUND_DIGITS = 4
COORD_DECIMALS_MAP = 5   # ~1.1 m precision at Bengaluru latitude
COORD_DECIMALS_3D = 4    # ~11 m precision — crisp on 3D city extrusion


def _round_value(v: Any, digits: int = FLOAT_ROUND_DIGITS) -> Any:
    if isinstance(v, float):
        if np.isnan(v) or np.isinf(v):
            return None
        return round(v, digits)
    if isinstance(v, dict):
        return {k: _round_value(val, digits) for k, val in v.items()}
    if isinstance(v, list):
        return [_round_value(val, digits) for val in v]
    return v


def _round_coords(coords: Any, decimals: int) -> Any:
    if isinstance(coords, (list, tuple)):
        if len(coords) >= 2 and isinstance(coords[0], (int, float)) and isinstance(coords[1], (int, float)):
            return [round(float(coords[0]), decimals), round(float(coords[1]), decimals)]
        return [_round_coords(c, decimals) for c in coords]
    return coords


def _write_json_compact(path: Path, data: Any) -> Dict[str, Any]:
    raw_bytes = json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    path.write_bytes(raw_bytes)
    gz_bytes = gzip.compress(raw_bytes, compresslevel=9)
    return {
        "file": path.name,
        "raw_bytes": len(raw_bytes),
        "gzip_bytes": len(gz_bytes),
        "sha256": hashlib.sha256(raw_bytes).hexdigest(),
    }


def _extract_polygonal(geom: Any) -> Any:
    if geom.is_valid and isinstance(geom, (Polygon, MultiPolygon)):
        return geom
    fixed = shapely.make_valid(geom)
    if isinstance(fixed, (Polygon, MultiPolygon)):
        return fixed
    polys = [g for g in getattr(fixed, "geoms", []) if isinstance(g, (Polygon, MultiPolygon)) and not g.is_empty]
    if not polys:
        return geom.buffer(0)
    return polys[0] if len(polys) == 1 else shapely.unary_union(polys)


def _export_simplified_geojson(
    source_path: Path,
    tolerance: float,
    coord_decimals: int,
    out_path: Path,
) -> Dict[str, Any]:
    gdf = gpd.read_file(source_path)
    assert len(gdf) == EXPECTED_WARD_COUNT, f"Expected {EXPECTED_WARD_COUNT} wards, got {len(gdf)}"
    orig_ids = sorted(gdf["ward_id"].astype(int).tolist())

    # 1. Topology-preserving simplification, then snap precision & repair any ring collisions
    gdf = gdf.copy()
    grid_size = 10.0 ** (-coord_decimals)
    simplified = gdf.geometry.simplify(tolerance, preserve_topology=True)
    snapped = shapely.set_precision(simplified, grid_size=grid_size, mode="valid_output")
    gdf["geometry"] = [_extract_polygonal(g) for g in snapped]

    assert gdf.geometry.is_valid.all(), f"Invalid geometry produced at tolerance={tolerance}"
    assert not gdf.geometry.is_empty.any(), f"Empty geometry produced at tolerance={tolerance}"

    raw_fc = json.loads(gdf.to_json())
    slim_features: List[Dict[str, Any]] = []
    vertex_count = 0

    def count_vertices(coords: Any) -> int:
        if isinstance(coords, list) and coords:
            if isinstance(coords[0], (int, float)):
                return 1
            return sum(count_vertices(c) for c in coords)
        return 0

    for feat in raw_fc["features"]:
        props = feat["properties"]
        slim_props = {k: _round_value(props.get(k)) for k in GEO_PROP_KEYS if k in props}
        rounded_coords = _round_coords(feat["geometry"]["coordinates"], coord_decimals)
        vertex_count += count_vertices(rounded_coords)
        slim_features.append({
            "type": "Feature",
            "properties": slim_props,
            "geometry": {
                "type": feat["geometry"]["type"],
                "coordinates": rounded_coords,
            },
        })

    out_ids = sorted(int(f["properties"]["ward_id"]) for f in slim_features)
    assert out_ids == orig_ids, "Ward IDs mismatch after simplification!"

    fc = {"type": "FeatureCollection", "features": slim_features}
    stats = _write_json_compact(out_path, fc)

    # Read-back verification of the actual serialized GeoJSON file
    check = gpd.read_file(out_path)
    assert len(check) == EXPECTED_WARD_COUNT, f"Read-back count mismatch: {len(check)}"
    assert check.geometry.is_valid.all(), (
        f"Serialized {out_path.name} has invalid geometries: "
        f"{check.loc[~check.geometry.is_valid, 'ward_id'].tolist()}"
    )

    stats.update({
        "tolerance_deg": tolerance,
        "coord_decimals": coord_decimals,
        "ward_count": len(slim_features),
        "vertex_count": vertex_count,
    })
    return stats


def _build_metadata(store: HeatwiseDataStore) -> Dict[str, Any]:
    assert store.master_df is not None
    return {
        "project_code": PROJECT_CODE,
        "project_title": PROJECT_TITLE,
        "pipeline_version": PIPELINE_VERSION,
        "study_area": "Historical 2023 BBMP 225-ward geography, Bengaluru (may not reflect subsequent administrative restructuring)",
        "analytical_crs": ANALYTICAL_CRS,
        "baseline_period": "March–May 2025",
        "historical_period": "March–May 2022–2026",
        "ward_count": int(len(store.master_df)),
        "priority_formula": "P = 100 * (0.45 * H + 0.25 * V + 0.30 * E)",
        "disclaimers": [
            "Composite priority index P is a provisional decision-support metric, NOT a medical or mortality risk score.",
            "Population density is a residential exposure proxy, NOT individual heat vulnerability.",
            "MODIS MOD11A1 is an independent satellite reference product, NOT ground truth; no empirical bias subtraction is applied to Landsat.",
            "Intervention suitability scores reflect contextual fit, NOT demonstrated °C cooling effectiveness.",
            "Optimizer unit costs and utility weights are illustrative scenario assumptions, NOT verified BBMP tender rates.",
        ],
        "resolution_notes": LANDSAT_RESOLUTION_METADATA,
        "manifest_updated_at_utc": store.manifest.get("updated_at_utc"),
        "dataset_count": len(store.manifest.get("datasets", {})),
    }


def _build_interventions_compact(df: pd.DataFrame) -> Dict[str, Any]:
    """Deduplicate repeated per-intervention catalog strings for rapid download & parsing.

    Hydrated cleanly in frontend/src/api/staticData.ts back into exact AllInterventionsResponse.
    """
    catalog_types = sorted(df["intervention_type"].unique().tolist())
    catalog_meta: Dict[str, Dict[str, Any]] = {}
    meta_fields = [
        "intervention_name",
        "capacity_unit",
        "capacity_is_proxy",
        "constraints",
        "evidence_quality",
        "uncertainty_level",
        "site_feasibility_required",
        "literature_source",
        "cooling_effectiveness_note",
    ]
    for itype in catalog_types:
        row0 = df[df["intervention_type"] == itype].iloc[0]
        catalog_meta[itype] = _clean_record({k: row0[k] for k in meta_fields})

    compact_records: List[Dict[str, Any]] = []
    for _, r in df.iterrows():
        compact_records.append(_round_value(_clean_record({
            "w": int(r["ward_id"]),
            "n": str(r["ward_name"]),
            "pr": int(r["priority_rank"]),
            "ps": float(r["priority_score"]),
            "t": str(r["intervention_type"]),
            "s": float(r["suitability_score"]),
            "r": int(r["ward_intervention_rank"]),
            "c": float(r["capacity_proxy"]),
            "rat": str(r["rationale"]),
            "ind": r.get("supporting_indicators_json", "{}"),
        }), 3))

    return {
        "schema": "compact_interventions_v1",
        "intervention_types": catalog_types,
        "record_count": int(len(df)),
        "disclaimer": (
            "Suitability scores reflect contextual fit, NOT demonstrated °C cooling effectiveness. "
            "Capacity coefficients are planning proxies; site-level feasibility checks are required."
        ),
        "meta": catalog_meta,
        "records": compact_records,
    }


def export_all() -> Dict[str, Any]:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    store = HeatwiseDataStore()
    store.load()

    assert store.master_df is not None, "ward_master_2025.csv missing"
    assert store.historical_df is not None, "ward_historical_2022_2026.csv missing"
    assert store.interventions_df is not None, "intervention_recommendations.csv missing"
    assert store.hotspot_80_df is not None, "hotspot persistence CSV missing"

    files_meta: List[Dict[str, Any]] = []

    # 1. Optimized GeoJSON (shared 2D map geometry + ultra-light 3D geometry)
    geo_src = PROCESSED_DIR / "ward_master_2025.geojson"
    geo_map_stats = _export_simplified_geojson(
        geo_src, tolerance=0.00035, coord_decimals=COORD_DECIMALS_MAP, out_path=OUT_DIR / "wards_geo.json"
    )
    geo_3d_stats = _export_simplified_geojson(
        geo_src, tolerance=0.0006, coord_decimals=COORD_DECIMALS_3D, out_path=OUT_DIR / "wards_geo_3d.json"
    )
    files_meta.extend([geo_map_stats, geo_3d_stats])

    # 2. Metadata
    files_meta.append(_write_json_compact(OUT_DIR / "metadata.json", _build_metadata(store)))

    # 3. Ward summaries (225)
    wards_list = [_round_value(store.ward_summary_dict(row)) for _, row in store.master_df.iterrows()]
    files_meta.append(_write_json_compact(OUT_DIR / "wards.json", wards_list))

    # 4. Full ward details map (keyed by ward_id string)
    details_map: Dict[str, Any] = {}
    for _, row in store.master_df.iterrows():
        wid = int(row["ward_id"])
        attrs = _round_value(_clean_record(row.to_dict()))
        details_map[str(wid)] = {
            "ward_id": wid,
            "ward_name": str(attrs["ward_name"]),
            "attributes": attrs,
            "explanation": attrs.get("priority_explanation"),
        }
    files_meta.append(_write_json_compact(OUT_DIR / "ward_details.json", details_map))

    # 5. Historical dataset (1,125 records + yearly summary + ERA5 context)
    hdf = store.historical_df.copy()
    yearly_summary = (
        hdf.groupby("year")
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
    history_payload = {
        "year_filter": None,
        "years": [2022, 2023, 2024, 2025, 2026],
        "record_count": int(len(hdf)),
        "yearly_summary": [_round_value(_clean_record(r)) for r in yearly_summary.to_dict("records")],
        "era5_regional_context": [_round_value(r) for r in store.get_era5_seasonal_records()],
        "records": [
            _round_value(_clean_record({
                "ward_id": int(r["ward_id"]),
                "ward_name": str(r["ward_name"]),
                "year": int(r["year"]),
                "LST_C": r.get("LST_C"),
                "NDVI": r.get("NDVI"),
                "OBS_COUNT": r.get("OBS_COUNT"),
                "VALID_FRACTION": r.get("VALID_FRACTION"),
                "eligible": bool(r["eligible"]) if pd.notna(r.get("eligible")) else None,
                "scene_count_year": int(r["scene_count_year"]) if "scene_count_year" in r and pd.notna(r.get("scene_count_year")) else None,
            }))
            for _, r in hdf.iterrows()
        ],
    }
    files_meta.append(_write_json_compact(OUT_DIR / "history.json", history_payload))

    # 6. Deduplicated interventions (1,575 records)
    files_meta.append(
        _write_json_compact(OUT_DIR / "interventions.json", _build_interventions_compact(store.interventions_df))
    )

    # 7. Hotspots (all 225 sorted)
    hs_df = store.hotspot_80_df.copy()
    sort_col = "hotspot_persistence_pooled_pct" if "hotspot_persistence_pooled_pct" in hs_df.columns else "hotspot_persistence_pct"
    hs_top = hs_df.sort_values(sort_col, ascending=False)
    hotspots_payload = {
        "recommended_threshold": float(store.hotspot_summary.get("recommended_threshold", 0.80)),
        "sensitivity_summary": _round_value(store.hotspot_summary),
        "top_wards": [_round_value(_clean_record(r)) for r in hs_top.to_dict("records")],
    }
    files_meta.append(_write_json_compact(OUT_DIR / "hotspots.json", hotspots_payload))

    # 8. Validation bundle
    enriched = dict(store.validation_metrics)
    if store.modis_robust_stats:
        enriched["modis_robust_stats"] = store.modis_robust_stats
    if store.priority_sensitivity_summary:
        enriched["priority_sensitivity"] = store.priority_sensitivity_summary
    if store.optimization_scenarios:
        enriched["optimization_scenarios"] = store.optimization_scenarios
    if store.manifest:
        enriched["manifest"] = store.manifest
    validation_payload = {
        "validation_metrics": _round_value(enriched, 6),
        "modis_daily_strict": [_round_value(r, 6) for r in store.get_modis_daily_records()],
        "spatial_spot_checks": _round_value(store.spot_checks, 6),
        "disclaimer": (
            "MODIS MOD11A1 is an independent satellite reference product, NOT ground truth. "
            "No empirical bias subtraction is applied to Landsat. Tested coverage and QA filters "
            "did not explain the systematic offset; emissivity, viewing geometry, and overpass "
            "timing are plausible contributors rather than established causal explanations."
        ),
    }
    files_meta.append(_write_json_compact(OUT_DIR / "validation.json", validation_payload))

    # 9. Spatial checks (25 stratified wards)
    sc_rows = []
    if store.spot_checks_rows_df is not None:
        sc_rows = [_round_value(_clean_record(r), 5) for r in store.spot_checks_rows_df.to_dict("records")]
    files_meta.append(_write_json_compact(OUT_DIR / "spatial_checks.json", {
        "summary": _round_value(store.spot_checks, 5),
        "wards": sc_rows,
        "manual_inspection_status": "not_completed_by_automation",
    }))

    # 10. Verified ₹100 Cr illustrative MILP snapshot for reliable Visual Demo playback
    alloc_csv = PROCESSED_DIR / "optimization_default_100cr.csv"
    scen_100 = (store.optimization_scenarios or {}).get("scenarios", {}).get("budget_100cr", {})
    if alloc_csv.exists() and scen_100:
        alloc_df = pd.read_csv(alloc_csv)
        demo_opt_payload = {
            **{k: _round_value(v, 4) for k, v in scen_100.items() if k != "top_10_allocations"},
            "cost_assumptions_lakh_per_unit": _round_value(
                (store.optimization_scenarios or {}).get("cost_assumptions_lakh_per_unit", {}), 4
            ),
            "snapshot_source": "data/processed/optimization_default_100cr.csv",
            "allocations": [_round_value(_clean_record(r), 4) for r in alloc_df.to_dict("records")],
        }
        files_meta.append(_write_json_compact(OUT_DIR / "demo_optimization_100cr.json", demo_opt_payload))

    # Verify priority score fidelity against master CSV
    exported_geo = json.loads((OUT_DIR / "wards_geo.json").read_text(encoding="utf-8"))
    geo_scores = {int(f["properties"]["ward_id"]): float(f["properties"]["priority_score"]) for f in exported_geo["features"]}
    master_scores = {int(r["ward_id"]): float(r["priority_score"]) for _, r in store.master_df.iterrows()}
    max_score_diff = max(abs(geo_scores[w] - master_scores[w]) for w in master_scores)
    assert max_score_diff < 1e-4, f"Priority score drift too high: {max_score_diff}"

    # 10. Export manifest (provenance + checksums)
    total_raw = sum(f["raw_bytes"] for f in files_meta)
    total_gz = sum(f["gzip_bytes"] for f in files_meta)
    manifest = {
        "schema_version": "1.0",
        "data_version": PIPELINE_VERSION,
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "source_manifest_updated_at_utc": store.manifest.get("updated_at_utc"),
        "verification": {
            "ward_count": EXPECTED_WARD_COUNT,
            "all_225_ids_present": True,
            "all_geometries_valid": True,
            "max_priority_score_diff": round(max_score_diff, 8),
        },
        "totals": {
            "raw_bytes": total_raw,
            "gzip_bytes": total_gz,
        },
        "files": files_meta,
    }
    (OUT_DIR / "export_manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    print("=== STATIC DATA EXPORT COMPLETE ===")
    for f in files_meta:
        extra = ""
        if "vertex_count" in f:
            extra = f" (tol={f['tolerance_deg']}, verts={f['vertex_count']})"
        print(f"  {f['file']:24s} raw={f['raw_bytes']/1024:7.1f} KB  gz={f['gzip_bytes']/1024:6.1f} KB{extra}")
    print(f"  {'TOTAL':24s} raw={total_raw/1024:7.1f} KB  gz={total_gz/1024:6.1f} KB")
    print(f"  max_priority_score_diff={max_score_diff:.8f}")
    return manifest


if __name__ == "__main__":
    export_all()
