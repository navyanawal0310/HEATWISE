# HEATWISE — Scientific & Operational Limitations

Transparent documentation of methodological, sensor, data, and modeling constraints.

---

## 1. Remote Sensing & Thermal Limitations

1. **Surface Temperature ≠ Air Temperature / Heat Stress:** Landsat `ST_B10` measures daytime radiative **land surface temperature (LST)** (~10:21 local solar time), not 2 m sheltered air temperature, humidity, wind speed, or physiological heat-stress indices (WBGT / UTCI). Dark roofs and asphalt exhibit much higher skin temperatures than adjacent air.
2. **Spatial Resolution Resampling:** Landsat TIRS Band 10 native resolution is **100 m**; USGS Collection 2 products resample it to 30 m. Aggregating at 100 m avoids false precision but cannot resolve individual buildings, street trees, or narrow alleys.
3. **Clear-Sky Bias:** Optical/thermal satellite observations only sample cloud-free moments, omitting cloudy/humid pre-monsoon heat spells when nighttime minimum temperatures and humidity stress can remain elevated.
4. **Persistent Landsat–MODIS Offset (+6.54°C):** Cross-sensor validation against `MODIS/061/MOD11A1` reveals a systematic warm offset (Landsat − MODIS = +6.54°C at ≥80% Landsat coverage; spatial block-bootstrap 95% CI `[+6.34, +6.73]°C`; centered RMSE = 1.61°C). Tested coverage and quality filters did not explain this discrepancy. Emissivity differences (`Emis_31 − ST_EMIS = +0.0101`), urban NDVI/heterogeneity, off-nadir MODIS view angles (`|θ| > 45°` for 57% of pixels), and a mean +37.3 min Terra overpass timing offset are **plausible contributors rather than established causal explanations**. Because only 7 matched dates are available and no local ground-based radiometers exist in this dataset, naive pixel-level p-values are not relied upon and absolute Landsat LST accuracy cannot be definitively bounded. No empirical bias subtraction is applied.
5. **No Nighttime Thermal Layer:** Landsat 8/9 provides only daytime thermal scenes over Bengaluru (~10:21 solar time). Nighttime urban heat island intensity (critical for sleep recovery and mortality) is **not** captured.
6. **Sentinel-2 vs. Landsat NDVI Offset:** Sentinel-2 seasonal mean NDVI across 225 wards is `0.2509` vs. Landsat `0.3042`, reflecting finer 10–20 m urban-edge resolution, stricter SCL cloud/shadow masking, and bandpass/atmospheric-correction differences. Priority sensitivity explicitly tests substituting Landsat NDVI to confirm ranking stability.

---

## 2. Exposure, Vulnerability & Boundary Limitations

7. **Population Density ≠ Individual Vulnerability:** GHSL 2025 `population_density` estimates *where residents sleep*, not *who is most vulnerable*. It omits age (elderly/infants), income, informal housing material, indoor cooling access, chronic health conditions, and **daytime outdoor worker populations** (construction, street vendors, traffic police).
8. **Historical Ward Boundaries:** The study uses the **historical 2023 BBMP 225-ward geography** (`716.96 km²`). It does **not** necessarily represent current administrative boundaries after subsequent restructuring or Greater Bengaluru Authority updates, which would require re-aggregation before municipal deployment.
9. **Census Lag:** Source KML carries 2011 census population (`8,449,004`). GHSL 2025 estimates (`13,396,543`) are modeled downscaled projections and contain inherent spatial redistribution uncertainty in rapidly developing peripheral wards.
10. **OpenStreetMap Completeness:** OSM coverage varies substantially across wards; peripheral and informal neighbourhoods may under-report parks, schools, drinking water points, and shelters. Building footprints were omitted due to Overpass API query limits.

---

## 3. Scoring, Intervention & Optimization Limitations

11. **Provisional Heuristic Weights:** The PRD formula `P = 100 × (0.45H + 0.25V + 0.30E)` uses provisional stakeholder weights, not empirically calibrated health-outcome coefficients. `P` must **never** be described as a medical or mortality risk score.
12. **Proxy Capacities & Illustrative Costs:** All intervention capacities are planning proxies derived from satellite/OSM indicators, not site-surveyed municipal inventories. Optimizer unit costs and utility weights are **illustrative placeholders**, not verified BBMP tender schedules.
13. **Manual Visual Spot Checks Not Performed:** Automated stratified spatial & physical-consistency checks were executed across 25 wards, but human visual verification against high-resolution satellite basemaps (parcel-level roof/park checks) has **not** been performed and is explicitly marked as incomplete.
14. **Coarse Meteorological Context:** ERA5-Land (~11.1 km) provides citywide seasonal context only and cannot diagnose intra-urban humidity or wind corridors.
