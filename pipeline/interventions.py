"""Phase F — Interpretable rule-based urban heat intervention suitability engine.

Evaluates 7 intervention types for every Bengaluru ward:
  1. urban_tree_planting
  2. cool_roofs
  3. cool_pavements
  4. shaded_pedestrian_corridors
  5. green_spaces
  6. public_cooling_facilities
  7. water_sensitive_urban_design

IMPORTANT SCIENTIFIC DISTINCTION:
- Suitability score (0-100) indicates contextual fit based on land cover, vegetation,
  built-up fraction, roads, and population exposure proxies.
- Suitability is NOT demonstrated cooling effectiveness (°C).
- All capacity estimates are explicitly labelled planning PROXIES.
- All site-level deployment decisions require on-ground feasibility assessments.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List

import numpy as np
import pandas as pd

from pipeline.config import PROCESSED_DIR
from pipeline.core.io_utils import write_csv
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset

OUTPUT_PATH = PROCESSED_DIR / "intervention_recommendations.csv"

INTERVENTION_CATALOG: Dict[str, Dict[str, Any]] = {
    "urban_tree_planting": {
        "display_name": "Urban Tree Planting",
        "capacity_unit": "trees (proxy)",
        "evidence_quality": "Moderate",
        "uncertainty_level": "Medium",
        "literature_source": "US EPA Reducing Urban Heat Islands Compendium (Trees & Vegetation); Oke et al. (2017) Urban Climates",
        "applicability": "Pedestrian streets, institutional plots, and open margins with adequate soil depth and utility clearance.",
        "cooling_range_note": "Contextual proxy only; canopy cooling depends strongly on species, irrigation, soil volume, and street canyon geometry (no ward-level °C guaranteed).",
        "constraints": "Overhead/underground utilities; narrow rights-of-way; water availability during Mar–May; survival & maintenance costs.",
    },
    "cool_roofs": {
        "display_name": "Cool Roofs (High-Albedo Coatings)",
        "capacity_unit": "ha roof proxy",
        "evidence_quality": "Moderate",
        "uncertainty_level": "Medium",
        "literature_source": "US EPA Cool Roofs Guide; NRDC/IIPH-Gandhinagar Cool Roofs India Policy Framework",
        "applicability": "Flat concrete, metal, or asbestos-free commercial/industrial/residential rooftops exposed to direct solar radiation.",
        "cooling_range_note": "Reduces roof surface temperature and indoor heat gain; ambient pedestrian-level cooling depends on building height and roof fraction.",
        "constraints": "Building ownership & consent; roof structural condition; glare/reflectivity maintenance due to dust soiling.",
    },
    "cool_pavements": {
        "display_name": "Cool Pavements",
        "capacity_unit": "km major road proxy",
        "evidence_quality": "Low-Moderate",
        "uncertainty_level": "High",
        "literature_source": "US EPA Cool Pavements Compendium; Taleghani (2018) Renewable & Sustainable Energy Reviews",
        "applicability": "Exposed arterial/sub-arterial roads, parking lots, and plazas with high daytime solar exposure.",
        "cooling_range_note": "Mixed evidence on pedestrian-level thermal comfort due to reflected shortwave radiation; prioritize shaded/low-glare coatings or permeable pavers.",
        "constraints": "Traffic disruption; durability under heavy axle loads; reflected glare risk; stormwater runoff & dust darkening.",
    },
    "shaded_pedestrian_corridors": {
        "display_name": "Shaded Pedestrian Corridors",
        "capacity_unit": "km corridor proxy",
        "evidence_quality": "Moderate",
        "uncertainty_level": "Medium",
        "literature_source": "WHO Heat-Health Action Plans Guidance; ITDP India Complete Streets Guidelines",
        "applicability": "High-footfall transit access roads, markets, schools, and major arterials lacking canopy shade.",
        "cooling_range_note": "Improves mean radiant temperature (MRT) for pedestrians via direct shade; requires sidewalk geometry audit.",
        "constraints": "Encroached/narrow footpaths; utility relocation; drainage coordination; universal accessibility.",
    },
    "green_spaces": {
        "display_name": "Green Spaces & Pocket Parks",
        "capacity_unit": "ha park proxy",
        "evidence_quality": "Moderate",
        "uncertainty_level": "Medium",
        "literature_source": "WHO Urban Green Spaces and Health (2016); Bowler et al. (2010) Landscape & Urban Planning",
        "applicability": "Under-served residential wards with bare/underutilized land parcels or existing degraded parks.",
        "cooling_range_note": "Park cool island effect varies widely by area, irrigation, and vegetation density; benefits extend modestly beyond boundaries.",
        "constraints": "Severe land scarcity in dense core wards; land acquisition cost; water/maintenance governance; equitable public access.",
    },
    "public_cooling_facilities": {
        "display_name": "Public Cooling Facilities & Hydration",
        "capacity_unit": "facilities (proxy)",
        "evidence_quality": "Moderate",
        "uncertainty_level": "Medium",
        "literature_source": "NDMA India National Heat Wave Action Plan Guidelines; WHO Heat-Health Guidance",
        "applicability": "High-density wards with vulnerable populations, transit hubs, markets, and community buildings.",
        "cooling_range_note": "Direct acute exposure relief (shaded rest, drinking water, cooled indoor space) rather than ambient LST reduction.",
        "constraints": "Electricity reliability; staffing & operating hours; awareness & accessibility for informal workers and elderly residents.",
    },
    "water_sensitive_urban_design": {
        "display_name": "Water-Sensitive Urban Design (WSUD)",
        "capacity_unit": "ha WSUD proxy",
        "evidence_quality": "Low-Moderate",
        "uncertainty_level": "High",
        "literature_source": "CRC for Water Sensitive Cities (Australia); Bengaluru Lake/Rajakaluve Buffer Rehabilitation Studies",
        "applicability": "Wards with runoff hotspots, parks, lake buffers, and vegetated/bare open land suited for bioswales & rain gardens.",
        "cooling_range_note": "Co-benefits for urban flood mitigation and groundwater recharge; dry-season evaporative cooling requires stored/recycled water.",
        "constraints": "Hydrological modeling needed; stormwater drain encroachment; maintenance of silt traps; seasonal dry-spell water limitation.",
    },
}


def _safe_series(df: pd.DataFrame, col: str, default: float = 0.0) -> pd.Series:
    if col in df.columns:
        return pd.to_numeric(df[col], errors="coerce").fillna(default)
    return pd.Series(default, index=df.index, dtype=float)


def _norm01(s: pd.Series, q_low: float = 0.02, q_high: float = 0.98) -> pd.Series:
    lo, hi = float(s.quantile(q_low)), float(s.quantile(q_high))
    if not np.isfinite(lo) or not np.isfinite(hi) or (hi - lo) <= 1e-12:
        return pd.Series(0.0, index=s.index)
    return ((s - lo) / (hi - lo)).clip(0.0, 1.0)


def run(master_path: Path = PROCESSED_DIR / "ward_master_2025.csv", output_path: Path = OUTPUT_PATH) -> pd.DataFrame:
    logger = get_logger("heatwise.interventions", default_pipeline_log_path("interventions"))
    df = pd.read_csv(master_path)

    # Extract indicators with explicit fallbacks (recorded in provenance)
    h = _safe_series(df, "H_score")
    v = _safe_series(df, "V_score")
    e = _safe_series(df, "E_score")
    built_frac = _safe_series(df, "built_up_fraction").clip(0.0, 1.0)
    dw_built = _safe_series(df, "dw_prob_built", default=-1.0)
    has_dw = dw_built >= 0
    eff_built = pd.Series(np.where(has_dw, dw_built, built_frac), index=df.index).clip(0.0, 1.0)
    dw_trees = _safe_series(df, "dw_prob_trees", default=np.nan)
    dw_bare = _safe_series(df, "dw_prob_bare", default=0.05).clip(0.0, 1.0)
    dw_grass = _safe_series(df, "dw_prob_grass", default=0.05).clip(0.0, 1.0)
    dw_water = _safe_series(df, "dw_prob_water", default=0.0).clip(0.0, 1.0)
    ndvi = _safe_series(df, "ndvi_primary", default=df["NDVI_mean"].mean())
    ndbi = _safe_series(df, "S2_NDBI", default=0.0)
    ndbi_n = _norm01(ndbi) if "S2_NDBI" in df.columns else built_frac
    area_km2 = _safe_series(df, "area_km2", default=1.0).clip(lower=0.01)
    pop_dens = _safe_series(df, "population_density")
    pop_tot = _safe_series(df, "estimated_population")

    has_osm = "osm_major_road_km" in df.columns
    road_km = _safe_series(df, "osm_major_road_km", default=0.0)
    road_dens = _safe_series(df, "osm_major_road_density_km_per_km2", default=0.0)
    road_dens_n = _norm01(road_dens) if has_osm else built_frac
    park_frac = _safe_series(df, "osm_park_fraction", default=0.0).clip(0.0, 1.0)
    park_deficit = (1.0 - _norm01(park_frac)) if has_osm else v
    fac_cnt = _safe_series(df, "osm_public_facility_count", default=0.0)
    fac_per_10k = fac_cnt / (pop_tot.clip(lower=1000.0) / 10000.0)
    fac_gap_n = (1.0 - _norm01(fac_per_10k)) if has_osm else e

    open_land_frac = (1.0 - eff_built).clip(0.0, 1.0)
    bare_n = _norm01(dw_bare) if has_dw.any() else open_land_frac
    grass_n = _norm01(dw_grass) if has_dw.any() else _norm01(ndvi)
    water_prox_n = _norm01(dw_water) if has_dw.any() else pd.Series(0.25, index=df.index)

    records: List[Dict[str, Any]] = []

    for idx, row in df.iterrows():
        wid = int(row["ward_id"])
        wname = str(row["ward_name"])
        akm2 = float(area_km2.loc[idx])
        area_ha = akm2 * 100.0

        # Proxy capacities (EXPLICITLY labelled as planning proxies, not site-surveyed quantities!)
        # 1. Urban tree planting: ~60 trees per ha of plantable non-built/low-canopy proxy area, capped conservatively
        tree_area_ha = area_ha * max(0.02, min(0.25, float(open_land_frac.loc[idx]) * 0.35 + float(dw_bare.loc[idx]) * 0.3))
        cap_trees = max(50, int(round(tree_area_ha * 60.0)))
        s_trees = 100.0 * (0.40 * h.loc[idx] + 0.35 * v.loc[idx] + 0.15 * open_land_frac.loc[idx] + 0.10 * e.loc[idx])

        # 2. Cool roofs: illustrative 35% of GHSL built_surface_m2 proxy converted to ha
        cap_cool_roof_ha = round(max(1.0, float(row.get("built_surface_m2", akm2 * 1e6 * eff_built.loc[idx])) * 0.35 / 1e4), 2)
        s_roof = 100.0 * (0.40 * h.loc[idx] + 0.35 * _norm01(eff_built).loc[idx] + 0.15 * e.loc[idx] + 0.10 * ndbi_n.loc[idx])

        # 3. Cool pavements: 30% of OSM major road length (or area-scaled proxy if OSM absent)
        base_road_km = float(road_km.loc[idx]) if has_osm else round(akm2 * 2.5, 2)
        cap_cool_pave_km = round(max(0.5, base_road_km * 0.30), 2)
        s_pave = 100.0 * (0.40 * h.loc[idx] + 0.30 * road_dens_n.loc[idx] + 0.20 * _norm01(eff_built).loc[idx] + 0.10 * v.loc[idx])

        # 4. Shaded pedestrian corridors: 40% of OSM major road km (focus on transit/high-density)
        cap_shade_km = round(max(0.5, base_road_km * 0.40), 2)
        s_shade = 100.0 * (0.35 * h.loc[idx] + 0.30 * e.loc[idx] + 0.20 * road_dens_n.loc[idx] + 0.15 * v.loc[idx])

        # 5. Green spaces & pocket parks: 5% of open/bare area proxy (capped 0.5–15 ha per ward)
        cap_park_ha = round(float(np.clip(area_ha * (0.04 * float(open_land_frac.loc[idx]) + 0.08 * float(dw_bare.loc[idx])), 0.5, 15.0)), 2)
        s_green = 100.0 * (0.30 * h.loc[idx] + 0.30 * park_deficit.loc[idx] + 0.20 * e.loc[idx] + 0.20 * open_land_frac.loc[idx])

        # 6. Public cooling facilities: proxy 1 facility per ~40,000 residents (min 1, max 8)
        cap_fac = int(np.clip(np.ceil(float(pop_tot.loc[idx]) / 40000.0), 1, 8))
        s_cool_fac = 100.0 * (0.40 * e.loc[idx] + 0.35 * h.loc[idx] + 0.25 * fac_gap_n.loc[idx])

        # 7. WSUD: proxy based on non-built/grass/bare/water buffer fraction (0.5–20 ha)
        cap_wsud_ha = round(float(np.clip(area_ha * (0.06 * float(dw_grass.loc[idx]) + 0.05 * float(dw_bare.loc[idx]) + 0.05 * float(dw_water.loc[idx]) + 0.01), 0.5, 20.0)), 2)
        s_wsud = 100.0 * (0.25 * h.loc[idx] + 0.25 * bare_n.loc[idx] + 0.25 * water_prox_n.loc[idx] + 0.25 * grass_n.loc[idx])

        entries = [
            ("urban_tree_planting", s_trees, cap_trees,
             f"Heat hazard H={h.loc[idx]:.2f}, vegetation deficit V={v.loc[idx]:.2f}, open-land proxy={open_land_frac.loc[idx]:.2f}.",
             {"H_score": round(float(h.loc[idx]), 3), "V_score": round(float(v.loc[idx]), 3), "open_land_frac": round(float(open_land_frac.loc[idx]), 3), "ndvi_primary": round(float(ndvi.loc[idx]), 3)}),
            ("cool_roofs", s_roof, cap_cool_roof_ha,
             f"Built-up fraction={eff_built.loc[idx]:.2f}, LST={row['LST_C_mean']:.1f}°C, population density={pop_dens.loc[idx]:,.0f}/km².",
             {"H_score": round(float(h.loc[idx]), 3), "eff_built_frac": round(float(eff_built.loc[idx]), 3), "built_surface_m2": round(float(row.get("built_surface_m2", 0.0)), 1), "E_score": round(float(e.loc[idx]), 3)}),
            ("cool_pavements", s_pave, cap_cool_pave_km,
             f"Heat hazard H={h.loc[idx]:.2f}, major road density={road_dens.loc[idx]:.2f} km/km², built fraction={eff_built.loc[idx]:.2f}.",
             {"H_score": round(float(h.loc[idx]), 3), "osm_major_road_km": round(base_road_km, 2), "osm_road_density": round(float(road_dens.loc[idx]), 3), "has_osm": has_osm}),
            ("shaded_pedestrian_corridors", s_shade, cap_shade_km,
             f"Exposure E={e.loc[idx]:.2f}, heat hazard H={h.loc[idx]:.2f}, major road length={base_road_km:.1f} km.",
             {"H_score": round(float(h.loc[idx]), 3), "E_score": round(float(e.loc[idx]), 3), "V_score": round(float(v.loc[idx]), 3), "osm_major_road_km": round(base_road_km, 2)}),
            ("green_spaces", s_green, cap_park_ha,
             f"Park deficit proxy={park_deficit.loc[idx]:.2f}, open-land proxy={open_land_frac.loc[idx]:.2f}, exposure E={e.loc[idx]:.2f}.",
             {"H_score": round(float(h.loc[idx]), 3), "park_frac_osm": round(float(park_frac.loc[idx]), 4), "open_land_frac": round(float(open_land_frac.loc[idx]), 3), "E_score": round(float(e.loc[idx]), 3)}),
            ("public_cooling_facilities", s_cool_fac, cap_fac,
             f"Population={pop_tot.loc[idx]:,.0f}, exposure E={e.loc[idx]:.2f}, OSM public facilities={int(fac_cnt.loc[idx])}.",
             {"H_score": round(float(h.loc[idx]), 3), "E_score": round(float(e.loc[idx]), 3), "estimated_population": round(float(pop_tot.loc[idx]), 0), "osm_public_facility_count": int(fac_cnt.loc[idx])}),
            ("water_sensitive_urban_design", s_wsud, cap_wsud_ha,
             f"Bare-land={dw_bare.loc[idx]:.3f}, grass={dw_grass.loc[idx]:.3f}, water-class={dw_water.loc[idx]:.3f} (Dynamic World).",
             {"H_score": round(float(h.loc[idx]), 3), "dw_prob_bare": round(float(dw_bare.loc[idx]), 4), "dw_prob_grass": round(float(dw_grass.loc[idx]), 4), "dw_prob_water": round(float(dw_water.loc[idx]), 4)}),
        ]

        for int_key, score, cap, rationale, indicators in entries:
            meta = INTERVENTION_CATALOG[int_key]
            records.append({
                "ward_id": wid,
                "ward_name": wname,
                "priority_rank": int(row["priority_rank"]),
                "priority_score": round(float(row["priority_score"]), 3),
                "intervention_type": int_key,
                "intervention_name": meta["display_name"],
                "suitability_score": round(float(np.clip(score, 0.0, 100.0)), 3),
                "capacity_proxy": cap,
                "capacity_unit": meta["capacity_unit"],
                "capacity_is_proxy": True,
                "supporting_indicators_json": json.dumps(indicators),
                "constraints": meta["constraints"],
                "rationale": rationale,
                "evidence_quality": meta["evidence_quality"],
                "uncertainty_level": meta["uncertainty_level"],
                "site_feasibility_required": True,
                "literature_source": meta["literature_source"],
                "cooling_effectiveness_note": meta["cooling_range_note"],
            })

    out_df = pd.DataFrame(records).sort_values(["ward_id", "suitability_score"], ascending=[True, False]).reset_index(drop=True)
    # Add per-ward suitability rank
    out_df["ward_intervention_rank"] = out_df.groupby("ward_id")["suitability_score"].rank(ascending=False, method="min").astype(int)
    write_csv(out_df, output_path)
    register_dataset(
        dataset_key="intervention_recommendations",
        file_path=output_path,
        source="HEATWISE Phase F rule-based suitability engine",
        processing_params={"n_interventions": len(INTERVENTION_CATALOG), "wards": int(df["ward_id"].nunique())},
        record_count=len(out_df),
        notes="Suitability scores reflect contextual fit, NOT demonstrated °C cooling effectiveness. All capacities are proxies.",
    )
    logger.info("Saved %d ward-intervention records to %s", len(out_df), output_path)
    return out_df


if __name__ == "__main__":
    out = run()
    print("Top intervention frequency (rank #1 across 225 wards):")
    print(out[out["ward_intervention_rank"] == 1]["intervention_type"].value_counts())
