# HEATWISE — Data Provenance Registry

**Project:** HEATWISE (IEEE BMSITM Winter of Projects 2026, GRSS-SW-02)  
**Pipeline Version:** `2.0.0`  
**Study Area:** Historical 2023 BBMP Boundaries, Bengaluru, Karnataka, India (225 wards; 716.9555 km² in `EPSG:32643`)  
**Machine-Readable Manifest:** [dataset_manifest.json](../data/manifests/dataset_manifest.json) (includes SHA-256 checksums, exact processing parameters, and record counts)

---

## 1. Raw & Primary Authoritative Datasets

| Dataset | Source / Collection ID | Provider | Native Resolution | Delivered / Analytical Scale | Temporal Coverage | License | Local Output |
|---|---|---|---|---|---|---|---|
| Ward Boundaries | Historical 2023 BBMP KML (`b272c5b2-3e66-4b0f-a59f-35ec7b4caa1e.kml`) | BBMP / Open municipal delimitation | Vector polygon | `EPSG:4326` stored; `EPSG:32643` area calculations | 2023 (225 wards) | Open / public | `data/processed/wards_2023.geojson` |
| Landsat 8/9 C2 L2SP | `LANDSAT/LC08/C02/T1_L2` + `LANDSAT/LC09/C02/T1_L2` | USGS / NASA | **100 m native TIRS thermal (`ST_B10`)**; 30 m OLI optical (`SR_B4`, `SR_B5`) | Delivered on 30 m grid; **reduced at 100 m** in `EPSG:32643` | Mar–May, 2022–2026 (54 ward-union scenes) | Public Domain (USGS) | `data/processed/ward_thermal_2025.csv`, `ward_historical_2022_2026.csv`, `hotspot_sensitivity_*.csv` |
| MODIS Terra LST | `MODIS/061/MOD11A1` | NASA LP DAAC | ~1 km (`MODIS Sinusoidal`) | Native 1 km MODIS grid | Mar–May 2025 (7 matched dates) | Public Domain (NASA) | `data/processed/modis_validation_strict_2025.csv` |
| MODIS Aqua LST | `MODIS/061/MYD11A1` | NASA LP DAAC | ~1 km (`MODIS Sinusoidal`) | Native 1 km MODIS grid (diurnal check) | Mar–May 2025 (2 matched check dates) | Public Domain (NASA) | `data/processed/modis_aqua_comparison_2025.csv` |
| GHSL Population | `JRC/GHSL/P2023A/GHS_POP/2025` | European Commission JRC | 100 m (`Mollweide`) | Native 100 m projection (`ee.Reducer.sum()`) | 2025 epoch | CC BY 4.0 | `data/processed/ward_exposure_2025.csv` |
| GHSL Built Surface | `JRC/GHSL/P2023A/GHS_BUILT_S/2025` | European Commission JRC | 100 m (`Mollweide`) | Native 100 m projection (`ee.Reducer.sum()`) | 2025 epoch | CC BY 4.0 | `data/processed/ward_exposure_2025.csv` |
| Sentinel-2 SR | `COPERNICUS/S2_SR_HARMONIZED` | ESA / Copernicus | 10 m (`B3`, `B4`, `B8`), 20 m (`B11`) | Reduced at 20 m in `EPSG:32643` (39 scenes <80% cloud) | Mar–May 2025 | Copernicus Open Access | `data/processed/ward_sentinel2_2025.csv` |
| Dynamic World V1 | `GOOGLE/DYNAMICWORLD/V1` | Google / WRI | 10 m | Reduced at 20 m in `EPSG:32643` (26 images) | Mar–May 2025 | CC BY 4.0 | `data/processed/ward_dynamic_world_2025.csv` |
| ERA5-Land Daily | `ECMWF/ERA5_LAND/DAILY_AGGR` | ECMWF / C3S | ~0.1° (~11.1 km) | Regional citywide daily mean (context only) | Mar–May, 2022–2026 (460 daily rows) | C3S Open License | `data/processed/era5_land_daily_bengaluru_2022_2026.csv` |
| OpenStreetMap | Overpass API (`overpass-api.de`, `maps.mail.ru` mirrors) | OpenStreetMap contributors | Vector features | Aggregated to 225 wards in `EPSG:32643` | Retrieved `2026-12-24` | ODbL 1.0 | `data/processed/ward_osm_context.csv` |

---

## 2. Critical Resolution & Interpretation Notes

1. **Landsat Thermal Native vs. Delivered Resolution:** USGS Collection 2 Level-2 (`L2SP`) resamples TIRS Band 10 (`ST_B10`) from its **100 m native thermal resolution** to a **30 m delivered pixel grid** via cubic convolution. All HEATWISE thermal reductions are executed at **100 m in `EPSG:32643`** to avoid implying sub-100 m thermal resolving power.
2. **MODIS as Satellite Reference (Not Ground Truth):** `MOD11A1` is an independent satellite-derived LST product with its own emissivity assumptions, viewing geometry, and atmospheric retrieval errors. It is used strictly for cross-sensor consistency checking, **not** as ground truth and **not** for empirical bias calibration of Landsat.
3. **ERA5-Land Scale:** ERA5-Land (~11.1 km grid spacing) covers Bengaluru with only a handful of coarse grid cells. It provides **regional interannual meteorological context only** and must not be treated as independent ward-level weather measurements.
4. **OpenStreetMap Completeness:** Retrieved layers cover parks/gardens/recreation grounds (3,307 polygons; 2,930 centroid-assigned inside wards), public facility proxies (4,562 elements; 4,237 inside wards), and major roads (`motorway`–`tertiary`; 13,937 ways; 2,834.2 km). Exhaustive building footprints were intentionally omitted to avoid Overpass timeouts; complete citywide built-up proxies come from GHSL `built_surface_m2` and Dynamic World `dw_prob_built`.

---

## 3. Raw Data Preservation

- Original raw KML in `data/raw/boundaries/` is never modified.
- Original bbox-based `data/manifests/landsat_inventory.csv` (62 scenes) is preserved untouched alongside the exact ward-union inventory `data/manifests/landsat_inventory_ward_union.csv` (54 scenes: 2022=10, 2023=11, 2024=12, 2025=10, 2026=11).
- Pre-existing processed CSVs from Phase 1 (`ward_thermal_2025.csv`, `ward_exposure_2025.csv`, `ward_historical_2022_2026.csv`, `ward_hotspot_persistence*.csv`, `modis_validation_2025.csv`) are preserved untouched.
