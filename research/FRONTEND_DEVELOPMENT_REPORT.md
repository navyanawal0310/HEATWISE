# HEATWISE — Phase 3 Frontend Development Report ("The Living City")

**Version:** `3.0.0` | **Project:** IEEE BMSITM Winter of Projects 2026 (`GRSS-SW-02`) | **Date:** December 2026

---

## 1. Architecture & Technology Stack

Implemented inside `frontend/` using:
- **React 18 + TypeScript 5.7 + Vite 6 + Tailwind CSS 3.4**
- **Three.js 0.170 + React Three Fiber 8 + Drei 9** — real 225-ward extruded geometry (`Polygon`, `MultiPolygon`, interior holes, local planar equirectangular projection scaled by `cos(12.97°N)`)
- **GSAP 3.12** — 8.2-second coordinated cinematic intro timeline (boundaries → surfaces → center-outward extrusion → scientific colors → architectural leader lines → isometric camera settle)
- **MapLibre GL JS 4.7** — 2D choropleths and satellite-basemap spatial verification
- **Recharts 2.15** — Historical LST vs. ERA5-Land context, Dynamic World probabilities, intervention comparison, budget spend, sensitivity stability
- **TanStack Query 5 + React Router 6 + Lucide React**

Design tokens strictly adhere to architectural minimalism (`#030711` midnight, `#07152B` deep navy, `#103C80` architectural blue, `#54D6F5` cyan, `#F1F5F9` / `#94A3B8` typography, `Space Grotesk` + `Inter` + `JetBrains Mono`).

---

## 2. Production Build & Code Splitting

Verified `tsc -b && vite build` output (2,649 modules transformed, **0 TypeScript errors**, **0 ESLint errors**):
- `index.js`: `86.01 kB` (`27.65 kB` gzip)
- Lazy-loaded pages: `LandingPage` (`9.48 kB`), `CommandCentrePage` (`11.77 kB`), `HeatIntelligencePage` (`9.98 kB`), `WardExplorerPage` (`13.40 kB`), `InterventionLabPage` (`8.84 kB`), `BudgetAllocatorPage` (`13.09 kB`), `ScientificEvidencePage` (`18.20 kB`), `BengaluruCity3D` (`10.04 kB`)
- Vendor chunks: `vendor-motion` (`70.90 kB`), `vendor-charts` (`551.45 kB`), `vendor-map` (`802.67 kB`), `vendor-three` (`837.90 kB`)

> **Honest performance note:** Real GPU FPS was NOT benchmarked on a physical student laptop GPU; automated verification ran under Chromium SwiftShader CPU software WebGL. To keep ordinary laptops smooth, `BengaluruCity3D` uses controlled DPR (`[1, 1.75]`), simplified GeoJSON (`0.00045°`), zero per-frame `THREE.Color` allocations, ref-driven GPU updates (zero per-frame React rerenders), clean disposal of geometries/materials, reduced-motion support, and automatic 2D MapLibre fallback on WebGL loss.

---

## 3. Defects Caught & Fixed During Build & Visual Inspection

1. **Missing Vite client types (`src/vite-env.d.ts`):** Added `/// <reference types="vite/client" />` for `import.meta.env`.
2. **ESLint unused import & hook dependencies:** Cleaned unused `Plus` import in `WardExplorerPage.tsx` and stabilized `useMemo` dependencies in `HeatIntelligencePage.tsx` and `ScientificEvidencePage.tsx`.
3. **Vitest `@testing-library/dom` peer dep & `act()` warning:** Installed `@testing-library/dom` and switched `ui.test.tsx` to `fireEvent.focus` / `fireEvent.mouseDown`.
4. **Per-frame `THREE.Color` allocation:** Replaced `SLATE_COLOR.clone()` inside `useFrame` with a reusable module-level `SCRATCH_COLOR`.
5. **Vite preview `/api` proxy:** Added `preview.proxy` mirroring `server.proxy` so production preview connects cleanly to local FastAPI.
6. **Mobile loading text wrap:** Added `text-center px-4 max-w-full` to `LoadingState.tsx` after spotting horizontal overflow at `390px` viewport.
7. **MapLibre attribution overlap:** Moved compact attribution to `bottom-right` after visually spotting overlap behind the Command Centre search input.
8. **Playwright `networkidle` timeout on offline external tiles:** Switched E2E navigation waits to `domcontentloaded` with explicit live-data assertions.

---

## 4. Test & Verification Summary

- **Backend regression (`pytest -v`):** **24 / 24 passed**
- **TypeScript (`tsc --noEmit`):** **0 errors**
- **ESLint (`eslint .`):** **0 errors** (4 benign `react-refresh` / ref warnings)
- **Vitest unit & component tests:** **7 / 7 passed**
- **Playwright E2E (live FastAPI `:8000` + Vite preview `:4173`):** **8 / 8 scenarios verified** across both suites (`heatwise.spec.ts` + `heatwise_part2.spec.ts`), capturing all 9 screenshots in `frontend/screenshots/`.

---

## 5. Screenshots Captured

- `frontend/screenshots/01_landing_living_city.png`
- `frontend/screenshots/02_3d_city_thermal.png`
- `frontend/screenshots/03_command_centre.png`
- `frontend/screenshots/04_heat_intelligence.png`
- `frontend/screenshots/05_ward_explorer.png`
- `frontend/screenshots/06_intervention_lab.png`
- `frontend/screenshots/07_budget_allocator.png`
- `frontend/screenshots/08_scientific_evidence.png`
- `frontend/screenshots/09_mobile_layout.png`
