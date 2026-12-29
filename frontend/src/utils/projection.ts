import type { WardGeoJSON } from "@/types/api";

export interface ProjectedBounds {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
  centerLon: number;
  centerLat: number;
  scale: number;
}

/**
 * Compute a centered local planar projection (equirectangular scaled by cos(lat0))
 * matching Bengaluru (~12.97°N) so Three.js extrusion preserves true East-West / North-South proportions.
 */
export function computeProjection(geojson: WardGeoJSON, targetSpan = 10): ProjectedBounds {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  const visit = (coords: any) => {
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      const [lon, lat] = coords;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    } else if (Array.isArray(coords)) {
      for (const c of coords) visit(c);
    }
  };

  for (const f of geojson.features) {
    if (f.geometry?.coordinates) visit(f.geometry.coordinates);
  }

  const centerLon = (minLon + maxLon) / 2;
  const centerLat = (minLat + maxLat) / 2;
  const cosLat = Math.cos((centerLat * Math.PI) / 180);
  const spanX = (maxLon - minLon) * cosLat;
  const spanY = maxLat - minLat;
  const scale = targetSpan / Math.max(spanX, spanY, 1e-6);

  return { minLon, maxLon, minLat, maxLat, centerLon, centerLat, scale };
}

export function projectLonLat(lon: number, lat: number, proj: ProjectedBounds): [number, number] {
  const cosLat = Math.cos((proj.centerLat * Math.PI) / 180);
  const x = (lon - proj.centerLon) * cosLat * proj.scale;
  const y = (lat - proj.centerLat) * proj.scale; // flipped to -z in Three.js XZ ground plane
  return [x, y];
}

export function computeFeatureCentroid2D(
  geometry: WardGeoJSON["features"][number]["geometry"],
  proj: ProjectedBounds
): [number, number] {
  const polygons =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const poly of polygons) {
    const outer = poly[0];
    if (!outer) continue;
    for (const [lon, lat] of outer) {
      const [x, y] = projectLonLat(lon, lat, proj);
      sx += x;
      sy += y;
      n += 1;
    }
  }
  return n > 0 ? [sx / n, sy / n] : [0, 0];
}
