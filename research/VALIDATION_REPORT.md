# HEATWISE — Scientific Validation Report

**Pipeline Version:** `2.0.0` | **Baseline Period:** March–May 2025 | **Study Area:** 225 BBMP 2023 Wards (`EPSG:32643`)

---

## 1. Geometry, Population & Core Dataset Validation

| Check | Result | Target / Expectation | Status |
|---|---|---|---|
| Ward count | `225` | 225 | PASS |
| Unique contiguous `ward_id` (1..225) | Yes | Unique 1..225 | PASS |
| Invalid / empty geometries | `0` / `0` | 0 / 0 | PASS |
| Total summed ward area (`EPSG:32643`) | `716.9555 km²` | — | Verified |
| Union polygon area | `716.9554 km²` | — | Verified |
| Boundary overlap | `155.53 m²` (`0.0000217%`) | `< 0.01%` | PASS |
| GHSL 2025 ward-summed population | `13,396,543.2` | — | Verified |
| GHSL 2025 direct citywide population | `13,402,045.1` | — | Verified |
| Population reconciliation discrepancy | `0.0411%` | `< 0.5%` | PASS |
| 2025 ward eligibility (`≥3` obs, `≥80%` frac) | `225 / 225` | All wards assessed | PASS |
| 2025 min valid fraction / min obs count | `0.9988` / `6.05` | `≥ 0.80` / `≥ 3` | PASS |
| 2025 citywide pixel mean LST / NDVI | `38.391°C` / `0.33878` | Reproduced exactly | PASS |
| 2025 ward-unweighted mean LST / NDVI | `38.436°C` / `0.30421` | Expected > citywide due to compact urban core | PASS |
| Historical ward-year records (2022–2026) | `1,125` (5 × 225) | 1,125 | PASS |
| Ward-union Landsat L2SP scenes | `54` (`10, 11, 12, 10, 11`) | Exact intersection | PASS |
| Sentinel-2 SR scenes (`<80%` cloud) | `39`; min valid frac `0.9968` | High coverage | PASS |
| Dynamic World V1 images | `26`; prob sum `[0.99853, 0.99988]`; mode sum `[1.00000, 1.00000]` | Reconciles to 1.0 | PASS |
| ERA5-Land daily records | `460` (92 days × 5 yrs) | Complete Mar–May | PASS |
| OpenStreetMap layers | `2,930` parks, `4,237` facilities, `2,834.2 km` major roads | Cached & attributed | PASS |

---

## 2. MODIS Cross-Sensor LST Validation & Bias Investigation

> **Scientific Framing:** `MODIS/061/MOD11A1` is an independent satellite LST product — **NOT ground truth**. No empirical bias subtraction is applied to Landsat.

### 2.1 Comparison Metrics (2025 March–May, 7 Matched Dates)

| Subset | n (pixels) | Landsat Mean (°C) | MODIS Mean (°C) | Bias (°C) | MAE (°C) | RMSE (°C) | Centered RMSE (°C) | Pearson `r` | Spearman `ρ` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Original unfiltered coverage | 2,630 | 38.635 | 32.221 | +6.414 | 6.415 | 6.620 | 1.637 | 0.698 | 0.663 |
| Low coverage (`<80%` Landsat) | 248 | 36.666 | 31.492 | +5.174 | 5.174 | 5.358 | 1.395 | 0.806 | 0.798 |
| **Strict `≥80%` Landsat coverage** | **2,382** | **38.840** | **32.297** | **+6.543** | **6.545** | **6.737** | **1.606** | **0.683** | **0.647** |
| Strict + `QC_Day` LST error ≤ 1 K | 2,382 | 38.840 | 32.297 | +6.543 | 6.545 | 6.737 | 1.606 | 0.683 | 0.647 |
| Near-nadir MODIS (`|θ| ≤ 20°`) | 316 | 38.754 | 32.583 | +6.171 | 6.171 | 6.297 | 1.252 | 0.732 | 0.711 |
| Off-nadir MODIS (`|θ| > 35°`) | 1,549 | 38.341 | 31.492 | +6.849 | 6.851 | 7.055 | 1.694 | 0.601 | 0.546 |
| Landsat 8 only (strict) | 2,066 | 38.853 | 32.253 | +6.600 | 6.602 | 6.802 | 1.646 | 0.683 | 0.656 |
| Landsat 9 only (strict) | 316 | 38.754 | 32.583 | +6.171 | 6.171 | 6.297 | 1.252 | 0.732 | 0.711 |

### 2.2 Date-Wise Strict Validation (`≥80%` Landsat Coverage)

| Date | n | Landsat (°C) | MODIS (°C) | Bias (°C) | cRMSE (°C) | Pearson `r` | MODIS Angle (°) | Δt (min) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 2025-03-13 | 520 | 38.74 | 32.87 | +5.87 | 1.39 | 0.615 | +61.0 | +7.9 |
| 2025-03-29 | 517 | 40.39 | 34.53 | +5.86 | 1.22 | 0.711 | −33.8 | +62.9 |
| 2025-04-06 | 72 | 39.35 | 33.46 | +5.90 | 1.43 | 0.706 | +16.8 | +39.1 |
| 2025-04-14 | 505 | 38.98 | 31.19 | +7.78 | 1.25 | 0.743 | +53.4 | +14.8 |
| 2025-04-30 | 343 | 38.50 | 30.69 | +7.81 | 1.45 | 0.498 | −48.1 | +70.1 |
| 2025-05-08 | 244 | 38.58 | 32.33 | +6.25 | 1.18 | 0.750 | −6.1 | +50.9 |
| 2025-05-16 | 181 | 35.12 | 29.88 | +5.24 | 1.05 | 0.809 | +40.4 | +30.7 |

### 2.3 Bias Investigation Findings (Updated with Spatial Block Resampling & Date Stratification)

1. **Tested filters did not explain the systematic offset:** Strict `≥80%` Landsat aggregation slightly *increases* the bias (`+6.543°C` vs `+6.414°C`; spatial block-bootstrap 95% CI `[+6.342, +6.732]°C` across ~4.4 km clusters, 1,000 resamples) while lowering centered RMSE (`1.606°C` vs `1.637°C`). Both Landsat 8 (`+6.60°C`) and Landsat 9 (`+6.17°C`) show the same sign and similar magnitude. Strict `QC_Day` LST error ≤ 1 K leaves all `2,382` pixels unchanged. Note that untested algorithmic, atmospheric, or calibration factors remain possible.
2. **Plausible contributor — Emissivity discrepancy:** Landsat C2 L2 `ST_EMIS` averages `0.9723`, while MODIS `Emis_31` averages `0.9823` (`+0.0101` higher; `Emis_32 = 0.9855`). Higher assumed emissivity is a plausible contributor to lower MODIS retrieved LST. Pooled correlation with `Emis_31 − ST_EMIS` is `r = +0.369` (spatial block-bootstrap 95% CI `[0.296, 0.429]`; within-date mean `r = +0.407`, **7/7 dates positive**).
3. **Plausible contributor — Urban surface fraction / NDVI & sub-pixel heterogeneity:** Bias correlates negatively with `NDVI` (`r = −0.299`, 95% block CI `[−0.405, −0.184]`; within-date mean `r = −0.425`, **7/7 dates negative**) and Landsat intra-pixel std dev (`r = −0.230`, CI `[−0.299, −0.153]`, **7/7 dates negative**), consistent with urban thermal anisotropy and surface emissivity divergence rather than proving a sole causal mechanism.
4. **Plausible contributor — Off-nadir viewing angles & overpass timing:** 57.4% of strict pixels (`1,368/2,382`) were viewed at `|θ| > 45°`, and Terra passed Bengaluru at mean `9.73` solar hr vs. Landsat `10.35` solar hr (`Δt = +37.3 min`, range `3.1–74.7 min`). However, signed `view_angle_deg` (`CI [−0.103, +0.036]`) and `time_diff_min` (`CI [−0.053, +0.082]`) cross zero in spatial block resampling, and date-level inference is severely constrained by having only **`n = 7` matched dates**.
5. **Aqua MODIS (`MYD11A1`) afternoon diurnal cross-check:** On `2025-03-13` (~14:42 solar hr), Aqua averaged `43.85°C` vs. Landsat `38.71°C` (`−5.14°C`); on `2025-04-14` (~14:18), Aqua averaged `38.06°C` vs. Landsat `38.01°C`.
6. **Statistical & observational limitations:** Naive i.i.d. pixel-level p-values are **not** used as definitive evidence because paired pixels exhibit strong spatial and temporal dependence across only 7 dates. Without ground-based Bengaluru radiometers, absolute Landsat LST bias cannot be definitively bounded. Within-date spatial patterns remain tight (`cRMSE = 1.05–1.45°C`). Full block-bootstrap outputs are stored in `data/processed/modis_robust_stats_2025.json`.

Validation figures:
- `data/figures/modis_scatter_2025.png`
- `data/figures/modis_residuals_2025.png`
- `data/figures/modis_datewise_bias_2025.png`
- `data/figures/modis_bias_drivers_2025.png`

---

## 3. Historical Hotspot Persistence Sensitivity (2022–2026)

49 scenes yielded valid citywide P90 LST thresholds. Comparing `70%`, `80%`, and `90%` minimum citywide coverage thresholds and pooled vs. year-balanced persistence:

| Variant | Retained Scenes | Year Counts (2022–2026) | Spearman `ρ` vs `pooled_80` | Top-10 Overlap | Top-20 Overlap |
|---|---:|---|---:|---:|---:|
| `pooled_70` | 32 | 5, 4, 8, 7, 8 | 0.9936 | 10 / 10 | 19 / 20 |
| `balanced_70` | 32 | 5, 4, 8, 7, 8 | 0.9910 | 10 / 10 | 16 / 20 |
| **`pooled_80` (recommended)** | **31** | **5, 4, 8, 6, 8** | **1.0000** | **10 / 10** | **20 / 20** |
| `balanced_80` | 31 | 5, 4, 8, 6, 8 | 0.9967 | 10 / 10 | 17 / 20 |
| `pooled_90` | 28 | 4, 4, 8, 6, 6 | 0.9992 | 10 / 10 | 19 / 20 |
| `balanced_90` | 28 | 4, 4, 8, 6, 6 | 0.9963 | 10 / 10 | 16 / 20 |

**Recommendation:** Retain **80%** minimum citywide coverage (31 scenes, all 5 years represented). The Top-10 persistent thermal hotspots — led by **HAL Airport** (`36.67%` pooled / `35.84%` balanced) and **Kaveripura** (`33.64%` pooled / `33.54%` balanced) — are **100% invariant (10/10)** across all thresholds and year-balancing!

Figure: `data/figures/hotspot_sensitivity.png`

---

## 4. Priority Scoring Sensitivity

| Scenario | Spearman `ρ` vs Baseline | Top-20 Overlap | Mean Abs. Rank Shift | Max Abs. Rank Shift |
|---|---:|---:|---:|---:|
| `baseline_45_25_30` | 1.0000 | 20 / 20 | 0.00 | 0 |
| `heat_exposure_55_10_35` | 0.9912 | 19 / 20 | 6.49 | 29 |
| `equal_33_33_33` | 0.9895 | 18 / 20 | 6.91 | 30 |
| `green_heavy_35_45_20` | 0.9821 | 18 / 20 | 9.14 | 48 |
| `heat_heavy_60_20_20` | 0.9688 | 17 / 20 | 12.44 | 46 |
| `exposure_heavy_30_20_50` | 0.9402 | 15 / 20 | 17.24 | 73 |
| `no_exposure_65_35_00` | 0.8324 | 13 / 20 | 30.84 | 80 |
| `minmax_norm` | 0.9997 | 19 / 20 | 0.91 | 16 |
| `rank_norm` | 0.9789 | 19 / 20 | 9.77 | 42 |
| `landsat_ndvi` | 0.9985 | 20 / 20 | 2.45 | 16 |

Figure: `data/figures/priority_sensitivity.png`

---

## 5. Stratified Spatial Spot Checks

Automated physical & spatial consistency checks were executed across **25 stratified wards** (5 hottest, 5 coolest, 5 highest-density, 3 largest, 3 smallest, 4 mid-rank): **25 / 25 passed** (`data/processed/spatial_spot_checks_25_wards.csv`).

> **Note:** Human visual inspection of individual ward parcels on high-resolution satellite basemaps was **NOT** performed and is explicitly marked `manual_visual_inspection_performed: false`.
