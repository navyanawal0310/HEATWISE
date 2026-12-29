"""Ward boundary loading and geometry helpers without Earth Engine side effects."""

from __future__ import annotations

from pathlib import Path
from typing import Tuple

import geopandas as gpd
import pandas as pd

from pipeline.config import (
    ANALYTICAL_CRS,
    EXPECTED_WARD_COUNT,
    WARDS_GEOJSON,
)


def load_wards(path: Path = WARDS_GEOJSON, validate: bool = True) -> gpd.GeoDataFrame:
    """Load the repaired 225 BBMP 2023 ward boundaries.

    Performs structural validation checks when ``validate=True``.
    """
    gdf = gpd.read_file(path)
    gdf["ward_id"] = gdf["id2"].astype(int)
    gdf["ward_name"] = gdf["name_en"].astype(str)

    if "area_km2" not in gdf.columns:
        gdf["area_km2"] = gdf.to_crs(ANALYTICAL_CRS).area / 1e6

    if validate:
        if len(gdf) != EXPECTED_WARD_COUNT:
            raise ValueError(f"Expected {EXPECTED_WARD_COUNT} wards, got {len(gdf)}")
        if not gdf["ward_id"].is_unique:
            raise ValueError("Duplicate ward_id values found in ward boundaries")
        if set(gdf["ward_id"]) != set(range(1, EXPECTED_WARD_COUNT + 1)):
            raise ValueError("ward_id set is not contiguous 1..225")
        if not gdf.geometry.is_valid.all():
            invalid_count = int((~gdf.geometry.is_valid).sum())
            raise ValueError(f"Found {invalid_count} invalid ward geometries")
        if gdf.geometry.is_empty.any():
            raise ValueError("Found empty ward geometries")

    return gdf.sort_values("ward_id").reset_index(drop=True)


def compute_boundary_metrics(wards: gpd.GeoDataFrame) -> dict:
    """Compute planar area and overlap metrics in the analytical CRS (EPSG:32643)."""
    projected = wards.to_crs(ANALYTICAL_CRS)
    total_area_m2 = float(projected.area.sum())
    union_area_m2 = float(projected.geometry.union_all().area)
    overlap_m2 = max(0.0, total_area_m2 - union_area_m2)
    overlap_pct = 100.0 * overlap_m2 / total_area_m2 if total_area_m2 > 0 else 0.0

    census_2011_sum = None
    if "population" in wards.columns:
        census_2011_sum = float(pd.to_numeric(wards["population"], errors="coerce").sum())

    return {
        "ward_count": int(len(wards)),
        "crs": ANALYTICAL_CRS,
        "total_area_km2": total_area_m2 / 1e6,
        "union_area_km2": union_area_m2 / 1e6,
        "overlap_m2": overlap_m2,
        "overlap_pct": overlap_pct,
        "invalid_geometries": int((~wards.geometry.is_valid).sum()),
        "empty_geometries": int(wards.geometry.is_empty.sum()),
        "census_2011_population_sum": census_2011_sum,
    }


def build_ee_region_and_wards(wards: gpd.GeoDataFrame) -> Tuple[object, object]:
    """Convert validated ward GeoDataFrame to Earth Engine (region, ward_fc).

    Imports ``ee`` lazily so pure local tests never require Earth Engine.
    """
    import ee

    wards_4326 = wards.to_crs(4326) if wards.crs is not None else wards
    region = ee.Geometry(wards_4326.geometry.union_all().__geo_interface__)

    features = [
        ee.Feature(
            ee.Geometry(row.geometry.__geo_interface__),
            {
                "ward_id": int(row["ward_id"]),
                "ward_name": str(row["ward_name"]),
                "area_km2": float(row["area_km2"]),
            },
        )
        for _, row in wards_4326.iterrows()
    ]
    ward_fc = ee.FeatureCollection(features)
    return region, ward_fc
