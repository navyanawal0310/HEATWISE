import { useEffect, useRef } from "react";
import type { WardGeoJSON } from "@/types/api";
import { computeProjection, projectLonLat } from "@/utils/projection";

export interface StageWard {
  id: number;
  name: string;
  path: Path2D;
  cx: number;
  cy: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  priorityScore: number;
  lst: number;
  ndvi: number;
  popDensity: number;
  hotspotPct: number;
}

export interface StageGeometry {
  wards: StageWard[];
  byId: Map<number, StageWard>;
  size: number;
}

export interface CameraTarget {
  /** Normalized world coordinate (0..1000). Center of Bengaluru ≈ (500, 500). */
  cx: number;
  cy: number;
  /** 1.0 = city fits comfortably; 0.25 = Bengaluru ~20% viewport; 5.0 = Padarayanapura hero close-up */
  zoom: number;
  /** Degrees rotation in screen plane */
  rotateZ?: number;
  /** Degrees 3D perspective tilt */
  rotateX?: number;
  /** Transition duration in ms */
  durationMs?: number;
}

export interface LayerBitmaps {
  neutral: HTMLCanvasElement;
  outline: HTMLCanvasElement;
  thermal: HTMLCanvasElement;
  vegetation: HTMLCanvasElement;
  population: HTMLCanvasElement;
  hotspot: HTMLCanvasElement;
  priority: HTMLCanvasElement;
  byYear: Record<number, HTMLCanvasElement>;
  byIv: Record<string, HTMLCanvasElement>;
}

/** Precompute projected Path2D shapes and world bounds once per session. */
export function buildStageGeometry(geojson: WardGeoJSON, size = 1000): StageGeometry {
  const proj = computeProjection(geojson, size * 0.86);
  const wards: StageWard[] = [];
  const byId = new Map<number, StageWard>();

  for (const f of geojson.features) {
    const geom = f.geometry;
    if (!geom) continue;
    const p = f.properties;
    const path = new Path2D();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let sx = 0;
    let sy = 0;
    let n = 0;

    const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
    for (const poly of polys) {
      for (let r = 0; r < poly.length; r++) {
        const ring: Array<[number, number]> = poly[r] ?? [];
        if (ring.length < 3) continue;
        for (let i = 0; i < ring.length; i++) {
          const [lon, lat] = ring[i];
          const [px, py] = projectLonLat(lon, lat, proj);
          const x = px + size / 2;
          const y = size / 2 - py;
          if (i === 0) path.moveTo(x, y);
          else path.lineTo(x, y);
          if (r === 0) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
            sx += x;
            sy += y;
            n += 1;
          }
        }
        path.closePath();
      }
    }

    if (n === 0) continue;
    const w: StageWard = {
      id: p.ward_id,
      name: p.ward_name,
      path,
      cx: sx / n,
      cy: sy / n,
      minX,
      minY,
      maxX,
      maxY,
      priorityScore: Number(p.priority_score ?? 0),
      lst: Number(p.LST_C_mean ?? 0),
      ndvi: Number(p.ndvi_primary ?? p.NDVI_mean ?? 0),
      popDensity: Number(p.population_density ?? 0),
      hotspotPct: Number(p.hotspot_persistence_pct ?? 0),
    };
    wards.push(w);
    byId.set(w.id, w);
  }

  return { wards, byId, size };
}

/**
 * Render a static choropleth into a reusable offscreen HTMLCanvasElement.
 * Avoids expensive synchronous PNG encoding (saves ~5.8s startup main-thread block!).
 */
export function bakeLayerBitmap(
  geom: StageGeometry,
  colorById: Record<number, string>,
  opts: {
    res?: number;
    stroke?: string;
    lineWidth?: number;
    outlineOnly?: boolean;
  } = {}
): HTMLCanvasElement {
  const res = opts.res ?? 1024;
  const canvas = document.createElement("canvas");
  canvas.width = res;
  canvas.height = res;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const s = res / geom.size;
  ctx.scale(s, s);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  for (const w of geom.wards) {
    if (opts.outlineOnly) {
      ctx.fillStyle = "rgba(84,214,245,0.045)";
      ctx.fill(w.path);
      ctx.strokeStyle = opts.stroke ?? "rgba(84,214,245,0.72)";
      ctx.lineWidth = opts.lineWidth ?? 1.25;
      ctx.stroke(w.path);
    } else {
      ctx.fillStyle = colorById[w.id] ?? "#0B1626";
      ctx.fill(w.path);
      ctx.strokeStyle = opts.stroke ?? "rgba(3,7,17,0.55)";
      ctx.lineWidth = opts.lineWidth ?? 0.9;
      ctx.stroke(w.path);
    }
  }
  return canvas;
}

/** Lightweight blit component that paints a pre-baked offscreen canvas instantaneously. */
export function CachedBitmapCanvas({
  source,
  className = "w-full h-full object-contain",
  style,
}: {
  source: HTMLCanvasElement;
  className?: string;
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const dst = ref.current;
    if (!dst || !source) return;
    if (dst.width !== source.width) dst.width = source.width;
    if (dst.height !== source.height) dst.height = source.height;
    const ctx = dst.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, dst.width, dst.height);
    ctx.drawImage(source, 0, 0);
  }, [source]);
  return <canvas ref={ref} className={className} style={style} aria-hidden="true" />;
}

/**
 * Persistent GPU-composited cinematic camera wrapper.
 * - Mutates DOM `style.transform` directly inside requestAnimationFrame.
 * - Zero React re-renders per frame.
 * - Stops rAF loop immediately on settle (0% idle CPU/GPU).
 */
export function CinematicCamera({
  target,
  worldSize = 1000,
  reduced = false,
  orbitDeg = 0,
  className = "",
  children,
}: {
  target: CameraTarget;
  worldSize?: number;
  reduced?: boolean;
  orbitDeg?: number;
  className?: string;
  children: React.ReactNode;
}) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const stateRef = useRef({
    cx: target.cx,
    cy: target.cy,
    zoom: target.zoom,
    rotZ: target.rotateZ ?? 0,
    rotX: target.rotateX ?? 0,
  });

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;

    const applyTransform = (cx: number, cy: number, zoom: number, rotZ: number, rotX: number) => {
      const dxPct = ((worldSize / 2 - cx) / worldSize) * 100;
      const dyPct = ((worldSize / 2 - cy) / worldSize) * 100;
      el.style.transform = `perspective(1200px) rotateX(${rotX.toFixed(2)}deg) rotateZ(${rotZ.toFixed(2)}deg) scale(${zoom.toFixed(4)}) translate3d(${dxPct.toFixed(3)}%, ${dyPct.toFixed(3)}%, 0)`;
    };

    const dest = {
      cx: target.cx,
      cy: target.cy,
      zoom: target.zoom,
      rotZ: (target.rotateZ ?? 0) + orbitDeg,
      rotX: target.rotateX ?? 0,
    };

    const dur = reduced ? 0 : (target.durationMs ?? 1100);
    if (dur <= 0) {
      stateRef.current = { ...dest };
      applyTransform(dest.cx, dest.cy, dest.zoom, dest.rotZ, dest.rotX);
      return;
    }

    const from = { ...stateRef.current };
    const t0 = performance.now();
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);

    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / dur);
      // Smooth easeInOutCubic for unmistakable keynote camera glides
      const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      const cur = {
        cx: from.cx + (dest.cx - from.cx) * e,
        cy: from.cy + (dest.cy - from.cy) * e,
        zoom: from.zoom + (dest.zoom - from.zoom) * e,
        rotZ: from.rotZ + (dest.rotZ - from.rotZ) * e,
        rotX: from.rotX + (dest.rotX - from.rotX) * e,
      };
      stateRef.current = cur;
      applyTransform(cur.cx, cur.cy, cur.zoom, cur.rotZ, cur.rotX);

      if (u < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [target.cx, target.cy, target.zoom, target.rotateZ, target.rotateX, target.durationMs, orbitDeg, worldSize, reduced]);

  return (
    <div
      ref={elRef}
      className={className}
      style={{
        willChange: "transform",
        transformOrigin: "50% 50%",
      }}
    >
      {children}
    </div>
  );
}

/**
 * Lightweight Canvas overlay used STRICTLY for Scene 11's progressive 55-ward illumination.
 * Draws only when `progress` changes (zero continuous rAF loop!).
 */
export function ProgressiveAllocationCanvas({
  geometry,
  colorById,
  orderedWardIds,
  progress,
  size = 1024,
}: {
  geometry: StageGeometry;
  colorById: Record<number, string>;
  orderedWardIds: number[];
  progress: number;
  size?: number;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const s = size / geometry.size;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.scale(s, s);

    const cutoff = Math.round(Math.max(0, Math.min(1, progress)) * orderedWardIds.length);
    const activeSet = new Set<number>(orderedWardIds.slice(0, cutoff));

    for (const w of geometry.wards) {
      if (!activeSet.has(w.id)) {
        ctx.fillStyle = "rgba(10, 22, 38, 0.85)";
        ctx.fill(w.path);
        ctx.strokeStyle = "rgba(148,163,184,0.16)";
        ctx.lineWidth = 0.7;
        ctx.stroke(w.path);
      } else {
        ctx.fillStyle = colorById[w.id] ?? "#54D6F5";
        ctx.fill(w.path);
        ctx.strokeStyle = "rgba(3,7,17,0.6)";
        ctx.lineWidth = 0.9;
        ctx.stroke(w.path);
      }
    }
  }, [geometry, colorById, orderedWardIds, progress, size]);

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className="w-full h-full object-contain pointer-events-none"
      aria-label="Progressive funding allocation reveal"
    />
  );
}

/**
 * Crisp highlight overlay for focusing one specific ward (e.g. Padarayanapura, Kaveripura, Ulsoor)
 * without redrawing the other 224 polygons.
 */
export function FocusedWardOverlay({
  geometry,
  wardId,
  fill,
  stroke = "#54D6F5",
  lineWidth = 1.6,
  dimBackground = false,
}: {
  geometry: StageGeometry;
  wardId: number;
  fill?: string;
  stroke?: string;
  lineWidth?: number;
  dimBackground?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const res = 1024;
    const s = res / geometry.size;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, res, res);
    ctx.scale(s, s);

    const target = geometry.byId.get(wardId);
    if (!target) return;

    if (dimBackground) {
      ctx.save();
      ctx.fillStyle = "rgba(3, 7, 17, 0.78)";
      ctx.fillRect(0, 0, geometry.size, geometry.size);
      // Punch out the focused ward so it shines sharply at full brightness
      ctx.globalCompositeOperation = "destination-out";
      ctx.fill(target.path);
      ctx.restore();
    }

    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(target.path);
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = "round";
    ctx.stroke(target.path);
  }, [geometry, wardId, fill, stroke, lineWidth, dimBackground]);

  return (
    <canvas
      ref={ref}
      width={1024}
      height={1024}
      className="w-full h-full object-contain pointer-events-none"
      aria-hidden="true"
    />
  );
}
