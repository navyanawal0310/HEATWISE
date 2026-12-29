# HEATWISE — Analytical Methodology

**Pipeline Version:** `2.0.0` | **CRS:** `EPSG:32643` (UTM Zone 43N) | **Baseline:** March–May 2025

---

## 1. Spatial Foundation & Geometry Repair

Raw 2023 BBMP ward boundaries (225 features) are repaired via `shapely.make_valid`, filtered to Polygon/MultiPolygon parts, stripped of altitude (`force_2d()`), and validated for uniqueness and contiguity (`ward_id` ∈ 1..225). Planar area and overlap metrics are computed in `EPSG:32643`:
- Total summed ward area: **716.9555 km²**
- Union area: **716.9554 km²**
- Boundary overlap: **155.53 m² (0.0000217%)**
- Historical 2011 census population field sum in source KML: **8,449,004** (contextual reference).

---

## 2. Thermal & Optical Remote Sensing

### 2.1 Landsat 8/9 Collection 2 L2SP (2022–2026 March–May)
- Filtering: merged `LC08` and `LC09`, `PROCESSING_LEVEL == "L2SP"`, intersecting the exact 225-ward union polygon (54 scenes total: 2022=10, 2023=11, 2024=12, 2025=10, 2026=11).
- Cloud & saturation masking: `QA_PIXEL.bitwiseAnd(63).eq(0)` (excludes fill, dilated cloud, cirrus, cloud, cloud shadow, snow) and `QA_RADSAT.eq(0)`.
- Scaling:
  - `LST_C = ST_B10 × 0.00341802 + 149.0 − 273.15`
  - `SR_B4, SR_B5 = DN × 0.0000275 − 0.2`
  - `NDVI = (NIR − Red) / (NIR + Red)` with `Red ≥ 0`, `NIR ≥ 0`, `NIR + Red > 0`.
- Eligibility & coverage accounting:
  - Pixels require **`≥ 3` valid observations** (`OBS_COUNT ≥ 3`).
  - Wards require **`≥ 80%` valid pixel coverage** (`VALID_FRACTION ≥ 0.80`).
  - Refactored pipeline explicitly uses **`.unmask(0, False)`** (`sameFootprint=False`) so pixels outside all image footprints are explicitly represented as `0` in coverage denominators.
  - All reductions occur at **100 m** in `EPSG:32643`, honoring native TIRS thermal resolution.

### 2.2 Sentinel-2 SR Harmonized (March–May 2025)
- Filtered to `< 80%` scene cloud cover (39 scenes).
- Masked with `SCL ∈ {4, 5, 6}` (vegetation, bare/non-vegetated, water) **and** `QA60` bits 10 (opaque cloud) & 11 (cirrus) cleared.
- Seasonal median indices computed: `NDVI = (B8 − B4)/(B8 + B4)`, `NDWI = (B3 − B8)/(B3 + B8)` (McFeeters 1996), `NDBI = (B11 − B8)/(B11 + B8)` (Zha et al. 2003), plus thresholded coverage proxies (`NDVI ≥ 0.30`, `NDVI ≥ 0.50`, `NDWI > 0`, `NDBI > 0`).

### 2.3 Google Dynamic World V1 (March–May 2025)
- 26 images aggregated to both **mean class probability** across all 9 classes and **mode hard-label area fractions**.
- Uncertainty quantified via normalized Shannon entropy `H = −Σ pᵢ ln(pᵢ) / ln(9)` ∈ `[0, 1]` and classification ambiguity `1 − max(p)`.
- Exact reconciliation verified: class probability sums `[0.99853, 0.99988]` and hard-label mode sums `[1.00000, 1.00000]`.

### 2.4 Exposure (GHSL 2025) & Regional Climate (ERA5-Land)
- Extensive totals (`GHS_POP` population count, `GHS_BUILT_S` built surface m²) reduced via `ee.Reducer.sum()` in native GHSL Mollweide 100 m projection to preserve mass balance.
- `population_density = estimated_population / area_km2`; `built_up_fraction = built_surface_m2 / (area_km2 × 10⁶)`.
- ERA5-Land daily aggregates (`t2m`, `t2m_max`, `t2m_min`, `dewpoint`, Magnus-Tetens `RH`, `precipitation`, `wind_speed`, `surface_solar_radiation_downwards`) provide citywide regional context across March–May 2022–2026.

---

## 3. Historical Hotspot Persistence Sensitivity

For each scene, a citywide hotspot threshold is computed at the **90th percentile of valid LST** (`EPSG:32643`, 100 m). Pixels with `LST ≥ P90` are flagged as hotspots. We compare:
- **Alternative citywide scene-coverage thresholds:** `70%`, `80%`, `90%`.
- **Pooled persistence:** `sum(hotspot) / count(obs)` across all retained scenes (sensitive to unequal annual scene counts).
- **Year-balanced persistence:** unweighted mean of per-year pixel persistence across years with ≥1 observation (requiring ≥3 represented years per pixel).

---

## 4. Provisional Composite Priority Scoring

Baseline PRD equation:

$$P = 100 \times (0.45\,H + 0.25\,V + 0.30\,E)$$

where:
- **H (Heat Hazard):** Robustly normalized baseline 2025 summer mean LST (`LST_C_mean`).
- **V (Vegetation Deficit):** Robustly normalized inverted Sentinel-2 seasonal median `NDVI` (`1 − S2_NDVI`), with Landsat `NDVI_mean` evaluated as a sensitivity variant.
- **E (Exposure):** Robustly normalized GHSL 2025 residential `population_density` (persons/km²).

**Normalization:** Quantile-clipped min-max scaling between the 2nd (`q02`) and 98th (`q98`) percentiles, clipped to `[0, 1]`. Constant-valued inputs explicitly map to `0.0` (avoiding division-by-zero), and `NaN` values remain explicitly missing. Sensitivity analysis tests 7 alternative weighting schemes, standard min-max normalization, rank-percentile normalization, and Landsat-NDVI substitution.

**Priority Categories:** Critical (`≥ 70`), High (`55–<70`), Moderate (`40–<55`), Lower (`< 40`).

**Disclaimer:** `E` is a residential exposure proxy, **not** individual heat vulnerability. `P` is a provisional planning prioritization index, **not** a medical or mortality risk score.

---

## 5. Intervention Suitability & Constrained Optimization

- **Suitability Engine (Phase F):** Rule-based linear combinations of normalized hazard, vegetation deficit, exposure, built-up fraction, Dynamic World land cover, and OSM road/park/facility proxies score 7 intervention types on `[0, 100]`. Suitability measures **contextual fit**, not demonstrated °C cooling.
- **Budget Optimization (Phase G):** Exact mixed-integer linear programming via `scipy.optimize.milp` (HiGHS solver), maximizing:

$$U = \sum_{w,i} x_{w,i} \cdot \left(\frac{P_w}{100}\right) \cdot \left(\frac{S_{w,i}}{100}\right) \cdot u_i$$

subject to total budget `Σ cᵢ xᵢ ≤ B`, per-ward capacity proxies `0 ≤ x_{w,i} ≤ C_{w,i}`, per-ward budget equity cap `Σ_{i∈w} cᵢ xᵢ ≤ α B`, and optional minimum distinct wards served `Σ_w y_w ≥ M`. Integer variables are enforced for discrete units (`urban_tree_planting`, `public_cooling_facilities`) and binary ward-activation indicators `y_w`. Compared directly against a greedy utility-per-cost baseline.
