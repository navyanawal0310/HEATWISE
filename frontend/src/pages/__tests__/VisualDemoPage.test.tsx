import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import VisualDemoPage from "@/pages/VisualDemoPage";

vi.mock("@/components/BengaluruMap2D", () => ({
  BengaluruMap2D: () => <div data-testid="mock-demo-map" />,
}));
vi.mock("@/components/BengaluruCity3D", () => ({
  BengaluruCity3D: () => <div data-testid="mock-demo-3d" />,
}));

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const mockStatic = vi.hoisted(() => ({
  geojsonMap: vi.fn(),
  geojson3D: vi.fn(),
  wards: vi.fn(),
  allHistory: vi.fn(),
  allInterventions: vi.fn(),
  validation: vi.fn(),
  demoOptimization100Cr: vi.fn(),
}));

vi.mock("@/api/staticData", () => ({
  staticData: mockStatic,
}));

function primeMocks() {
  const geo = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { ward_id: 153, ward_name: "Padarayanapura", priority_score: 97.01, priority_rank: 1, LST_C_mean: 40.05, ndvi_primary: 0.099, population_density: 102079, hotspot_persistence_pct: 9.7 },
        geometry: { type: "Polygon", coordinates: [[[77.55, 12.96], [77.56, 12.96], [77.56, 12.97], [77.55, 12.96]]] },
      },
    ],
  };
  mockStatic.geojsonMap.mockResolvedValue(geo);
  mockStatic.geojson3D.mockResolvedValue(geo);
  mockStatic.wards.mockResolvedValue([
    { ward_id: 153, ward_name: "Padarayanapura", area_km2: 0.28, lst_c_mean: 40.05, ndvi_primary: 0.099, population_density: 102079, priority_score: 97.01, priority_rank: 1 },
    { ward_id: 96, ward_name: "HAL Airport", area_km2: 7.22, lst_c_mean: 39.79, ndvi_primary: 0.334, population_density: 370, priority_score: 47.11, priority_rank: 132 },
  ]);
  mockStatic.allHistory.mockResolvedValue({
    year_filter: null,
    years: [2022, 2023, 2024, 2025, 2026],
    record_count: 1,
    yearly_summary: [{ year: 2025, lst_mean_c: 38.44 }],
    era5_regional_context: [],
    records: [{ ward_id: 153, ward_name: "Padarayanapura", year: 2025, LST_C: 40.05, NDVI: 0.1, OBS_COUNT: 7, VALID_FRACTION: 1, eligible: true }],
  });
  mockStatic.allInterventions.mockResolvedValue({
    intervention_types: ["cool_roofs"],
    record_count: 1,
    disclaimer: "Contextual fit only",
    records: [{ ward_id: 153, ward_name: "Padarayanapura", priority_rank: 1, priority_score: 97.01, intervention_type: "cool_roofs", intervention_name: "Cool Roofs", suitability_score: 91.2, ward_intervention_rank: 1, capacity_proxy: 12.5, capacity_unit: "ha", capacity_is_proxy: true, supporting_indicators_json: "{}", constraints: "", rationale: "", evidence_quality: "Moderate", uncertainty_level: "Medium", site_feasibility_required: true, literature_source: "", cooling_effectiveness_note: "" }],
  });
  mockStatic.validation.mockResolvedValue({
    disclaimer: "MODIS is not ground truth",
    modis_daily_strict: [{ date: "2025-03-13", n_samples: 520, landsat_mean_c: 38.74, modis_mean_c: 32.87, bias: 5.87 }],
    validation_metrics: {
      thermal_2025: { lst_min_c: 35.78, lst_max_c: 40.78, lst_ward_mean_c: 38.44, lst_area_weighted_mean_c: 38.39 },
      modis_validation: { strict_ge80_metrics: { n_samples: 2382, n_dates: 7, bias: 6.543, centered_rmse: 1.606, rmse: 6.737, pearson_r: 0.683 } },
    },
  });
  mockStatic.demoOptimization100Cr.mockResolvedValue({
    status: "optimal",
    budget_lakh: 10000,
    total_expenditure_lakh: 9999.996,
    selected_ward_count: 55,
    selected_action_count: 106,
    constraints_satisfied: true,
    allocations: [{ ward_id: 153, ward_name: "Padarayanapura", priority_rank: 1, priority_score: 97.01, intervention_type: "cool_roofs", intervention_name: "Cool Roofs", suitability_score: 91.2, allocated_quantity: 10, capacity_unit: "ha", max_capacity_proxy: 12, unit_cost_lakh_illustrative: 12, expenditure_lakh_illustrative: 120, scenario_utility_value: 100 }],
  });
}

describe("VisualDemoPage", () => {
  it("preloads datasets, navigates manually via keyboard and presenter index, and shows real credits", async () => {
    primeMocks();
    render(
      <MemoryRouter initialEntries={["/visual-demo"]}>
        <VisualDemoPage />
      </MemoryRouter>
    );

    const startBtn = await screen.findByRole("button", { name: /Begin Visual Demo/i });
    fireEvent.click(startBtn);

    expect(screen.getByText("Urban Heat Intelligence for Bengaluru")).toBeInTheDocument();

    // Advance manually with ArrowRight to Scene 2
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getAllByText(/A city heating unevenly/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("heading", { name: /35\.8°C to 40\.8°C/i })).toBeInTheDocument();

    // Go back with ArrowLeft to Scene 1
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByText("Urban Heat Intelligence for Bengaluru")).toBeInTheDocument();

    // Open presenter index with G and jump directly to Scene 12
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.click(screen.getByText(/12\. From intelligence to action/i));
    expect(screen.getByText("Navya Nawal")).toBeInTheDocument();
    expect(screen.getByText("Gaurav S")).toBeInTheDocument();
    expect(screen.getByText("KK Praveen")).toBeInTheDocument();
    expect(screen.getAllByText("Priyanshu Prakash").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Dr Ravi Kumar BN/i)).toBeInTheDocument();
    expect(screen.getByText(/Batch 13 \| CSE7/i)).toBeInTheDocument();
  });

  it("shows explicit retry error state if preload fails", async () => {
    primeMocks();
    mockStatic.geojsonMap.mockRejectedValueOnce(new Error("Static asset missing"));
    render(
      <MemoryRouter initialEntries={["/visual-demo"]}>
        <VisualDemoPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Static asset missing/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Retry preload/i })).toBeInTheDocument();
  });
});
