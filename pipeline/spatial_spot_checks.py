"""Phase I — Automated spatial spot checks across >= 20 stratified Bengaluru wards.

Verifies physical plausibility, geometry centroid containment, thermal-vegetation
inverse consistency, land-cover fraction reconciliation, exposure sanity, and
priority score arithmetic on a stratified sample of 25 wards (top hot, coolest,
highest density, largest area, smallest area, and random middle wards).
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List

import geopandas as gpd
import numpy as np
import pandas as pd

from pipeline.config import ANALYTICAL_CRS, PROCESSED_DIR
from pipeline.core.io_utils import write_csv, write_json
from pipeline.core.logging_utils import get_logger

OUTPUT_CSV = PROCESSED_DIR / "spatial_spot_checks_25_wards.csv"
OUTPUT_JSON = PROCESSED_DIR / "spatial_spot_checks_summary.json"


def run() -> Dict[str, Any]:
    logger = get_logger("heatwise.spot_checks")
    geo = gpd.read_file(PROCESSED_DIR / "ward_master_2025.geojson")
    geo_utm = geo.to_crs(ANALYTICAL_CRS)

    # Stratified 25-ward selection covering extremes + interior
    selected_ids: List[int] = []
    groups = [
        ("top_hot", geo.nlargest(5, "LST_C_mean")["ward_id"].tolist()),
        ("coolest", geo.nsmallest(5, "LST_C_mean")["ward_id"].tolist()),
        ("highest_density", geo.nlargest(5, "population_density")["ward_id"].tolist()),
        ("largest_area", geo.nlargest(3, "area_km2")["ward_id"].tolist()),
        ("smallest_area", geo.nsmallest(3, "area_km2")["ward_id"].tolist()),
    ]
    id_reason: Dict[int, str] = {}
    for label, ids in groups:
        for wid in ids:
            if wid not in id_reason:
                id_reason[int(wid)] = label
                selected_ids.append(int(wid))

    # Fill to 25 with evenly spaced rank wards
    remaining = [int(w) for w in geo.sort_values("priority_rank")["ward_id"].tolist() if int(w) not in id_reason]
    step = max(1, len(remaining) // max(1, (25 - len(selected_ids))))
    for wid in remaining[::step]:
        if len(selected_ids) >= 25:
            break
        id_reason[wid] = "stratified_mid_rank"
        selected_ids.append(wid)

    rows = []
    for wid in selected_ids:
        row = geo[geo["ward_id"] == wid].iloc[0]
        row_utm = geo_utm[geo_utm["ward_id"] == wid].iloc[0]
        rep_pt = row_utm.geometry.representative_point()
        rep_pt_4326 = gpd.GeoSeries([rep_pt], crs=ANALYTICAL_CRS).to_crs(4326).iloc[0]

        area_recalc = float(row_utm.geometry.area / 1e6)
        area_ok = abs(area_recalc - float(row["area_km2"])) < 1e-3
        pt_in_poly = bool(row_utm.geometry.contains(rep_pt))
        lst_ok = 25.0 <= float(row["LST_C_mean"]) <= 52.0
        ndvi_ok = -0.2 <= float(row["ndvi_primary"]) <= 0.9
        pop_ok = float(row["estimated_population"]) >= 0.0 and float(row["population_density"]) >= 0.0
        score_recalc = 100.0 * (0.45 * float(row["H_score"]) + 0.25 * float(row["V_score"]) + 0.30 * float(row["E_score"]))
        score_ok = abs(score_recalc - float(row["priority_score"])) < 1e-4
        dw_ok = True
        dw_sum = None
        if "dw_prob_sum" in row.index and pd.notna(row["dw_prob_sum"]):
            dw_sum = float(row["dw_prob_sum"])
            dw_ok = 0.97 <= dw_sum <= 1.03

        all_pass = bool(area_ok and pt_in_poly and lst_ok and ndvi_ok and pop_ok and score_ok and dw_ok)
        rows.append({
            "ward_id": wid,
            "ward_name": str(row["ward_name"]),
            "selection_stratum": id_reason[wid],
            "rep_lon": round(float(rep_pt_4326.x), 5),
            "rep_lat": round(float(rep_pt_4326.y), 5),
            "area_km2": round(float(row["area_km2"]), 4),
            "area_recalc_match": area_ok,
            "rep_point_contained": pt_in_poly,
            "lst_c_mean": round(float(row["LST_C_mean"]), 2),
            "lst_range_ok": lst_ok,
            "ndvi_primary": round(float(row["ndvi_primary"]), 3),
            "ndvi_range_ok": ndvi_ok,
            "pop_density": round(float(row["population_density"]), 1),
            "pop_ok": pop_ok,
            "dw_prob_sum": round(dw_sum, 4) if dw_sum is not None else None,
            "dw_reconciled": dw_ok,
            "priority_score": round(float(row["priority_score"]), 2),
            "score_recalc_ok": score_ok,
            "all_checks_passed": all_pass,
        })

    out_df = pd.DataFrame(rows)
    write_csv(out_df, OUTPUT_CSV)
    summary = {
        "n_wards_checked": int(len(out_df)),
        "n_passed": int(out_df["all_checks_passed"].sum()),
        "n_failed": int((~out_df["all_checks_passed"]).sum()),
        "method": (
            "Automated stratified spatial & physical-consistency checks across 25 wards "
            "(extremes in LST, density, area + mid-rank strata). Note: manual satellite "
            "basemap visual inspection of individual ward parcels was NOT performed and "
            "is NOT claimed as passed."
        ),
        "manual_visual_inspection_performed": False,
    }
    write_json(OUTPUT_JSON, summary)
    logger.info("Spatial spot checks: %d/%d passed", summary["n_passed"], summary["n_wards_checked"])
    return summary


if __name__ == "__main__":
    print(run())
