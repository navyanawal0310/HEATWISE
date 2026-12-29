"""Audit Landsat 8/9 Collection 2 L2SP scenes intersecting the Bengaluru study area."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List

import pandas as pd

from pipeline.config import (
    HISTORICAL_YEARS,
    LANDSAT_INVENTORY_PATH,
    SUMMER_DATE_END_EXCLUSIVE_MD,
    SUMMER_DATE_START_MD,
)
from pipeline.core.ee_utils import fc_to_records, init_ee, retry_call
from pipeline.core.geometry import build_ee_region_and_wards, load_wards
from pipeline.core.io_utils import cache_is_valid, write_csv
from pipeline.core.landsat import LANDSAT_RESOLUTION_METADATA, get_landsat_collection
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset


def run(force: bool = False, output_path: Path = LANDSAT_INVENTORY_PATH) -> pd.DataFrame:
    """Audit scenes intersecting actual 225-ward union geometry (not coarse bbox)."""
    logger = get_logger("heatwise.audit_landsat", default_pipeline_log_path("audit_landsat"))
    out_union = output_path.parent / "landsat_inventory_ward_union.csv"

    if cache_is_valid(out_union) and not force:
        logger.info("Using cached ward-union Landsat inventory at %s", out_union)
        return pd.read_csv(out_union)

    init_ee()
    wards = load_wards()
    region, _ = build_ee_region_and_wards(wards)

    records: List[Dict[str, Any]] = []
    for year in HISTORICAL_YEARS:
        scenes = get_landsat_collection(
            region=region,
            start_date=f"{year}-{SUMMER_DATE_START_MD}",
            end_date=f"{year}-{SUMMER_DATE_END_EXCLUSIVE_MD}",
        )
        props = retry_call(
            lambda s=scenes: s.map(
                lambda img: img.set("acq_date", img.date().format("YYYY-MM-dd"))
            )
            .reduceColumns(
                reducer=__import__("ee").Reducer.toList(5),
                selectors=[
                    "LANDSAT_PRODUCT_ID",
                    "SPACECRAFT_ID",
                    "acq_date",
                    "CLOUD_COVER",
                    "WRS_PATH",
                ],
            )
            .getInfo()["list"],
            label=f"audit_landsat_{year}",
        )
        for pid, sc, dt, cc, path in props:
            records.append(
                {
                    "year": year,
                    "scene_id": pid,
                    "spacecraft": sc,
                    "acquisition_date": dt,
                    "cloud_cover_pct": float(cc) if cc is not None else None,
                    "wrs_path": int(path) if path is not None else None,
                }
            )
        logger.info("%d: %d L2SP scenes intersecting Bengaluru ward union", year, len(props))

    df = pd.DataFrame(records).sort_values(["year", "acquisition_date", "scene_id"]).reset_index(drop=True)
    write_csv(df, out_union)
    register_dataset(
        dataset_key="landsat_inventory_ward_union",
        file_path=out_union,
        source="LANDSAT/LC08/C02/T1_L2 + LANDSAT/LC09/C02/T1_L2",
        processing_params={
            "processing_level": "L2SP",
            "years": list(HISTORICAL_YEARS),
            "months": [3, 4, 5],
            "geometry": "225-ward union",
            "resolution_metadata": LANDSAT_RESOLUTION_METADATA,
        },
        record_count=len(df),
        temporal_coverage="2022-2026 March-May",
        spatial_resolution="100 m native thermal (delivered 30 m); 30 m optical",
        notes="Preserves original bbox-based landsat_inventory.csv (62 scenes) untouched.",
    )
    logger.info("Total ward-union scenes: %d", len(df))
    return df


if __name__ == "__main__":
    run()
