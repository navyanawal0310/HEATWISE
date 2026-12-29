"""Analyze existing or strict MODIS validation CSV without side effects on import."""

from __future__ import annotations

from pathlib import Path
from typing import Dict, Tuple

import numpy as np
import pandas as pd
from scipy import stats

from pipeline.config import PROCESSED_DIR
from pipeline.core.io_utils import write_csv


def compute_metrics(df: pd.DataFrame, ls_col: str = "LST_C", modis_col: str = "MODIS_C") -> Dict[str, float]:
    """Compute paired validation statistics (MODIS is treated as independent satellite reference, not ground truth)."""
    sub = df[[ls_col, modis_col]].dropna()
    if len(sub) < 2:
        return {
            "n_samples": int(len(sub)),
            "mae": float("nan"),
            "rmse": float("nan"),
            "bias": float("nan"),
            "centered_rmse": float("nan"),
            "pearson_r": float("nan"),
            "pearson_p": float("nan"),
            "spearman_rho": float("nan"),
            "spearman_p": float("nan"),
        }
    err = sub[ls_col] - sub[modis_col]
    bias = float(err.mean())
    c_err = err - bias
    pearson_r, pearson_p = stats.pearsonr(sub[ls_col], sub[modis_col])
    spearman_rho, spearman_p = stats.spearmanr(sub[ls_col], sub[modis_col])
    return {
        "n_samples": int(len(sub)),
        "landsat_mean_c": float(sub[ls_col].mean()),
        "modis_mean_c": float(sub[modis_col].mean()),
        "mae": float(err.abs().mean()),
        "rmse": float(np.sqrt((err ** 2).mean())),
        "bias": bias,
        "centered_rmse": float(np.sqrt((c_err ** 2).mean())),
        "pearson_r": float(pearson_r),
        "pearson_p": float(pearson_p),
        "spearman_rho": float(spearman_rho),
        "spearman_p": float(spearman_p),
    }


def summarize_daily(df: pd.DataFrame, ls_col: str = "LST_C", modis_col: str = "MODIS_C") -> pd.DataFrame:
    rows = []
    for date_str, grp in df.groupby("date"):
        m = compute_metrics(grp, ls_col=ls_col, modis_col=modis_col)
        m["date"] = date_str
        for opt_col in ["view_angle_deg", "view_time_lst_hr", "landsat_solar_hr", "time_diff_min", "ls_coverage", "emis_31", "st_emis"]:
            if opt_col in grp.columns:
                m[f"mean_{opt_col}"] = float(grp[opt_col].mean())
        rows.append(m)
    cols_first = ["date", "n_samples", "landsat_mean_c", "modis_mean_c", "bias", "mae", "rmse", "centered_rmse", "pearson_r", "spearman_rho"]
    daily = pd.DataFrame(rows).sort_values("date").reset_index(drop=True)
    extra = [c for c in daily.columns if c not in cols_first]
    return daily[[c for c in cols_first if c in daily.columns] + extra]


def run(
    input_path: Path = PROCESSED_DIR / "modis_validation_2025.csv",
    output_daily: Path = PROCESSED_DIR / "modis_daily_validation.csv",
) -> Tuple[Dict[str, float], pd.DataFrame]:
    df = pd.read_csv(input_path)
    overall = compute_metrics(df)
    overall["n_dates"] = int(df["date"].nunique())
    daily = summarize_daily(df)
    write_csv(daily, output_daily)
    return overall, daily


if __name__ == "__main__":
    overall, daily = run()
    print("Overall:", overall)
    print(daily.round(3).to_string(index=False))
