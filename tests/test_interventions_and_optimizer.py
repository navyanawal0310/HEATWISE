"""Automated tests for Phase F intervention engine and Phase G MILP optimizer."""

from __future__ import annotations

import pandas as pd
import pytest

from pipeline.config import EXPECTED_WARD_COUNT, PROCESSED_DIR
from pipeline.interventions import INTERVENTION_CATALOG
from pipeline.optimizer import solve_budget_optimization


def test_intervention_recommendations_coverage_and_bounds():
    df = pd.read_csv(PROCESSED_DIR / "intervention_recommendations.csv")
    assert len(df) == EXPECTED_WARD_COUNT * len(INTERVENTION_CATALOG)
    assert set(df["intervention_type"].unique()) == set(INTERVENTION_CATALOG.keys())
    assert df["suitability_score"].between(0.0, 100.0).all()
    assert (df["capacity_proxy"] > 0).all()
    assert df["capacity_is_proxy"].all()
    assert df["site_feasibility_required"].all()


def test_optimizer_budget_compliance_and_beats_greedy():
    rec = pd.read_csv(PROCESSED_DIR / "intervention_recommendations.csv")
    res = solve_budget_optimization(
        rec,
        budget_lakh=5000.0,  # ₹50 Cr
        max_ward_budget_share=0.10,
        min_wards_served=15,
    )
    assert res["status"] == "optimal"
    assert res["constraints_satisfied"] is True
    assert res["total_expenditure_lakh"] <= 5000.0 + 1e-2
    assert res["selected_ward_count"] >= 15
    assert res["objective_value"] >= res["greedy_baseline_summary"]["objective_value"] - 1e-3


def test_optimizer_edge_cases():
    rec = pd.read_csv(PROCESSED_DIR / "intervention_recommendations.csv")
    # Zero budget
    zero = solve_budget_optimization(rec, budget_lakh=0.0)
    assert zero["status"] == "optimal"
    assert zero["total_expenditure_lakh"] == 0.0
    assert zero["constraints_satisfied"] is True

    # Single intervention restriction
    single = solve_budget_optimization(
        rec,
        budget_lakh=1000.0,
        allowed_interventions=["cool_roofs"],
        max_ward_budget_share=0.25,
    )
    assert single["status"] == "optimal"
    assert all(a["intervention_type"] == "cool_roofs" for a in single["allocations"])

    # Infeasible min_wards_served > candidate wards
    infeas = solve_budget_optimization(
        rec,
        budget_lakh=1000.0,
        allowed_ward_ids=[1, 2, 3],
        min_wards_served=10,
    )
    assert infeas["status"] == "infeasible"
    assert infeas["constraints_satisfied"] is False

    # Negative budget rejected
    with pytest.raises(ValueError):
        solve_budget_optimization(rec, budget_lakh=-100.0)
