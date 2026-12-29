# HEATWISE — Final Scientific & Engineering Acceptance Checklist

**Pipeline Version:** `2.0.0` | **Frontend Version:** `3.0.0` | **Track:** GRSS-SW-02

---

## Data & Scientific Credibility

- [x] Historical 2023 BBMP 225-ward geography repaired, validated (`0` invalid, `0.0000217%` overlap, `716.9555 km²`).
- [x] Explicitly documented as historical 2023 BBMP geography (not assumed identical to current administrative boundaries).
- [x] Raw KML and Phase 1 processed CSVs preserved untouched.
- [x] 54 Landsat 8/9 C2 L2SP scenes audited against actual ward union geometry; 1,125 historical ward-year records.
- [x] Landsat native thermal resolution (`100 m`) vs. delivered pixel resolution (`30 m`) explicitly recorded and respected (`100 m` reductions).
- [x] Coverage denominators use explicit `.unmask(0, False)` (`sameFootprint=False`).
- [x] GHSL 2025 population reconciliation verified (`0.0411%` discrepancy).
- [x] Sentinel-2 SR Harmonized (39 scenes), Dynamic World V1 (26 images, exact fraction reconciliation), ERA5-Land (460 daily rows), and OpenStreetMap (2,930 parks, 4,237 facilities, 2,834.2 km major roads) integrated.
- [x] Strict MODIS `MOD11A1` validation (`n = 2,382`, 7 dates, ≥80% Landsat coverage): bias `+6.543°C`, cRMSE `1.606°C`, `r = 0.683`; NO bias subtraction applied; MODIS NOT described as ground truth.
- [x] Spatial block-bootstrap CIs (`~4.4 km` clusters, 1,000 resamples) and date-stratified within-date correlations computed (`pipeline/modis_robust_stats.py`); naive i.i.d. pixel p-values not relied upon.
- [x] Accurate MODIS interpretation language (emissivity, viewing geometry, timing framed as plausible contributors, not established causal proof).
- [x] Hotspot persistence sensitivity tested across `70% / 80% / 90%` and pooled vs. year-balanced (`10/10` Top-10 invariant).
- [x] Priority scoring sensitivity tested across 7 weighting schemes, min-max, rank-percentile, and Landsat-NDVI substitution.
- [x] Verifiable DOIs / authoritative URLs added for all intervention literature references (zero invented citations).
- [x] Clear epistemic separation between literature principles, heuristic suitability weights, capacity proxies, illustrative costs, and unvalidated utility weights.
- [x] Automated stratified spatial checks executed: **25 / 25 passed**.
- [ ] **Human visual inspection of 25 stratified wards against satellite imagery** — intentionally left unchecked; interactive checklist UI provided in Module 6 (`Scientific Evidence → Visual Verify`).

## Backend & API

- [x] FastAPI serves all 11 original endpoints + 3 backward-compatible read-only endpoints (`/history`, `/interventions`, `/spatial-checks`) strictly from precomputed disk outputs.
- [x] `HEATWISE_ALLOWED_ORIGINS` environment variable supported for production CORS.
- [x] Automated backend regression suite: **24 / 24 passed**.

## Frontend & Visualization

- [x] React + TypeScript + Vite + Tailwind + Three.js/R3F/Drei + GSAP + MapLibre GL JS + Recharts + TanStack Query + React Router + Lucide.
- [x] Signature "The Living City" 3D experience built from real 225 Bengaluru ward geometries (Polygon, MultiPolygon, holes, planar projection, architectural leader lines).
- [x] GSAP 8-second cinematic intro with Skip Intro, Replay, session playback, reduced-motion support, and WebGL 2D fallback.
- [x] All 6 functional modules connected to real FastAPI data (zero fake fallback data).
- [x] Guided 7-step interactive Demo Mode using real data and live ₹100 Cr MILP optimization.
- [x] TypeScript `tsc --noEmit`: 0 errors.
- [x] ESLint: 0 errors.
- [x] Vitest unit & component tests: 7 / 7 passed.
- [x] Vite production build with route & vendor code splitting succeeded.
- [x] Deployment configs prepared (`render.yaml`, `frontend/netlify.toml`, `DEPLOYMENT.md`); no external deployment or GitHub push executed.
