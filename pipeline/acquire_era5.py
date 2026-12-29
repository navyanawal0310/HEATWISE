"""Phase C — Acquire ERA5-Land daily meteorological context (Mar-May, 2022-2026).

IMPORTANT: ERA5-Land native resolution is ~0.1 deg (~11.1 km). These citywide
daily and seasonal aggregates provide regional meteorological context ONLY and
must NOT be treated as independent ward-level measurements.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List

import numpy as np
import pandas as pd

from pipeline.config import (
    ERA5_LAND_COLLECTION,
    ERA5_LAND_RES_M,
    HISTORICAL_YEARS,
    PROCESSED_DIR,
    SUMMER_DATE_END_EXCLUSIVE_MD,
    SUMMER_DATE_START_MD,
)
from pipeline.core.ee_utils import init_ee, retry_call
from pipeline.core.geometry import build_ee_region_and_wards, load_wards
from pipeline.core.io_utils import cache_is_valid, write_csv
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset

DAILY_OUTPUT_PATH = PROCESSED_DIR / "era5_land_daily_bengaluru_2022_2026.csv"
SEASONAL_OUTPUT_PATH = PROCESSED_DIR / "era5_land_seasonal_summary_2022_2026.csv"


def _magnus_rh(t_c: pd.Series, td_c: pd.Series) -> pd.Series:
    """Compute approximate relative humidity (%) from 2m air temp & dew point (°C)."""
    es = np.exp((17.625 * t_c) / (243.04 + t_c))
    e = np.exp((17.625 * td_c) / (243.04 + td_c))
    return (100.0 * e / es).clip(0.0, 100.0)


def run(force: bool = False) -> pd.DataFrame:
    import ee

    logger = get_logger("heatwise.era5", default_pipeline_log_path("acquire_era5"))
    if cache_is_valid(DAILY_OUTPUT_PATH) and cache_is_valid(SEASONAL_OUTPUT_PATH) and not force:
        logger.info("Using cached ERA5-Land daily CSV at %s", DAILY_OUTPUT_PATH)
        return pd.read_csv(DAILY_OUTPUT_PATH)

    init_ee()
    wards = load_wards()
    region, _ = build_ee_region_and_wards(wards)

    bands = [
        "temperature_2m",
        "temperature_2m_max",
        "temperature_2m_min",
        "dewpoint_temperature_2m",
        "total_precipitation_sum",
        "u_component_of_wind_10m",
        "v_component_of_wind_10m",
        "surface_solar_radiation_downwards_sum",
    ]

    all_rows: List[Dict[str, Any]] = []
    for year in HISTORICAL_YEARS:
        start = f"{year}-{SUMMER_DATE_START_MD}"
        end = f"{year}-{SUMMER_DATE_END_EXCLUSIVE_MD}"
        col = ee.ImageCollection(ERA5_LAND_COLLECTION).filterDate(start, end).select(bands)

        def _extract(img):
            stats = img.reduceRegion(
                reducer=ee.Reducer.mean(),
                geometry=region,
                scale=ERA5_LAND_RES_M,
                maxPixels=1e6,
            )
            return ee.Feature(None, stats.set("date", img.date().format("YYYY-MM-dd")).set("year", year))

        feats = retry_call(
            lambda c=col: c.map(_extract).getInfo()["features"],
            label=f"era5_daily_{year}",
        )
        for f in feats:
            all_rows.append(f["properties"])
        logger.info("ERA5-Land %d: %d daily records", year, len(feats))

    df = pd.DataFrame(all_rows).sort_values("date").reset_index(drop=True)
    # Physical unit conversions
    df["t2m_mean_c"] = df["temperature_2m"] - 273.15
    df["t2m_max_c"] = df["temperature_2m_max"] - 273.15
    df["t2m_min_c"] = df["temperature_2m_min"] - 273.15
    df["dewpoint_c"] = df["dewpoint_temperature_2m"] - 273.15
    df["rh_pct_est"] = _magnus_rh(df["t2m_mean_c"], df["dewpoint_c"])
    df["precip_mm"] = df["total_precipitation_sum"] * 1000.0
    df["wind_speed_ms"] = np.sqrt(df["u_component_of_wind_10m"] ** 2 + df["v_component_of_wind_10m"] ** 2)
    df["solar_rad_mj_m2"] = df["surface_solar_radiation_downwards_sum"] / 1e6

    keep_cols = [
        "date",
        "year",
        "t2m_mean_c",
        "t2m_max_c",
        "t2m_min_c",
        "dewpoint_c",
        "rh_pct_est",
        "precip_mm",
        "wind_speed_ms",
        "solar_rad_mj_m2",
    ]
    df_out = df[keep_cols].copy()
    write_csv(df_out, DAILY_OUTPUT_PATH)

    seasonal = (
        df_out.groupby("year")
        .agg(
            n_days=("date", "size"),
            t2m_mean_c=("t2m_mean_c", "mean"),
            t2m_max_mean_c=("t2m_max_c", "mean"),
            t2m_max_peak_c=("t2m_max_c", "max"),
            t2m_min_mean_c=("t2m_min_c", "mean"),
            dewpoint_mean_c=("dewpoint_c", "mean"),
            rh_mean_pct=("rh_pct_est", "mean"),
            precip_total_mm=("precip_mm", "sum"),
            wind_speed_mean_ms=("wind_speed_ms", "mean"),
            solar_rad_mean_mj_m2=("solar_rad_mj_m2", "mean"),
        )
        .reset_index()
    )
    write_csv(seasonal, SEASONAL_OUTPUT_PATH)

    register_dataset(
        dataset_key="era5_land_daily_2022_2026",
        file_path=DAILY_OUTPUT_PATH,
        source=ERA5_LAND_COLLECTION,
        processing_params={"years": list(HISTORICAL_YEARS), "months": [3, 4, 5], "scale_m": ERA5_LAND_RES_M},
        record_count=len(df_out),
        temporal_coverage="2022-2026 March-May (daily)",
        spatial_resolution="~0.1 deg (~11.1 km) — regional context only",
        license_info="Copernicus Climate Change Service (C3S) Open License",
        notes="Citywide regional meteorological context; not independent ward-level measurements.",
    )
    register_dataset(
        dataset_key="era5_land_seasonal_summary_2022_2026",
        file_path=SEASONAL_OUTPUT_PATH,
        source="Derived from era5_land_daily_2022_2026",
        record_count=len(seasonal),
        temporal_coverage="2022-2026 March-May",
        spatial_resolution="Citywide regional summary",
    )
    logger.info("Saved ERA5-Land daily (%d rows) and seasonal summary (%d years)", len(df_out), len(seasonal))
    return df_out


if __name__ == "__main__":
    run(force=True)
