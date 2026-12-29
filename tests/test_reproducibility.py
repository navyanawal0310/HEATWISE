"""Reproducibility and manifest integrity tests."""

from __future__ import annotations

import json

import pandas as pd

from pipeline.config import DATASET_MANIFEST_PATH, PROCESSED_DIR
from pipeline.priority_scoring import compute_composite_score, robust_normalize


def test_manifest_exists_and_files_valid():
    assert DATASET_MANIFEST_PATH.exists()
    with DATASET_MANIFEST_PATH.open("r", encoding="utf-8") as fh:
        manifest = json.load(fh)
    datasets = manifest.get("datasets", {})
    assert len(datasets) >= 5
    for key, meta in datasets.items():
        assert meta["file_exists"] is True, f"Manifest entry missing file: {key}"
        assert meta["sha256"] and len(meta["sha256"]) == 64


def test_priority_scoring_is_deterministic():
    df = pd.read_csv(PROCESSED_DIR / "ward_master_2025.csv")
    h1, _ = robust_normalize(df["LST_C_mean"])
    h2, _ = robust_normalize(df["LST_C_mean"])
    assert h1.equals(h2)
    v1, _ = robust_normalize(df["ndvi_primary"], invert=True)
    e1, _ = robust_normalize(df["population_density"])
    p1 = compute_composite_score(h1, v1, e1)
    assert (p1 - df["priority_score"]).abs().max() < 1e-6


def test_spatial_spot_checks_all_passed():
    with (PROCESSED_DIR / "spatial_spot_checks_summary.json").open("r", encoding="utf-8") as fh:
        sc = json.load(fh)
    assert sc["n_wards_checked"] >= 20
    assert sc["n_failed"] == 0
    assert sc["manual_visual_inspection_performed"] is False
