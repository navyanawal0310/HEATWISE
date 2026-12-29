import { useMutation, useQuery } from "@tanstack/react-query";
import { apiClient } from "./client";
import { staticData } from "./staticData";
import type { OptimizeRequest } from "@/types/api";

// Static precomputed datasets are versioned and immutable at runtime.
const STATIC_CACHE_OPTS = {
  staleTime: Infinity,
  gcTime: Infinity,
  refetchOnMount: false as const,
  refetchOnWindowFocus: false as const,
  refetchOnReconnect: false as const,
  retry: 1,
};

/** Live optimizer backend availability check (never blocks static maps). */
export const useHealth = () =>
  useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => apiClient.health(signal),
    refetchInterval: 60000,
    retry: 0,
    refetchOnWindowFocus: false,
  });

export const useMetadata = () =>
  useQuery({
    queryKey: ["metadata"],
    queryFn: () => staticData.metadata(),
    ...STATIC_CACHE_OPTS,
  });

export const useWards = () =>
  useQuery({
    queryKey: ["wards"],
    queryFn: () => staticData.wards(),
    ...STATIC_CACHE_OPTS,
  });

export const useWardDetail = (wardId: number | null) =>
  useQuery({
    queryKey: ["wardDetail", wardId],
    queryFn: () => staticData.wardDetail(wardId!),
    enabled: wardId != null,
    ...STATIC_CACHE_OPTS,
  });

export const useWardHistory = (wardId: number | null) =>
  useQuery({
    queryKey: ["wardHistory", wardId],
    queryFn: () => staticData.wardHistory(wardId!),
    enabled: wardId != null,
    ...STATIC_CACHE_OPTS,
  });

export const useWardInterventions = (wardId: number | null) =>
  useQuery({
    queryKey: ["wardInterventions", wardId],
    queryFn: () => staticData.wardInterventions(wardId!),
    enabled: wardId != null,
    ...STATIC_CACHE_OPTS,
  });

export const useAllHistory = () =>
  useQuery({
    queryKey: ["allHistory"],
    queryFn: () => staticData.allHistory(),
    ...STATIC_CACHE_OPTS,
  });

export const useAllInterventions = (interventionType?: string) =>
  useQuery({
    queryKey: ["allInterventions", interventionType ?? "all"],
    queryFn: () => staticData.allInterventions(interventionType),
    ...STATIC_CACHE_OPTS,
  });

export const useRankings = (scenario = "baseline_45_25_30", topN = 225) =>
  useQuery({
    queryKey: ["rankings", scenario, topN],
    queryFn: ({ signal }) => apiClient.rankings({ scenario, top_n: topN }, signal),
    ...STATIC_CACHE_OPTS,
  });

export const useHotspots = (topN = 225) =>
  useQuery({
    queryKey: ["hotspots", topN],
    queryFn: () => staticData.hotspots().then((hs) => ({ ...hs, top_wards: hs.top_wards.slice(0, topN) })),
    ...STATIC_CACHE_OPTS,
  });

export const useValidation = () =>
  useQuery({
    queryKey: ["validation"],
    queryFn: () => staticData.validation(),
    ...STATIC_CACHE_OPTS,
  });

export const useSpatialChecks = () =>
  useQuery({
    queryKey: ["spatialChecks"],
    queryFn: () => staticData.spatialChecks(),
    ...STATIC_CACHE_OPTS,
  });

/**
 * Shared topology-preserving GeoJSON for all 2D maps (all 225 wards).
 * Legacy tolerance parameter is intentionally ignored so every page shares one cache entry.
 */
export const useWardGeoJSON = (_simplifyTolerance?: number) => {
  void _simplifyTolerance;
  return useQuery({
    queryKey: ["geojson", "map"],
    queryFn: () => staticData.geojsonMap(),
    ...STATIC_CACHE_OPTS,
  });
};

/** Ultra-lightweight topology-preserving GeoJSON (4,847 vertices) for the 3D homepage. */
export const useWardGeoJSON3D = () =>
  useQuery({
    queryKey: ["geojson", "3d"],
    queryFn: () => staticData.geojson3D(),
    ...STATIC_CACHE_OPTS,
  });

/** Dynamic constrained budget optimization — remains backed by live FastAPI MILP solver. */
export const useOptimizeMutation = () =>
  useMutation({
    mutationFn: (payload: OptimizeRequest) => apiClient.optimize(payload),
  });
