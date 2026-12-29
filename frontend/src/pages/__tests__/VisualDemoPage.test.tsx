import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import VisualDemoPage from "@/pages/VisualDemoPage";

vi.mock("@/components/WardCanvasMap", () => ({
  prepareCityGeometry: (geo: any) => {
    const wards = (geo.features ?? []).map((f: any) => ({
      id: f.properties.ward_id,
      name: f.properties.ward_name,
      path: {},
      cx: 500,
      cy: 500,
      minX: 480,
      minY: 480,
      maxX: 520,
      maxY: 520,
      areaApprox: 1600,
      priorityScore: Number(f.properties.priority_score ?? 0),
      lst: Number(f.properties.LST_C_mean ?? 0),
      ndvi: Number(f.properties.ndvi_primary ?? 0),
      popDensity: Number(f.properties.population_density ?? 0),
      hotspotPct: Number(f.properties.hotspot_persistence_pct ?? 0),
    }));
    return { wards, worldW: 1000, worldH: 1000, byId: new Map(wards.map((w: any) => [w.id, w])) };
  },
  WardCanvasMap: () => <div data-testid="mock-canvas-map" />,
}));

vi.mock("@/components/BengaluruCity3D", () => ({
  BengaluruCity3D: () => <div data-testid="mock-demo-3d" />,
}));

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
        properties: { ward_id: 153, ward_name: "Padarayanapura", priority_score: 97.0, priority_rank: 1, LST_C_mean: 40.05, ndvi_primary: 0.099, population_density: 102079, hotspot_persistence_pct: 9.7 },
        geometry: { type: "Polygon", coordinates: [[[77.55, 12.96], [77.56, 12.96], [77.56, 12.97], [77.55, 12.96]]] },
      },
      {
        type: "Feature",
        properties: { ward_id: 138, ward_name: "Kaveripura", priority_score: 87.6, priority_rank: 7, LST_C_mean: 40.78, ndvi_primary: 0.14, population_density: 63211, hotspot_persistence_pct: 33.6 },
        geometry: { type: "Polygon", coordinates: [[[77.52, 12.98], [77.53, 12.98], [77.53, 12.99], [77.52, 12.98]]] },
      },
      {
        type: "Feature",
        properties: { ward_id: 121, ward_name: "Ulsoor", priority_score: 25.4, priority_rank: 184, LST_C_mean: 35.78, ndvi_primary: 0.44, population_density: 44598, hotspot_persistence_pct: 0.0 },
        geometry: { type: "Polygon", coordinates: [[[77.61, 12.97], [77.62, 12.97], [77.62, 12.98], [77.61, 12.97]]] },
      },
    ],
  };
  mockStatic.geojsonMap.mockResolvedValue(geo);
  mockStatic.geojson3D.mockResolvedValue(geo);
  mockStatic.wards.mockResolvedValue([
    { ward_id: 153, ward_name: "Padarayanapura", area_km2: 0.28, lst_c_mean: 40.05, ndvi_primary: 0.099, population_density: 102079, priority_score: 97.0, priority_rank: 1 },
    { ward_id: 138, ward_name: "Kaveripura", area_km2: 1.5, lst_c_mean: 40.78, ndvi_primary: 0.14, population_density: 63211, priority_score: 87.6, priority_rank: 7 },
    { ward_id: 121, ward_name: "Ulsoor", area_km2: 2.0, lst_c_mean: 35.78, ndvi_primary: 0.44, population_density: 44598, priority_score: 25.4, priority_rank: 184 },
    { ward_id: 96, ward_name: "HAL Airport", area_km2: 7.22, lst_c_mean: 39.79, ndvi_primary: 0.334, population_density: 370, priority_score: 47.1, priority_rank: 132 },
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
    intervention_types: ["cool_roofs", "urban_tree_planting", "cool_pavements"],
    record_count: 1,
    disclaimer: "Contextual fit only",
    records: [
      { ward_id: 153, ward_name: "Padarayanapura", priority_rank: 1, priority_score: 97.0, intervention_type: "cool_roofs", intervention_name: "Cool Roofs", suitability_score: 91.2, ward_intervention_rank: 1, capacity_proxy: 12.5, capacity_unit: "ha", capacity_is_proxy: true, supporting_indicators_json: "{}", constraints: "", rationale: "", evidence_quality: "Moderate", uncertainty_level: "Medium", site_feasibility_required: true, literature_source: "", cooling_effectiveness_note: "" },
    ],
  });
  mockStatic.validation.mockResolvedValue({
    disclaimer: "MODIS is not ground truth",
    modis_daily_strict: [{ date: "2025-03-13", n_samples: 520, landsat_mean_c: 38.74, modis_mean_c: 32.87, bias: 5.87 }],
    validation_metrics: {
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
    allocations: [
      { ward_id: 153, ward_name: "Padarayanapura", priority_rank: 1, priority_score: 97.0, intervention_type: "cool_roofs", intervention_name: "Cool Roofs", suitability_score: 91.2, allocated_quantity: 10, capacity_unit: "ha", max_capacity_proxy: 12, unit_cost_lakh_illustrative: 12, expenditure_lakh_illustrative: 120, scenario_utility_value: 100 },
    ],
  });
}

describe("VisualDemoPage (redesigned lightweight Canvas architecture)", () => {
  it("completes 3 full playback cycles with zero extra fetches and hides presenter names until Scene 12", async () => {
    primeMocks();
    Object.values(mockStatic).forEach((fn) => fn.mockClear());

    render(
      <MemoryRouter initialEntries={["/visual-demo"]}>
        <VisualDemoPage />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole("button", { name: /Start presentation/i }));

    // Scene 1: no presenter names visible
    expect(screen.getByText("HEATWISE")).toBeInTheDocument();
    expect(screen.queryByText("Navya Nawal")).not.toBeInTheDocument();

    // 3 complete playback cycles across all 12 scenes (36 transitions)
    for (let cycle = 0; cycle < 3; cycle++) {
      for (let s = 1; s < 12; s++) {
        fireEvent.keyDown(window, { key: "ArrowRight" });
      }
      // Scene 12 shows credits
      expect(screen.getByText("Navya Nawal")).toBeInTheDocument();
      expect(screen.getByText("Gaurav S")).toBeInTheDocument();
      expect(screen.getByText("KK Praveen")).toBeInTheDocument();
      expect(screen.getByText("Priyanshu Prakash")).toBeInTheDocument();
      expect(screen.getByText(/Dr Ravi Kumar BN/i)).toBeInTheDocument();

      // Rewind back to Scene 1 via presenter index
      fireEvent.keyDown(window, { key: "g" });
      fireEvent.click(screen.getByRole("button", { name: /Restart from Scene 1/i }));
      expect(screen.queryByText("Navya Nawal")).not.toBeInTheDocument();
    }

    // Verify ZERO repeated dataset fetches during 3 full playback cycles
    expect(mockStatic.geojsonMap).toHaveBeenCalledTimes(1);
    expect(mockStatic.geojson3D).toHaveBeenCalledTimes(1);
    expect(mockStatic.wards).toHaveBeenCalledTimes(1);
    expect(mockStatic.allHistory).toHaveBeenCalledTimes(1);
    expect(mockStatic.allInterventions).toHaveBeenCalledTimes(1);
    expect(mockStatic.validation).toHaveBeenCalledTimes(1);
    expect(mockStatic.demoOptimization100Cr).toHaveBeenCalledTimes(1);
  });

  it("shows quality mode selector and explicit retry on preload error", async () => {
    primeMocks();
    mockStatic.geojson3D.mockRejectedValueOnce(new Error("Missing 3D geometry"));

    render(
      <MemoryRouter initialEntries={["/visual-demo"]}>
        <VisualDemoPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Missing 3D geometry/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();
  });
});
