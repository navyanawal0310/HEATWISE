"""Phase C — Acquire OpenStreetMap vector context for Bengaluru via Overpass API.

Queries authoritative public OSM layers (major roads, parks/green spaces, and
cooling-relevant public facilities) with polite rate limits, mirror fallback,
and local raw caching. Never fabricates data if an endpoint is unreachable.
Records retrieval timestamp, license (ODbL 1.0), and completeness limitations.
"""

from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import geopandas as gpd
import pandas as pd
import requests
from shapely.geometry import LineString, Point, Polygon

from pipeline.config import (
    ANALYTICAL_CRS,
    HTTP_TIMEOUT_S,
    MANIFESTS_DIR,
    PROCESSED_DIR,
    RAW_OSM_DIR,
)
from pipeline.core.geometry import load_wards
from pipeline.core.io_utils import cache_is_valid, read_json, write_csv, write_json
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset

OUTPUT_PATH = PROCESSED_DIR / "ward_osm_context.csv"
METADATA_PATH = MANIFESTS_DIR / "osm_metadata.json"

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]

HEADERS = {
    "User-Agent": "HEATWISE-GRSS-SW-02-Research/2.0 (academic urban heat research project)",
}


def _query_overpass(query: str, logger) -> Tuple[Dict[str, Any], str]:
    last_err: Optional[Exception] = None
    for endpoint in OVERPASS_ENDPOINTS:
        try:
            logger.info("Querying Overpass endpoint: %s", endpoint)
            resp = requests.post(endpoint, data={"data": query}, headers=HEADERS, timeout=HTTP_TIMEOUT_S)
            resp.raise_for_status()
            return resp.json(), endpoint
        except Exception as exc:
            last_err = exc
            logger.warning("Overpass endpoint %s failed: %s", endpoint, exc)
            time.sleep(2.0)
    raise RuntimeError(f"All Overpass endpoints failed. Last error: {last_err}")


def _fetch_layer_cached(
    layer_name: str,
    query: str,
    logger,
    force: bool = False,
) -> Tuple[Dict[str, Any], str, bool]:
    raw_path = RAW_OSM_DIR / f"{layer_name}.json"
    if cache_is_valid(raw_path, min_bytes=50) and not force:
        logger.info("Using cached raw OSM layer %s", raw_path)
        payload = read_json(raw_path)
        return payload, payload.get("_endpoint", "cache"), True
    data, endpoint = _query_overpass(query, logger)
    data["_endpoint"] = endpoint
    data["_retrieved_at_utc"] = datetime.now(timezone.utc).isoformat()
    write_json(raw_path, data, indent=None)
    return data, endpoint, False


def _parks_gdf(data: Dict[str, Any]) -> gpd.GeoDataFrame:
    rows = []
    for el in data.get("elements", []):
        geom_pts = el.get("geometry")
        if el.get("type") == "way" and geom_pts and len(geom_pts) >= 4:
            coords = [(p["lon"], p["lat"]) for p in geom_pts]
            if coords[0] != coords[-1]:
                coords.append(coords[0])
            poly = Polygon(coords)
            if not poly.is_valid:
                poly = poly.buffer(0)
            if not poly.is_empty and poly.area > 0:
                rows.append({"osm_id": el["id"], "tags": el.get("tags", {}).get("leisure") or el.get("tags", {}).get("landuse"), "geometry": poly})
        elif el.get("center"):
            pt = Point(el["center"]["lon"], el["center"]["lat"])
            rows.append({"osm_id": el["id"], "tags": el.get("tags", {}).get("leisure"), "geometry": pt})
    if not rows:
        return gpd.GeoDataFrame(columns=["osm_id", "tags", "geometry"], crs="EPSG:4326")
    return gpd.GeoDataFrame(rows, crs="EPSG:4326")


def _points_gdf(data: Dict[str, Any]) -> gpd.GeoDataFrame:
    rows = []
    for el in data.get("elements", []):
        if "lat" in el and "lon" in el:
            pt = Point(el["lon"], el["lat"])
        elif "center" in el:
            pt = Point(el["center"]["lon"], el["center"]["lat"])
        else:
            continue
        tags = el.get("tags", {})
        cat = tags.get("amenity") or tags.get("leisure") or "other"
        rows.append({"osm_id": el["id"], "category": cat, "geometry": pt})
    if not rows:
        return gpd.GeoDataFrame(columns=["osm_id", "category", "geometry"], crs="EPSG:4326")
    return gpd.GeoDataFrame(rows, crs="EPSG:4326")


def _roads_gdf(data: Dict[str, Any]) -> gpd.GeoDataFrame:
    rows = []
    for el in data.get("elements", []):
        geom_pts = el.get("geometry")
        if el.get("type") == "way" and geom_pts and len(geom_pts) >= 2:
            line = LineString([(p["lon"], p["lat"]) for p in geom_pts])
            hw = el.get("tags", {}).get("highway", "unknown")
            rows.append({"osm_id": el["id"], "highway": hw, "geometry": line})
    if not rows:
        return gpd.GeoDataFrame(columns=["osm_id", "highway", "geometry"], crs="EPSG:4326")
    return gpd.GeoDataFrame(rows, crs="EPSG:4326")


def run(force: bool = False, output_path: Path = OUTPUT_PATH) -> Optional[pd.DataFrame]:
    logger = get_logger("heatwise.osm", default_pipeline_log_path("acquire_osm"))
    if cache_is_valid(output_path) and cache_is_valid(METADATA_PATH) and not force:
        logger.info("Using cached OSM ward context at %s", output_path)
        return pd.read_csv(output_path)

    wards = load_wards()
    minx, miny, maxx, maxy = wards.to_crs(4326).total_bounds
    bbox = f"{miny:.5f},{minx:.5f},{maxy:.5f},{maxx:.5f}"
    wards_utm = wards[["ward_id", "ward_name", "area_km2", "geometry"]].to_crs(ANALYTICAL_CRS)

    queries = {
        "parks": f"""
[out:json][timeout:60];
(
  way["leisure"="park"]({bbox});
  way["leisure"="garden"]({bbox});
  way["landuse"="recreation_ground"]({bbox});
);
out geom;
""",
        "public_facilities": f"""
[out:json][timeout:60];
(
  node["amenity"~"^(hospital|clinic|school|library|community_centre|drinking_water|shelter)$"]({bbox});
  way["amenity"~"^(hospital|clinic|school|library|community_centre)$"]({bbox});
);
out center;
""",
        "major_roads": f"""
[out:json][timeout:60];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"]({bbox});
);
out geom;
""",
    }

    meta: Dict[str, Any] = {
        "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
        "license": "OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)",
        "bbox_wsen": [float(miny), float(minx), float(maxy), float(maxx)],
        "layers": {},
        "completeness_limitations": [
            "OpenStreetMap coverage varies by neighbourhood; informal settlements and peripheral wards may be under-mapped.",
            "Building footprints were NOT downloaded exhaustively from Overpass to avoid timeouts; GHSL built_surface_m2 and Dynamic World built probability serve as complete citywide built-up proxies.",
            "Major road query captures motorway/trunk/primary/secondary/tertiary classes only (excludes residential/service alleys).",
            "Public cooling facilities represent amenity proxies (hospitals, clinics, schools, libraries, community centres, drinking water, shelters) and do NOT guarantee active air-conditioned cooling access.",
        ],
    }

    result_df = wards[["ward_id", "ward_name", "area_km2"]].copy()

    try:
        parks_raw, ep, cached = _fetch_layer_cached("parks", queries["parks"], logger, force=force)
        parks = _parks_gdf(parks_raw).to_crs(ANALYTICAL_CRS)
        polys = parks[parks.geometry.geom_type.isin(["Polygon", "MultiPolygon"])].copy()
        meta["layers"]["parks"] = {
            "endpoint": ep,
            "from_cache": cached,
            "osm_elements": len(parks_raw.get("elements", [])),
            "valid_polygons": int(len(polys)),
            "timestamp_osm_base": parks_raw.get("osm3s", {}).get("timestamp_osm_base"),
        }
        if len(polys) > 0:
            inter = gpd.overlay(wards_utm[["ward_id", "geometry"]], polys[["geometry"]], how="intersection", keep_geom_type=True)
            inter["park_area_km2"] = inter.geometry.area / 1e6
            park_area = inter.groupby("ward_id")["park_area_km2"].sum().reset_index()
            centroids = polys.copy()
            centroids["geometry"] = centroids.geometry.centroid
            joined_pts = gpd.sjoin(centroids[["geometry"]], wards_utm[["ward_id", "geometry"]], predicate="within", how="inner")
            park_cnt = joined_pts.groupby("ward_id").size().rename("osm_park_count").reset_index()
            result_df = result_df.merge(park_area, on="ward_id", how="left").merge(park_cnt, on="ward_id", how="left")
            result_df["osm_park_area_km2"] = result_df["park_area_km2"].fillna(0.0)
            result_df["osm_park_count"] = result_df["osm_park_count"].fillna(0).astype(int)
            result_df = result_df.drop(columns=["park_area_km2"])
            result_df["osm_park_fraction"] = (result_df["osm_park_area_km2"] / result_df["area_km2"]).clip(0.0, 1.0)
        else:
            result_df["osm_park_area_km2"] = 0.0
            result_df["osm_park_count"] = 0
            result_df["osm_park_fraction"] = 0.0

        fac_raw, ep, cached = _fetch_layer_cached("public_facilities", queries["public_facilities"], logger, force=force)
        fac = _points_gdf(fac_raw).to_crs(ANALYTICAL_CRS)
        meta["layers"]["public_facilities"] = {
            "endpoint": ep,
            "from_cache": cached,
            "osm_elements": len(fac_raw.get("elements", [])),
            "valid_points": int(len(fac)),
            "timestamp_osm_base": fac_raw.get("osm3s", {}).get("timestamp_osm_base"),
        }
        if len(fac) > 0:
            jf = gpd.sjoin(fac[["category", "geometry"]], wards_utm[["ward_id", "geometry"]], predicate="within", how="inner")
            fac_tot = jf.groupby("ward_id").size().rename("osm_public_facility_count").reset_index()
            result_df = result_df.merge(fac_tot, on="ward_id", how="left")
            result_df["osm_public_facility_count"] = result_df["osm_public_facility_count"].fillna(0).astype(int)
            for cat_key, col_name in [
                ("hospital", "osm_hospital_count"),
                ("school", "osm_school_count"),
                ("community_centre", "osm_community_centre_count"),
                ("library", "osm_library_count"),
                ("drinking_water", "osm_drinking_water_count"),
            ]:
                sub_c = jf[jf["category"] == cat_key].groupby("ward_id").size().rename(col_name).reset_index()
                result_df = result_df.merge(sub_c, on="ward_id", how="left")
                result_df[col_name] = result_df[col_name].fillna(0).astype(int)
        else:
            result_df["osm_public_facility_count"] = 0

        roads_raw, ep, cached = _fetch_layer_cached("major_roads", queries["major_roads"], logger, force=force)
        roads = _roads_gdf(roads_raw).to_crs(ANALYTICAL_CRS)
        meta["layers"]["major_roads"] = {
            "endpoint": ep,
            "from_cache": cached,
            "osm_elements": len(roads_raw.get("elements", [])),
            "valid_lines": int(len(roads)),
            "timestamp_osm_base": roads_raw.get("osm3s", {}).get("timestamp_osm_base"),
        }
        if len(roads) > 0:
            ri = gpd.overlay(roads[["geometry"]], wards_utm[["ward_id", "geometry"]], how="intersection", keep_geom_type=False)
            ri["road_len_km"] = ri.geometry.length / 1000.0
            r_sum = ri.groupby("ward_id")["road_len_km"].sum().rename("osm_major_road_km").reset_index()
            result_df = result_df.merge(r_sum, on="ward_id", how="left")
            result_df["osm_major_road_km"] = result_df["osm_major_road_km"].fillna(0.0)
            result_df["osm_major_road_density_km_per_km2"] = result_df["osm_major_road_km"] / result_df["area_km2"]
        else:
            result_df["osm_major_road_km"] = 0.0
            result_df["osm_major_road_density_km_per_km2"] = 0.0

        meta["status"] = "success"
        write_csv(result_df, output_path)
        write_json(METADATA_PATH, meta)
        register_dataset(
            dataset_key="ward_osm_context",
            file_path=output_path,
            source="OpenStreetMap via Overpass API",
            processing_params={"layers": list(queries.keys()), "crs": ANALYTICAL_CRS},
            record_count=len(result_df),
            crs=ANALYTICAL_CRS,
            temporal_coverage=str(meta["retrieved_at_utc"][:10]),
            spatial_resolution="Vector features aggregated to 225 wards",
            license_info="ODbL 1.0",
            notes="Parks, major roads (motorway-tertiary), and public facility proxies. Building footprints excluded due to Overpass size limits.",
        )
        logger.info(
            "Saved OSM ward context (%d wards): total parks=%d, facilities=%d, major_road_km=%.1f",
            len(result_df),
            int(result_df["osm_park_count"].sum()),
            int(result_df["osm_public_facility_count"].sum()),
            float(result_df["osm_major_road_km"].sum()),
        )
        return result_df

    except Exception as exc:
        meta["status"] = "blocked"
        meta["error"] = str(exc)
        write_json(METADATA_PATH, meta)
        logger.error("OSM acquisition blocked/failed: %s", exc)
        return None


if __name__ == "__main__":
    run(force=False)
