import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import ScientificEvidencePage from "@/pages/ScientificEvidencePage";

vi.mock("@/components/BengaluruMap2D", () => ({
  BengaluruMap2D: () => <div data-testid="mock-satellite-map" />,
}));

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

vi.mock("@/api/hooks", () => ({
  useWardGeoJSON: () => ({ data: undefined }),
  useMetadata: () => ({
    data: {
      resolution_notes: {
        thermal_resampling_note: "Delivered at 30 m from native 100 m TIRS.",
      },
    },
  }),
  useSpatialChecks: () => ({
    data: {
      summary: { n_passed: 25, n_wards_checked: 25 },
      wards: [
        {
          ward_id: 153,
          ward_name: "Padarayanapura",
          selection_stratum: "Highest Priority",
          lst_c_mean: 40.05,
          ndvi_primary: 0.099,
        },
      ],
    },
  }),
  useValidation: () => ({
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    data: {
      disclaimer: "MODIS is not ground truth.",
      modis_daily_strict: [
        {
          date: "2025-03-13",
          n_samples: 520,
          landsat_mean_c: 38.74,
          modis_mean_c: 32.87,
          bias: 5.87,
          centered_rmse: 1.39,
          pearson_r: 0.615,
          mean_view_angle_deg: 61,
          mean_time_diff_min: 7.9,
        },
      ],
      validation_metrics: {
        boundaries: { ward_count: 225, total_area_km2: 716.96, overlap_pct: 0.0000217, invalid_geometries: 0, empty_geometries: 0 },
        thermal_2025: { ward_count: 225, eligible_wards: 225, lst_ward_mean_c: 38.44, lst_area_weighted_mean_c: 38.39, min_valid_fraction: 0.9988, min_obs_count: 6.05 },
        exposure_2025: { estimated_population_total: 13396543 },
        modis_validation: {
          strict_ge80_metrics: {
            n_samples: 2382,
            n_dates: 7,
            bias: 6.543,
            centered_rmse: 1.606,
            rmse: 6.737,
            pearson_r: 0.683,
          },
        },
        modis_robust_stats: {
          n_spatial_blocks: 51,
          bias_spatial_block_bootstrap_c: { ci_95_low: 6.342, ci_95_high: 6.732 },
          daily_bias_range_c: [5.24, 7.81],
        },
        hotspot_sensitivity: {
          recommendation_justification: "80% balances depth across all 5 years.",
          overlap_vs_pooled_80: {
            pooled_80: { spearman_vs_pooled_80: 1.0, top10_overlap_count: 10, top20_overlap_count: 20 },
          },
        },
        priority_sensitivity: {
          stability_vs_baseline: {
            equal_weights: { spearman_vs_baseline: 0.96, top20_overlap_count: 18 },
          },
        },
        manifest: {
          datasets: {
            ward_master_2025: {
              dataset_key: "ward_master_2025",
              path: "data/processed/ward_master_2025.csv",
              source: "Integrated HEATWISE 2025",
              record_count: 225,
              sha256: "78106db53eebc3d662bae76350b98ceade364dec3fade74f6ad526b3d4f70e17",
            },
          },
        },
      },
    },
  }),
}));

describe("ScientificEvidencePage", () => {
  it("renders publication-quality headings, verified metrics, and satellite framing", () => {
    render(<ScientificEvidencePage />);

    expect(screen.getByRole("heading", { name: "Science behind HEATWISE" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "How reliable are the temperature observations?" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What HEATWISE can and cannot tell us" })).toBeInTheDocument();

    expect(screen.getByText("2,382")).toBeInTheDocument();
    expect(screen.getByText("25/25")).toBeInTheDocument();
    expect(screen.getByText("+6.543°C")).toBeInTheDocument();
    expect(screen.getByText("1.606°C")).toBeInTheDocument();
    expect(screen.getByText("0.683")).toBeInTheDocument();
    expect(screen.getByText(/Manual visual verification: pending/i)).toBeInTheDocument();
  });

  it("discloses full dataset manifest only when expanded and keeps manual review unchecked", () => {
    render(<ScientificEvidencePage />);

    expect(screen.queryByText("78106db53eeb…")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Full dataset manifest/i }));
    expect(screen.getByText("78106db53eeb…")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Manual satellite visual verification/i }));
    expect(screen.getByText("Padarayanapura")).toBeInTheDocument();
    expect(screen.getByText(/Pending human review/i)).toBeInTheDocument();
  });
});
