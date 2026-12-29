import { describe, expect, it } from "vitest";
import { getNormalizedHeight, interpolateColor, LAYER_SPECS } from "../colors";
import { computeProjection, projectLonLat } from "../projection";
import { fmtCrFromLakh, fmtTemp, humanizeIntervention } from "../format";

describe("Scientific color & normalization utils", () => {
  it("interpolates endpoints and midpoints accurately", () => {
    const stops = LAYER_SPECS.priority.stops;
    expect(interpolateColor(5, stops)).toBe("#0E3468");
    expect(interpolateColor(100, stops)).toBe("#DC2626");
    expect(interpolateColor(Number.NaN, stops)).toBe("#1E293B");
  });

  it("inverts extrusion height for vegetation deficit", () => {
    const green = getNormalizedHeight({ ndvi_primary: 0.48 } as any, "vegetation");
    const barren = getNormalizedHeight({ ndvi_primary: 0.08 } as any, "vegetation");
    expect(barren).toBeGreaterThan(green);
  });

  it("projects Bengaluru lon/lat centered around origin", () => {
    const gj: any = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { ward_id: 1 },
          geometry: {
            type: "Polygon",
            coordinates: [[[77.45, 12.83], [77.78, 12.83], [77.78, 13.14], [77.45, 13.14], [77.45, 12.83]]],
          },
        },
      ],
    };
    const proj = computeProjection(gj, 10);
    const [cx, cy] = projectLonLat(proj.centerLon, proj.centerLat, proj);
    expect(Math.abs(cx)).toBeLessThan(1e-6);
    expect(Math.abs(cy)).toBeLessThan(1e-6);
  });

  it("formats temperatures, INR crores, and intervention labels", () => {
    expect(fmtTemp(38.436, 2)).toBe("38.44°C");
    expect(fmtCrFromLakh(10000, 2)).toBe("₹100.00 Cr");
    expect(humanizeIntervention("cool_roofs")).toBe("Cool Roofs");
  });
});
