"""Process 2025 March-May Landsat 8/9 thermal baseline with strict coverage accounting.

Refactored to be side-effect-free on import. Uses ``.unmask(0, False)`` so pixels
outside all image footprints are explicitly counted as 0 in coverage denominators.
"""

from __future__ import annotations

from pathlib import Path
from typing import Dict, Tuple

import pandas as pd

from pipeline.config import (
    ANALYTICAL_CRS,
    BASELINE_YEAR,
    LANDSAT_REDUCTION_SCALE_M,
    MIN_VALID_OBSERVATIONS,
    MIN_WARD_VALID_FRACTION,
    PROCESSED_DIR,
)
from pipeline.core.ee_utils import init_ee, reduce_regions_to_records, retry_call
from pipeline.core.geometry import build_ee_region_and_wards, load_wards
from pipeline.core.io_utils import cache_is_valid, write_csv
from pipeline.core.landsat import (
    LANDSAT_RESOLUTION_METADATA,
    get_landsat_summer_collection,
    preprocess_landsat,
)
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset

OUTPUT_PATH = PROCESSED_DIR / "ward_thermal_2025.csv"
CITY_STATS_CACHE = PROCESSED_DIR / "city_thermal_stats_2025.json"


def compute_2025_thermal(
    force: bool = False,
    output_path: Path = OUTPUT_PATH,
    preserve_existing: bool = True,
) -> pd.DataFrame:
    """Compute or load 2025 baseline thermal & NDVI metrics for all 225 wards."""
    import ee

    from pipeline.core.io_utils import write_json

    logger = get_logger("heatwise.process_landsat", default_pipeline_log_path("process_landsat"))
    if cache_is_valid(output_path) and preserve_existing and not force:
        logger.info("Preserving existing %s (use force=True to recompute)", output_path)
        return pd.read_csv(output_path)

    init_ee()
    wards = load_wards()
    region, ward_fc = build_ee_region_and_wards(wards)

    landsat = get_landsat_summer_collection(region, BASELINE_YEAR)
    processed = landsat.map(preprocess_landsat)
    scene_count = int(retry_call(lambda: landsat.size().getInfo(), label="landsat_2025_size"))

    composite = processed.median().clip(region)
    # sameFootprint=False ensures pixels outside all footprints count as 0 observations
    count = processed.select("LST_C").count().unmask(0, False).rename("OBS_COUNT")
    eligible = count.gte(MIN_VALID_OBSERVATIONS)

    city_img = composite.addBands(count).clip(region)
    city_stats = retry_call(
        lambda: city_img.reduceRegion(
            reducer=ee.Reducer.mean(),
            geometry=region,
            scale=LANDSAT_REDUCTION_SCALE_M,
            crs=ANALYTICAL_CRS,
            maxPixels=1e8,
            tileScale=4,
        ).getInfo(),
        label="city_thermal_stats_2025",
    )
    city_stats["scene_count"] = scene_count
    city_stats["resolution_metadata"] = LANDSAT_RESOLUTION_METADATA
    write_json(CITY_STATS_CACHE, city_stats)
    logger.info("Citywide 2025 pixel means (%d scenes): %s", scene_count, city_stats)

    analysis = (
        composite.updateMask(eligible)
        .addBands(count)
        .addBands(eligible.rename("VALID_FRACTION"))
        .clip(region)
    )
    reducer = ee.Reducer.mean().combine(
        reducer2=ee.Reducer.percentile([90]),
        sharedInputs=True,
    )
    records = reduce_regions_to_records(
        image=analysis,
        collection=ward_fc,
        reducer=reducer,
        scale=LANDSAT_REDUCTION_SCALE_M,
        crs=ANALYTICAL_CRS,
        tile_scale=4,
        label="ward_thermal_2025",
    )
    df = pd.DataFrame(records)
    df["eligible"] = df["VALID_FRACTION_mean"] >= MIN_WARD_VALID_FRACTION
    df = df.sort_values("LST_C_mean", ascending=False).reset_index(drop=True)

    target = output_path if not (preserve_existing and output_path.exists()) else PROCESSED_DIR / "ward_thermal_2025_v2.csv"
    write_csv(df, target)
    register_dataset(
        dataset_key="ward_thermal_2025",
        file_path=target,
        source="LANDSAT/LC08/C02/T1_L2 + LANDSAT/LC09/C02/T1_L2",
        processing_params={
            "year": BASELINE_YEAR,
            "months": [3, 4, 5],
            "min_valid_observations": MIN_VALID_OBSERVATIONS,
            "min_ward_valid_fraction": MIN_WARD_VALID_FRACTION,
            "unmask_same_footprint": False,
            "scale_m": LANDSAT_REDUCTION_SCALE_M,
            "crs": ANALYTICAL_CRS,
            "scene_count": scene_count,
            "resolution_metadata": LANDSAT_RESOLUTION_METADATA,
        },
        record_count=len(df),
        crs=ANALYTICAL_CRS,
        temporal_coverage="2025-03-01 to 2025-05-31",
        spatial_resolution="100 m native thermal (delivered 30 m); reduced at 100 m",
    )
    logger.info("Saved %d wards (%d eligible) to %s", len(df), int(df["eligible"].sum()), target)
    return df


if __name__ == "__main__":
    compute_2025_thermal(force=True, preserve_existing=False)
