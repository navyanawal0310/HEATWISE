import { useEffect, useMemo, useRef } from "react";
import type { WardGeoJSON } from "@/types/api";
import { computeProjection, projectLonLat } from "@/utils/projection";

export interface PreparedWard {
  id: number;
  name: string;
  path: Path2D;
  cx: number;
  cy: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  areaApprox: number;
  priorityScore: number;
  lst: number;
  ndvi: number;
  popDensity: number;
  hotspotPct: number;
}

export interface PreparedCityGeometry {
  wards: PreparedWard[];
  worldW: number;
  worldH: number;
  byId: Map<number, PreparedWard>;
}

/**
 * Precompute Path2D objects and bounds for all 225 wards EXACTLY ONCE.
 * Eliminates repeated GeoJSON parsing, WebGL uploads, and Earcut triangulation.
 */
export function prepareCityGeometry(geojson: WardGeoJSON): PreparedCityGeometry {
  const worldW = 1000;
  const worldH = 1000;
  const proj = computeProjection(geojson, 880);
  const wards: PreparedWard[] = [];
  const byId = new Map<number, PreparedWard>();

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
    let count = 0;

    const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
    for (const poly of polys) {
      for (let r = 0; r < poly.length; r++) {
        const ring: Array<[number, number]> = poly[r] ?? [];
        if (ring.length < 3) continue;
        for (let i = 0; i < ring.length; i++) {
          const [lon, lat] = ring[i];
          const [px, py] = projectLonLat(lon, lat, proj);
          const x = px + worldW / 2;
          const y = worldH / 2 - py;
          if (i === 0) path.moveTo(x, y);
          else path.lineTo(x, y);
          if (r === 0) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
            sx += x;
            sy += y;
            count += 1;
          }
        }
        path.closePath();
      }
    }

    if (count === 0) continue;
    const w: PreparedWard = {
      id: p.ward_id,
      name: p.ward_name,
      path,
      cx: sx / count,
      cy: sy / count,
      minX,
      minY,
      maxX,
      maxY,
      areaApprox: Math.max(1, (maxX - minX) * (maxY - minY)),
      priorityScore: Number(p.priority_score ?? 0),
      lst: Number(p.LST_C_mean ?? 0),
      ndvi: Number(p.ndvi_primary ?? p.NDVI_mean ?? 0),
      popDensity: Number(p.population_density ?? 0),
      hotspotPct: Number(p.hotspot_persistence_pct ?? 0),
    };
    wards.push(w);
    byId.set(w.id, w);
  }

  return { wards, worldW, worldH, byId };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export interface CanvasCallout {
  wardId: number;
  label: string;
  sublabel?: string;
  color?: string;
  align?: "left" | "right" | "center";
}

export interface WardCanvasMapProps {
  geometry: PreparedCityGeometry;
  /** Map of wardId -> hex fill color */
  colors: Record<number, string>;
  /** Optional smooth transition duration in ms (0 = instant) */
  transitionMs?: number;
  /** Optional progressive fill order (0..1 fraction of wards filled from order list) */
  revealOrder?: number[];
  /** 0..1 progress along revealOrder; undefined = all shown */
  revealProgress?: number;
  /** Optional ward ID to smoothly zoom into and highlight */
  focusWardId?: number | null;
  /** Padding ratio around focused ward (smaller = closer zoom) */
  focusPadding?: number;
  /** Dim non-focused wards to this opacity when focusWardId is set */
  dimOthersAlpha?: number;
  /** Draw-only outline mode (e.g. Scene 1 opening) */
  outlineOnly?: boolean;
  /** Optional 0..1 draw-in fraction for outlineOnly mode */
  outlineProgress?: number;
  /** Callout pins rendered directly on canvas */
  callouts?: CanvasCallout[];
  /** Crisp border color */
  strokeColor?: string;
  /** Active highlight stroke for focusWardId */
  highlightStroke?: string;
  /** Cap device pixel ratio for laptop performance */
  maxDpr?: number;
  /** Optional click handler for interactive inspection */
  onSelectWard?: (wardId: number) => void;
  /** Optional subtle global rotation/scale animation value handled purely via CSS outside */
  className?: string;
}

/**
 * Lightweight HTML5 Canvas 2D ward map renderer.
 * - Zero WebGL contexts.
 * - Zero React state updates inside requestAnimationFrame.
 * - Stops rAF loop immediately when transition settles (0% idle CPU/GPU).
 */
export function WardCanvasMap({
  geometry,
  colors,
  transitionMs = 550,
  revealOrder,
  revealProgress,
  focusWardId = null,
  focusPadding = 2.6,
  dimOthersAlpha = 0.16,
  outlineOnly = false,
  outlineProgress = 1,
  callouts = [],
  strokeColor = "rgba(148,163,184,0.22)",
  highlightStroke = "#54D6F5",
  maxDpr = 1.5,
  className = "w-full h-full",
}: WardCanvasMapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const rafRef = useRef<number | null>(null);

  // Per-ward color RGB interpolation state (mutated in-place, zero GC pressure)
  const colorStateRef = useRef<{
    current: Map<number, [number, number, number]>;
    from: Map<number, [number, number, number]>;
    target: Map<number, [number, number, number]>;
    t0: number;
    duration: number;
  }>({
    current: new Map(),
    from: new Map(),
    target: new Map(),
    t0: 0,
    duration: 0,
  });

  // Camera state (world coordinates)
  const camRef = useRef<{
    cx: number;
    cy: number;
    span: number;
    fromCx: number;
    fromCy: number;
    fromSpan: number;
    toCx: number;
    toCy: number;
    toSpan: number;
    t0: number;
    duration: number;
  }>({
    cx: 500,
    cy: 500,
    span: 940,
    fromCx: 500,
    fromCy: 500,
    fromSpan: 940,
    toCx: 500,
    toCy: 500,
    toSpan: 940,
    t0: 0,
    duration: 0,
  });

  const latestPropsRef = useRef({
    revealOrder,
    revealProgress,
    focusWardId,
    dimOthersAlpha,
    outlineOnly,
    outlineProgress,
    callouts,
    strokeColor,
    highlightStroke,
    maxDpr,
  });
  latestPropsRef.current = {
    revealOrder,
    revealProgress,
    focusWardId,
    dimOthersAlpha,
    outlineOnly,
    outlineProgress,
    callouts,
    strokeColor,
    highlightStroke,
    maxDpr,
  };

  const revealRankMap = useMemo(() => {
    if (!revealOrder) return null;
    const m = new Map<number, number>();
    revealOrder.forEach((id, i) => m.set(id, i));
    return m;
  }, [revealOrder]);

  const drawFrame = (now: number): boolean => {
    const canvas = canvasRef.current;
    if (!canvas) return false;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;

    const { w, h } = sizeRef.current;
    if (w < 10 || h < 10) return false;

    const props = latestPropsRef.current;
    const cs = colorStateRef.current;
    const cam = camRef.current;

    // Color tween progress
    let colorAnimating = false;
    let cEase = 1;
    if (cs.duration > 0) {
      const u = Math.min(1, (now - cs.t0) / cs.duration);
      cEase = 1 - Math.pow(1 - u, 3);
      colorAnimating = u < 1;
    }

    // Camera tween progress
    let camAnimating = false;
    if (cam.duration > 0) {
      const u = Math.min(1, (now - cam.t0) / cam.duration);
      const ease = 1 - Math.pow(1 - u, 3);
      cam.cx = cam.fromCx + (cam.toCx - cam.fromCx) * ease;
      cam.cy = cam.fromCy + (cam.toCy - cam.fromCy) * ease;
      cam.span = cam.fromSpan + (cam.toSpan - cam.fromSpan) * ease;
      camAnimating = u < 1;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, props.maxDpr);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Map world span -> canvas pixels keeping aspect ratio
    const scale = Math.min(w, h) / cam.span;
    const tx = w / 2 - cam.cx * scale;
    const ty = h / 2 - cam.cy * scale;

    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);

    const wards = geometry.wards;
    const total = wards.length;
    const outlineCutoff = props.outlineOnly ? Math.floor(props.outlineProgress * total) : total;
    const revealCutoff =
      revealRankMap && props.revealProgress != null
        ? Math.floor(props.revealProgress * revealRankMap.size)
        : Infinity;

    const lineW = Math.max(0.5 / scale, 0.35);

    for (let i = 0; i < total; i++) {
      const ward = wards[i];
      if (props.outlineOnly) {
        if (i >= outlineCutoff) continue;
        ctx.fillStyle = "rgba(84,214,245,0.03)";
        ctx.fill(ward.path);
        ctx.strokeStyle = "rgba(84,214,245,0.58)";
        ctx.lineWidth = lineW * 1.1;
        ctx.stroke(ward.path);
        continue;
      }

      const isFocused = props.focusWardId != null && ward.id === props.focusWardId;
      const alpha =
        props.focusWardId != null && !isFocused ? props.dimOthersAlpha : 1;

      const isRevealed =
        !revealRankMap || (revealRankMap.get(ward.id) ?? Infinity) < revealCutoff;

      if (!isRevealed) {
        ctx.globalAlpha = props.focusWardId != null ? alpha * 0.6 : 0.7;
        ctx.fillStyle = "#0B1626";
        ctx.fill(ward.path);
        ctx.strokeStyle = "rgba(148,163,184,0.16)";
        ctx.lineWidth = lineW;
        ctx.stroke(ward.path);
        continue;
      }

      const from = cs.from.get(ward.id) ?? [16, 33, 54];
      const tgt = cs.target.get(ward.id) ?? [16, 33, 54];
      const r = Math.round(from[0] + (tgt[0] - from[0]) * cEase);
      const g = Math.round(from[1] + (tgt[1] - from[1]) * cEase);
      const b = Math.round(from[2] + (tgt[2] - from[2]) * cEase);
      cs.current.set(ward.id, [r, g, b]);

      ctx.globalAlpha = alpha;
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fill(ward.path);

      if (!isFocused) {
        ctx.strokeStyle = props.strokeColor;
        ctx.lineWidth = lineW;
        ctx.stroke(ward.path);
      }
    }

    // Draw focused ward boundary sharply on top
    if (props.focusWardId != null && !props.outlineOnly) {
      const fw = geometry.byId.get(props.focusWardId);
      if (fw) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = props.highlightStroke;
        ctx.lineWidth = Math.max(2.2 / scale, 0.9);
        ctx.stroke(fw.path);
      }
    }

    ctx.restore();
    ctx.globalAlpha = 1;

    // Draw sharp screen-space callouts on top of map
    for (const c of props.callouts) {
      const fw = geometry.byId.get(c.wardId);
      if (!fw) continue;
      const sx = fw.cx * scale + tx;
      const sy = fw.cy * scale + ty;
      const dotColor = c.color ?? "#54D6F5";

      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#030711";
      ctx.stroke();

      ctx.font = "600 15px 'Space Grotesk', 'Inter', sans-serif";
      const tw = ctx.measureText(c.label).width;
      const subW = c.sublabel
        ? ((ctx.font = "400 13px 'Inter', sans-serif"), ctx.measureText(c.sublabel).width)
        : 0;
      const boxW = Math.max(tw, subW) + 18;
      const boxH = c.sublabel ? 44 : 28;
      const offsetX = c.align === "left" ? -boxW - 14 : c.align === "center" ? -boxW / 2 : 14;
      const bx = Math.max(12, Math.min(w - boxW - 12, sx + offsetX));
      const by = Math.max(12, Math.min(h - boxH - 12, sy - boxH / 2));

      ctx.fillStyle = "rgba(3,7,17,0.88)";
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeStyle = dotColor;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, boxW, boxH);

      ctx.font = "600 14px 'Space Grotesk', 'Inter', sans-serif";
      ctx.fillStyle = "#F1F5F9";
      ctx.fillText(c.label, bx + 9, by + 18);

      if (c.sublabel) {
        ctx.font = "400 12px 'Inter', sans-serif";
        ctx.fillStyle = "#CBD5E1";
        ctx.fillText(c.sublabel, bx + 9, by + 35);
      }
    }

    return colorAnimating || camAnimating;
  };

  const scheduleDraw = () => {
    if (rafRef.current != null) return;
    const tick = (now: number) => {
      rafRef.current = null;
      const keepGoing = drawFrame(now);
      if (keepGoing) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  // Observe container resize
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      sizeRef.current = { w: rect.width, h: rect.height };
      scheduleDraw();
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometry]);

  // Update target colors smoothly when colors map changes
  useEffect(() => {
    const cs = colorStateRef.current;
    for (const w of geometry.wards) {
      const hex = colors[w.id] ?? "#102136";
      const rgb = hexToRgb(hex);
      const cur = cs.current.get(w.id) ?? rgb;
      cs.from.set(w.id, [cur[0], cur[1], cur[2]]);
      cs.target.set(w.id, rgb);
      if (transitionMs <= 0) {
        cs.current.set(w.id, rgb);
      }
    }
    cs.t0 = performance.now();
    cs.duration = transitionMs;
    scheduleDraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colors, transitionMs, geometry]);

  // Smooth camera zoom when focusWardId changes
  useEffect(() => {
    const cam = camRef.current;
    cam.fromCx = cam.cx;
    cam.fromCy = cam.cy;
    cam.fromSpan = cam.span;
    if (focusWardId != null) {
      const fw = geometry.byId.get(focusWardId);
      if (fw) {
        const bw = fw.maxX - fw.minX;
        const bh = fw.maxY - fw.minY;
        cam.toCx = fw.cx;
        cam.toCy = fw.cy;
        cam.toSpan = Math.max(95, Math.max(bw, bh) * focusPadding);
      }
    } else {
      cam.toCx = geometry.worldW / 2;
      cam.toCy = geometry.worldH / 2;
      cam.toSpan = 940;
    }
    cam.t0 = performance.now();
    cam.duration = transitionMs > 0 ? Math.max(650, transitionMs) : 0;
    scheduleDraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusWardId, focusPadding, geometry]);

  // Redraw on non-color prop updates
  useEffect(() => {
    scheduleDraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealProgress, outlineOnly, outlineProgress, callouts, dimOthersAlpha, strokeColor, maxDpr]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{ display: "block" }}
      aria-label="Bengaluru 225-ward analytical map"
    />
  );
}
