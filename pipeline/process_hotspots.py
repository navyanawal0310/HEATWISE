"""Compute historical Landsat hotspot persistence across Bengaluru wards."""

from __future__ import annotations

from pathlib import Path
from typing import Dict, Tuple

import pandas as pd

from pipeline.config import (
    ANALYTICAL_CRS,
    DEFAULT_HOTSPOT_COVERAGE_THRESHOLD,
    HISTORICAL_YEARS,
    HOTSPOT_PERCENTILE,
    LANDSAT_REDUCTION_SCALE_M,
    MIN_VALID_OBSERVATIONS,
    PROCESSED_DIR,
    SUMMER_DATE_END_EXCLUSIVE_MD,
    SUMMER_DATE_START_MD,
)
from pipeline.core.ee_utils import init_ee, reduce_regions_to_records, retry_call
from pipeline.core.geometry import build_ee_region_and_wards, load_wards
from pipeline.core.io_utils import cache_is_valid, write_csv
from pipeline.core.landsat import get_landsat_collection, preprocess_landsat
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset

OUTPUT_PATH = PROCESSED_DIR / "ward_hotspot_persistence_80.csv"


def compute_threshold_metadata(image, region):
    """Attach 90th-percentile citywide LST threshold and true citywide coverage fraction."""
    import ee

    lst = image.select("LST_C")
    threshold = lst.reduceRegion(
        reducer=ee.Reducer.percentile([HOTSPOT_PERCENTILE]),
        geometry=region,
        scale=LANDSAT_REDUCTION_SCALE_M,
        crs=ANALYTICAL_CRS,
        maxPixels=1e8,
        tileScale=4,
    ).get("LST_C")
    # sameFootprint=False counts pixels outside image footprint as 0 in denominator
    coverage = (
        lst.mask()
        .unmask(0, False)
        .reduceRegion(
            reducer=ee.Reducer.mean(),
            geometry=region,
            scale=LANDSAT_REDUCTION_SCALE_M,
            crs=ANALYTICAL_CRS,
            maxPixels=1e8,
            tileScale=4,
        )
        .get("LST_C")
    )
    return image.set({"hotspot_threshold": threshold, "scene_coverage": coverage})


def run(
    coverage_threshold: float = DEFAULT_HOTSPOT_COVERAGE_THRESHOLD,
    force: bool = False,
    output_path: Path = OUTPUT_PATH,
) -> pd.DataFrame:
    import ee

    logger = get_logger("heatwise.process_hotspots", default_pipeline_log_path("process_hotspots"))
    if cache_is_valid(output_path) and not force:
        logger.info("Using cached %s", output_path)
        return pd.read_csv(output_path)

    init_ee()
    wards = load_wards()
    region, ward_fc = build_ee_region_and_wards(wards)

    start = f"{min(HISTORICAL_YEARS)}-{SUMMER_DATE_START_MD}"
    end = f"{max(HISTORICAL_YEARS)}-{SUMMER_DATE_END_EXCLUSIVE_MD}"
    scenes = get_landsat_collection(region, start, end, summer_only=True)
    processed = scenes.map(preprocess_landsat)
    thresholded = processed.map(lambda img: compute_threshold_metadata(img, region))
    valid_scenes = thresholded.filter(ee.Filter.notNull(["hotspot_threshold"])).filter(
        ee.Filter.gte("scene_coverage", coverage_threshold)
    )

    hotspots = valid_scenes.map(
        lambda img: img.select("LST_C")
        .gte(ee.Number(img.get("hotspot_threshold")))
        .rename("HOTSPOT")
    )
    observations = hotspots.count().unmask(0, False)
    hotspot_count = hotspots.sum()
    persistence = (
        hotspot_count.divide(observations.max(1))
        .updateMask(observations.gte(MIN_VALID_OBSERVATIONS))
        .rename("hotspot_persistence")
    )
    analysis = persistence.addBands(observations.rename("valid_observations")).addBands(
        observations.gte(MIN_VALID_OBSERVATIONS).rename("coverage")
    )
    records = reduce_regions_to_records(
        image=analysis,
        collection=ward_fc,
        reducer=ee.Reducer.mean(),
        scale=LANDSAT_REDUCTION_SCALE_M,
        crs=ANALYTICAL_CRS,
        tile_scale=4,
        label=f"hotspots_{int(coverage_threshold * 100)}",
    )
    df = pd.DataFrame(records)
    df["hotspot_persistence_pct"] = df["hotspot_persistence"] * 100.0
    df = df.sort_values("hotspot_persistence_pct", ascending=False).reset_index(drop=True)
    write_csv(df, output_path)
    register_dataset(
        dataset_key=f"ward_hotspot_persistence_{int(coverage_threshold * 100)}",
        file_path=output_path,
        source="LANDSAT/LC08/C02/T1_L2 + LANDSAT/LC09/C02/T1_L2",
        processing_params={
            "coverage_threshold": coverage_threshold,
            "hotspot_percentile": HOTSPOT_PERCENTILE,
            "min_valid_observations": MIN_VALID_OBSERVATIONS,
            "unmask_same_footprint": False,
        },
        record_count=len(df),
        crs=ANALYTICAL_CRS,
        temporal_coverage="2022-2026 March-May",
        spatial_resolution="100 m native thermal (reduced at 100 m)",
    )
    return df


if __name__ == "__main__":
    run(force=True)
