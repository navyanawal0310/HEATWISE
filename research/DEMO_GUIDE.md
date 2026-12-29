# HEATWISE — Guided Demonstration Guide

**Event:** IEEE BMSITM Winter of Projects 2026 | **Track:** GRSS-SW-02 | **Duration:** ~5–7 minutes

Click **Guided Tour** in the top bar (or on the landing page) to step interactively through real API data and live MILP optimization.

---

## 7-Step Live Walkthrough

1. **01 · The Living City (`/`)**  
   Wait for (or replay) the 8-second cinematic GSAP introduction assembling all **225 historical 2023 BBMP ward geometries** (`716.96 km²`). Explain that 3D extrusion represents the normalized analytical metric — *not* actual building height. Switch between `Priority`, `Thermal LST`, `Vegetation`, `Exposure`, and `Hotspots`.

2. **02 · Heat Intelligence (`/heat-intelligence`)**  
   Toggle the 2022–2026 historical season timeline (highlight 2024 as hottest and 2025 as wettest, matching ERA5-Land context). Switch to `Hotspots (Pooled)` vs. `Hotspots (Balanced)` — **HAL Airport (36.7%)** and **Kaveripura (33.6%)** lead, with **10/10 Top-10 invariance** across all six tested threshold and year-balance variants.

3. **03 · Hazard ≠ Priority (`/ward-explorer?compare=96,153`)**  
   The centerpiece scientific insight: **HAL Airport (#96)** is Bengaluru's #1 persistent thermal hotspot (36.7%) yet ranks **#132 in priority (P = 47.1)** because residential density is only **370 ppl/km²**. **Padarayanapura (#153)** combines `40.05°C` LST, Sentinel-2 `NDVI 0.099`, and **102,079 ppl/km²** — ranking **#1 (P = 97.0)**.

4. **04 · Ward Diagnostics (`/ward-explorer?ward=153`)**  
   Inspect Padarayanapura's `H / V / E` component contributions, Dynamic World 9-class probabilities, Sentinel-2 optical metrics, 5-year LST trend, and OSM infrastructure proxies. Reiterate that population density is residential exposure — not individual heat vulnerability.

5. **05 · Intervention Lab (`/intervention-lab`)**  
   Compare suitability maps across all 7 intervention types. Slide the illustrative deployment share for a ward. Emphasize: *suitability = contextual fit, not demonstrated °C cooling effectiveness; all capacities are proxies.*

6. **06 · Budget Allocator (`/budget-allocator?preset=100`)**  
   Runs the live SciPy HiGHS MILP optimizer (`POST /api/v1/optimize`) for an illustrative **₹100 Cr** budget with a 10% per-ward equity cap. Show `Constraints Satisfied`, compare against the greedy baseline honestly (effectively identical objective here), toggle a second preset (e.g., `₹50 Cr`) for side-by-side comparison, and click **CSV** to export ward-level allocations.

7. **07 · Scientific Evidence (`/scientific-evidence`)**  
   Walk through the SHA-256 dataset manifest, strict MODIS cross-sensor validation (`n = 2,382`, 7 dates, bias `+6.543°C`, spatial block-bootstrap 95% CI `[+6.342, +6.732]°C`, cRMSE `1.606°C`, `r = 0.683`), hotspot/priority sensitivity charts, the **Visual Verify (0/25)** satellite-basemap checklist (honestly not auto-checked!), verifiable DOIs/URLs, and known limitations.
