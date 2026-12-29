"""Repair raw BBMP 2023 KML ward boundaries and save validated GeoJSON."""

from __future__ import annotations

from pathlib import Path
from typing import List

import geopandas as gpd
from shapely import make_valid
from shapely.geometry import MultiPolygon

from pipeline.config import (
    ANALYTICAL_CRS,
    EXPECTED_WARD_COUNT,
    RAW_BOUNDARIES_DIR,
    WARDS_GEOJSON,
)
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset


def polygon_parts(geom) -> List:
    if geom.geom_type == "Polygon":
        return [geom]
    if hasattr(geom, "geoms"):
        return [p for part in geom.geoms for p in polygon_parts(part)]
    return []


def repair_geometry(geom) -> MultiPolygon:
    repaired = make_valid(geom)
    return MultiPolygon(polygon_parts(repaired))


def run(output_path: Path = WARDS_GEOJSON, force: bool = False) -> gpd.GeoDataFrame:
    logger = get_logger("heatwise.repair_boundaries", default_pipeline_log_path("repair_boundaries"))
    if output_path.exists() and not force:
        logger.info("Using existing repaired boundaries at %s", output_path)
        return gpd.read_file(output_path)

    kml_files = sorted(RAW_BOUNDARIES_DIR.glob("*.kml"))
    if len(kml_files) != 1:
        raise ValueError(f"Expected 1 KML file in {RAW_BOUNDARIES_DIR}, found {len(kml_files)}")

    source = kml_files[0]
    logger.info("Reading raw KML: %s", source.name)
    gdf = gpd.read_file(source)
    gdf["geometry"] = gdf.geometry.apply(repair_geometry).force_2d()
    gdf["area_km2"] = gdf.to_crs(ANALYTICAL_CRS).area / 1e6

    assert len(gdf) == EXPECTED_WARD_COUNT, f"Expected {EXPECTED_WARD_COUNT} wards, got {len(gdf)}"
    assert gdf.is_valid.all(), "Invalid geometries remain after repair"
    assert not gdf.geometry.is_empty.any(), "Empty geometries remain after repair"

    output_path.parent.mkdir(parents=True, exist_ok=True)
    gdf.to_file(output_path, driver="GeoJSON")
    register_dataset(
        dataset_key="wards_2023",
        file_path=output_path,
        source=f"BBMP 2023 historical ward boundaries KML ({source.name})",
        processing_params={"crs": ANALYTICAL_CRS, "force_2d": True, "make_valid": True},
        record_count=len(gdf),
        crs=str(gdf.crs),
        temporal_coverage="2023 historical BBMP delimitation (225 wards)",
        spatial_resolution="Vector polygon",
    )
    logger.info("Saved %d repaired wards (total area %.4f km2)", len(gdf), gdf["area_km2"].sum())
    return gdf


if __name__ == "__main__":
    run()
