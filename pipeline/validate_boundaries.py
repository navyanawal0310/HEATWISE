"""Validate raw KML ward boundaries and repaired GeoJSON geometry metrics."""

from __future__ import annotations

import geopandas as gpd

from pipeline.config import RAW_BOUNDARIES_DIR, WARDS_GEOJSON
from pipeline.core.geometry import compute_boundary_metrics, load_wards
from pipeline.core.logging_utils import get_logger


def run() -> dict:
    logger = get_logger("heatwise.validate_boundaries")
    kml_files = sorted(RAW_BOUNDARIES_DIR.glob("*.kml"))
    if len(kml_files) != 1:
        raise ValueError(f"Expected 1 KML file, found {len(kml_files)}")

    raw = gpd.read_file(kml_files[0])
    logger.info(
        "Raw KML %s: %d features, CRS=%s, invalid=%d, empty=%d",
        kml_files[0].name,
        len(raw),
        raw.crs,
        int((~raw.is_valid).sum()),
        int(raw.geometry.is_empty.sum()),
    )

    repaired = load_wards(WARDS_GEOJSON, validate=True)
    metrics = compute_boundary_metrics(repaired)
    logger.info("Repaired boundary metrics: %s", metrics)
    return metrics


if __name__ == "__main__":
    run()
