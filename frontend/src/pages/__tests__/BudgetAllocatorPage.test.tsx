import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { OptimizeResponse } from "@/types/api";
import BudgetAllocatorPage, {
  buildConfigSignature,
  verifyPortfolioConstraints,
  type PortfolioConfig,
} from "@/pages/BudgetAllocatorPage";

const mockMutate = vi.fn();

vi.mock("@/components/BengaluruMap2D", () => ({
  BengaluruMap2D: () => <div data-testid="mock-map" />,
}));

vi.mock("@/api/hooks", () => ({
  useWardGeoJSON: () => ({ data: undefined }),
  useOptimizeMutation: () => ({
    mutate: mockMutate,
    isPending: false,
    isError: false,
    error: null,
  }),
}));

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const BASE_CFG: PortfolioConfig = {
  budgetCr: 100,
  maxWardSharePct: 10,
  minWards: 2,
  selectedTypes: ["cool_roofs", "urban_tree_planting"],
  costs: {
    cool_roofs: 12,
    urban_tree_planting: 0.08,
    cool_pavements: 45,
    shaded_pedestrian_corridors: 60,
    green_spaces: 80,
    public_cooling_facilities: 25,
    water_sensitive_urban_design: 50,
  },
};

function makeResponse(overrides: Partial<OptimizeResponse> = {}): OptimizeResponse {
  return {
    status: "optimal",
    solver: "scipy.optimize.milp (HiGHS)",
    budget_lakh: 10000,
    total_expenditure_lakh: 1500,
    remaining_budget_lakh: 8500,
    budget_utilization_pct: 15,
    objective_value: 420.5,
    selected_ward_count: 2,
    selected_action_count: 2,
    constraints_satisfied: true,
    milp_gain_over_greedy_pct: 0,
    allocations: [
      {
        ward_id: 153,
        ward_name: "Padarayanapura",
        priority_rank: 1,
        priority_score: 97.01,
        intervention_type: "cool_roofs",
        intervention_name: "Cool Roofs",
        suitability_score: 88.2,
        allocated_quantity: 50,
        capacity_unit: "ha roof proxy",
        max_capacity_proxy: 60,
        unit_cost_lakh_illustrative: 12,
        expenditure_lakh_illustrative: 600,
        scenario_utility_value: 200,
      },
      {
        ward_id: 96,
        ward_name: "HAL Airport",
        priority_rank: 132,
        priority_score: 47.11,
        intervention_type: "urban_tree_planting",
        intervention_name: "Urban Tree Planting",
        suitability_score: 64.0,
        allocated_quantity: 11250,
        capacity_unit: "trees (proxy)",
        max_capacity_proxy: 15000,
        unit_cost_lakh_illustrative: 0.08,
        expenditure_lakh_illustrative: 900,
        scenario_utility_value: 220.5,
      },
    ],
    ...overrides,
  };
}

describe("BudgetAllocatorPage logic & UI", () => {
  it("builds deterministic config signatures regardless of selection order", () => {
    const a = buildConfigSignature({ ...BASE_CFG, selectedTypes: ["cool_roofs", "green_spaces"] });
    const b = buildConfigSignature({ ...BASE_CFG, selectedTypes: ["green_spaces", "cool_roofs"] });
    const c = buildConfigSignature({ ...BASE_CFG, budgetCr: 50 });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("verifies valid portfolios and catches budget, ward-cap, coverage, and capacity violations", () => {
    expect(verifyPortfolioConstraints(makeResponse(), BASE_CFG).allOk).toBe(true);

    const wardCapRes = makeResponse({
      allocations: [
        {
          ...makeResponse().allocations[0],
          expenditure_lakh_illustrative: 1200,
        },
        makeResponse().allocations[1],
      ],
    });
    const capCheck = verifyPortfolioConstraints(wardCapRes, BASE_CFG);
    expect(capCheck.wardCapOk).toBe(false);
    expect(capCheck.allOk).toBe(false);

    const capacityRes = makeResponse({
      allocations: [
        {
          ...makeResponse().allocations[0],
          allocated_quantity: 75,
          max_capacity_proxy: 60,
        },
        makeResponse().allocations[1],
      ],
    });
    expect(verifyPortfolioConstraints(capacityRes, BASE_CFG).capacityOk).toBe(false);

    const minWardsCheck = verifyPortfolioConstraints(makeResponse(), { ...BASE_CFG, minWards: 5 });
    expect(minWardsCheck.minWardsOk).toBe(false);

    const budgetCheck = verifyPortfolioConstraints(makeResponse(), { ...BASE_CFG, budgetCr: 10 });
    expect(budgetCheck.budgetOk).toBe(false);
  });

  it("auto-runs the default ₹100 crore plan and flags stale results after input changes", () => {
    mockMutate.mockReset();
    mockMutate.mockImplementation((_payload, opts) => {
      opts?.onSuccess?.(makeResponse());
    });

    render(
      <MemoryRouter>
        <BudgetAllocatorPage />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "Plan your cooling budget" })).toBeInTheDocument();
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0][0].budget_lakh).toBe(10000);
    expect(screen.getByText("Total allocated funding")).toBeInTheDocument();
    expect(screen.getByText("₹15.00 crore")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Total available budget"), { target: { value: "50" } });
    expect(screen.getByRole("status")).toHaveTextContent(/Settings changed/i);
  });

  it("renders infeasible status explicitly without showing a successful portfolio", () => {
    mockMutate.mockReset();
    mockMutate.mockImplementation((_payload, opts) => {
      opts?.onSuccess?.(
        makeResponse({
          status: "infeasible",
          constraints_satisfied: false,
          message: "Minimum wards cannot be met under current ward share.",
          allocations: [],
        })
      );
    });

    render(
      <MemoryRouter>
        <BudgetAllocatorPage />
      </MemoryRouter>
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/No feasible plan found/i);
    expect(screen.queryByText("Total allocated funding")).not.toBeInTheDocument();
  });
});
