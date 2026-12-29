import { afterEach, describe, expect, it, vi } from "vitest";
import { clearStaticDataCache, staticData } from "@/api/staticData";

describe("staticData shared caching and hydration", () => {
  afterEach(() => {
    clearStaticDataCache();
    vi.restoreAllMocks();
  });

  it("deduplicates concurrent requests and caches datasets across routes", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ type: "FeatureCollection", features: [] }), { status: 200 })
      )
    );

    const [a, b] = await Promise.all([staticData.geojsonMap(), staticData.geojsonMap()]);
    const c = await staticData.geojsonMap();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toContain("/data/wards_geo.json?v=");
    expect(String(fetchSpy.mock.calls[0][0])).not.toContain("/api/v1/");
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it("hydrates compact_interventions_v1 cleanly and derives wardInterventions in memory", async () => {
    const sampleCompact = {
      schema: "compact_interventions_v1",
      intervention_types: ["cool_roofs"],
      record_count: 1,
      disclaimer: "Contextual fit only.",
      meta: {
        cool_roofs: {
          intervention_name: "Cool Roofs",
          capacity_unit: "ha roof proxy",
          capacity_is_proxy: true,
          constraints: "Consent required",
          evidence_quality: "Moderate",
          uncertainty_level: "Medium",
          site_feasibility_required: true,
          literature_source: "U.S. EPA",
          cooling_effectiveness_note: "Not guaranteed °C",
        },
      },
      records: [
        {
          w: 153,
          n: "Padarayanapura",
          pr: 1,
          ps: 97.007,
          t: "cool_roofs",
          s: 88.2,
          r: 1,
          c: 12.5,
          rat: "High built-up heat.",
          ind: '{"lst":40.05}',
        },
      ],
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(sampleCompact), { status: 200 }))
    );

    const all = await staticData.allInterventions();
    const wardIv = await staticData.wardInterventions(153);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(all.records[0].intervention_name).toBe("Cool Roofs");
    expect(all.records[0].ward_name).toBe("Padarayanapura");
    expect(wardIv.interventions[0].supporting_indicators).toEqual({ lst: 40.05 });
    expect(wardIv.interventions[0].capacity_proxy).toBe(12.5);
  });

  it("derives wardHistory in memory from cached history.json without extra fetches", async () => {
    const sampleHistory = {
      year_filter: null,
      years: [2022, 2025],
      record_count: 2,
      yearly_summary: [],
      era5_regional_context: [],
      records: [
        { ward_id: 96, ward_name: "HAL Airport", year: 2025, LST_C: 39.79, NDVI: 0.334, OBS_COUNT: 7, VALID_FRACTION: 1, eligible: true },
        { ward_id: 96, ward_name: "HAL Airport", year: 2022, LST_C: 38.5, NDVI: 0.35, OBS_COUNT: 5, VALID_FRACTION: 1, eligible: true },
      ],
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(sampleHistory), { status: 200 }))
    );

    const wh = await staticData.wardHistory(96);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(wh.records.map((r) => r.year)).toEqual([2022, 2025]);
    expect(wh.ward_name).toBe("HAL Airport");
  });
});
