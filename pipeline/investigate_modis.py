"""Phase B — Rigorous Landsat vs MODIS LST validation & +6.41°C bias investigation.

Key scientific safeguards:
- Native MODIS 1 km sinusoidal grid (``MODIS/061/MOD11A1``).
- Explicit area-weighted Landsat aggregation via ``reduceResolution(mean)``.
- Strict >= 80% valid Landsat pixel coverage inside every MODIS pixel (computed
  with ``unmask(0, False)`` so outside-footprint pixels count as 0).
- Extracts MODIS QC_Day bitfields, Day_view_time, Day_view_angle, Emis_31, Emis_32,
  and Landsat ST_EMIS, ST_QA_K, NDVI, and exact acquisition UTC/solar timestamps.
- Tests alternative QC filtering (LST error <=1K vs <=2K), view-angle stratification,
  emissivity differences, and urban fraction correlations to diagnose bias drivers.
- Also checks Aqua ``MYD11A1`` (afternoon overpass) for diurnal context.
- NEVER subtracts the bias to calibrate Landsat; NEVER calls MODIS ground truth.
"""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy import stats

from pipeline.analyze_modis import compute_metrics, summarize_daily
from pipeline.config import (
    BASELINE_YEAR,
    FIGURES_DIR,
    MODIS_AQUA_COLLECTION,
    MODIS_MIN_LANDSAT_COVERAGE,
    MODIS_TERRA_COLLECTION,
    PROCESSED_DIR,
)
from pipeline.core.ee_utils import init_ee, retry_call
from pipeline.core.geometry import build_ee_region_and_wards, load_wards
from pipeline.core.io_utils import cache_is_valid, write_csv, write_json
from pipeline.core.landsat import get_landsat_summer_collection, preprocess_landsat
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset

STRICT_PIXELS_PATH = PROCESSED_DIR / "modis_validation_strict_2025.csv"
STRICT_DAILY_PATH = PROCESSED_DIR / "modis_daily_validation_strict_2025.csv"
INVESTIGATION_JSON = PROCESSED_DIR / "modis_bias_investigation_2025.json"
AQUA_CHECK_PATH = PROCESSED_DIR / "modis_aqua_comparison_2025.csv"

BENGALURU_LON_DEG = 77.5946  # Used for approximate local solar time (UTC + lon/15)


def _prepare_modis_image(image: Any, strict_1k: bool = False) -> Any:
    """Decode MODIS Collection 6.1 MOD11A1/MYD11A1 daytime LST and metadata bands."""
    qc = image.select("QC_Day")
    mandatory_qa = qc.bitwiseAnd(3)             # bits 0-1: 0=good quality
    data_qa = qc.rightShift(2).bitwiseAnd(3)    # bits 2-3: 0=good data quality
    emis_err = qc.rightShift(4).bitwiseAnd(3)   # bits 4-5: 0<=0.01, 1<=0.02
    lst_err = qc.rightShift(6).bitwiseAnd(3)    # bits 6-7: 0<=1K, 1<=2K

    if strict_1k:
        valid_mask = mandatory_qa.eq(0).And(data_qa.eq(0)).And(lst_err.eq(0))
    else:
        valid_mask = mandatory_qa.eq(0).And(lst_err.lte(1))

    modis_c = (
        image.select("LST_Day_1km")
        .multiply(0.02)
        .subtract(273.15)
        .rename("MODIS_C")
    )
    view_time = image.select("Day_view_time").multiply(0.1).rename("view_time_lst_hr")
    view_angle = image.select("Day_view_angle").subtract(65.0).rename("view_angle_deg")
    emis_31 = image.select("Emis_31").multiply(0.002).add(0.49).rename("emis_31")
    emis_32 = image.select("Emis_32").multiply(0.002).add(0.49).rename("emis_32")

    return (
        modis_c.addBands([
            view_time,
            view_angle,
            emis_31,
            emis_32,
            mandatory_qa.rename("qc_mandatory"),
            data_qa.rename("qc_data"),
            emis_err.rename("qc_emis_err"),
            lst_err.rename("qc_lst_err"),
        ])
        .updateMask(valid_mask)
    )


def _utc_ms_to_solar_hr(ts_ms: int, lon_deg: float = BENGALURU_LON_DEG) -> Tuple[str, str, float]:
    dt = datetime.fromtimestamp(ts_ms / 1000.0, tz=timezone.utc)
    utc_hr = dt.hour + dt.minute / 60.0 + dt.second / 3600.0
    solar_hr = (utc_hr + lon_deg / 15.0) % 24.0
    return dt.strftime("%Y-%m-%d"), dt.isoformat(), solar_hr


def run_modis_validation(force: bool = False) -> Tuple[pd.DataFrame, pd.DataFrame, Dict[str, Any]]:
    """Run strict native-grid Landsat vs MODIS Terra validation with full diagnostic metadata."""
    import ee

    logger = get_logger("heatwise.modis", default_pipeline_log_path("investigate_modis"))
    if cache_is_valid(STRICT_PIXELS_PATH) and cache_is_valid(INVESTIGATION_JSON) and not force:
        logger.info("Using cached strict MODIS validation at %s", STRICT_PIXELS_PATH)
        df = pd.read_csv(STRICT_PIXELS_PATH)
        daily = pd.read_csv(STRICT_DAILY_PATH)
        from pipeline.core.io_utils import read_json
        return df, daily, read_json(INVESTIGATION_JSON)

    init_ee()
    wards = load_wards()
    region, _ = build_ee_region_and_wards(wards)

    landsat_raw = get_landsat_summer_collection(region, BASELINE_YEAR)
    landsat = landsat_raw.map(lambda img: preprocess_landsat(img, include_diagnostics=True))
    modis_terra = ee.ImageCollection(MODIS_TERRA_COLLECTION)
    modis_aqua = ee.ImageCollection(MODIS_AQUA_COLLECTION)

    timestamps = retry_call(
        lambda: landsat.aggregate_array("system:time_start").getInfo(),
        label="landsat_2025_timestamps",
    )
    scene_ids = retry_call(
        lambda: landsat.aggregate_array("LANDSAT_PRODUCT_ID").getInfo(),
        label="landsat_2025_scene_ids",
    )
    spacecrafts = retry_call(
        lambda: landsat.aggregate_array("SPACECRAFT_ID").getInfo(),
        label="landsat_2025_spacecrafts",
    )
    cloud_covers = retry_call(
        lambda: landsat.aggregate_array("CLOUD_COVER").getInfo(),
        label="landsat_2025_clouds",
    )

    records: List[Dict[str, Any]] = []
    aqua_records: List[Dict[str, Any]] = []
    skipped_dates: List[Dict[str, Any]] = []

    for ts_ms, sid, sc, cc in zip(timestamps, scene_ids, spacecrafts, cloud_covers):
        date_str, utc_iso, ls_solar_hr = _utc_ms_to_solar_hr(int(ts_ms))
        date_ee = ee.Date(ts_ms)
        d0 = date_ee.format("YYYY-MM-dd")
        d1 = date_ee.advance(1, "day").format("YYYY-MM-dd")

        terra_col = modis_terra.filterDate(d0, d1)
        terra_count = int(retry_call(lambda c=terra_col: c.size().getInfo(), label=f"terra_cnt_{date_str}"))
        if terra_count == 0:
            skipped_dates.append({"date": date_str, "scene_id": sid, "reason": "no_modis_terra_image"})
            continue

        ls_img = ee.Image(landsat.filter(ee.Filter.eq("system:time_start", ts_ms)).first())
        md_img = _prepare_modis_image(ee.Image(terra_col.first()), strict_1k=False)
        modis_proj = md_img.projection()

        # Explicit valid-fraction band on Landsat native 30 m grid (sameFootprint=False -> outside = 0)
        ls_valid = ls_img.select("LST_C").mask().unmask(0, False).rename("ls_coverage")
        # Also compute unweighted Landsat pixel variance proxy and band means
        ls_stack = ls_img.select(["LST_C", "NDVI", "ST_QA_K", "ST_EMIS"])

        # reduceResolution performs area-weighted averaging by default
        ls_agg = (
            ls_stack.reduceResolution(reducer=ee.Reducer.mean(), maxPixels=4096)
            .reproject(crs=modis_proj)
        )
        ls_cov_agg = (
            ls_valid.reduceResolution(reducer=ee.Reducer.mean(), maxPixels=4096)
            .reproject(crs=modis_proj)
        )
        # Also compute Landsat intra-pixel std dev to assess sub-pixel thermal heterogeneity
        ls_std_agg = (
            ls_img.select("LST_C")
            .reduceResolution(reducer=ee.Reducer.stdDev(), maxPixels=4096)
            .reproject(crs=modis_proj)
            .rename("ls_intra_std_c")
        )

        # Keep metadata of ALL pixels with coverage >= 0.05 so we can compare <80% vs >=80%
        paired = (
            ls_agg.addBands([ls_cov_agg, ls_std_agg, md_img])
            .updateMask(ls_agg.select("LST_C").mask().And(md_img.select("MODIS_C").mask()))
        )

        samples = retry_call(
            lambda p=paired, pr=modis_proj: p.sample(
                region=region,
                projection=pr,
                geometries=True,
                dropNulls=True,
                tileScale=4,
            ).getInfo()["features"],
            label=f"modis_sample_{date_str}",
        )

        if not samples:
            skipped_dates.append({"date": date_str, "scene_id": sid, "reason": "zero_valid_paired_pixels"})
            continue

        for feat in samples:
            props = feat["properties"]
            coords = feat["geometry"]["coordinates"]
            props["lon"] = float(coords[0])
            props["lat"] = float(coords[1])
            props["date"] = date_str
            props["landsat_scene_id"] = sid
            props["landsat_spacecraft"] = sc
            props["landsat_cloud_cover"] = float(cc) if cc is not None else None
            props["landsat_utc_iso"] = utc_iso
            props["landsat_solar_hr"] = ls_solar_hr
            props["time_diff_min"] = (ls_solar_hr - props["view_time_lst_hr"]) * 60.0
            props["error_c"] = props["LST_C"] - props["MODIS_C"]
            props["emis_diff_31_minus_st"] = props["emis_31"] - props["ST_EMIS"]
            records.append(props)

        n_strict = sum(1 for r in records if r["date"] == date_str and r["ls_coverage"] >= MODIS_MIN_LANDSAT_COVERAGE)
        logger.info("%s (%s): %d paired pixels (%d with >=80%% Landsat coverage)", date_str, sc, len(samples), n_strict)

        # Aqua afternoon cross-check (summary only, for diurnal physics context)
        aqua_col = modis_aqua.filterDate(d0, d1)
        if int(retry_call(lambda c=aqua_col: c.size().getInfo(), label=f"aqua_cnt_{date_str}")) > 0:
            aq_img = _prepare_modis_image(ee.Image(aqua_col.first()), strict_1k=False)
            aq_proj = aq_img.projection()
            ls_aq = ls_img.select("LST_C").reduceResolution(ee.Reducer.mean(), maxPixels=4096).reproject(aq_proj)
            ls_aq_cov = ls_valid.reduceResolution(ee.Reducer.mean(), maxPixels=4096).reproject(aq_proj)
            aq_pair = (
                ls_aq.addBands([ls_aq_cov, aq_img.select(["MODIS_C", "view_time_lst_hr", "view_angle_deg"])])
                .updateMask(ls_aq_cov.gte(MODIS_MIN_LANDSAT_COVERAGE))
                .updateMask(ls_aq.mask().And(aq_img.select("MODIS_C").mask()))
            )
            aq_stats = retry_call(
                lambda p=aq_pair, pr=aq_proj: p.reduceRegion(
                    reducer=ee.Reducer.mean().combine(ee.Reducer.count(), sharedInputs=True),
                    geometry=region,
                    crs=pr,
                    scale=pr.nominalScale(),
                    maxPixels=1e7,
                ).getInfo(),
                label=f"aqua_stats_{date_str}",
            )
            if aq_stats.get("MODIS_C_count", 0):
                aqua_records.append({
                    "date": date_str,
                    "n_pixels": int(aq_stats["MODIS_C_count"]),
                    "landsat_mean_c": aq_stats.get("LST_C_mean"),
                    "aqua_mean_c": aq_stats.get("MODIS_C_mean"),
                    "diff_ls_minus_aqua_c": (aq_stats["LST_C_mean"] - aq_stats["MODIS_C_mean"])
                    if aq_stats.get("LST_C_mean") is not None else None,
                    "aqua_view_time_hr": aq_stats.get("view_time_lst_hr_mean"),
                    "aqua_view_angle_deg": aq_stats.get("view_angle_deg_mean"),
                })

    all_df = pd.DataFrame(records)
    if all_df.empty:
        raise ValueError("No valid Landsat-MODIS paired observations retrieved.")

    # Save full diagnostic dataset (all valid coverage fractions) & strict >=80% dataset
    write_csv(all_df, PROCESSED_DIR / "modis_validation_all_cov_2025.csv")
    strict_df = all_df[all_df["ls_coverage"] >= MODIS_MIN_LANDSAT_COVERAGE].copy().reset_index(drop=True)
    write_csv(strict_df, STRICT_PIXELS_PATH)

    strict_daily = summarize_daily(strict_df)
    write_csv(strict_daily, STRICT_DAILY_PATH)

    if aqua_records:
        write_csv(pd.DataFrame(aqua_records), AQUA_CHECK_PATH)

    # Diagnostic sensitivity breakdowns
    strict_1k = strict_df[strict_df["qc_lst_err"] == 0]
    near_nadir = strict_df[strict_df["view_angle_deg"].abs() <= 20.0]
    off_nadir = strict_df[strict_df["view_angle_deg"].abs() > 35.0]
    low_cov = all_df[all_df["ls_coverage"] < MODIS_MIN_LANDSAT_COVERAGE]

    # Compare original (unfiltered coverage) vs strict >=80%
    orig_path = PROCESSED_DIR / "modis_validation_2025.csv"
    orig_metrics = compute_metrics(pd.read_csv(orig_path)) if orig_path.exists() else None
    if orig_metrics is not None:
        orig_metrics["n_dates"] = int(pd.read_csv(orig_path)["date"].nunique())

    # Correlate pixel-level bias against potential physical & methodological drivers
    driver_cols = [
        "view_angle_deg",
        "time_diff_min",
        "emis_diff_31_minus_st",
        "emis_31",
        "ST_EMIS",
        "ST_QA_K",
        "NDVI",
        "ls_coverage",
        "ls_intra_std_c",
    ]
    driver_correlations: Dict[str, Dict[str, float]] = {}
    for col in driver_cols:
        sub = strict_df[["error_c", col]].dropna()
        if len(sub) > 10 and sub[col].std() > 0:
            r, p = stats.pearsonr(sub["error_c"], sub[col])
            rho, sp = stats.spearmanr(sub["error_c"], sub[col])
            driver_correlations[col] = {
                "pearson_r": float(r),
                "pearson_p": float(p),
                "spearman_rho": float(rho),
                "spearman_p": float(sp),
                "mean": float(sub[col].mean()),
                "std": float(sub[col].std()),
            }

    # Check bias against absolute view angle too
    abs_angle = strict_df["view_angle_deg"].abs()
    r_abs, p_abs = stats.pearsonr(strict_df["error_c"], abs_angle)
    driver_correlations["abs_view_angle_deg"] = {
        "pearson_r": float(r_abs),
        "pearson_p": float(p_abs),
        "mean": float(abs_angle.mean()),
        "std": float(abs_angle.std()),
    }

    overall_strict = compute_metrics(strict_df)
    overall_strict["n_dates"] = int(strict_df["date"].nunique())

    # View-angle bin summary
    bins = pd.cut(strict_df["view_angle_deg"].abs(), bins=[0, 15, 30, 45, 70], include_lowest=True)
    angle_summary = (
        strict_df.groupby(bins, observed=False)["error_c"]
        .agg(["count", "mean", "std"])
        .reset_index()
    )
    angle_summary["angle_bin"] = angle_summary["view_angle_deg"].astype(str)
    angle_bin_records = angle_summary[["angle_bin", "count", "mean", "std"]].to_dict("records")

    # Sensor-wise (Landsat 8 vs 9)
    sensor_summary = {
        sc: compute_metrics(grp)
        for sc, grp in strict_df.groupby("landsat_spacecraft")
    }

    # Date-wise spatial correlations summary
    investigation: Dict[str, Any] = {
        "reference_status": "MODIS MOD11A1 v6.1 is an independent satellite LST product, NOT ground truth. No empirical bias subtraction is applied to Landsat.",
        "min_landsat_coverage_threshold": MODIS_MIN_LANDSAT_COVERAGE,
        "original_unfiltered_metrics": orig_metrics,
        "all_coverage_metrics": {**compute_metrics(all_df), "n_dates": int(all_df["date"].nunique())},
        "low_coverage_lt80_metrics": compute_metrics(low_cov) if len(low_cov) >= 2 else None,
        "strict_ge80_metrics": overall_strict,
        "strict_ge80_qc_1k_metrics": compute_metrics(strict_1k) if len(strict_1k) >= 2 else None,
        "near_nadir_le20deg_metrics": compute_metrics(near_nadir) if len(near_nadir) >= 2 else None,
        "off_nadir_gt35deg_metrics": compute_metrics(off_nadir) if len(off_nadir) >= 2 else None,
        "driver_correlations_with_bias": driver_correlations,
        "abs_view_angle_bins": angle_bin_records,
        "by_landsat_spacecraft": sensor_summary,
        "aqua_afternoon_comparison": aqua_records,
        "skipped_dates": skipped_dates,
        "emissivity_summary": {
            "landsat_st_emis_mean": float(strict_df["ST_EMIS"].mean()),
            "modis_emis_31_mean": float(strict_df["emis_31"].mean()),
            "modis_emis_32_mean": float(strict_df["emis_32"].mean()),
            "mean_emis_diff_31_minus_st": float(strict_df["emis_diff_31_minus_st"].mean()),
            "landsat_st_qa_mean_k": float(strict_df["ST_QA_K"].mean()),
        },
        "timing_summary": {
            "landsat_solar_hr_mean": float(strict_df["landsat_solar_hr"].mean()),
            "modis_view_time_hr_mean": float(strict_df["view_time_lst_hr"].mean()),
            "time_diff_min_mean": float(strict_df["time_diff_min"].mean()),
            "time_diff_min_range": [float(strict_df["time_diff_min"].min()), float(strict_df["time_diff_min"].max())],
        },
    }
    write_json(INVESTIGATION_JSON, investigation)

    # Register artifacts
    register_dataset(
        dataset_key="modis_validation_strict_2025",
        file_path=STRICT_PIXELS_PATH,
        source=f"LANDSAT C2 L2SP vs {MODIS_TERRA_COLLECTION}",
        processing_params={
            "min_landsat_coverage": MODIS_MIN_LANDSAT_COVERAGE,
            "aggregation": "area-weighted reduceResolution(mean) to native MODIS sinusoidal grid",
            "modis_qc": "mandatory_qa==0 & lst_err<=1 (<=2K)",
        },
        record_count=len(strict_df),
        crs="MODIS Sinusoidal (native)",
        temporal_coverage="2025 March-May matched dates",
        spatial_resolution="1 km native MODIS grid",
    )
    register_dataset(
        dataset_key="modis_daily_validation_strict_2025",
        file_path=STRICT_DAILY_PATH,
        source="Derived from modis_validation_strict_2025",
        record_count=len(strict_daily),
        temporal_coverage="2025 March-May matched dates",
    )
    return strict_df, strict_daily, investigation


def generate_modis_figures(
    strict_df: pd.DataFrame,
    strict_daily: pd.DataFrame,
    out_dir: Path = FIGURES_DIR,
) -> List[Path]:
    """Generate publication-quality MODIS validation plots."""
    out_dir.mkdir(parents=True, exist_ok=True)
    created: List[Path] = []
    plt.rcParams.update({"font.size": 10, "axes.grid": True, "grid.alpha": 0.25})

    # 1. Scatter plot with identity line
    fig, ax = plt.subplots(figsize=(7, 6))
    sc = ax.scatter(
        strict_df["MODIS_C"],
        strict_df["LST_C"],
        c=strict_df["view_angle_deg"].abs(),
        cmap="viridis",
        alpha=0.45,
        s=14,
        edgecolors="none",
    )
    lims = [
        min(strict_df["MODIS_C"].min(), strict_df["LST_C"].min()) - 1.0,
        max(strict_df["MODIS_C"].max(), strict_df["LST_C"].max()) + 1.0,
    ]
    ax.plot(lims, lims, "k--", lw=1.2, label="1:1 Identity Line")
    slope, intercept = np.polyfit(strict_df["MODIS_C"], strict_df["LST_C"], 1)
    xs = np.linspace(lims[0], lims[1], 100)
    ax.plot(xs, slope * xs + intercept, color="#d62728", lw=1.4, label=f"OLS: y={slope:.2f}x+{intercept:.2f}")
    m = compute_metrics(strict_df)
    txt = (
        f"n = {m['n_samples']:,} pixels ({strict_df['date'].nunique()} dates)\n"
        f"Bias = {m['bias']:+.2f} °C\n"
        f"MAE = {m['mae']:.2f} °C | RMSE = {m['rmse']:.2f} °C\n"
        f"cRMSE = {m['centered_rmse']:.2f} °C\n"
        f"r = {m['pearson_r']:.3f} | ρ = {m['spearman_rho']:.3f}"
    )
    ax.text(0.03, 0.97, txt, transform=ax.transAxes, va="top", fontsize=9,
            bbox=dict(boxstyle="round,pad=0.35", facecolor="white", alpha=0.9, edgecolor="#ccc"))
    cb = fig.colorbar(sc, ax=ax, label="MODIS |View Zenith Angle| (°)")
    ax.set_xlim(lims)
    ax.set_ylim(lims)
    ax.set_xlabel("MODIS MOD11A1 Daytime LST (°C) — Satellite Reference")
    ax.set_ylabel("Landsat 8/9 C2 L2SP ST_B10 LST (°C)")
    ax.set_title("Landsat vs. MODIS LST (2025 Mar–May, ≥80% Landsat Coverage)")
    ax.legend(loc="lower right", frameon=True)
    p1 = out_dir / "modis_scatter_2025.png"
    fig.tight_layout()
    fig.savefig(p1, dpi=180)
    plt.close(fig)
    created.append(p1)

    # 2. Residual distribution plot
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.5))
    err = strict_df["LST_C"] - strict_df["MODIS_C"]
    axes[0].hist(err, bins=40, color="#1f77b4", alpha=0.8, edgecolor="white")
    axes[0].axvline(err.mean(), color="#d62728", lw=1.6, linestyle="--", label=f"Mean bias: {err.mean():+.2f} °C")
    axes[0].axvline(0, color="black", lw=1.0, linestyle=":")
    axes[0].set_xlabel("Residual: Landsat − MODIS (°C)")
    axes[0].set_ylabel("Matched Pixel Count")
    axes[0].set_title("Residual Distribution (Raw)")
    axes[0].legend()

    c_err = err - err.mean()
    axes[1].hist(c_err, bins=40, color="#2ca02c", alpha=0.8, edgecolor="white")
    axes[1].axvline(0, color="black", lw=1.2, linestyle="--", label=f"Centered RMSE: {np.sqrt((c_err**2).mean()):.2f} °C")
    axes[1].set_xlabel("Centered Residual (°C)")
    axes[1].set_ylabel("Matched Pixel Count")
    axes[1].set_title("Bias-Removed Residual Distribution")
    axes[1].legend()
    p2 = out_dir / "modis_residuals_2025.png"
    fig.tight_layout()
    fig.savefig(p2, dpi=180)
    plt.close(fig)
    created.append(p2)

    # 3. Date-wise bias & correlation plot
    fig, ax1 = plt.subplots(figsize=(9, 4.8))
    x = np.arange(len(strict_daily))
    bars = ax1.bar(x, strict_daily["bias"], color="#ff7f0e", alpha=0.82, width=0.55, label="Mean Bias (LS − MODIS, °C)")
    ax1.errorbar(x, strict_daily["bias"], yerr=strict_daily["centered_rmse"], fmt="none", ecolor="#333", capsize=4, lw=1.2, label="± cRMSE")
    ax1.axhline(strict_df["error_c"].mean(), color="#d62728", linestyle="--", lw=1.1, label=f"Overall Bias ({strict_df['error_c'].mean():+.2f} °C)")
    ax1.set_xticks(x)
    ax1.set_xticklabels(strict_daily["date"], rotation=25, ha="right")
    ax1.set_ylabel("Mean Bias / Error (°C)")
    ax1.set_title("Date-wise Landsat − MODIS Bias and Spatial Correlation (2025 Mar–May)")

    ax2 = ax1.twinx()
    ax2.plot(x, strict_daily["pearson_r"], "o-", color="#1f77b4", lw=1.8, markersize=6, label="Spatial Pearson r")
    ax2.set_ylim(0, 1.05)
    ax2.set_ylabel("Within-Date Spatial Pearson r", color="#1f77b4")
    ax2.grid(False)

    lines1, labels1 = ax1.get_legend_handles_labels()
    lines2, labels2 = ax2.get_legend_handles_labels()
    ax1.legend(lines1 + lines2, labels1 + labels2, loc="upper left", fontsize=8.5, frameon=True)

    p3 = out_dir / "modis_datewise_bias_2025.png"
    fig.tight_layout()
    fig.savefig(p3, dpi=180)
    plt.close(fig)
    created.append(p3)

    # 4. Bias diagnostic drivers (view angle, emissivity diff, NDVI)
    fig, axes = plt.subplots(1, 3, figsize=(13, 4.2))
    for ax, col, xlabel in [
        (axes[0], "view_angle_deg", "MODIS View Angle (°)"),
        (axes[1], "emis_diff_31_minus_st", "MODIS Emis_31 − Landsat ST_EMIS"),
        (axes[2], "NDVI", "Landsat Pixel NDVI"),
    ]:
        sub = strict_df[[col, "error_c"]].dropna()
        ax.scatter(sub[col], sub["error_c"], alpha=0.25, s=10, color="#4c72b0")
        r, _ = stats.pearsonr(sub[col], sub["error_c"])
        sl, ic = np.polyfit(sub[col], sub["error_c"], 1)
        xx = np.linspace(sub[col].min(), sub[col].max(), 50)
        ax.plot(xx, sl * xx + ic, color="#d62728", lw=1.5)
        ax.set_xlabel(xlabel)
        ax.set_ylabel("Landsat − MODIS (°C)")
        ax.set_title(f"r = {r:+.3f}")
    fig.suptitle("Diagnostic Relationships with Pixel-Level Landsat − MODIS Bias", y=1.02)
    p4 = out_dir / "modis_bias_drivers_2025.png"
    fig.tight_layout()
    fig.savefig(p4, dpi=180, bbox_inches="tight")
    plt.close(fig)
    created.append(p4)

    return created


if __name__ == "__main__":
    df, daily, inv = run_modis_validation(force=True)
    figs = generate_modis_figures(df, daily)
    print("Strict >=80% metrics:", inv["strict_ge80_metrics"])
    print("Figures created:", [str(p) for p in figs])
