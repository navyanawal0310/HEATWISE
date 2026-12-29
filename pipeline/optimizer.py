"""Phase G — Constrained budget optimizer using SciPy MILP (HiGHS solver).

Compares exact MILP allocation against a simple greedy baseline across multiple
budget scenarios.

CRITICAL TRANSPARENCY NOTICE:
- Default unit costs and relative utility weights are **ILLUSTRATIVE SCENARIO
  ASSUMPTIONS**, NOT verified BBMP municipal tender rates.
- The objective value represents an **ordinal scenario utility index**, NOT
  measured air or surface temperature reduction (°C).
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from scipy.optimize import Bounds, LinearConstraint, milp

from pipeline.config import PROCESSED_DIR
from pipeline.core.io_utils import write_csv, write_json
from pipeline.core.logging_utils import default_pipeline_log_path, get_logger
from pipeline.core.manifest import register_dataset

SCENARIOS_JSON = PROCESSED_DIR / "optimization_scenarios.json"
DEFAULT_ALLOC_CSV = PROCESSED_DIR / "optimization_default_100cr.csv"

# ILLUSTRATIVE scenario assumptions (INR Lakh per unit; 100 Lakh = 1 Crore INR)
# Clearly flagged as non-tender planning placeholders.
ILLUSTRATIVE_UNIT_COSTS_LAKH: Dict[str, float] = {
    "urban_tree_planting": 0.08,            # ₹8,000 per planted/maintained tree sapling (3-yr care) [ILLUSTRATIVE]
    "cool_roofs": 12.0,                     # ₹12 Lakh per ha high-albedo coating [ILLUSTRATIVE]
    "cool_pavements": 45.0,                 # ₹45 Lakh per km road lane surface treatment [ILLUSTRATIVE]
    "shaded_pedestrian_corridors": 60.0,    # ₹60 Lakh per km corridor shade/tree retrofit [ILLUSTRATIVE]
    "green_spaces": 80.0,                   # ₹80 Lakh per ha pocket park development [ILLUSTRATIVE]
    "public_cooling_facilities": 25.0,      # ₹25 Lakh per equipped cooling/hydration station [ILLUSTRATIVE]
    "water_sensitive_urban_design": 50.0,   # ₹50 Lakh per ha bioswale/rain garden [ILLUSTRATIVE]
}

# Relative utility factor per ₹1 Lakh spent (dimensionless, ILLUSTRATIVE!)
ILLUSTRATIVE_UTILITY_PER_UNIT: Dict[str, float] = {
    "urban_tree_planting": 0.12,
    "cool_roofs": 16.0,
    "cool_pavements": 36.0,
    "shaded_pedestrian_corridors": 62.0,
    "green_spaces": 88.0,
    "public_cooling_facilities": 42.0,
    "water_sensitive_urban_design": 52.0,
}

INTEGER_INTERVENTIONS = {"urban_tree_planting", "public_cooling_facilities"}


def _greedy_allocate(
    df: pd.DataFrame,
    budget_lakh: float,
    max_ward_share: float = 0.15,
) -> Dict[str, Any]:
    """Greedy baseline sorting options by utility-per-cost descending."""
    if budget_lakh <= 0 or df.empty:
        return {"objective_value": 0.0, "total_cost_lakh": 0.0, "remaining_budget_lakh": max(0.0, budget_lakh), "selected_wards": 0, "allocations": []}

    ordered = df.sort_values("utility_per_cost", ascending=False)
    remaining = float(budget_lakh)
    ward_cap = budget_lakh * max_ward_share
    ward_spent: Dict[int, float] = {}
    total_util = 0.0
    total_cost = 0.0
    allocs = []

    for _, r in ordered.iterrows():
        if remaining <= 1e-9:
            break
        wid = int(r["ward_id"])
        w_left = max(0.0, ward_cap - ward_spent.get(wid, 0.0))
        allow_budget = min(remaining, w_left)
        cost_u = float(r["unit_cost_lakh"])
        cap_u = float(r["max_capacity"])
        max_afford = allow_budget / cost_u
        qty = min(cap_u, max_afford)
        if bool(r["is_integer"]):
            qty = float(np.floor(qty + 1e-9))
        else:
            qty = float(np.floor(qty * 1000.0) / 1000.0)
        if qty <= 1e-9:
            continue
        spend = qty * cost_u
        util = qty * float(r["unit_utility"])
        remaining -= spend
        total_cost += spend
        total_util += util
        ward_spent[wid] = ward_spent.get(wid, 0.0) + spend
        allocs.append({"ward_id": wid, "intervention_type": r["intervention_type"], "quantity": qty, "cost_lakh": spend, "utility": util})

    return {
        "objective_value": float(total_util),
        "total_cost_lakh": float(total_cost),
        "remaining_budget_lakh": float(max(0.0, budget_lakh - total_cost)),
        "selected_wards": len({a["ward_id"] for a in allocs}),
        "allocations": allocs,
    }


def solve_budget_optimization(
    recommendations: pd.DataFrame,
    budget_lakh: float,
    unit_costs_lakh: Optional[Dict[str, float]] = None,
    utility_per_unit: Optional[Dict[str, float]] = None,
    allowed_interventions: Optional[List[str]] = None,
    allowed_ward_ids: Optional[List[int]] = None,
    max_ward_budget_share: float = 0.15,
    min_wards_served: int = 0,
    capacity_scale: float = 1.0,
) -> Dict[str, Any]:
    """Solve exact constrained MILP budget optimization using SciPy HiGHS."""
    if budget_lakh < 0:
        raise ValueError("budget_lakh must be non-negative")
    if not (0.0 < max_ward_budget_share <= 1.0):
        raise ValueError("max_ward_budget_share must be in (0, 1]")

    costs = {**ILLUSTRATIVE_UNIT_COSTS_LAKH, **(unit_costs_lakh or {})}
    utils = {**ILLUSTRATIVE_UTILITY_PER_UNIT, **(utility_per_unit or {})}

    df = recommendations.copy()
    if allowed_interventions:
        df = df[df["intervention_type"].isin(allowed_interventions)]
    if allowed_ward_ids:
        df = df[df["ward_id"].isin(allowed_ward_ids)]

    if df.empty or budget_lakh == 0.0:
        return {
            "status": "optimal" if budget_lakh == 0.0 and not df.empty else "empty_candidate_set",
            "solver": "scipy.optimize.milp (HiGHS)",
            "cost_assumptions_label": "ILLUSTRATIVE SCENARIO ASSUMPTIONS — NOT VERIFIED TENDER COSTS",
            "utility_label": "ILLUSTRATIVE ORDINAL UTILITY INDEX — NOT MEASURED °C COOLING",
            "budget_lakh": float(budget_lakh),
            "total_expenditure_lakh": 0.0,
            "remaining_budget_lakh": float(budget_lakh),
            "objective_value": 0.0,
            "selected_ward_count": 0,
            "selected_action_count": 0,
            "constraints_satisfied": budget_lakh >= 0 and min_wards_served == 0,
            "allocations": [],
            "greedy_baseline": _greedy_allocate(pd.DataFrame(), budget_lakh, max_ward_budget_share),
            "milp_gain_over_greedy_pct": 0.0,
        }

    df = df.reset_index(drop=True)
    df["unit_cost_lakh"] = df["intervention_type"].map(costs).astype(float)
    if (df["unit_cost_lakh"] <= 0).any() or df["unit_cost_lakh"].isna().any():
        raise ValueError("All unit costs must be finite and strictly positive.")

    df["max_capacity"] = (df["capacity_proxy"].astype(float) * capacity_scale).clip(lower=0.0)
    df["is_integer"] = df["intervention_type"].isin(INTEGER_INTERVENTIONS)
    df["unit_utility"] = (
        (df["priority_score"].astype(float) / 100.0)
        * (df["suitability_score"].astype(float) / 100.0)
        * df["intervention_type"].map(utils).astype(float)
    )
    df["utility_per_cost"] = df["unit_utility"] / df["unit_cost_lakh"]

    n_x = len(df)
    ward_ids = sorted(df["ward_id"].unique().tolist())
    ward_to_idx = {w: i for i, w in enumerate(ward_ids)}
    n_w = len(ward_ids)

    use_min_wards = min_wards_served > 0
    if use_min_wards and min_wards_served > n_w:
        return {
            "status": "infeasible",
            "message": f"min_wards_served ({min_wards_served}) exceeds candidate wards ({n_w}).",
            "budget_lakh": float(budget_lakh),
            "constraints_satisfied": False,
            "allocations": [],
        }

    # Decision variables: x_0..x_{n_x-1} (+ optional binary y_0..y_{n_w-1} if min_wards_served > 0)
    n_vars = n_x + (n_w if use_min_wards else 0)
    c = np.zeros(n_vars, dtype=float)
    c[:n_x] = -df["unit_utility"].values  # milp minimizes c @ x

    lb = np.zeros(n_vars, dtype=float)
    ub = np.zeros(n_vars, dtype=float)
    ub[:n_x] = df["max_capacity"].values
    if use_min_wards:
        ub[n_x:] = 1.0

    integrality = np.zeros(n_vars, dtype=int)
    integrality[:n_x] = df["is_integer"].astype(int).values
    if use_min_wards:
        integrality[n_x:] = 1

    rows_A = []
    lhs = []
    rhs = []

    # 1. Total budget constraint: sum(cost_i * x_i) <= budget_lakh
    row_budget = np.zeros(n_vars, dtype=float)
    row_budget[:n_x] = df["unit_cost_lakh"].values
    rows_A.append(row_budget)
    lhs.append(-np.inf)
    rhs.append(float(budget_lakh))

    # 2. Per-ward budget equity cap (+ linking x to y_w if min_wards_served > 0)
    ward_cap = float(budget_lakh) * float(max_ward_budget_share)
    for w_id in ward_ids:
        wi = ward_to_idx[w_id]
        mask = (df["ward_id"].values == w_id)
        row_w = np.zeros(n_vars, dtype=float)
        row_w[:n_x] = np.where(mask, df["unit_cost_lakh"].values, 0.0)
        if use_min_wards:
            # sum_{i in w} cost_i * x_i <= ward_cap * y_w  ->  sum - ward_cap*y_w <= 0
            row_w[n_x + wi] = -ward_cap
            rows_A.append(row_w)
            lhs.append(-np.inf)
            rhs.append(0.0)
        else:
            rows_A.append(row_w)
            lhs.append(-np.inf)
            rhs.append(ward_cap)

    # 3. Minimum wards served constraint: sum(y_w) >= min_wards_served
    if use_min_wards:
        row_mw = np.zeros(n_vars, dtype=float)
        row_mw[n_x:] = 1.0
        rows_A.append(row_mw)
        lhs.append(float(min_wards_served))
        rhs.append(np.inf)

    A = np.vstack(rows_A)
    res = milp(
        c=c,
        integrality=integrality,
        bounds=Bounds(lb, ub),
        constraints=LinearConstraint(A, lhs, rhs),
    )

    if not res.success or res.x is None:
        return {
            "status": "infeasible",
            "message": str(res.message),
            "budget_lakh": float(budget_lakh),
            "constraints_satisfied": False,
            "allocations": [],
        }

    x = res.x[:n_x]
    allocations: List[Dict[str, Any]] = []
    ward_spend_check: Dict[int, float] = {}
    for i, qty in enumerate(x):
        if qty <= 1e-6:
            continue
        r = df.iloc[i]
        q_clean = int(round(qty)) if bool(r["is_integer"]) else float(np.floor(float(qty) * 1000.0) / 1000.0)
        if q_clean <= 0:
            continue
        spend = float(q_clean) * float(r["unit_cost_lakh"])
        util = float(q_clean) * float(r["unit_utility"])
        wid = int(r["ward_id"])
        ward_spend_check[wid] = ward_spend_check.get(wid, 0.0) + spend
        allocations.append({
            "ward_id": wid,
            "ward_name": str(r["ward_name"]),
            "priority_rank": int(r["priority_rank"]),
            "priority_score": round(float(r["priority_score"]), 2),
            "intervention_type": str(r["intervention_type"]),
            "intervention_name": str(r["intervention_name"]),
            "suitability_score": round(float(r["suitability_score"]), 2),
            "allocated_quantity": q_clean,
            "capacity_unit": str(r["capacity_unit"]),
            "max_capacity_proxy": round(float(r["max_capacity"]), 2),
            "unit_cost_lakh_illustrative": round(float(r["unit_cost_lakh"]), 3),
            "expenditure_lakh_illustrative": round(spend, 3),
            "scenario_utility_value": round(util, 4),
        })

    allocations.sort(key=lambda a: (-a["expenditure_lakh_illustrative"], a["priority_rank"]))
    total_exp = sum(a["expenditure_lakh_illustrative"] for a in allocations)
    obj_val = sum(a["scenario_utility_value"] for a in allocations)
    greedy = _greedy_allocate(df, budget_lakh, max_ward_share=max_ward_budget_share)
    greedy_obj = greedy["objective_value"]
    gain_pct = (100.0 * (obj_val - greedy_obj) / greedy_obj) if greedy_obj > 1e-9 else 0.0

    budget_ok = total_exp <= budget_lakh + 1e-3
    ward_cap_ok = all(v <= ward_cap + 1e-2 for v in ward_spend_check.values())
    min_wards_ok = len(ward_spend_check) >= min_wards_served

    return {
        "status": "optimal",
        "solver": "scipy.optimize.milp (HiGHS)",
        "cost_assumptions_label": "ILLUSTRATIVE SCENARIO ASSUMPTIONS — NOT VERIFIED BBMP TENDER COSTS",
        "utility_label": "ILLUSTRATIVE ORDINAL UTILITY INDEX — NOT MEASURED °C TEMPERATURE REDUCTION",
        "budget_lakh": round(float(budget_lakh), 2),
        "total_expenditure_lakh": round(total_exp, 3),
        "remaining_budget_lakh": round(max(0.0, float(budget_lakh) - total_exp), 3),
        "budget_utilization_pct": round(100.0 * total_exp / budget_lakh, 2),
        "objective_value": round(obj_val, 4),
        "selected_ward_count": len(ward_spend_check),
        "selected_action_count": len(allocations),
        "max_ward_budget_share": max_ward_budget_share,
        "min_wards_served_requested": min_wards_served,
        "constraints_satisfied": bool(budget_ok and ward_cap_ok and min_wards_ok),
        "constraint_checks": {
            "budget_compliant": budget_ok,
            "ward_cap_compliant": ward_cap_ok,
            "min_wards_compliant": min_wards_ok,
        },
        "greedy_baseline_summary": {
            "objective_value": round(greedy_obj, 4),
            "total_expenditure_lakh": round(greedy["total_cost_lakh"], 3),
            "selected_ward_count": greedy["selected_wards"],
        },
        "milp_gain_over_greedy_pct": round(gain_pct, 3),
        "allocations": allocations,
    }


def run_scenarios(rec_path: Path = PROCESSED_DIR / "intervention_recommendations.csv") -> Dict[str, Any]:
    logger = get_logger("heatwise.optimizer", default_pipeline_log_path("optimizer"))
    rec = pd.read_csv(rec_path)

    budgets_cr = [25, 50, 100, 250]  # INR Crore (1 Cr = 100 Lakh)
    scenarios = {}
    for b_cr in budgets_cr:
        res = solve_budget_optimization(
            rec,
            budget_lakh=b_cr * 100.0,
            max_ward_budget_share=0.10,
            min_wards_served=min(20, max(5, b_cr // 2)),
        )
        scenarios[f"budget_{b_cr}cr"] = {k: v for k, v in res.items() if k != "allocations"}
        scenarios[f"budget_{b_cr}cr"]["top_10_allocations"] = res["allocations"][:10]
        if b_cr == 100 and res["allocations"]:
            write_csv(pd.DataFrame(res["allocations"]), DEFAULT_ALLOC_CSV)
        logger.info(
            "Scenario ₹%d Cr: status=%s, spent=₹%.2f Cr, wards=%d, obj=%.2f, vs greedy=%+.2f%%",
            b_cr,
            res["status"],
            res.get("total_expenditure_lakh", 0.0) / 100.0,
            res.get("selected_ward_count", 0),
            res.get("objective_value", 0.0),
            res.get("milp_gain_over_greedy_pct", 0.0),
        )

    out = {
        "cost_assumptions_lakh_per_unit": ILLUSTRATIVE_UNIT_COSTS_LAKH,
        "utility_weights_per_unit": ILLUSTRATIVE_UTILITY_PER_UNIT,
        "disclaimer": (
            "All monetary figures and utility scores are ILLUSTRATIVE planning "
            "scenario assumptions. They are NOT verified BBMP costs and NOT "
            "measured temperature reductions (°C)."
        ),
        "scenarios": scenarios,
    }
    write_json(SCENARIOS_JSON, out)
    register_dataset(
        dataset_key="optimization_scenarios",
        file_path=SCENARIOS_JSON,
        source="HEATWISE Phase G SciPy MILP optimizer",
        record_count=len(scenarios),
        notes="Illustrative scenario budgets (25, 50, 100, 250 Cr INR) compared against greedy baseline.",
    )
    return out


if __name__ == "__main__":
    run_scenarios()
