import { describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { ColorLegend } from "../ColorLegend";
import { MetricReadout } from "../MetricReadout";
import { WardSearchSelect } from "../WardSearchSelect";

describe("Core UI components", () => {
  it("renders ColorLegend with unit and extrusion note", () => {
    const view = render(<ColorLegend layer="priority" showExtrusionNote />);
    expect(view.getByText(/Composite Priority Score/i)).toBeInTheDocument();
    expect(view.getByText(/0–100 index/i)).toBeInTheDocument();
    expect(view.getByText(/not building height/i)).toBeInTheDocument();
  });

  it("renders MetricReadout values", () => {
    const view = render(
      <MetricReadout label="Ward Mean LST" value="38.44°C" sub="Mar–May 2025" accent="heat" />
    );
    expect(view.getByText("38.44°C")).toBeInTheDocument();
    expect(view.getByText("Ward Mean LST")).toBeInTheDocument();
  });

  it("renders WardSearchSelect options and triggers selection callback", () => {
    const onSelect = vi.fn();
    const wards = [
      { ward_id: 96, ward_name: "HAL Airport", area_km2: 7.22, priority_score: 47.1, priority_rank: 132 },
      { ward_id: 153, ward_name: "Padarayanapura", area_km2: 0.28, priority_score: 97.0, priority_rank: 1 },
    ];
    const view = render(<WardSearchSelect wards={wards} onSelect={onSelect} />);
    const input = view.getByRole("combobox");
    fireEvent.focus(input);
    const option = view.getByRole("option", { name: /Padarayanapura/i });
    expect(option).toBeInTheDocument();
    fireEvent.mouseDown(option);
    expect(onSelect).toHaveBeenCalledWith(153);
  });
});
