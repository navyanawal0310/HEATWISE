"""Validate core ward geometry, thermal, exposure, and population reconciliation."""

from __future__ import annotations

from typing import Any, Dict

import pandas as pd

from pipeline.config import (
    EXPECTED_WARD_COUNT,
    GHSL_POP_IMAGE,
    PROCESSED_DIR,
)
from pipeline.core.ee_utils import init_ee, retry_call
from pipeline.core.geometry import build_ee_region_and_wards, compute_boundary_metrics, load_wards
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger


def run(use_ee: bool = True) -> Dict[str, Any]:
    logger = get_logger("heatwise.validate_data", default_pipeline_log_path("validate_data"))
    wards = load_wards(validate=True)
    thermal = pd.read_csv(PROCESSED_DIR / "ward_thermal_2025.csv")
    exposure = pd.read_csv(PROCESSED_DIR / "ward_exposure_2025.csv")

    b_metrics = compute_boundary_metrics(wards)
    assert thermal["ward_id"].is_unique
    assert exposure["ward_id"].is_unique
    assert set(thermal["ward_id"]) == set(exposure["ward_id"])
    assert len(thermal) == len(exposure) == EXPECTED_WARD_COUNT

    summary: Dict[str, Any] = {
        "boundaries": b_metrics,
        "thermal_2025": {
            "ward_count": int(len(thermal)),
            "eligible_wards": int(thermal["eligible"].sum()),
            "lst_mean_ward_avg_c": float(thermal["LST_C_mean"].mean()),
            "lst_min_c": float(thermal["LST_C_mean"].min()),
            "lst_max_c": float(thermal["LST_C_mean"].max()),
            "ndvi_mean_ward_avg": float(thermal["NDVI_mean"].mean()),
            "ndvi_min": float(thermal["NDVI_mean"].min()),
            "ndvi_max": float(thermal["NDVI_mean"].max()),
            "min_valid_fraction": float(thermal["VALID_FRACTION_mean"].min()),
            "min_obs_count": float(thermal["OBS_COUNT_mean"].min()),
            "missing_values": int(thermal.isna().sum().sum()),
        },
        "exposure_2025": {
            "ward_count": int(len(exposure)),
            "ward_population_sum": float(exposure["estimated_population"].sum()),
            "built_up_fraction_min": float(exposure["built_up_fraction"].min()),
            "built_up_fraction_max": float(exposure["built_up_fraction"].max()),
            "invalid_built_up_fractions": int((~exposure["built_up_fraction"].between(0, 1)).sum()),
            "negative_population_values": int((exposure["estimated_population"] < 0).sum()),
            "missing_values": int(exposure.isna().sum().sum()),
        },
    }

    if use_ee:
        import ee

        init_ee()
        region, _ = build_ee_region_and_wards(wards)
        population = ee.Image(GHSL_POP_IMAGE).select("population_count")
        city_pop = float(
            retry_call(
                lambda: population.reduceRegion(
                    reducer=ee.Reducer.sum(),
                    geometry=region,
                    crs=population.projection(),
                    scale=population.projection().nominalScale(),
                    maxPixels=1e8,
                    tileScale=4,
                ).getInfo()["population_count"],
                label="ghsl_city_population",
            )
        )
        ward_pop = summary["exposure_2025"]["ward_population_sum"]
        discrepancy_pct = 100.0 * abs(ward_pop - city_pop) / city_pop
        summary["exposure_2025"]["city_population_direct"] = city_pop
        summary["exposure_2025"]["population_discrepancy_pct"] = discrepancy_pct
        logger.info("Population reconciliation: ward=%.1f city=%.1f diff=%.4f%%", ward_pop, city_pop, discrepancy_pct)

    logger.info("Validation summary: %s", summary)
    return summary


if __name__ == "__main__":
    run(use_ee=True)
