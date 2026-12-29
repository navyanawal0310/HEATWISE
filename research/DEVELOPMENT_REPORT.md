# HEATWISE — Phase 2 Development Report

**Version:** `2.0.0` | **Project:** IEEE BMSITM Winter of Projects 2026, GRSS-SW-02 | **Date:** December 2026

## Summary of Completed Architecture

All Phases A through I have been implemented, executed against real public datasets, and verified with automated tests.

### Key Architectural Upgrades (Phase A)
- **Side-effect-free package design:** Refactored all 10 original scripts in `pipeline/` to import cleanly with zero Earth Engine execution on import.
- **Shared core library (`pipeline/core/`):**
  - `logging_utils.py` — Console + structured JSONL audit logs in `data/cache/logs/`.
  - `io_utils.py` — Atomic CSV/JSON writers, SHA-256 hashing, cache validators, deterministic parameter hashing.
  - `manifest.py` — Provenance & version registry (`data/manifests/dataset_manifest.json`).
  - `geometry.py` — Validated 225-ward boundary loader, planar overlap metrics (`EPSG:32643`), lazy EE conversion.
  - `ee_utils.py` — Idempotent EE initialization, exponential-backoff retries, safe `reduceRegions` helpers.
  - `landsat.py` — Reusable L2SP loader/preprocessor with explicit native (100 m) vs. delivered (30 m) thermal resolution metadata.
- **Coverage audit fix:** Enforced `.unmask(0, False)` (`sameFootprint=False`) in refactored thermal, historical, hotspot, Sentinel-2, and Dynamic World pipelines so outside-footprint pixels are properly counted as `0` in coverage denominators.
- **Master pipeline runner:** `pipeline/run_all.py` supporting `--skip-ee`, `--force`, and `--phase <name>`.

### Bugs Caught & Fixed During Execution
1. **Pandas index misalignment in `priority_scoring.py`:** Visual inspection of `priority_sensitivity.png` caught that `h_norm`/`v_norm`/`e_norm` retained pre-sort indices when computing `minmax_norm` and `rank_norm` after sorting `master`. Fixed by re-extracting aligned series post-sort — correlation with baseline jumped from spurious `0.08` to true `0.9997` / `0.9789`.
2. **Optimizer floating-point rounding overshoot:** Automated test `test_optimizer_budget_compliance_and_beats_greedy` caught a `₹0.004 Lakh` (`₹400` on `₹50 Cr`) budget overshoot from rounding continuous quantities upward. Fixed via flooring continuous quantities to 3 decimals (`np.floor(qty * 1000) / 1000`), guaranteeing strict budget compliance.
3. **Kwarg mismatch in `optimizer.py`:** Fixed `max_ward_budget_share` → `max_ward_share` passed to `_greedy_allocate`.
4. **Pytest module resolution:** Added `pytest.ini` (`pythonpath = .`) so bare `pytest` resolves `pipeline` and `api` packages reliably.

### Backend API (Phase H)
FastAPI backend (`api/main.py`, `api/schemas.py`, `api/data_store.py`) serving all 11 REST endpoints strictly from precomputed disk outputs (no live EE calls):
- `GET /api/v1/health`
- `GET /api/v1/metadata`
- `GET /api/v1/wards`
- `GET /api/v1/wards/{ward_id}`
- `GET /api/v1/wards/{ward_id}/history`
- `GET /api/v1/wards/{ward_id}/interventions`
- `GET /api/v1/rankings`
- `GET /api/v1/hotspots`
- `GET /api/v1/validation`
- `GET /api/v1/geojson`
- `POST /api/v1/optimize`

### Remaining / Deferred Work
- Manual visual parcel-level inspection of ward imagery on high-resolution satellite basemaps (explicitly flagged incomplete).
- Empirical local calibration of intervention unit costs against BBMP municipal tender schedules.
- Acquisition of nighttime LST (e.g., MODIS `MYD11A1` night / ECOSTRESS) and ground-station air temperature/humidity observations for heat-stress (WBGT/UTCI) extension.
- Optional frontend web map client consuming the FastAPI endpoints.
