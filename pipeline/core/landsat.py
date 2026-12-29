"""Side-effect-free Landsat 8/9 Collection 2 Level-2 helpers.

Resolution note (critical for scientific transparency):
- Landsat 8/9 TIRS Band 10 (ST_B10) has a **native thermal resolution of 100 m**
  (resampled to 30 m in USGS Collection 2 Level-2 delivered products using cubic
  convolution).
- Landsat 8/9 OLI optical bands (SR_B4 Red, SR_B5 NIR) have a **native resolution
  of 30 m**.
- HEATWISE aggregates thermal metrics at 100 m in EPSG:32643 to avoid implying
  sub-100 m thermal resolving power.
"""

from __future__ import annotations

from typing import Any, Dict

from pipeline.config import (
    LANDSAT_COLLECTIONS,
    LANDSAT_OPTICAL_NATIVE_RES_M,
    LANDSAT_REDUCTION_SCALE_M,
    LANDSAT_THERMAL_DELIVERED_RES_M,
    LANDSAT_THERMAL_NATIVE_RES_M,
    SUMMER_DATE_END_EXCLUSIVE_MD,
    SUMMER_DATE_START_MD,
    SUMMER_MONTH_END,
    SUMMER_MONTH_START,
)

LANDSAT_RESOLUTION_METADATA: Dict[str, Any] = {
    "thermal_band": "ST_B10",
    "thermal_native_resolution_m": LANDSAT_THERMAL_NATIVE_RES_M,
    "thermal_delivered_resolution_m": LANDSAT_THERMAL_DELIVERED_RES_M,
    "thermal_resampling_note": (
        "USGS Collection 2 L2ST delivers ST_B10 on a 30 m grid resampled from "
        "100 m native TIRS thermal imagery. Analytical reductions are executed at "
        "100 m in EPSG:32643 to match effective thermal resolution."
    ),
    "optical_native_resolution_m": LANDSAT_OPTICAL_NATIVE_RES_M,
    "analytical_reduction_scale_m": LANDSAT_REDUCTION_SCALE_M,
}


def get_landsat_collection(
    region: Any,
    start_date: str,
    end_date: str,
    summer_only: bool = False,
) -> Any:
    """Build merged Landsat 8/9 Collection 2 T1 L2SP ImageCollection for region/dates."""
    import ee

    col = (
        ee.ImageCollection(LANDSAT_COLLECTIONS[0])
        .merge(ee.ImageCollection(LANDSAT_COLLECTIONS[1]))
        .filterBounds(region)
        .filterDate(start_date, end_date)
        .filter(ee.Filter.eq("PROCESSING_LEVEL", "L2SP"))
    )
    if summer_only:
        col = col.filter(
            ee.Filter.calendarRange(SUMMER_MONTH_START, SUMMER_MONTH_END, "month")
        )
    return col


def get_landsat_summer_collection(region: Any, year: int) -> Any:
    """Return March-May L2SP scenes for a single calendar year."""
    return get_landsat_collection(
        region=region,
        start_date=f"{year}-{SUMMER_DATE_START_MD}",
        end_date=f"{year}-{SUMMER_DATE_END_EXCLUSIVE_MD}",
        summer_only=False,
    )


def preprocess_landsat(image: Any, include_diagnostics: bool = False) -> Any:
    """Apply QA_PIXEL & QA_RADSAT masks, compute LST (°C) and NDVI.

    QA_PIXEL bitmask ``bitwiseAnd(63).eq(0)`` excludes:
      bit 0: Fill
      bit 1: Dilated Cloud
      bit 2: Cirrus
      bit 3: Cloud
      bit 4: Cloud Shadow
      bit 5: Snow

    When ``include_diagnostics=True``, also attaches:
      - ``ST_QA_K``: Surface temperature uncertainty (K)
      - ``ST_EMIS``: Emissivity band used by Landsat C2 ST retrieval
    """
    qa = image.select("QA_PIXEL")
    clear_mask = qa.bitwiseAnd(63).eq(0)
    sat_mask = image.select("QA_RADSAT").eq(0)

    lst = (
        image.select("ST_B10")
        .multiply(0.00341802)
        .add(149.0)
        .subtract(273.15)
        .rename("LST_C")
    )

    red = image.select("SR_B4").multiply(0.0000275).add(-0.2)
    nir = image.select("SR_B5").multiply(0.0000275).add(-0.2)

    ndvi = (
        nir.subtract(red)
        .divide(nir.add(red))
        .updateMask(red.gte(0).And(nir.gte(0)))
        .updateMask(nir.add(red).gt(0))
        .rename("NDVI")
    )

    out = lst.addBands(ndvi)

    if include_diagnostics:
        st_qa = image.select("ST_QA").multiply(0.01).rename("ST_QA_K")
        st_emis = image.select("ST_EMIS").multiply(0.0001).rename("ST_EMIS")
        out = out.addBands(st_qa).addBands(st_emis)

    props = [
        "system:time_start",
        "LANDSAT_PRODUCT_ID",
        "SPACECRAFT_ID",
        "CLOUD_COVER",
        "WRS_PATH",
        "WRS_ROW",
        "SUN_ELEVATION",
    ]
    return (
        out.updateMask(clear_mask)
        .updateMask(sat_mask)
        .copyProperties(image, props)
    )
