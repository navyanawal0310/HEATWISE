"""Phase E — HEATWISE composite priority scoring & weight sensitivity analysis.

Provisional PRD baseline formula:
    P = 100 * (0.45 * H + 0.25 * V + 0.30 * E)

Important scientific boundaries:
- H: Normalized baseline summer LST (2025 March-May Landsat median LST).
- V: Normalized vegetation deficit (1 - NDVI; uses Sentinel-2 NDVI when available
     for higher optical resolution, with Landsat NDVI retained as comparison variant).
- E: Normalized residential population exposure density (GHSL 2025 persons/km2).
     This is a residential exposure proxy, NOT individual heat vulnerability.
- P is a provisional decision-support prioritization index, NOT a medical or
  mortality risk score.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Tuple

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy import stats

from pipeline.config import (
    DEFAULT_PRIORITY_WEIGHTS,
    FIGURES_DIR,
    NORM_HIGH_QUANTILE,
    NORM_LOW_QUANTILE,
    PRIORITY_CATEGORY_BINS,
    PROCESSED_DIR,
    WEIGHT_SCENARIOS,
    PriorityWeights,
)
from pipeline.core.geometry import load_wards
from pipeline.core.io_utils import write_csv, write_json
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset

MASTER_CSV = PROCESSED_DIR / "ward_master_2025.csv"
MASTER_GEOJSON = PROCESSED_DIR / "ward_master_2025.geojson"
SENSITIVITY_CSV = PROCESSED_DIR / "priority_sensitivity.csv"
SENSITIVITY_JSON = PROCESSED_DIR / "priority_sensitivity_summary.json"


def robust_normalize(
    series: pd.Series,
    low_q: float = NORM_LOW_QUANTILE,
    high_q: float = NORM_HIGH_QUANTILE,
    invert: bool = False,
) -> Tuple[pd.Series, Dict[str, float]]:
    """Quantile-clipped min-max normalization to [0, 1] with constant-value & NaN handling."""
    s = pd.to_numeric(series, errors="coerce")
    valid = s.dropna()
    if valid.empty:
        return pd.Series(np.nan, index=series.index), {"lo": float("nan"), "hi": float("nan"), "constant": 1.0}

    lo = float(valid.quantile(low_q))
    hi = float(valid.quantile(high_q))
    if not np.isfinite(lo) or not np.isfinite(hi) or (hi - lo) <= 1e-12:
        norm = pd.Series(0.0, index=series.index)
        norm[s.isna()] = np.nan
        return norm, {"lo": lo, "hi": hi, "constant": 1.0}

    norm = ((s - lo) / (hi - lo)).clip(0.0, 1.0)
    if invert:
        norm = 1.0 - norm
    return norm, {"lo": lo, "hi": hi, "constant": 0.0}


def minmax_normalize(series: pd.Series, invert: bool = False) -> pd.Series:
    return robust_normalize(series, low_q=0.0, high_q=1.0, invert=invert)[0]


def rank_normalize(series: pd.Series, invert: bool = False) -> pd.Series:
    s = pd.to_numeric(series, errors="coerce")
    r = s.rank(pct=True, method="average")
    if invert:
        r = 1.0 - r
    return r


def categorize_priority(score: float) -> str:
    if pd.isna(score):
        return "Insufficient Data"
    for threshold, label in PRIORITY_CATEGORY_BINS:
        if score >= threshold:
            return label
    return "Lower"


def compute_composite_score(
    h: pd.Series,
    v: pd.Series,
    e: pd.Series,
    weights: PriorityWeights = DEFAULT_PRIORITY_WEIGHTS,
) -> pd.Series:
    """Compute P = 100 * (wH * H + wV * V + wE * E), strictly respecting missing data."""
    w_sum = weights.heat_hazard + weights.vegetation_deficit + weights.exposure
    wh = weights.heat_hazard / w_sum
    wv = weights.vegetation_deficit / w_sum
    we = weights.exposure / w_sum
    return 100.0 * (wh * h + wv * v + we * e)


def _load_optional_csv(path: Path) -> pd.DataFrame | None:
    if path.exists() and path.stat().st_size > 10:
        return pd.read_csv(path)
    return None


def _explain_ward(row: pd.Series) -> str:
    parts = [
        f"H={row['H_score']:.2f} ({row['LST_C_mean']:.1f}°C LST)",
        f"V={row['V_score']:.2f} (NDVI={row['ndvi_primary']:.2f})",
        f"E={row['E_score']:.2f} ({row['population_density']:,.0f} ppl/km²)",
    ]
    contribs = {
        "heat hazard": 100.0 * DEFAULT_PRIORITY_WEIGHTS.heat_hazard * row["H_score"],
        "vegetation deficit": 100.0 * DEFAULT_PRIORITY_WEIGHTS.vegetation_deficit * row["V_score"],
        "population exposure": 100.0 * DEFAULT_PRIORITY_WEIGHTS.exposure * row["E_score"],
    }
    dominant = max(contribs, key=contribs.get)
    hp_note = ""
    if pd.notna(row.get("hotspot_persistence_pct")):
        hp_note = f"; 2022–2026 hotspot persistence {row['hotspot_persistence_pct']:.1f}%"
    return f"Primary driver: {dominant} ({contribs[dominant]:.1f} pts). " + ", ".join(parts) + hp_note + "."


def _build_uncertainty_flags(row: pd.Series) -> str:
    flags: List[str] = []
    if not bool(row.get("eligible", True)):
        flags.append("LOW_THERMAL_COVERAGE")
    if pd.notna(row.get("OBS_COUNT_mean")) and row["OBS_COUNT_mean"] < 5.0:
        flags.append("MODERATE_OBS_COUNT")
    if pd.notna(row.get("dw_entropy_norm")) and row["dw_entropy_norm"] >= 0.65:
        flags.append("HIGH_LANDCOVER_MIXING")
    if pd.notna(row.get("S2_VALID_FRACTION")) and row["S2_VALID_FRACTION"] < 0.90:
        flags.append("LOW_S2_COVERAGE")
    if pd.notna(row.get("LST_C_mean")) and pd.notna(row.get("hotspot_persistence_pct")):
        if row["LST_C_mean"] >= 39.5 and row["hotspot_persistence_pct"] < 10.0:
            flags.append("RECENT_HEAT_VS_HISTORICAL_DIVERGENCE")
    return "|".join(flags) if flags else "NONE"


def run() -> Tuple[pd.DataFrame, Dict[str, Any]]:
    logger = get_logger("heatwise.priority", default_pipeline_log_path("priority_scoring"))
    wards = load_wards(validate=True)

    thermal = pd.read_csv(PROCESSED_DIR / "ward_thermal_2025.csv")
    exposure = pd.read_csv(PROCESSED_DIR / "ward_exposure_2025.csv")

    # Prefer Phase D sensitivity 80% output if present, else existing ward_hotspot_persistence_80.csv
    hs80_sens = _load_optional_csv(PROCESSED_DIR / "ward_hotspot_sensitivity_80.csv")
    hs80_orig = _load_optional_csv(PROCESSED_DIR / "ward_hotspot_persistence_80.csv")
    s2 = _load_optional_csv(PROCESSED_DIR / "ward_sentinel2_2025.csv")
    dw = _load_optional_csv(PROCESSED_DIR / "ward_dynamic_world_2025.csv")
    osm = _load_optional_csv(PROCESSED_DIR / "ward_osm_context.csv")
    hist = _load_optional_csv(PROCESSED_DIR / "ward_historical_2022_2026.csv")

    # Start master table from validated ward metadata
    base_cols = ["ward_id", "ward_name", "area_km2"]
    if "population" in wards.columns:
        wards["census_2011_population"] = pd.to_numeric(wards["population"], errors="coerce")
        base_cols.append("census_2011_population")
    if "assembly_constituency_name_en" in wards.columns:
        base_cols.append("assembly_constituency_name_en")

    master = wards[base_cols].copy()

    # Merge thermal 2025
    th_cols = [c for c in thermal.columns if c not in ("ward_name", "area_km2")]
    master = master.merge(thermal[th_cols], on="ward_id", how="left")

    # Merge exposure 2025
    ex_cols = [c for c in exposure.columns if c not in ("ward_name", "area_km2")]
    master = master.merge(exposure[ex_cols], on="ward_id", how="left")

    # Merge hotspot persistence (preserve both original & year-balanced if available)
    if hs80_sens is not None:
        keep_hs = [
            "ward_id",
            "hotspot_persistence_pooled_pct",
            "hotspot_persistence_year_balanced_pct",
            "valid_observations",
            "coverage_frac",
            "years_represented",
        ]
        keep_hs = [c for c in keep_hs if c in hs80_sens.columns]
        master = master.merge(hs80_sens[keep_hs], on="ward_id", how="left")
        master["hotspot_persistence_pct"] = master["hotspot_persistence_pooled_pct"]
    elif hs80_orig is not None:
        keep_hs = ["ward_id", "hotspot_persistence_pct", "valid_observations", "coverage"]
        master = master.merge(hs80_orig[[c for c in keep_hs if c in hs80_orig.columns]], on="ward_id", how="left")

    # Merge historical 5-year summary (mean, std, trend)
    if hist is not None and len(hist) > 0:
        h_agg = (
            hist.groupby("ward_id")
            .agg(
                lst_5yr_mean_c=("LST_C", "mean"),
                lst_5yr_std_c=("LST_C", "std"),
                lst_5yr_max_c=("LST_C", "max"),
                ndvi_5yr_mean=("NDVI", "mean"),
                historical_years_eligible=("eligible", "sum"),
            )
            .reset_index()
        )
        master = master.merge(h_agg, on="ward_id", how="left")

    # Merge Sentinel-2 (optional)
    if s2 is not None:
        s2_cols = [c for c in s2.columns if c not in ("ward_name", "area_km2")]
        master = master.merge(s2[s2_cols], on="ward_id", how="left")
        master["ndvi_primary"] = master["S2_NDVI"].combine_first(master["NDVI_mean"])
        master["ndvi_primary_source"] = np.where(master["S2_NDVI"].notna(), "Sentinel-2 SR", "Landsat 8/9")
    else:
        master["ndvi_primary"] = master["NDVI_mean"]
        master["ndvi_primary_source"] = "Landsat 8/9"

    # Merge Dynamic World (optional)
    if dw is not None:
        dw_cols = [c for c in dw.columns if c not in ("ward_name", "area_km2")]
        master = master.merge(dw[dw_cols], on="ward_id", how="left")

    # Merge OSM (optional)
    if osm is not None:
        osm_cols = [c for c in osm.columns if c not in ("ward_name", "area_km2")]
        master = master.merge(osm[osm_cols], on="ward_id", how="left")

    # Compute normalized components using robust q02–q98 clipping
    h_norm, h_params = robust_normalize(master["LST_C_mean"], invert=False)
    v_norm, v_params = robust_normalize(master["ndvi_primary"], invert=True)  # lower NDVI -> higher deficit
    e_norm, e_params = robust_normalize(master["population_density"], invert=False)

    master["H_score"] = h_norm
    master["V_score"] = v_norm
    master["E_score"] = e_norm

    master["priority_score"] = compute_composite_score(h_norm, v_norm, e_norm, DEFAULT_PRIORITY_WEIGHTS)
    master["priority_rank"] = master["priority_score"].rank(ascending=False, method="min").astype(int)
    master["priority_category"] = master["priority_score"].apply(categorize_priority)

    # Component weighted point contributions (sum to priority_score)
    master["H_contrib_pts"] = 100.0 * DEFAULT_PRIORITY_WEIGHTS.heat_hazard * master["H_score"]
    master["V_contrib_pts"] = 100.0 * DEFAULT_PRIORITY_WEIGHTS.vegetation_deficit * master["V_score"]
    master["E_contrib_pts"] = 100.0 * DEFAULT_PRIORITY_WEIGHTS.exposure * master["E_score"]

    # Data quality indicator (0-100 scale based on thermal obs, coverage, optional S2)
    dq_thermal = master["VALID_FRACTION_mean"].fillna(0.0) * 100.0
    dq_s2 = master["S2_VALID_FRACTION"].fillna(0.0) * 100.0 if "S2_VALID_FRACTION" in master.columns else dq_thermal
    master["data_quality_score"] = 0.7 * dq_thermal + 0.3 * dq_s2
    master["uncertainty_flags"] = master.apply(_build_uncertainty_flags, axis=1)
    master["priority_explanation"] = master.apply(_explain_ward, axis=1)

    master = master.sort_values("priority_rank").reset_index(drop=True)

    # Sensitivity analysis across weight schemes + normalization & NDVI source
    # Re-extract aligned series after sorting & resetting index on master
    h_aligned = master["H_score"]
    v_aligned = master["V_score"]
    e_aligned = master["E_score"]

    sens_df = master[["ward_id", "ward_name", "priority_score", "priority_rank"]].copy()
    score_cols: List[str] = []
    for name, w in WEIGHT_SCENARIOS.items():
        sc = compute_composite_score(h_aligned, v_aligned, e_aligned, w)
        rk = sc.rank(ascending=False, method="min").astype(int)
        sens_df[f"score_{name}"] = sc
        sens_df[f"rank_{name}"] = rk
        score_cols.append(f"score_{name}")

    # Alternative normalization variants (baseline weights)
    h_mm = minmax_normalize(master["LST_C_mean"])
    v_mm = minmax_normalize(master["ndvi_primary"], invert=True)
    e_mm = minmax_normalize(master["population_density"])
    sens_df["score_minmax_norm"] = compute_composite_score(h_mm, v_mm, e_mm, DEFAULT_PRIORITY_WEIGHTS)
    sens_df["rank_minmax_norm"] = sens_df["score_minmax_norm"].rank(ascending=False, method="min").astype(int)
    score_cols.append("score_minmax_norm")

    h_rk = rank_normalize(master["LST_C_mean"])
    v_rk = rank_normalize(master["ndvi_primary"], invert=True)
    e_rk = rank_normalize(master["population_density"])
    sens_df["score_rank_norm"] = compute_composite_score(h_rk, v_rk, e_rk, DEFAULT_PRIORITY_WEIGHTS)
    sens_df["rank_rank_norm"] = sens_df["score_rank_norm"].rank(ascending=False, method="min").astype(int)
    score_cols.append("score_rank_norm")

    # Landsat-NDVI variant for direct comparison with Sentinel-2 NDVI
    v_ls, _ = robust_normalize(master["NDVI_mean"], invert=True)
    sens_df["score_landsat_ndvi"] = compute_composite_score(h_aligned, v_ls, e_aligned, DEFAULT_PRIORITY_WEIGHTS)
    sens_df["rank_landsat_ndvi"] = sens_df["score_landsat_ndvi"].rank(ascending=False, method="min").astype(int)
    score_cols.append("score_landsat_ndvi")

    # Spearman rank correlation matrix & Top-20 stability
    short_names = [c.replace("score_", "") for c in score_cols]
    corr_df = sens_df[score_cols].corr(method="spearman")
    corr_df.columns = short_names
    corr_df.index = short_names

    base_top20 = set(sens_df.nsmallest(20, "priority_rank")["ward_id"])
    stability: Dict[str, Any] = {}
    for c, nm in zip(score_cols, short_names):
        top20 = set(sens_df.nlargest(20, c)["ward_id"])
        rho, p = stats.spearmanr(sens_df["priority_score"], sens_df[c])
        rank_diff = (sens_df["priority_rank"] - sens_df[f"rank_{nm}"]).abs()
        stability[nm] = {
            "spearman_vs_baseline": float(rho),
            "top20_overlap_count": int(len(base_top20 & top20)),
            "top20_jaccard": float(len(base_top20 & top20) / len(base_top20 | top20)),
            "mean_abs_rank_shift": float(rank_diff.mean()),
            "max_abs_rank_shift": int(rank_diff.max()),
        }

    # Save master CSV + GeoJSON + sensitivity outputs
    write_csv(master, MASTER_CSV)
    geo_master = wards[["ward_id", "geometry"]].merge(master, on="ward_id", how="left")
    geo_master.to_file(MASTER_GEOJSON, driver="GeoJSON")
    write_csv(sens_df, SENSITIVITY_CSV)

    summary: Dict[str, Any] = {
        "formula": "P = 100 * (0.45 * H + 0.25 * V + 0.30 * E)",
        "disclaimer": (
            "Provisional decision-support index. Population density is a residential "
            "exposure proxy, NOT individual heat vulnerability. P is NOT a medical or "
            "mortality risk score."
        ),
        "ndvi_primary_source": str(master["ndvi_primary_source"].mode().iloc[0]),
        "normalization": {
            "method": "quantile_clipped_minmax",
            "low_quantile": NORM_LOW_QUANTILE,
            "high_quantile": NORM_HIGH_QUANTILE,
            "H_params": h_params,
            "V_params": v_params,
            "E_params": e_params,
        },
        "category_counts": master["priority_category"].value_counts().to_dict(),
        "score_summary": master["priority_score"].describe().round(3).to_dict(),
        "component_mean_contributions_pts": {
            "heat_hazard": float(master["H_contrib_pts"].mean()),
            "vegetation_deficit": float(master["V_contrib_pts"].mean()),
            "exposure": float(master["E_contrib_pts"].mean()),
        },
        "top_10_wards": master.head(10)[
            [
                "priority_rank",
                "ward_id",
                "ward_name",
                "priority_score",
                "priority_category",
                "H_score",
                "V_score",
                "E_score",
                "LST_C_mean",
                "ndvi_primary",
                "population_density",
                "hotspot_persistence_pct",
            ]
        ].to_dict("records"),
        "spearman_matrix": corr_df.round(4).to_dict(),
        "stability_vs_baseline": stability,
    }
    write_json(SENSITIVITY_JSON, summary)
    _plot_priority_sensitivity(master, corr_df, FIGURES_DIR / "priority_sensitivity.png")

    register_dataset(
        dataset_key="ward_master_2025",
        file_path=MASTER_CSV,
        source="Integrated HEATWISE 2025 ward master table",
        processing_params={"formula": summary["formula"], "normalization": summary["normalization"]},
        record_count=len(master),
        crs="EPSG:4326 attributes / EPSG:32643 area metrics",
        temporal_coverage="2025 March-May baseline (+ 2022-2026 history)",
    )
    register_dataset(
        dataset_key="ward_master_2025_geojson",
        file_path=MASTER_GEOJSON,
        source="Integrated HEATWISE 2025 ward master GeoJSON",
        record_count=len(geo_master),
        crs="EPSG:4326",
    )
    register_dataset(
        dataset_key="priority_sensitivity",
        file_path=SENSITIVITY_CSV,
        source="Weight, normalization, and NDVI-source sensitivity analysis",
        record_count=len(sens_df),
    )
    logger.info("Saved ward_master_2025 (%d wards). Top 1: %s (%.2f)", len(master), master.iloc[0]["ward_name"], master.iloc[0]["priority_score"])
    return master, summary


def _plot_priority_sensitivity(master: pd.DataFrame, corr_df: pd.DataFrame, out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig, axes = plt.subplots(1, 3, figsize=(15.5, 5.2))

    # 1. Score distribution
    axes[0].hist(master["priority_score"], bins=22, color="#d95f02", alpha=0.82, edgecolor="white")
    for thr, lbl in [(40, "Moderate"), (55, "High"), (70, "Critical")]:
        axes[0].axvline(thr, color="#333", linestyle="--", lw=1.0)
    axes[0].set_xlabel("Composite Priority Score P (0–100)")
    axes[0].set_ylabel("Number of Wards")
    axes[0].set_title("Priority Score Distribution (n=225)")
    axes[0].grid(axis="y", alpha=0.3)

    # 2. Top-15 stacked component contributions
    top15 = master.head(15).iloc[::-1]
    y = np.arange(len(top15))
    axes[1].barh(y, top15["H_contrib_pts"], color="#d62728", label="Heat Hazard (0.45H)")
    axes[1].barh(y, top15["V_contrib_pts"], left=top15["H_contrib_pts"], color="#2ca02c", label="Veg Deficit (0.25V)")
    axes[1].barh(y, top15["E_contrib_pts"], left=top15["H_contrib_pts"] + top15["V_contrib_pts"], color="#1f77b4", label="Exposure (0.30E)")
    axes[1].set_yticks(y)
    axes[1].set_yticklabels(top15["ward_name"], fontsize=7.5)
    axes[1].set_xlabel("Weighted Score Contribution (pts)")
    axes[1].set_title("Top 15 Priority Wards — Factor Breakdown")
    axes[1].legend(loc="lower right", fontsize=7.5)

    # 3. Spearman rank correlation heatmap
    im = axes[2].imshow(corr_df.values, vmin=0.70, vmax=1.0, cmap="RdYlGn")
    labs = list(corr_df.columns)
    axes[2].set_xticks(range(len(labs)))
    axes[2].set_xticklabels(labs, rotation=40, ha="right", fontsize=7)
    axes[2].set_yticks(range(len(labs)))
    axes[2].set_yticklabels(labs, fontsize=7)
    for i in range(len(labs)):
        for j in range(len(labs)):
            axes[2].text(j, i, f"{corr_df.values[i, j]:.2f}", ha="center", va="center", fontsize=6)
    axes[2].set_title("Sensitivity Rank Correlation (Spearman ρ)")
    fig.colorbar(im, ax=axes[2], fraction=0.046, pad=0.04)

    fig.tight_layout()
    fig.savefig(out_path, dpi=180)
    plt.close(fig)


if __name__ == "__main__":
    master, summary = run()
    print(master.head(10)[["priority_rank", "ward_id", "ward_name", "priority_score", "priority_category", "H_score", "V_score", "E_score"]].round(2).to_string(index=False))
