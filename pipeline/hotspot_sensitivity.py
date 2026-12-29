"""Phase D — Historical hotspot persistence sensitivity analysis.

Evaluates:
1. Alternative citywide scene-coverage thresholds: 70%, 80%, 90%.
2. Pooled persistence vs. year-balanced persistence (controlling for unequal
   clear-scene counts across 2022-2026).

Preserves ALL variants as separate CSVs and outputs a structured comparison JSON
plus a publication-ready sensitivity plot.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy import stats

from pipeline.config import (
    ANALYTICAL_CRS,
    FIGURES_DIR,
    HISTORICAL_YEARS,
    HOTSPOT_COVERAGE_THRESHOLDS,
    HOTSPOT_PERCENTILE,
    LANDSAT_REDUCTION_SCALE_M,
    MIN_VALID_OBSERVATIONS,
    PROCESSED_DIR,
    SUMMER_DATE_END_EXCLUSIVE_MD,
    SUMMER_DATE_START_MD,
)
from pipeline.core.ee_utils import init_ee, reduce_regions_to_records, retry_call
from pipeline.core.geometry import build_ee_region_and_wards, load_wards
from pipeline.core.io_utils import cache_is_valid, read_json, write_csv, write_json
from pipeline.core.landsat import get_landsat_collection, preprocess_landsat
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset
from pipeline.process_hotspots import compute_threshold_metadata

SUMMARY_JSON = PROCESSED_DIR / "hotspot_sensitivity_summary.json"
SCENE_COV_CSV = PROCESSED_DIR / "hotspot_scene_coverage_2022_2026.csv"


def run(force: bool = False) -> Dict[str, Any]:
    import ee

    logger = get_logger("heatwise.hotspot_sensitivity", default_pipeline_log_path("hotspot_sensitivity"))
    if cache_is_valid(SUMMARY_JSON) and not force:
        logger.info("Using cached hotspot sensitivity summary at %s", SUMMARY_JSON)
        return read_json(SUMMARY_JSON)

    init_ee()
    wards = load_wards()
    region, ward_fc = build_ee_region_and_wards(wards)

    start = f"{min(HISTORICAL_YEARS)}-{SUMMER_DATE_START_MD}"
    end = f"{max(HISTORICAL_YEARS)}-{SUMMER_DATE_END_EXCLUSIVE_MD}"
    scenes = get_landsat_collection(region, start, end, summer_only=True)
    processed = scenes.map(preprocess_landsat)
    thresholded = processed.map(lambda img: compute_threshold_metadata(img, region))
    thresholded = thresholded.filter(ee.Filter.notNull(["hotspot_threshold"]))

    # Extract scene-level table (year, date, product_id, coverage, threshold)
    scene_rows = retry_call(
        lambda: thresholded.map(
            lambda img: ee.Feature(
                None,
                {
                    "scene_id": img.get("LANDSAT_PRODUCT_ID"),
                    "spacecraft": img.get("SPACECRAFT_ID"),
                    "date": img.date().format("YYYY-MM-dd"),
                    "year": img.date().get("year"),
                    "cloud_cover_pct": img.get("CLOUD_COVER"),
                    "scene_coverage": img.get("scene_coverage"),
                    "hotspot_threshold_c": img.get("hotspot_threshold"),
                },
            )
        ).getInfo()["features"],
        label="hotspot_scene_metadata",
    )
    scene_df = pd.DataFrame([f["properties"] for f in scene_rows]).sort_values("date").reset_index(drop=True)
    write_csv(scene_df, SCENE_COV_CSV)
    logger.info("Total L2SP scenes with valid LST threshold: %d", len(scene_df))

    variants: Dict[str, pd.DataFrame] = {}
    variant_meta: Dict[str, Any] = {}

    for thr in HOTSPOT_COVERAGE_THRESHOLDS:
        pct_lbl = int(round(thr * 100))
        sub_scenes_df = scene_df[scene_df["scene_coverage"] >= thr]
        year_counts = {int(y): int((sub_scenes_df["year"] == y).sum()) for y in HISTORICAL_YEARS}
        valid_scenes = thresholded.filter(ee.Filter.gte("scene_coverage", thr))
        hotspots = valid_scenes.map(
            lambda img: img.select("LST_C")
            .gte(ee.Number(img.get("hotspot_threshold")))
            .rename("HOTSPOT")
            .copyProperties(img, ["system:time_start"])
        )

        # 1) Pooled persistence across all retained scenes
        obs_pooled = hotspots.count().unmask(0, False)
        hs_sum_pooled = hotspots.sum()
        pers_pooled = (
            hs_sum_pooled.divide(obs_pooled.max(1))
            .updateMask(obs_pooled.gte(MIN_VALID_OBSERVATIONS))
            .rename("hotspot_persistence_pooled")
        )

        # 2) Year-balanced persistence: unweighted mean of annual pixel persistence
        yearly_imgs = []
        for year in HISTORICAL_YEARS:
            y_col = hotspots.filterDate(f"{year}-{SUMMER_DATE_START_MD}", f"{year}-{SUMMER_DATE_END_EXCLUSIVE_MD}")
            y_obs = y_col.count().unmask(0, False)
            y_pers = y_col.sum().divide(y_obs.max(1)).updateMask(y_obs.gte(1)).rename("HOTSPOT_Y")
            yearly_imgs.append(y_pers)
        year_bal_col = ee.ImageCollection.fromImages(yearly_imgs)
        years_obs = year_bal_col.count().unmask(0, False)
        pers_year_bal = (
            year_bal_col.mean()
            .updateMask(years_obs.gte(3))  # require >=3 represented years per pixel
            .rename("hotspot_persistence_year_balanced")
        )

        stack = (
            pers_pooled.addBands(pers_year_bal)
            .addBands(obs_pooled.rename("valid_observations"))
            .addBands(obs_pooled.gte(MIN_VALID_OBSERVATIONS).rename("coverage_frac"))
            .addBands(years_obs.rename("years_represented"))
        )
        records = reduce_regions_to_records(
            image=stack,
            collection=ward_fc,
            reducer=ee.Reducer.mean(),
            scale=LANDSAT_REDUCTION_SCALE_M,
            crs=ANALYTICAL_CRS,
            tile_scale=4,
            label=f"hotspot_sens_{pct_lbl}",
        )
        df = pd.DataFrame(records)
        df["hotspot_persistence_pooled_pct"] = df["hotspot_persistence_pooled"] * 100.0
        df["hotspot_persistence_year_balanced_pct"] = df["hotspot_persistence_year_balanced"] * 100.0
        df = df.sort_values("hotspot_persistence_pooled_pct", ascending=False).reset_index(drop=True)

        out_csv = PROCESSED_DIR / f"ward_hotspot_sensitivity_{pct_lbl}.csv"
        write_csv(df, out_csv)
        register_dataset(
            dataset_key=f"ward_hotspot_sensitivity_{pct_lbl}",
            file_path=out_csv,
            source="LANDSAT/LC08/C02/T1_L2 + LANDSAT/LC09/C02/T1_L2",
            processing_params={
                "coverage_threshold": thr,
                "hotspot_percentile": HOTSPOT_PERCENTILE,
                "min_valid_observations": MIN_VALID_OBSERVATIONS,
                "year_balanced_min_years": 3,
                "retained_scenes": int(len(sub_scenes_df)),
                "year_counts": year_counts,
            },
            record_count=len(df),
            crs=ANALYTICAL_CRS,
            temporal_coverage="2022-2026 March-May",
        )
        variants[f"pooled_{pct_lbl}"] = df.set_index("ward_id")["hotspot_persistence_pooled_pct"]
        variants[f"balanced_{pct_lbl}"] = df.set_index("ward_id")["hotspot_persistence_year_balanced_pct"]
        variant_meta[f"cov_{pct_lbl}"] = {
            "threshold": thr,
            "retained_scenes": int(len(sub_scenes_df)),
            "excluded_scenes": int(len(scene_df) - len(sub_scenes_df)),
            "year_counts": year_counts,
            "min_year_scenes": int(min(year_counts.values())),
            "max_year_scenes": int(max(year_counts.values())),
            "top_5_pooled": df.head(5)[["ward_id", "ward_name", "hotspot_persistence_pooled_pct"]].to_dict("records"),
            "top_5_year_balanced": (
                df.sort_values("hotspot_persistence_year_balanced_pct", ascending=False)
                .head(5)[["ward_id", "ward_name", "hotspot_persistence_year_balanced_pct"]]
                .to_dict("records")
            ),
        }
        logger.info("Threshold %d%%: %d scenes %s | Top1 pooled=%s", pct_lbl, len(sub_scenes_df), year_counts, df.iloc[0]["ward_name"])

    # Compute pairwise Spearman rank correlations and Top-10 / Top-20 overlap
    vdf = pd.DataFrame(variants).sort_index()
    spearman_mat = vdf.corr(method="spearman")
    write_csv(spearman_mat.reset_index().rename(columns={"index": "variant"}), PROCESSED_DIR / "hotspot_sensitivity_spearman.csv")

    ref_key = "pooled_80"
    ref_top10 = set(vdf[ref_key].nlargest(10).index)
    ref_top20 = set(vdf[ref_key].nlargest(20).index)
    overlap_summary = {}
    for k in vdf.columns:
        k10 = set(vdf[k].nlargest(10).index)
        k20 = set(vdf[k].nlargest(20).index)
        rho, p = stats.spearmanr(vdf[ref_key], vdf[k], nan_policy="omit")
        overlap_summary[k] = {
            "spearman_vs_pooled_80": float(rho),
            "top10_overlap_count": int(len(ref_top10 & k10)),
            "top10_jaccard": float(len(ref_top10 & k10) / len(ref_top10 | k10)),
            "top20_overlap_count": int(len(ref_top20 & k20)),
            "top20_jaccard": float(len(ref_top20 & k20) / len(ref_top20 | k20)),
        }

    summary: Dict[str, Any] = {
        "total_scenes_evaluated": int(len(scene_df)),
        "thresholds": variant_meta,
        "overlap_vs_pooled_80": overlap_summary,
        "spearman_matrix": spearman_mat.round(4).to_dict(),
        "recommended_threshold": 0.80,
        "recommendation_justification": (
            "80% minimum citywide thermal coverage provides a strong balance between "
            "sample depth across all 5 years (retaining far more scenes than 90% while "
            "avoiding edge-biased 90th-percentile thresholds possible at 70%). Pooled "
            "and year-balanced persistence are reported side-by-side so stakeholders can "
            "verify robustness against unequal annual scene counts."
        ),
    }
    write_json(SUMMARY_JSON, summary)
    _plot_hotspot_sensitivity(scene_df, spearman_mat, variant_meta, FIGURES_DIR / "hotspot_sensitivity.png")
    return summary


def _plot_hotspot_sensitivity(scene_df: pd.DataFrame, spearman_mat: pd.DataFrame, variant_meta: Dict[str, Any], out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig, axes = plt.subplots(1, 3, figsize=(14.5, 4.5))

    # Panel 1: Year-wise retained scenes
    years = list(HISTORICAL_YEARS)
    x = np.arange(len(years))
    width = 0.25
    for idx, pct in enumerate([70, 80, 90]):
        yc = variant_meta[f"cov_{pct}"]["year_counts"]
        vals = [yc.get(str(y), yc.get(y, 0)) for y in years]
        axes[0].bar(x + (idx - 1) * width, vals, width=width, label=f"≥{pct}% cov (n={sum(vals)})")
    axes[0].set_xticks(x)
    axes[0].set_xticklabels([str(y) for y in years])
    axes[0].set_ylabel("Retained Scenes")
    axes[0].set_title("Retained Scenes by Year & Coverage")
    axes[0].legend(fontsize=8)
    axes[0].grid(axis="y", alpha=0.3)

    # Panel 2: Scene coverage distribution
    axes[1].hist(scene_df["scene_coverage"] * 100.0, bins=20, color="#4c72b0", edgecolor="white", alpha=0.85)
    for thr, col in [(70, "#2ca02c"), (80, "#d62728"), (90, "#9467bd")]:
        axes[1].axvline(thr, color=col, lw=1.6, linestyle="--", label=f"{thr}%")
    axes[1].set_xlabel("Citywide Valid Thermal Coverage (%)")
    axes[1].set_ylabel("Number of Landsat Scenes")
    axes[1].set_title("Scene Thermal Coverage Distribution")
    axes[1].legend(fontsize=8)

    # Panel 3: Spearman correlation heatmap
    labels = list(spearman_mat.columns)
    im = axes[2].imshow(spearman_mat.values, vmin=0.90, vmax=1.0, cmap="YlGnBu")
    axes[2].set_xticks(range(len(labels)))
    axes[2].set_xticklabels(labels, rotation=35, ha="right", fontsize=8)
    axes[2].set_yticks(range(len(labels)))
    axes[2].set_yticklabels(labels, fontsize=8)
    for i in range(len(labels)):
        for j in range(len(labels)):
            axes[2].text(j, i, f"{spearman_mat.values[i, j]:.3f}", ha="center", va="center", fontsize=7.5)
    axes[2].set_title("Rank Stability (Spearman ρ)")
    fig.colorbar(im, ax=axes[2], fraction=0.046, pad=0.04)

    fig.tight_layout()
    fig.savefig(out_path, dpi=180)
    plt.close(fig)


if __name__ == "__main__":
    summary = run(force=True)
    print("Recommended threshold:", summary["recommended_threshold"])
    for k, v in summary["overlap_vs_pooled_80"].items():
        print(f"  {k}: rho={v['spearman_vs_pooled_80']:.4f}, top10={v['top10_overlap_count']}/10, top20={v['top20_overlap_count']}/20")
