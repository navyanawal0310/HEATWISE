"""Automated tests for ward boundaries, data integrity, reconciliation, and physical ranges."""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd
import pytest

from pipeline.config import ANALYTICAL_CRS, EXPECTED_WARD_COUNT, PROCESSED_DIR
from pipeline.core.geometry import compute_boundary_metrics, load_wards


def test_ward_ids_unique_and_contiguous():
    wards = load_wards(validate=True)
    assert len(wards) == EXPECTED_WARD_COUNT
    assert wards["ward_id"].is_unique
    assert set(wards["ward_id"]) == set(range(1, EXPECTED_WARD_COUNT + 1))


def test_ward_geometries_valid_and_minimal_overlap():
    wards = load_wards(validate=True)
    metrics = compute_boundary_metrics(wards)
    assert metrics["invalid_geometries"] == 0
    assert metrics["empty_geometries"] == 0
    assert metrics["overlap_pct"] < 0.01  # < 0.01% overlap
    assert 700.0 <= metrics["total_area_km2"] <= 740.0


def test_thermal_2025_integrity_and_ranges():
    df = pd.read_csv(PROCESSED_DIR / "ward_thermal_2025.csv")
    assert len(df) == EXPECTED_WARD_COUNT
    assert df["ward_id"].is_unique
    assert df[["LST_C_mean", "NDVI_mean", "OBS_COUNT_mean", "VALID_FRACTION_mean"]].isna().sum().sum() == 0
    assert df["LST_C_mean"].between(25.0, 52.0).all()
    assert df["NDVI_mean"].between(-0.2, 0.9).all()
    assert df["VALID_FRACTION_mean"].between(0.0, 1.0).all()
    assert df["OBS_COUNT_mean"].min() >= 3.0
    assert df["eligible"].all()


def test_exposure_2025_integrity_and_ranges():
    df = pd.read_csv(PROCESSED_DIR / "ward_exposure_2025.csv")
    assert len(df) == EXPECTED_WARD_COUNT
    assert df["ward_id"].is_unique
    assert df.isna().sum().sum() == 0
    assert (df["estimated_population"] >= 0).all()
    assert df["built_up_fraction"].between(0.0, 1.0).all()
    assert 12_000_000 <= df["estimated_population"].sum() <= 15_000_000


def test_historical_dataset_completeness():
    df = pd.read_csv(PROCESSED_DIR / "ward_historical_2022_2026.csv")
    assert len(df) == EXPECTED_WARD_COUNT * 5
    assert sorted(df["year"].unique().tolist()) == [2022, 2023, 2024, 2025, 2026]
    assert df["LST_C"].between(25.0, 52.0).all()
    assert df["NDVI"].between(-0.2, 0.9).all()
    assert df["VALID_FRACTION"].between(0.0, 1.0).all()


def test_sentinel2_metrics_ranges():
    path = PROCESSED_DIR / "ward_sentinel2_2025.csv"
    if not path.exists():
        pytest.skip("Sentinel-2 output not present")
    df = pd.read_csv(path)
    assert len(df) == EXPECTED_WARD_COUNT
    assert df["ward_id"].is_unique
    assert df["S2_NDVI"].between(-0.5, 1.0).all()
    assert df["S2_NDWI"].between(-1.0, 1.0).all()
    assert df["S2_NDBI"].between(-1.0, 1.0).all()
    assert df["S2_VALID_FRACTION"].between(0.0, 1.0).all()


def test_dynamic_world_fraction_reconciliation():
    path = PROCESSED_DIR / "ward_dynamic_world_2025.csv"
    if not path.exists():
        pytest.skip("Dynamic World output not present")
    df = pd.read_csv(path)
    assert len(df) == EXPECTED_WARD_COUNT
    assert df["ward_id"].is_unique
    assert df["dw_prob_sum"].between(0.97, 1.03).all()
    assert df["dw_mode_sum"].between(0.97, 1.03).all()
    assert df["dw_entropy_norm"].between(0.0, 1.0).all()


def test_era5_physical_ranges():
    path = PROCESSED_DIR / "era5_land_daily_bengaluru_2022_2026.csv"
    if not path.exists():
        pytest.skip("ERA5 output not present")
    df = pd.read_csv(path)
    assert len(df) == 92 * 5
    assert df["t2m_mean_c"].between(15.0, 42.0).all()
    assert df["rh_pct_est"].between(5.0, 100.0).all()
    assert (df["precip_mm"] >= 0.0).all()
    assert (df["wind_speed_ms"] >= 0.0).all()


def test_master_table_no_duplicates_and_valid_coverage():
    path = PROCESSED_DIR / "ward_master_2025.csv"
    assert path.exists()
    df = pd.read_csv(path)
    assert len(df) == EXPECTED_WARD_COUNT
    assert df["ward_id"].is_unique
    assert df["priority_score"].isna().sum() == 0
    assert df["data_quality_score"].between(0.0, 100.0).all()
