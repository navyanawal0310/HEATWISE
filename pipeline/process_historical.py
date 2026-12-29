"""Process historical March-May Landsat 8/9 ward summaries (2022-2026)."""

from __future__ import annotations

from pathlib import Path
from typing import List

import pandas as pd

from pipeline.config import (
    ANALYTICAL_CRS,
    HISTORICAL_YEARS,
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

OUTPUT_PATH = PROCESSED_DIR / "ward_historical_2022_2026.csv"


def run(force: bool = False, output_path: Path = OUTPUT_PATH) -> pd.DataFrame:
    import ee

    logger = get_logger("heatwise.process_historical", default_pipeline_log_path("process_historical"))
    if cache_is_valid(output_path) and not force:
        logger.info("Using cached %s", output_path)
        return pd.read_csv(output_path)

    init_ee()
    wards = load_wards()
    region, ward_fc = build_ee_region_and_wards(wards)

    all_records: List[pd.DataFrame] = []
    scene_counts = {}
    for year in HISTORICAL_YEARS:
        scenes = get_landsat_summer_collection(region, year)
        n_scenes = int(retry_call(lambda s=scenes: s.size().getInfo(), label=f"scenes_{year}"))
        scene_counts[year] = n_scenes

        processed = scenes.map(preprocess_landsat)
        # sameFootprint=False ensures pixels outside all footprints count as 0
        count = processed.select("LST_C").count().unmask(0, False)
        eligible = count.gte(MIN_VALID_OBSERVATIONS)

        composite = (
            processed.median()
            .updateMask(eligible)
            .addBands(count.rename("OBS_COUNT"))
            .addBands(eligible.rename("VALID_FRACTION"))
            .clip(region)
        )
        records = reduce_regions_to_records(
            image=composite,
            collection=ward_fc,
            reducer=ee.Reducer.mean(),
            scale=LANDSAT_REDUCTION_SCALE_M,
            crs=ANALYTICAL_CRS,
            tile_scale=4,
            label=f"historical_{year}",
        )
        df = pd.DataFrame(records)
        df["year"] = year
        df["scene_count_year"] = n_scenes
        df["eligible"] = df["VALID_FRACTION"] >= MIN_WARD_VALID_FRACTION
        all_records.append(df)
        logger.info("%d: %d scenes, %d eligible wards", year, n_scenes, int(df["eligible"].sum()))

    historical = pd.concat(all_records, ignore_index=True)
    write_csv(historical, output_path)
    register_dataset(
        dataset_key="ward_historical_2022_2026",
        file_path=output_path,
        source="LANDSAT/LC08/C02/T1_L2 + LANDSAT/LC09/C02/T1_L2",
        processing_params={
            "years": list(HISTORICAL_YEARS),
            "scene_counts_by_year": scene_counts,
            "min_valid_observations": MIN_VALID_OBSERVATIONS,
            "min_ward_valid_fraction": MIN_WARD_VALID_FRACTION,
            "unmask_same_footprint": False,
            "scale_m": LANDSAT_REDUCTION_SCALE_M,
            "crs": ANALYTICAL_CRS,
            "resolution_metadata": LANDSAT_RESOLUTION_METADATA,
        },
        record_count=len(historical),
        crs=ANALYTICAL_CRS,
        temporal_coverage="2022-2026 March-May (5 seasons)",
        spatial_resolution="100 m native thermal (delivered 30 m); reduced at 100 m",
    )
    logger.info("Saved %d ward-year records to %s", len(historical), output_path)
    return historical


if __name__ == "__main__":
    run(force=True)
