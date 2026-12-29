"""Compute GHSL 2025 population and built-up surface exposure by ward."""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from pipeline.config import GHSL_BUILT_IMAGE, GHSL_POP_IMAGE, GHSL_RES_M, PROCESSED_DIR
from pipeline.core.ee_utils import fc_to_records, init_ee
from pipeline.core.geometry import build_ee_region_and_wards, load_wards
from pipeline.core.io_utils import cache_is_valid, write_csv
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset

OUTPUT_PATH = PROCESSED_DIR / "ward_exposure_2025.csv"


def run(force: bool = False, output_path: Path = OUTPUT_PATH) -> pd.DataFrame:
    import ee

    logger = get_logger("heatwise.process_exposure", default_pipeline_log_path("process_exposure"))
    if cache_is_valid(output_path) and not force:
        logger.info("Using cached %s", output_path)
        return pd.read_csv(output_path)

    init_ee()
    wards = load_wards()
    _, ward_fc = build_ee_region_and_wards(wards)

    population = ee.Image(GHSL_POP_IMAGE).select("population_count")
    built = ee.Image(GHSL_BUILT_IMAGE).select("built_surface")

    df = wards[["ward_id", "ward_name", "area_km2"]].copy()
    for name, image in {"estimated_population": population, "built_surface_m2": built}.items():
        results = image.reduceRegions(
            collection=ward_fc,
            reducer=ee.Reducer.sum(),
            crs=image.projection(),
            scale=image.projection().nominalScale(),
            tileScale=4,
        )
        records = fc_to_records(results, label=f"ghsl_{name}")
        part = pd.DataFrame(
            [{"ward_id": int(r["ward_id"]), name: r.get("sum")} for r in records]
        )
        df = df.merge(part, on="ward_id", how="left")
        logger.info("Completed GHSL reduction: %s", name)

    df["population_density"] = df["estimated_population"] / df["area_km2"]
    df["built_up_fraction"] = df["built_surface_m2"] / (df["area_km2"] * 1e6)
    write_csv(df, output_path)
    register_dataset(
        dataset_key="ward_exposure_2025",
        file_path=output_path,
        source=f"{GHSL_POP_IMAGE} + {GHSL_BUILT_IMAGE}",
        processing_params={"reducer": "sum", "crs": "native GHSL Mollweide", "scale_m": GHSL_RES_M},
        record_count=len(df),
        temporal_coverage="2025 epoch",
        spatial_resolution="100 m",
        license_info="CC BY 4.0 (European Commission JRC)",
    )
    logger.info("Total estimated population: %.0f", df["estimated_population"].sum())
    return df


if __name__ == "__main__":
    run(force=True)
