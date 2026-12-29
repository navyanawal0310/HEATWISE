"""Phase C — Acquire Google Dynamic World V1 land-cover fractions & uncertainty (Mar-May 2025)."""

from __future__ import annotations

from pathlib import Path
from typing import List

import numpy as np
import pandas as pd

from pipeline.config import (
    ANALYTICAL_CRS,
    BASELINE_YEAR,
    DYNAMIC_WORLD_COLLECTION,
    DYNAMIC_WORLD_RES_M,
    PROCESSED_DIR,
    SUMMER_DATE_END_EXCLUSIVE_MD,
    SUMMER_DATE_START_MD,
)
from pipeline.core.ee_utils import init_ee, reduce_regions_to_records, retry_call
from pipeline.core.geometry import build_ee_region_and_wards, load_wards
from pipeline.core.io_utils import cache_is_valid, write_csv
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset

OUTPUT_PATH = PROCESSED_DIR / "ward_dynamic_world_2025.csv"
REDUCTION_SCALE_M = 20

DW_CLASSES: List[str] = [
    "water",
    "trees",
    "grass",
    "flooded_vegetation",
    "crops",
    "shrub_and_scrub",
    "built",
    "bare",
    "snow_and_ice",
]


def run(force: bool = False, output_path: Path = OUTPUT_PATH) -> pd.DataFrame:
    import ee

    logger = get_logger("heatwise.dynamic_world", default_pipeline_log_path("acquire_dynamic_world"))
    if cache_is_valid(output_path) and not force:
        logger.info("Using cached %s", output_path)
        return pd.read_csv(output_path)

    init_ee()
    wards = load_wards()
    region, ward_fc = build_ee_region_and_wards(wards)

    start = f"{BASELINE_YEAR}-{SUMMER_DATE_START_MD}"
    end = f"{BASELINE_YEAR}-{SUMMER_DATE_END_EXCLUSIVE_MD}"

    dw_col = (
        ee.ImageCollection(DYNAMIC_WORLD_COLLECTION)
        .filterBounds(region)
        .filterDate(start, end)
    )
    img_count = int(retry_call(lambda: dw_col.size().getInfo(), label="dw_image_count"))
    logger.info("Dynamic World images intersecting Bengaluru: %d", img_count)

    # Mean class probability image across season (each pixel sums to ~1.0)
    prob_mean = dw_col.select(DW_CLASSES).mean()
    obs_count = dw_col.select("label").count().unmask(0, False).rename("dw_obs_count")

    # Pixel-level entropy uncertainty: -sum(p * ln(p)), normalized by ln(9) to [0, 1]
    eps = 1e-6
    entropy_terms = [
        prob_mean.select(c).clamp(eps, 1.0).multiply(prob_mean.select(c).clamp(eps, 1.0).log()).multiply(-1.0)
        for c in DW_CLASSES
    ]
    entropy = entropy_terms[0]
    for term in entropy_terms[1:]:
        entropy = entropy.add(term)
    entropy_norm = entropy.divide(float(np.log(len(DW_CLASSES)))).rename("dw_entropy_norm")

    # Top-class probability confidence (max probability across 9 classes)
    max_prob = prob_mean.reduce(ee.Reducer.max()).rename("dw_max_prob_mean")
    ambiguity = ee.Image.constant(1.0).subtract(max_prob).rename("dw_ambiguity_mean")

    # Mode hard-label one-hot indicators -> exact ward area fractions summing to 1.0
    label_mode = dw_col.select("label").reduce(ee.Reducer.mode())
    hard_bands = [
        label_mode.eq(idx).rename(f"dw_mode_{cls}")
        for idx, cls in enumerate(DW_CLASSES)
    ]

    prob_bands = prob_mean.rename([f"dw_prob_{c}" for c in DW_CLASSES])
    stack = prob_bands.addBands(hard_bands).addBands(
        [entropy_norm, max_prob, ambiguity, obs_count]
    ).clip(region)

    records = reduce_regions_to_records(
        image=stack,
        collection=ward_fc,
        reducer=ee.Reducer.mean(),
        scale=REDUCTION_SCALE_M,
        crs=ANALYTICAL_CRS,
        tile_scale=8,
        label="dynamic_world_ward_means",
    )
    df = pd.DataFrame(records).sort_values("ward_id").reset_index(drop=True)

    prob_cols = [f"dw_prob_{c}" for c in DW_CLASSES]
    mode_cols = [f"dw_mode_{c}" for c in DW_CLASSES]
    df["dw_prob_sum"] = df[prob_cols].sum(axis=1)
    df["dw_mode_sum"] = df[mode_cols].sum(axis=1)
    # Convenient aggregated vegetation / impervious proxies
    df["dw_veg_total_prob"] = df[["dw_prob_trees", "dw_prob_grass", "dw_prob_shrub_and_scrub", "dw_prob_crops", "dw_prob_flooded_vegetation"]].sum(axis=1)
    df["dw_image_count_season"] = img_count

    write_csv(df, output_path)
    register_dataset(
        dataset_key="ward_dynamic_world_2025",
        file_path=output_path,
        source=DYNAMIC_WORLD_COLLECTION,
        processing_params={
            "year": BASELINE_YEAR,
            "months": [3, 4, 5],
            "classes": DW_CLASSES,
            "native_res_m": DYNAMIC_WORLD_RES_M,
            "reduction_scale_m": REDUCTION_SCALE_M,
            "image_count": img_count,
        },
        record_count=len(df),
        crs=ANALYTICAL_CRS,
        temporal_coverage="2025-03-01 to 2025-05-31",
        spatial_resolution="10 m native (reduced at 20 m)",
        license_info="CC BY 4.0 (Google / WRI)",
    )
    logger.info(
        "Saved Dynamic World (%d wards): prob_sum=[%.5f, %.5f], mode_sum=[%.5f, %.5f], mean_trees=%.3f, mean_built=%.3f",
        len(df),
        df["dw_prob_sum"].min(),
        df["dw_prob_sum"].max(),
        df["dw_mode_sum"].min(),
        df["dw_mode_sum"].max(),
        df["dw_prob_trees"].mean(),
        df["dw_prob_built"].mean(),
    )
    return df


if __name__ == "__main__":
    run(force=True)
