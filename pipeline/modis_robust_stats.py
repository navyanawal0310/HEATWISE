"""Date-stratified and spatial block-bootstrap analysis for MODIS validation residuals.

Addresses spatial and temporal autocorrelation among paired MODIS-Landsat pixels
so inference does not rely on naive i.i.d. pixel-level p-values.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List

import numpy as np
import pandas as pd
from scipy import stats

from pipeline.config import PROCESSED_DIR
from pipeline.core.io_utils import write_json

INPUT_CSV = PROCESSED_DIR / "modis_validation_strict_2025.csv"
OUTPUT_JSON = PROCESSED_DIR / "modis_robust_stats_2025.json"


def _block_bootstrap_corr(
    x: np.ndarray,
    y: np.ndarray,
    blocks: np.ndarray,
    n_boot: int = 1000,
    seed: int = 42,
) -> Dict[str, Any]:
    """Cluster/block bootstrap Pearson correlation CI by resampling entire spatial blocks."""
    rng = np.random.default_rng(seed)
    unique_blocks = np.unique(blocks)
    n_blocks = len(unique_blocks)
    block_idx = {b: np.where(blocks == b)[0] for b in unique_blocks}

    valid = np.isfinite(x) & np.isfinite(y)
    obs_r = float(stats.pearsonr(x[valid], y[valid])[0]) if valid.sum() > 2 and np.std(x[valid]) > 0 else float("nan")

    boot_rs: List[float] = []
    for _ in range(n_boot):
        drawn = rng.choice(unique_blocks, size=n_blocks, replace=True)
        idxs = np.concatenate([block_idx[b] for b in drawn])
        xv, yv = x[idxs], y[idxs]
        m = np.isfinite(xv) & np.isfinite(yv)
        if m.sum() > 5 and np.std(xv[m]) > 0 and np.std(yv[m]) > 0:
            boot_rs.append(float(np.corrcoef(xv[m], yv[m])[0, 1]))

    arr = np.array(boot_rs, dtype=float)
    return {
        "observed_pearson_r": obs_r,
        "n_blocks": int(n_blocks),
        "n_boot": int(len(arr)),
        "ci_95_low": float(np.percentile(arr, 2.5)) if len(arr) else None,
        "ci_95_high": float(np.percentile(arr, 97.5)) if len(arr) else None,
        "crosses_zero": bool(np.percentile(arr, 2.5) <= 0.0 <= np.percentile(arr, 97.5)) if len(arr) else None,
    }


def _block_bootstrap_mean(
    values: np.ndarray,
    blocks: np.ndarray,
    n_boot: int = 1000,
    seed: int = 42,
) -> Dict[str, Any]:
    rng = np.random.default_rng(seed)
    unique_blocks = np.unique(blocks)
    n_blocks = len(unique_blocks)
    block_idx = {b: np.where(blocks == b)[0] for b in unique_blocks}
    boot = []
    for _ in range(n_boot):
        drawn = rng.choice(unique_blocks, size=n_blocks, replace=True)
        idxs = np.concatenate([block_idx[b] for b in drawn])
        boot.append(float(np.nanmean(values[idxs])))
    arr = np.array(boot, dtype=float)
    return {
        "observed_mean": float(np.nanmean(values)),
        "ci_95_low": float(np.percentile(arr, 2.5)),
        "ci_95_high": float(np.percentile(arr, 97.5)),
        "se_bootstrap": float(np.std(arr, ddof=1)),
    }


def run(input_csv: Path = INPUT_CSV, output_json: Path = OUTPUT_JSON) -> Dict[str, Any]:
    df = pd.read_csv(input_csv)
    # Construct ~0.04 deg (~4.4 km) spatial grid blocks to account for spatial autocorrelation
    block_size_deg = 0.04
    bx = np.floor(df["lon"].values / block_size_deg).astype(int)
    by = np.floor(df["lat"].values / block_size_deg).astype(int)
    df["spatial_block"] = [f"{ix}_{iy}" for ix, iy in zip(bx, by)]

    err = df["error_c"].values
    bias_ci_spatial = _block_bootstrap_mean(err, df["spatial_block"].values)

    # Cluster bootstrap by acquisition date (n=7 dates -> exact date-level summary + range)
    daily_bias = df.groupby("date")["error_c"].mean().sort_index()
    date_stratified_drivers: Dict[str, Any] = {}
    drivers = ["emis_diff_31_minus_st", "ST_EMIS", "NDVI", "view_angle_deg", "time_diff_min", "ls_intra_std_c"]

    for col in drivers:
        per_date = []
        for dt, grp in df.groupby("date"):
            sub = grp[["error_c", col]].dropna()
            if len(sub) >= 10 and sub[col].std() > 1e-9:
                r = float(stats.pearsonr(sub["error_c"], sub[col])[0])
                per_date.append({"date": str(dt), "n": int(len(sub)), "pearson_r": r, "within_date_std": float(sub[col].std())})
        rs = [d["pearson_r"] for d in per_date]
        # Spatial block-bootstrap CI for pooled correlation
        bb = _block_bootstrap_corr(df["error_c"].values, df[col].values, df["spatial_block"].values)
        date_stratified_drivers[col] = {
            "spatial_block_bootstrap": bb,
            "date_stratified_correlations": per_date,
            "mean_within_date_r": float(np.mean(rs)) if rs else None,
            "min_within_date_r": float(np.min(rs)) if rs else None,
            "max_within_date_r": float(np.max(rs)) if rs else None,
            "n_dates_with_variance": int(len(rs)),
            "sign_consistent_dates": (
                f"{sum(1 for v in rs if v > 0)}/{len(rs)} positive" if rs else "n/a"
            ),
        }

    # Date-level correlation between daily mean bias and daily mean viewing angle / timing
    daily_agg = df.groupby("date").agg(
        bias=("error_c", "mean"),
        abs_angle=("view_angle_deg", lambda s: s.abs().mean()),
        time_diff=("time_diff_min", "mean"),
        emis_diff=("emis_diff_31_minus_st", "mean"),
        n=("error_c", "size"),
    ).reset_index()

    result: Dict[str, Any] = {
        "method_note": (
            "Spatial block-bootstrap uses 0.04° (~4.4 km) grid clusters (1,000 resamples) "
            "to widen intervals against spatial autocorrelation. Temporal dependence across "
            "only 7 matched dates remains a major statistical limitation: date-stratified "
            "within-date correlations are reported instead of relying on pooled i.i.d. p-values."
        ),
        "n_pixels": int(len(df)),
        "n_dates": int(df["date"].nunique()),
        "n_spatial_blocks": int(df["spatial_block"].nunique()),
        "spatial_block_size_deg": block_size_deg,
        "bias_spatial_block_bootstrap_c": bias_ci_spatial,
        "daily_bias_range_c": [float(daily_bias.min()), float(daily_bias.max())],
        "daily_bias_mean_unweighted_c": float(daily_bias.mean()),
        "daily_bias_std_c": float(daily_bias.std(ddof=1)),
        "date_stratified_drivers": date_stratified_drivers,
        "daily_summary_for_date_level_context": daily_agg.round(4).to_dict("records"),
        "interpretation_disclaimer": (
            "Emissivity difference, viewing geometry, and overpass timing are plausible "
            "contributors to the observed discrepancy — NOT established causal explanations. "
            "Tested coverage and quality filters did not explain the systematic offset; "
            "untested algorithmic or atmospheric factors remain possible."
        ),
    }
    write_json(output_json, result)
    return result


if __name__ == "__main__":
    res = run()
    print("Bias 95% block-bootstrap CI:", res["bias_spatial_block_bootstrap_c"])
    for k, v in res["date_stratified_drivers"].items():
        print(
            f"  {k}: pooled r={v['spatial_block_bootstrap']['observed_pearson_r']:.3f} "
            f"[{v['spatial_block_bootstrap']['ci_95_low']:.3f}, {v['spatial_block_bootstrap']['ci_95_high']:.3f}] | "
            f"within-date mean r={v['mean_within_date_r']} ({v['sign_consistent_dates']})"
        )
