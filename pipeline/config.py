"""Central configuration for the HEATWISE analytical pipeline.

Importing this module performs no I/O, network calls, or Earth Engine initialization.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, Tuple

# ---------------------------------------------------------------------------
# Project & Paths
# ---------------------------------------------------------------------------
PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent
DATA_DIR: Path = PROJECT_ROOT / "data"
RAW_DIR: Path = DATA_DIR / "raw"
RAW_BOUNDARIES_DIR: Path = RAW_DIR / "boundaries"
RAW_OSM_DIR: Path = RAW_DIR / "osm"
CACHE_DIR: Path = DATA_DIR / "cache"
MANIFESTS_DIR: Path = DATA_DIR / "manifests"
PROCESSED_DIR: Path = DATA_DIR / "processed"
FIGURES_DIR: Path = DATA_DIR / "figures"
RESEARCH_DIR: Path = PROJECT_ROOT / "research"
LOGS_DIR: Path = DATA_DIR / "cache" / "logs"

# Existing authoritative datasets (preserved untouched)
WARDS_GEOJSON: Path = PROCESSED_DIR / "wards_2023.geojson"
DATASET_MANIFEST_PATH: Path = MANIFESTS_DIR / "dataset_manifest.json"
LANDSAT_INVENTORY_PATH: Path = MANIFESTS_DIR / "landsat_inventory.csv"

# ---------------------------------------------------------------------------
# Versioning & Reproducibility Metadata
# ---------------------------------------------------------------------------
PIPELINE_VERSION: str = "2.0.0"
PROJECT_CODE: str = "GRSS-SW-02"
PROJECT_TITLE: str = "HEATWISE — Bengaluru Urban Heat Intelligence & Intervention Decision-Support"

# ---------------------------------------------------------------------------
# Earth Engine & Spatial Settings
# ---------------------------------------------------------------------------
EE_PROJECT: str = "heatwise-518705"
GEOGRAPHIC_CRS: str = "EPSG:4326"
ANALYTICAL_CRS: str = "EPSG:32643"  # UTM Zone 43N (Bengaluru)
EXPECTED_WARD_COUNT: int = 225

# Resolution metadata (explicitly distinguishing native vs delivered resolution)
LANDSAT_THERMAL_NATIVE_RES_M: int = 100
LANDSAT_THERMAL_DELIVERED_RES_M: int = 30
LANDSAT_OPTICAL_NATIVE_RES_M: int = 30
LANDSAT_REDUCTION_SCALE_M: int = 100
SENTINEL2_OPTICAL_RES_M: int = 10
SENTINEL2_SWIR_RES_M: int = 20
DYNAMIC_WORLD_RES_M: int = 10
GHSL_RES_M: int = 100
MODIS_RES_M: int = 1000
ERA5_LAND_RES_M: int = 11132  # ~0.1 degree native grid

# ---------------------------------------------------------------------------
# Temporal Settings
# ---------------------------------------------------------------------------
HISTORICAL_YEARS: Tuple[int, ...] = (2022, 2023, 2024, 2025, 2026)
BASELINE_YEAR: int = 2025
SUMMER_MONTH_START: int = 3  # March
SUMMER_MONTH_END: int = 5    # May
SUMMER_DATE_START_MD: str = "03-01"
SUMMER_DATE_END_EXCLUSIVE_MD: str = "06-01"

# ---------------------------------------------------------------------------
# Quality, Coverage, and Hotspot Thresholds
# ---------------------------------------------------------------------------
MIN_VALID_OBSERVATIONS: int = 3
MIN_WARD_VALID_FRACTION: float = 0.80
HOTSPOT_PERCENTILE: int = 90
HOTSPOT_COVERAGE_THRESHOLDS: Tuple[float, ...] = (0.70, 0.80, 0.90)
DEFAULT_HOTSPOT_COVERAGE_THRESHOLD: float = 0.80
MODIS_MIN_LANDSAT_COVERAGE: float = 0.80

# Landsat Collection 2 Level-2 Science Product identifiers
LANDSAT_COLLECTIONS: Tuple[str, ...] = (
    "LANDSAT/LC08/C02/T1_L2",
    "LANDSAT/LC09/C02/T1_L2",
)
MODIS_TERRA_COLLECTION: str = "MODIS/061/MOD11A1"
MODIS_AQUA_COLLECTION: str = "MODIS/061/MYD11A1"
GHSL_POP_IMAGE: str = "JRC/GHSL/P2023A/GHS_POP/2025"
GHSL_BUILT_IMAGE: str = "JRC/GHSL/P2023A/GHS_BUILT_S/2025"
SENTINEL2_COLLECTION: str = "COPERNICUS/S2_SR_HARMONIZED"
DYNAMIC_WORLD_COLLECTION: str = "GOOGLE/DYNAMICWORLD/V1"
ERA5_LAND_COLLECTION: str = "ECMWF/ERA5_LAND/DAILY_AGGR"

# ---------------------------------------------------------------------------
# Provisional Priority Scoring Model (PRD baseline)
# P = 100 * (w_H * H + w_V * V + w_E * E)
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class PriorityWeights:
    heat_hazard: float = 0.45
    vegetation_deficit: float = 0.25
    exposure: float = 0.30

    def as_dict(self) -> Dict[str, float]:
        return {
            "heat_hazard": self.heat_hazard,
            "vegetation_deficit": self.vegetation_deficit,
            "exposure": self.exposure,
        }


DEFAULT_PRIORITY_WEIGHTS = PriorityWeights()

# Alternative weighting schemes for sensitivity analysis
WEIGHT_SCENARIOS: Dict[str, PriorityWeights] = {
    "baseline_45_25_30": PriorityWeights(0.45, 0.25, 0.30),
    "equal_33_33_33": PriorityWeights(1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0),
    "heat_heavy_60_20_20": PriorityWeights(0.60, 0.20, 0.20),
    "exposure_heavy_30_20_50": PriorityWeights(0.30, 0.20, 0.50),
    "green_heavy_35_45_20": PriorityWeights(0.35, 0.45, 0.20),
    "heat_exposure_55_10_35": PriorityWeights(0.55, 0.10, 0.35),
    "no_exposure_65_35_00": PriorityWeights(0.65, 0.35, 0.00),
}

# Robust normalization quantiles for H, V, E
NORM_LOW_QUANTILE: float = 0.02
NORM_HIGH_QUANTILE: float = 0.98

# Priority categories based on composite score P in [0, 100]
PRIORITY_CATEGORY_BINS: Tuple[Tuple[float, str], ...] = (
    (70.0, "Critical"),
    (55.0, "High"),
    (40.0, "Moderate"),
    (0.0, "Lower"),
)

# Retry settings for remote APIs / Earth Engine
EE_MAX_RETRIES: int = 3
EE_RETRY_BACKOFF_S: float = 4.0
HTTP_TIMEOUT_S: int = 90
HTTP_MAX_RETRIES: int = 3
