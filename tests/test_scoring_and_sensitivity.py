"""Automated tests for priority scoring normalization, bounds, rankings, and sensitivity."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd

from pipeline.config import DEFAULT_PRIORITY_WEIGHTS, EXPECTED_WARD_COUNT, PROCESSED_DIR
from pipeline.priority_scoring import compute_composite_score, robust_normalize


def test_robust_normalize_handles_constant_and_outliers():
    const_s = pd.Series([5.0, 5.0, 5.0, 5.0])
    norm, meta = robust_normalize(const_s)
    assert meta["constant"] == 1.0
    assert (norm == 0.0).all()

    out_s = pd.Series([1.0] * 10 + list(range(1, 51)) + [10000.0])
    norm2, _ = robust_normalize(out_s)
    assert norm2.between(0.0, 1.0).all()
    assert norm2.iloc[-1] == 1.0

    nan_s = pd.Series([1.0, np.nan, 3.0, 5.0])
    norm3, _ = robust_normalize(nan_s)
    assert np.isnan(norm3.iloc[1])


def test_priority_score_bounds_and_formula():
    df = pd.read_csv(PROCESSED_DIR / "ward_master_2025.csv")
    assert len(df) == EXPECTED_WARD_COUNT
    assert df["H_score"].between(0.0, 1.0).all()
    assert df["V_score"].between(0.0, 1.0).all()
    assert df["E_score"].between(0.0, 1.0).all()
    assert df["priority_score"].between(0.0, 100.0).all()

    recalc = compute_composite_score(df["H_score"], df["V_score"], df["E_score"], DEFAULT_PRIORITY_WEIGHTS)
    assert np.allclose(df["priority_score"], recalc, atol=1e-6)


def test_ranking_consistency():
    df = pd.read_csv(PROCESSED_DIR / "ward_master_2025.csv")
    sorted_df = df.sort_values("priority_rank")
    # Higher rank number must have <= priority score
    scores = sorted_df["priority_score"].values
    assert np.all(scores[:-1] >= scores[1:] - 1e-9)
    assert int(sorted_df["priority_rank"].min()) == 1


def test_weight_sensitivity_outputs():
    sens = pd.read_csv(PROCESSED_DIR / "priority_sensitivity.csv")
    assert len(sens) == EXPECTED_WARD_COUNT
    score_cols = [c for c in sens.columns if c.startswith("score_")]
    assert len(score_cols) >= 7
    for c in score_cols:
        assert sens[c].between(0.0, 100.0).all()

    with (PROCESSED_DIR / "priority_sensitivity_summary.json").open("r", encoding="utf-8") as fh:
        summary = json.load(fh)
    assert "spearman_matrix" in summary
    assert "stability_vs_baseline" in summary
    # Baseline vs itself should have rho=1.0 and 20/20 overlap
    assert summary["stability_vs_baseline"]["baseline_45_25_30"]["spearman_vs_baseline"] == 1.0
    assert summary["stability_vs_baseline"]["baseline_45_25_30"]["top20_overlap_count"] == 20
