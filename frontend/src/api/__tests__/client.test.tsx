import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { apiClient } from "@/api/client";
import { ApiErrorPanel } from "@/components/LoadingState";

describe("apiClient production connectivity", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("omits Content-Type header on GET requests to avoid CORS preflight", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ status: "ok" }), { status: 200 })));

    await apiClient.health();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    expect(init?.headers).toBeUndefined();

    await apiClient.geojson(0.00045);
    const [, geoInit] = fetchSpy.mock.calls[1];
    expect(geoInit?.headers).toBeUndefined();
  });

  it("sends Content-Type: application/json on POST optimize requests", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "optimal", constraints_satisfied: true, budget_lakh: 10000, allocations: [] }), { status: 200 })
    );

    await apiClient.optimize({
      budget_lakh: 10000,
      max_ward_budget_share: 0.1,
      min_wards_served: 20,
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain("/api/v1/optimize");
    expect(init?.method).toBe("POST");
    const headers = init?.headers as Headers;
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({
      budget_lakh: 10000,
      max_ward_budget_share: 0.1,
      min_wards_served: 20,
    });
  });

  it("uses 90s default/geojson timeout and 120s optimize timeout", async () => {
    vi.useFakeTimers();
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ status: "ok" }), { status: 200 }))
    );

    await apiClient.health();
    await apiClient.geojson(0.00045);
    await apiClient.optimize({
      budget_lakh: 10000,
      max_ward_budget_share: 0.1,
      min_wards_served: 20,
    });

    const delays = setTimeoutSpy.mock.calls.map((c) => c[1]);
    expect(delays).toEqual([90000, 90000, 120000]);
  });

  it("displays production-safe error copy without uvicorn instructions", () => {
    render(<ApiErrorPanel error={new Error("Failed to fetch")} onRetry={() => {}} />);
    expect(
      screen.getByText("The data server is temporarily unavailable. Please retry.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/uvicorn/i)).not.toBeInTheDocument();
  });
});
