# HEATWISE — Deployment Guide (Render + Netlify)

> **Notice:** No external services have been deployed or created automatically. Use these configs only when you choose to publish.

---

## 1. Backend API — Render (`render.yaml`)

1. Uses lean `requirements-api.txt` (omits `earthengine-api`, `rasterio`, `matplotlib`, and `pytest` to stay fast and lightweight on free-tier builds).
2. Required repository data files (committed in `data/`):
   - `data/manifests/dataset_manifest.json`
   - `data/processed/ward_master_2025.csv`
   - `data/processed/ward_master_2025.geojson`
   - `data/processed/ward_historical_2022_2026.csv`
   - `data/processed/intervention_recommendations.csv`
   - `data/processed/priority_sensitivity.csv`
   - `data/processed/priority_sensitivity_summary.json`
   - `data/processed/hotspot_sensitivity_summary.json`
   - `data/processed/ward_hotspot_sensitivity_80.csv`
   - `data/processed/modis_daily_validation_strict_2025.csv`
   - `data/processed/modis_robust_stats_2025.json`
   - `data/processed/era5_land_seasonal_summary_2022_2026.csv`
   - `data/processed/optimization_scenarios.json`
   - `data/processed/validation_metrics.json`
   - `data/processed/spatial_spot_checks_25_wards.csv`
   - `data/processed/spatial_spot_checks_summary.json`
3. Startup command: `uvicorn api.main:app --host 0.0.0.0 --port $PORT`
4. Health check: `GET /api/v1/health`
5. Environment variable: set `HEATWISE_ALLOWED_ORIGINS` to your deployed Netlify origin(s), comma-separated (see `.env.example`).
6. No Earth Engine credentials are required at API runtime.

---

## 2. Frontend — Netlify (`netlify.toml` & `frontend/netlify.toml`)

1. Deploy from repository root (`netlify.toml` sets `base = "frontend"`, `command = "npm ci --legacy-peer-deps && npm run build"`, `publish = "dist"`), **or** set Netlify Base Directory to `frontend` (`frontend/netlify.toml` omits `base` to avoid double-nesting).
2. Node version: `20` (configured in `netlify.toml`).
3. Environment variable: `VITE_API_BASE_URL=https://<your-render-service>.onrender.com` (see `frontend/.env.production.example`).
4. SPA fallback redirect (`/* -> /index.html 200`) and security headers are preconfigured.
