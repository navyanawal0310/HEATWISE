import type {
  AllHistoryResponse,
  AllInterventionsResponse,
  HealthResponse,
  HotspotsResponse,
  MetadataResponse,
  OptimizeRequest,
  OptimizeResponse,
  RankingsResponse,
  SpatialChecksResponse,
  ValidationResponse,
  WardDetailResponse,
  WardGeoJSON,
  WardHistoryResponse,
  WardInterventionsResponse,
  WardSummary,
} from "@/types/api";

const RAW_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "";
export const API_BASE_URL = RAW_BASE.replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs = 90000, signal, headers: rawHeaders, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort);

  const headers = new Headers(rawHeaders);
  if (rest.body != null && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      ...(headers.keys().next().done ? {} : { headers }),
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = `Request failed (${res.status})`;
      try {
        const errBody = await res.json();
        detail = errBody.detail || errBody.message || errBody.error || detail;
      } catch {
        // ignore parse failure
      }
      throw new ApiError(res.status, detail);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export const apiClient = {
  health: (signal?: AbortSignal) => request<HealthResponse>("/api/v1/health", { signal }),
  metadata: (signal?: AbortSignal) => request<MetadataResponse>("/api/v1/metadata", { signal }),
  wards: (params?: { category?: string; limit?: number; offset?: number }, signal?: AbortSignal) => {
    const q = new URLSearchParams();
    if (params?.category) q.set("category", params.category);
    if (params?.limit != null) q.set("limit", String(params.limit));
    if (params?.offset != null) q.set("offset", String(params.offset));
    const qs = q.toString();
    return request<WardSummary[]>(`/api/v1/wards${qs ? `?${qs}` : ""}`, { signal });
  },
  wardDetail: (wardId: number, signal?: AbortSignal) =>
    request<WardDetailResponse>(`/api/v1/wards/${wardId}`, { signal }),
  wardHistory: (wardId: number, signal?: AbortSignal) =>
    request<WardHistoryResponse>(`/api/v1/wards/${wardId}/history`, { signal }),
  wardInterventions: (wardId: number, signal?: AbortSignal) =>
    request<WardInterventionsResponse>(`/api/v1/wards/${wardId}/interventions`, { signal }),
  allHistory: (year?: number, signal?: AbortSignal) =>
    request<AllHistoryResponse>(`/api/v1/history${year ? `?year=${year}` : ""}`, { signal }),
  allInterventions: (interventionType?: string, signal?: AbortSignal) =>
    request<AllInterventionsResponse>(
      `/api/v1/interventions${interventionType ? `?intervention_type=${encodeURIComponent(interventionType)}` : ""}`,
      { signal }
    ),
  rankings: (params?: { scenario?: string; category?: string; top_n?: number }, signal?: AbortSignal) => {
    const q = new URLSearchParams();
    if (params?.scenario) q.set("scenario", params.scenario);
    if (params?.category) q.set("category", params.category);
    if (params?.top_n != null) q.set("top_n", String(params.top_n));
    const qs = q.toString();
    return request<RankingsResponse>(`/api/v1/rankings${qs ? `?${qs}` : ""}`, { signal });
  },
  hotspots: (topN = 225, signal?: AbortSignal) =>
    request<HotspotsResponse>(`/api/v1/hotspots?top_n=${topN}`, { signal }),
  validation: (signal?: AbortSignal) =>
    request<ValidationResponse>("/api/v1/validation", { signal }),
  spatialChecks: (signal?: AbortSignal) =>
    request<SpatialChecksResponse>("/api/v1/spatial-checks", { signal }),
  geojson: (simplifyTolerance = 0.00035, signal?: AbortSignal) =>
    request<WardGeoJSON>(`/api/v1/geojson?simplify_tolerance=${simplifyTolerance}`, {
      signal,
      timeoutMs: 90000,
    }),
  optimize: (payload: OptimizeRequest, signal?: AbortSignal) =>
    request<OptimizeResponse>("/api/v1/optimize", {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
      timeoutMs: 120000,
    }),
};
