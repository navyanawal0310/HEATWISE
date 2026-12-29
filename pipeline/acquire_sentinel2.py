"""Phase C — Acquire Sentinel-2 SR Harmonized (March-May 2025) optical metrics for 225 wards.

Computes cloud/shadow-masked seasonal median NDVI, NDWI, NDBI, greenness coverage
proxies (NDVI > 0.30, NDVI > 0.50), valid observation count, and valid fraction.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from pipeline.config import (
    ANALYTICAL_CRS,
    BASELINE_YEAR,
    PROCESSED_DIR,
    SENTINEL2_COLLECTION,
    SENTINEL2_OPTICAL_RES_M,
    SENTINEL2_SWIR_RES_M,
    SUMMER_DATE_END_EXCLUSIVE_MD,
    SUMMER_DATE_START_MD,
)
from pipeline.core.ee_utils import init_ee, reduce_regions_to_records, retry_call
from pipeline.core.geometry import build_ee_region_and_wards, load_wards
from pipeline.core.io_utils import cache_is_valid, write_csv
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset

OUTPUT_PATH = PROCESSED_DIR / "ward_sentinel2_2025.csv"
REDUCTION_SCALE_M = 20  # Matches SWIR B11 native 20 m; keeps 717 km2 reduction reliable in EE


def _mask_s2(image):
    """Mask clouds, shadows, cirrus, saturated, and no-data pixels using SCL + QA60."""
    scl = image.select("SCL")
    # Exclude: 0=No data, 1=Saturated/defective, 2=Dark/cast shadow, 3=Cloud shadow,
    # 7=Unclassified, 8=Cloud medium prob, 9=Cloud high prob, 10=Thin cirrus, 11=Snow/ice
    # Keep: 4=Vegetation, 5=Bare/non-vegetated, 6=Water
    scl_good = scl.eq(4).Or(scl.eq(5)).Or(scl.eq(6))

    qa = image.select("QA60")
    cloud_bit = 1 << 10
    cirrus_bit = 1 << 11
    qa_clear = qa.bitwiseAnd(cloud_bit).eq(0).And(qa.bitwiseAnd(cirrus_bit).eq(0))

    green = image.select("B3").multiply(0.0001)
    red = image.select("B4").multiply(0.0001)
    nir = image.select("B8").multiply(0.0001)
    swir1 = image.select("B11").multiply(0.0001)

    ndvi = nir.subtract(red).divide(nir.add(red)).rename("S2_NDVI")
    ndwi = green.subtract(nir).divide(green.add(nir)).rename("S2_NDWI")
    ndbi = swir1.subtract(nir).divide(swir1.add(nir)).rename("S2_NDBI")

    return (
        ndvi.addBands([ndwi, ndbi])
        .updateMask(scl_good.And(qa_clear))
        .copyProperties(image, ["system:time_start"])
    )


def run(force: bool = False, output_path: Path = OUTPUT_PATH) -> pd.DataFrame:
    import ee

    logger = get_logger("heatwise.sentinel2", default_pipeline_log_path("acquire_sentinel2"))
    if cache_is_valid(output_path) and not force:
        logger.info("Using cached %s", output_path)
        return pd.read_csv(output_path)

    init_ee()
    wards = load_wards()
    region, ward_fc = build_ee_region_and_wards(wards)

    start = f"{BASELINE_YEAR}-{SUMMER_DATE_START_MD}"
    end = f"{BASELINE_YEAR}-{SUMMER_DATE_END_EXCLUSIVE_MD}"

    s2_raw = (
        ee.ImageCollection(SENTINEL2_COLLECTION)
        .filterBounds(region)
        .filterDate(start, end)
        .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 80))
    )
    scene_count = int(retry_call(lambda: s2_raw.size().getInfo(), label="s2_scene_count"))
    logger.info("Sentinel-2 scenes (<80%% cloud) intersecting Bengaluru: %d", scene_count)

    s2 = s2_raw.map(_mask_s2)
    median_img = s2.median()
    obs_count = s2.select("S2_NDVI").count().unmask(0, False).rename("S2_OBS_COUNT")
    valid_flag = obs_count.gte(1).rename("S2_VALID_FRACTION")
    veg_03 = median_img.select("S2_NDVI").gte(0.30).rename("S2_VEG_FRAC_03")
    veg_05 = median_img.select("S2_NDVI").gte(0.50).rename("S2_VEG_FRAC_05")
    water_pos = median_img.select("S2_NDWI").gt(0.0).rename("S2_WATER_FRAC")
    built_pos = median_img.select("S2_NDBI").gt(0.0).rename("S2_BUILT_NDBI_FRAC")

    stack = (
        median_img.updateMask(valid_flag)
        .addBands([veg_03, veg_05, water_pos, built_pos, obs_count, valid_flag])
        .clip(region)
    )

    records = reduce_regions_to_records(
        image=stack,
        collection=ward_fc,
        reducer=ee.Reducer.mean(),
        scale=REDUCTION_SCALE_M,
        crs=ANALYTICAL_CRS,
        tile_scale=8,
        label="sentinel2_ward_means",
    )
    df = pd.DataFrame(records).sort_values("ward_id").reset_index(drop=True)
    df["s2_scene_count_season"] = scene_count
    write_csv(df, output_path)

    register_dataset(
        dataset_key="ward_sentinel2_2025",
        file_path=output_path,
        source=SENTINEL2_COLLECTION,
        processing_params={
            "year": BASELINE_YEAR,
            "months": [3, 4, 5],
            "cloud_filter_pct": 80,
            "masking": "SCL in {4,5,6} AND QA60 bits 10,11 clear",
            "native_optical_res_m": SENTINEL2_OPTICAL_RES_M,
            "native_swir_res_m": SENTINEL2_SWIR_RES_M,
            "reduction_scale_m": REDUCTION_SCALE_M,
            "unmask_same_footprint": False,
            "scene_count": scene_count,
        },
        record_count=len(df),
        crs=ANALYTICAL_CRS,
        temporal_coverage="2025-03-01 to 2025-05-31",
        spatial_resolution="10 m optical / 20 m SWIR native (reduced at 20 m)",
        license_info="Copernicus Open Access (free & open)",
    )
    logger.info(
        "Saved Sentinel-2 ward metrics (%d wards): mean NDVI=%.4f, NDWI=%.4f, NDBI=%.4f, min valid_frac=%.4f",
        len(df),
        df["S2_NDVI"].mean(),
        df["S2_NDWI"].mean(),
        df["S2_NDBI"].mean(),
        df["S2_VALID_FRACTION"].min(),
    )
    return df


if __name__ == "__main__":
    run(force=True)
