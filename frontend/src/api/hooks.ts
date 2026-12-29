import { useMutation, useQuery } from "@tanstack/react-query";
import { apiClient } from "./client";
import type { OptimizeRequest } from "@/types/api";

const STALE_STATIC = 1000 * 60 * 10;

export const useHealth = () =>
  useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => apiClient.health(signal),
    refetchInterval: 30000,
    retry: 1,
  });

export const useMetadata = () =>
  useQuery({
    queryKey: ["metadata"],
    queryFn: ({ signal }) => apiClient.metadata(signal),
    staleTime: STALE_STATIC,
  });

export const useWards = () =>
  useQuery({
    queryKey: ["wards"],
    queryFn: ({ signal }) => apiClient.wards({ limit: 225 }, signal),
    staleTime: STALE_STATIC,
  });

export const useWardDetail = (wardId: number | null) =>
  useQuery({
    queryKey: ["wardDetail", wardId],
    queryFn: ({ signal }) => apiClient.wardDetail(wardId!, signal),
    enabled: wardId != null,
    staleTime: STALE_STATIC,
  });

export const useWardHistory = (wardId: number | null) =>
  useQuery({
    queryKey: ["wardHistory", wardId],
    queryFn: ({ signal }) => apiClient.wardHistory(wardId!, signal),
    enabled: wardId != null,
    staleTime: STALE_STATIC,
  });

export const useWardInterventions = (wardId: number | null) =>
  useQuery({
    queryKey: ["wardInterventions", wardId],
    queryFn: ({ signal }) => apiClient.wardInterventions(wardId!, signal),
    enabled: wardId != null,
    staleTime: STALE_STATIC,
  });

export const useAllHistory = () =>
  useQuery({
    queryKey: ["allHistory"],
    queryFn: ({ signal }) => apiClient.allHistory(undefined, signal),
    staleTime: STALE_STATIC,
  });

export const useAllInterventions = (interventionType?: string) =>
  useQuery({
    queryKey: ["allInterventions", interventionType ?? "all"],
    queryFn: ({ signal }) => apiClient.allInterventions(interventionType, signal),
    staleTime: STALE_STATIC,
  });

export const useRankings = (scenario = "baseline_45_25_30", topN = 225) =>
  useQuery({
    queryKey: ["rankings", scenario, topN],
    queryFn: ({ signal }) => apiClient.rankings({ scenario, top_n: topN }, signal),
    staleTime: STALE_STATIC,
  });

export const useHotspots = (topN = 225) =>
  useQuery({
    queryKey: ["hotspots", topN],
    queryFn: ({ signal }) => apiClient.hotspots(topN, signal),
    staleTime: STALE_STATIC,
  });

export const useValidation = () =>
  useQuery({
    queryKey: ["validation"],
    queryFn: ({ signal }) => apiClient.validation(signal),
    staleTime: STALE_STATIC,
  });

export const useSpatialChecks = () =>
  useQuery({
    queryKey: ["spatialChecks"],
    queryFn: ({ signal }) => apiClient.spatialChecks(signal),
    staleTime: STALE_STATIC,
  });

export const useWardGeoJSON = (simplifyTolerance = 0.00035) =>
  useQuery({
    queryKey: ["geojson", simplifyTolerance],
    queryFn: ({ signal }) => apiClient.geojson(simplifyTolerance, signal),
    staleTime: STALE_STATIC,
  });

export const useOptimizeMutation = () =>
  useMutation({
    mutationFn: (payload: OptimizeRequest) => apiClient.optimize(payload),
  });
