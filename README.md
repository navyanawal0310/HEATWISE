# HEATWISE — Urban Heat Planning for Bengaluru

**Identify urban heat. Prioritise action.**

HEATWISE is an urban heat intelligence and intervention decision-support research prototype developed for Bengaluru (**IEEE BMSITM Winter of Projects 2026**, GRSS-SW-02). It combines multi-sensor satellite observations, modelled population estimates and urban infrastructure data to identify heat-priority neighbourhoods, recommend suitable cooling interventions and allocate municipal funding within explicit budget constraints.

> **Research Prototype Notice:** HEATWISE is a research prototype developed for urban climate planning analysis, **not** an official government platform. Composite priority scores are decision-support indices (not medical or mortality risk scores), default intervention costs are illustrative planning assumptions (not verified BBMP tender rates), and intervention suitability scores do not predict measured temperature reductions (°C).

---

## Problem Statement

Rapid urbanisation, dense impervious surfaces and declining vegetative cover expose Bengaluru residents to severe March–May summer heat. Municipal planners often lack unified, ward-level, scientifically validated evidence that links persistent thermal hazards with residential exposure, practical intervention suitability and constrained capital allocation.

## Solution

HEATWISE delivers an end-to-end, reproducible workflow from satellite observations to municipal action:

1. **Observe** — Identify surface heat patterns and persistent hotspots across 225 historical 2023 BBMP wards using Landsat 8/9 summer imagery (2022–2026), cross-checked against MODIS MOD11A1.
2. **Prioritise** — Score wards using the provisional composite model `P = 100 × (0.45 H + 0.25 V + 0.30 E)`, combining normalized surface heat hazard (`H`), vegetation deficit (`V`) and residential population density (`E`).
3. **Act** — Evaluate seven cooling intervention categories with transparent capacity proxies and run constrained mixed-integer linear optimization (SciPy HiGHS) to allocate illustrative municipal budgets.

---

## Six Functional Modules

| Module | Route | Purpose |
| --- | --- | --- |
| **Command Centre** | `/command-centre` | Interactive 2D/3D Bengaluru priority map, layer controls and top-priority summary |
| **Heat Intelligence** | `/heat-intelligence` | Historical 2022–2026 summer LST trends, year-to-year change and hotspot persistence |
| **Ward Explorer** | `/ward-explorer` | Individual ward profiles, priority factor breakdown, land cover and up to 3-ward comparison |
| **Intervention Lab** | `/intervention-lab` | Three-column GIS planning workspace to evaluate 7 cooling actions and shortlist proposals |
| **Budget Allocator** | `/budget-allocator` | Municipal investment planning with presets, funding rules, scenario comparison and CSV export |
| **Scientific Evidence** | `/scientific-evidence` | Data foundations, MODIS cross-sensor validation, sensitivity tests, limitations and manual review checklist |

A public **Landing Page** (`/`) introduces the workflow alongside an interactive 3D priority-extruded model of Bengaluru's 225 historical 2023 BBMP wards.

---

## Architecture & Technology Stack

- **Analytical Pipeline (`pipeline/`)** — Python 3.11+, GeoPandas, Shapely, Rasterio, SciPy (`milp` / HiGHS), NumPy, Pandas, Google Earth Engine (offline data acquisition only; **not** required to run the API or frontend).
- **Backend API (`api/`)** — FastAPI, Pydantic v2, Uvicorn serving precomputed read-only datasets and live optimization across 14 REST endpoints with environment-configured CORS and `/api/v1/health`.
- **Frontend (`frontend/`)** — React 18, TypeScript, Vite, Tailwind CSS, Three.js / React Three Fiber / Drei, GSAP, MapLibre GL JS (key-free dark vector style + optional Esri imagery for manual verification), Recharts, TanStack Query, React Router and Lucide icons.
- **Documentation (`research/`)** — Data provenance, methodology, validation report, intervention evidence (with verifiable DOIs/URLs), limitations, development reports and acceptance checklist.

---

## Dataset Sources & Attribution

| Source | Purpose | Coverage | Resolution |
| --- | --- | --- | --- |
| **USGS Landsat 8/9 C2 L2SP** | Surface temperature & historical trends | Mar–May, 2022–2026 (54 scenes) | 100 m native thermal (delivered 30 m); 30 m optical |
| **Copernicus Sentinel-2 SR** | Vegetation & spectral indicators (NDVI, NDWI, NDBI) | Mar–May, 2025 (39 scenes) | 10 m optical / 20 m SWIR |
| **Google / WRI Dynamic World V1** | Land-cover classification probabilities | Mar–May, 2025 (26 images) | 10 m native (reduced at 20 m) |
| **JRC GHSL P2023A (2025)** | Residential population & built-up surface | 2025 projection | 100 m gridded |
| **ECMWF ERA5-Land** | Regional meteorological context | Mar–May, 2022–2026 (460 daily rows) | ~0.1° (~11.1 km) |
| **NASA MODIS MOD11A1 v6.1** | Cross-sensor thermal comparison | Mar–May, 2025 (7 matched dates) | 1 km native sinusoidal grid |
| **OpenStreetMap (ODbL)** | Parks, major roads & public facilities | Overpass snapshot (24 Dec 2026) | Vector aggregated to wards |
| **BBMP (2023 release)** | Historical ward boundaries | 225 polygons (716.96 km²) | EPSG:32643 analytical CRS |

Total repository size excluding `.venv`, `node_modules`, `.git` and `dist` is **~31 MB** (`data/` is ~28.9 MB; `data/processed/` is ~10.1 MB).

---

## Verified Key Results

- **Study Area:** 225 valid historical 2023 BBMP wards (`716.9555 km²`, boundary overlap `0.0000217%`, `0` invalid/empty geometries).
- **Population Exposure:** GHSL 2025 estimated total `13,396,543` residents (`0.0411%` reconciliation discrepancy vs direct raster sum).
- **Baseline Summer LST (2025):** Unweighted ward mean `38.44°C`; area-weighted city mean `38.39°C` (`225/225` wards pass coverage & observation checks).
- **Hotspot Persistence:** 31 scenes retained at ≥80% citywide thermal coverage across 5 summers; Top-10 membership is invariant across all six threshold/weighting variants tested (`70%`, `80%`, `90%`, pooled vs year-balanced).
- **MODIS Cross-Sensor Comparison (strict ≥80% coverage):** `2,382` matched pixel observations across `7` dates; Pearson `r = 0.683`, systematic bias **`+6.543°C`** (spatial block-bootstrap 95% CI: `+6.342°C` to `+6.732°C`), centered RMSE `1.606°C`, raw RMSE `6.737°C`. No empirical bias subtraction is applied.
- **Automated Spatial Checks:** `25/25` stratified automated consistency checks passed. **Manual visual inspection against satellite imagery remains pending human review.**

---

## Scientific Limitations

- **Surface temperature ≠ air temperature:** Satellite thermal imagery measures daytime radiative skin temperature (~10:21 solar time), not 2 m shade air temperature or humidity-adjusted heat stress.
- **Residential density ≠ individual vulnerability:** Gridded population estimates exclude age, income, health, indoor cooling access and daytime workers.
- **Suitability ≠ demonstrated cooling:** Rule-based scores indicate contextual fit, not guaranteed °C reductions.
- **MODIS is not ground truth:** Sensor characteristics, resolution (100 m vs 1 km), viewing angle, timing (~37 min mean gap) and emissivity assumptions may contribute to the `+6.54°C` offset; individual causal shares are not established.
- **Illustrative costs & proxy capacities:** Default optimizer costs and intervention capacities require local tender quotes and site-level engineering surveys.
- **Historical boundaries:** Analysis uses the historical 2023 BBMP 225-ward geography.

---

## Local Setup (Windows PowerShell)

### 1. Backend API (Terminal 1)

```powershell
.\.venv\Scripts\uvicorn.exe api.main:app --reload --port 8000
```

Interactive OpenAPI docs: `http://127.0.0.1:8000/docs`

### 2. Frontend Application (Terminal 2)

```powershell
cd frontend
npm.cmd install --legacy-peer-deps   # first time only
npm.cmd run dev                      # opens on http://127.0.0.1:5173
```

### 3. Reproducible Pipeline & Tests

```powershell
# Re-run local analytical stages using cached Earth Engine & OSM outputs
.\.venv\Scripts\python.exe -m pipeline.run_all --skip-ee

# Run backend test suite
.\.venv\Scripts\pytest.exe -v

# Run frontend checks and production build
cd frontend
npm.cmd run typecheck
npm.cmd run test
npm.cmd run build
```

---

## Deployment Configuration (Netlify + Render)

No external hosting services have been deployed yet. Ready-to-use configuration files are included:

- **Backend (Render free tier):** [`render.yaml`](./render.yaml) uses lean [`requirements-api.txt`](./requirements-api.txt) (no Earth Engine required at runtime), `startCommand: uvicorn api.main:app --host 0.0.0.0 --port $PORT`, `healthCheckPath: /api/v1/health`, and `HEATWISE_ALLOWED_ORIGINS` for CORS. See [`.env.example`](./.env.example).
- **Frontend (Netlify):** [`netlify.toml`](./netlify.toml) (repo root) and [`frontend/netlify.toml`](./frontend/netlify.toml) configure SPA routing (`/* → /index.html 200`), security headers and `NODE_VERSION = "20"`. Set `VITE_API_BASE_URL` in Netlify to your deployed Render API URL (see [`frontend/.env.production.example`](./frontend/.env.production.example)).

See [`DEPLOYMENT.md`](./DEPLOYMENT.md) for the step-by-step checklist and required data files.
