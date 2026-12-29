"""Master reproducible runner for the HEATWISE Phase 2 pipeline.

Usage examples:
    python -m pipeline.run_all --skip-ee        # Run local Phases E-I using cached EE outputs
    python -m pipeline.run_all                  # Run full pipeline (reusing valid caches)
    python -m pipeline.run_all --force          # Force recomputation of all steps
    python -m pipeline.run_all --phase scoring  # Run a single named phase
"""

from __future__ import annotations

import argparse
import sys
from typing import List

from pipeline.config import PROCESSED_DIR
from pipeline.core.io_utils import write_json
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger


def build_validation_metrics_bundle() -> dict:
    """Consolidate real validation metrics from generated JSON/CSV artifacts into validation_metrics.json."""
    from pipeline.core.geometry import compute_boundary_metrics, load_wards
    from pipeline.core.io_utils import read_json

    wards = load_wards(validate=True)
    b_metrics = compute_boundary_metrics(wards)

    thermal_path = PROCESSED_DIR / "ward_thermal_2025.csv"
    exposure_path = PROCESSED_DIR / "ward_exposure_2025.csv"
    modis_inv_path = PROCESSED_DIR / "modis_bias_investigation_2025.json"
    hs_sens_path = PROCESSED_DIR / "hotspot_sensitivity_summary.json"
    spot_path = PROCESSED_DIR / "spatial_spot_checks_summary.json"
    dw_path = PROCESSED_DIR / "ward_dynamic_world_2025.csv"
    s2_path = PROCESSED_DIR / "ward_sentinel2_2025.csv"

    import pandas as pd

    thermal = pd.read_csv(thermal_path)
    exposure = pd.read_csv(exposure_path)

    bundle = {
        "boundaries": b_metrics,
        "thermal_2025": {
            "ward_count": int(len(thermal)),
            "eligible_wards": int(thermal["eligible"].sum()),
            "lst_ward_mean_c": float(thermal["LST_C_mean"].mean()),
            "lst_area_weighted_mean_c": float((thermal["LST_C_mean"] * thermal["area_km2"]).sum() / thermal["area_km2"].sum()),
            "lst_min_c": float(thermal["LST_C_mean"].min()),
            "lst_max_c": float(thermal["LST_C_mean"].max()),
            "ndvi_ward_mean": float(thermal["NDVI_mean"].mean()),
            "ndvi_area_weighted_mean": float((thermal["NDVI_mean"] * thermal["area_km2"]).sum() / thermal["area_km2"].sum()),
            "min_valid_fraction": float(thermal["VALID_FRACTION_mean"].min()),
            "min_obs_count": float(thermal["OBS_COUNT_mean"].min()),
        },
        "exposure_2025": {
            "ward_count": int(len(exposure)),
            "estimated_population_total": float(exposure["estimated_population"].sum()),
            "built_surface_total_m2": float(exposure["built_surface_m2"].sum()),
            "built_up_fraction_min": float(exposure["built_up_fraction"].min()),
            "built_up_fraction_max": float(exposure["built_up_fraction"].max()),
            "invalid_built_up_fractions": int((~exposure["built_up_fraction"].between(0, 1)).sum()),
        },
    }

    if s2_path.exists():
        s2 = pd.read_csv(s2_path)
        bundle["sentinel2_2025"] = {
            "ward_count": int(len(s2)),
            "mean_ndvi": float(s2["S2_NDVI"].mean()),
            "mean_ndwi": float(s2["S2_NDWI"].mean()),
            "mean_ndbi": float(s2["S2_NDBI"].mean()),
            "min_valid_fraction": float(s2["S2_VALID_FRACTION"].min()),
            "scene_count": int(s2["s2_scene_count_season"].iloc[0]) if "s2_scene_count_season" in s2.columns else None,
        }

    if dw_path.exists():
        dw = pd.read_csv(dw_path)
        bundle["dynamic_world_2025"] = {
            "ward_count": int(len(dw)),
            "prob_sum_min": float(dw["dw_prob_sum"].min()),
            "prob_sum_max": float(dw["dw_prob_sum"].max()),
            "mode_sum_min": float(dw["dw_mode_sum"].min()),
            "mode_sum_max": float(dw["dw_mode_sum"].max()),
            "mean_trees_prob": float(dw["dw_prob_trees"].mean()),
            "mean_built_prob": float(dw["dw_prob_built"].mean()),
            "mean_entropy_norm": float(dw["dw_entropy_norm"].mean()),
        }

    if modis_inv_path.exists():
        bundle["modis_validation"] = read_json(modis_inv_path)
    if hs_sens_path.exists():
        bundle["hotspot_sensitivity"] = read_json(hs_sens_path)
    if spot_path.exists():
        bundle["spatial_spot_checks"] = read_json(spot_path)

    write_json(PROCESSED_DIR / "validation_metrics.json", bundle)
    return bundle


def main(argv: List[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="HEATWISE Phase 2 master pipeline runner")
    parser.add_argument("--skip-ee", action="store_true", help="Skip Earth Engine & external acquisition steps")
    parser.add_argument("--force", action="store_true", help="Ignore caches and recompute")
    parser.add_argument(
        "--phase",
        choices=["all", "audit", "modis", "acquire", "hotspots", "scoring", "interventions", "optimize", "checks", "bundle"],
        default="all",
    )
    args = parser.parse_args(argv)
    logger = get_logger("heatwise.run_all", default_pipeline_log_path("run_all"))

    try:
        if not args.skip_ee:
            if args.phase in ("all", "audit"):
                from pipeline import audit_landsat, repair_boundaries
                repair_boundaries.run(force=False)
                audit_landsat.run(force=args.force)

            if args.phase in ("all", "modis"):
                from pipeline import investigate_modis
                df_m, daily_m, _ = investigate_modis.run_modis_validation(force=args.force)
                investigate_modis.generate_modis_figures(df_m, daily_m)

            if args.phase in ("all", "acquire"):
                from pipeline import acquire_dynamic_world, acquire_era5, acquire_osm, acquire_sentinel2
                acquire_sentinel2.run(force=args.force)
                acquire_dynamic_world.run(force=args.force)
                acquire_era5.run(force=args.force)
                acquire_osm.run(force=args.force)

            if args.phase in ("all", "hotspots"):
                from pipeline import hotspot_sensitivity
                hotspot_sensitivity.run(force=args.force)

        if args.phase in ("all", "scoring"):
            from pipeline import priority_scoring
            priority_scoring.run()

        if args.phase in ("all", "interventions"):
            from pipeline import interventions
            interventions.run()

        if args.phase in ("all", "optimize"):
            from pipeline import optimizer
            optimizer.run_scenarios()

        if args.phase in ("all", "checks"):
            from pipeline import spatial_spot_checks
            spatial_spot_checks.run()

        if args.phase in ("all", "bundle"):
            bundle = build_validation_metrics_bundle()
            logger.info("Wrote consolidated validation_metrics.json (keys=%s)", list(bundle.keys()))

        logger.info("Pipeline completed successfully (phase=%s, skip_ee=%s).", args.phase, args.skip_ee)
        return 0
    except Exception as exc:
        logger.exception("Pipeline failed: %s", exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())
