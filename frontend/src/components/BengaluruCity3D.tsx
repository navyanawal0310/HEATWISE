import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import gsap from "gsap";
import type { LayerKey, WardFeatureProperties, WardGeoJSON } from "@/types/api";
import {
  getMetricValue,
  getNormalizedHeight,
  interpolateColor,
  LAYER_SPECS,
} from "@/utils/colors";
import {
  computeFeatureCentroid2D,
  computeProjection,
  projectLonLat,
} from "@/utils/projection";
import { detectWebGLSupport, prefersReducedMotion } from "@/utils/webgl";
import { BengaluruMap2D } from "./BengaluruMap2D";
import { fmtNum, fmtPct, fmtTemp } from "@/utils/format";

export interface Custom3DLayerSpec {
  label: string;
  unit: string;
  min: number;
  max: number;
  stops: Array<[number, string]>;
  invertHeight?: boolean;
  getValue: (props: WardFeatureProperties) => number | null;
  formatValue: (value: number | null) => string;
}

export interface BengaluruCity3DProps {
  geojson: WardGeoJSON;
  layer: LayerKey;
  selectedWardId?: number | null;
  onSelectWard?: (wardId: number) => void;
  cinematic?: boolean;
  skipIntro?: boolean;
  replayKey?: number;
  resetCameraKey?: number;
  onIntroComplete?: () => void;
  onIntroProgress?: (phase: number) => void; // 0..1
  heightClass?: string;
  /** Optional refined overrides (used by Command Centre without altering Landing Page) */
  customLayerSpecs?: Record<LayerKey, Custom3DLayerSpec>;
  maxExtrusionHeight?: number;
  baseExtrusionHeight?: number;
  subtleGrid?: boolean;
  cameraPosition?: [number, number, number];
  cameraTarget?: [number, number, number];
  missingColor?: string;
  transitionDurationMs?: number;
  outlineColor?: string;
}

interface WardMeshData {
  wardId: number;
  props: WardFeatureProperties;
  geometry: THREE.BufferGeometry;
  lineGeometry: THREE.BufferGeometry;
  centroid: [number, number]; // [x, z] in world space
  distFromCenter: number;
  baseColor: THREE.Color;
  targetColor: THREE.Color;
  targetHeight: number;
}

const SLATE_COLOR = new THREE.Color("#0A2547");
const HOVER_EMISSIVE = new THREE.Color("#54D6F5");
const SELECTED_EMISSIVE = new THREE.Color("#54D6F5");
const BLACK_COLOR = new THREE.Color("#000000");
const SCRATCH_COLOR = new THREE.Color();

const DEFAULT_CAM_POS = new THREE.Vector3(7.4, 8.6, 9.2);
const DEFAULT_CAM_TARGET = new THREE.Vector3(0, 0.35, 0);

function ringToShapePoints(ring: Array<[number, number]>, proj: ReturnType<typeof computeProjection>): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < ring.length; i++) {
    const [lon, lat] = ring[i];
    const [x, y] = projectLonLat(lon, lat, proj);
    // Avoid consecutive duplicate points which break Earcut triangulation
    if (pts.length > 0) {
      const prev = pts[pts.length - 1];
      if (Math.hypot(x - prev.x, y - prev.y) < 1e-4) continue;
    }
    pts.push(new THREE.Vector2(x, y));
  }
  if (pts.length > 2) {
    const f = pts[0];
    const l = pts[pts.length - 1];
    if (Math.hypot(f.x - l.x, f.y - l.y) < 1e-4) pts.pop();
  }
  return pts;
}

function buildWardMeshes(geojson: WardGeoJSON, layer: LayerKey): {
  wards: WardMeshData[];
  maxDist: number;
} {
  const proj = computeProjection(geojson, 10.2);
  const spec = LAYER_SPECS[layer];
  const wards: WardMeshData[] = [];
  let maxDist = 0.001;

  for (const feature of geojson.features) {
    const geom = feature.geometry;
    if (!geom) continue;
    const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
    const shapes: THREE.Shape[] = [];

    for (const poly of polys) {
      const outer = ringToShapePoints(poly[0] ?? [], proj);
      if (outer.length < 3) continue;
      const shape = new THREE.Shape(outer);
      for (let h = 1; h < poly.length; h++) {
        const holePts = ringToShapePoints(poly[h] ?? [], proj);
        if (holePts.length >= 3) {
          const holePath = new THREE.Path(holePts);
          shape.holes.push(holePath);
        }
      }
      shapes.push(shape);
    }
    if (shapes.length === 0) continue;

    // Extrude along +Z of depth 1, then rotate X by -PI/2 so Z becomes +Y upward!
    const extrude = new THREE.ExtrudeGeometry(shapes, {
      depth: 1,
      bevelEnabled: false,
      curveSegments: 1,
    });
    extrude.rotateX(-Math.PI / 2);
    extrude.computeVertexNormals();

    const lineGeo = new THREE.EdgesGeometry(extrude, 28);
    const [cx, cy] = computeFeatureCentroid2D(geom, proj);
    const cz = -cy;
    const dist = Math.hypot(cx, cz);
    if (dist > maxDist) maxDist = dist;

    const val = getMetricValue(feature.properties, layer);
    const colHex = interpolateColor(val, spec.stops);
    const hNorm = getNormalizedHeight(feature.properties, layer);
    const targetHeight = 0.08 + hNorm * 1.65;

    wards.push({
      wardId: feature.properties.ward_id,
      props: feature.properties,
      geometry: extrude,
      lineGeometry: lineGeo,
      centroid: [cx, cz],
      distFromCenter: dist,
      baseColor: SLATE_COLOR.clone(),
      targetColor: new THREE.Color(colHex),
      targetHeight,
    });
  }

  return { wards, maxDist };
}

function CityScene({
  geojson,
  layer,
  selectedWardId,
  onSelectWard,
  onHover,
  cinematic,
  skipIntro,
  replayKey,
  resetCameraKey,
  onIntroComplete,
  onIntroProgress,
  customLayerSpecs,
  maxExtrusionHeight = 1.65,
  baseExtrusionHeight = 0.08,
  subtleGrid = false,
  cameraPosition,
  cameraTarget,
  missingColor = "#26303D",
  transitionDurationMs = 650,
  outlineColor = "#0F2948",
}: {
  geojson: WardGeoJSON;
  layer: LayerKey;
  selectedWardId: number | null;
  onSelectWard?: (wardId: number) => void;
  onHover: (info: { props: WardFeatureProperties; x: number; y: number } | null) => void;
  cinematic: boolean;
  skipIntro: boolean;
  replayKey: number;
  resetCameraKey: number;
  onIntroComplete?: () => void;
  onIntroProgress?: (phase: number) => void;
  customLayerSpecs?: Record<LayerKey, Custom3DLayerSpec>;
  maxExtrusionHeight?: number;
  baseExtrusionHeight?: number;
  subtleGrid?: boolean;
  cameraPosition?: [number, number, number];
  cameraTarget?: [number, number, number];
  missingColor?: string;
  transitionDurationMs?: number;
  outlineColor?: string;
}) {
  const { camera, size } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const meshRefs = useRef<Map<number, THREE.Mesh>>(new Map());
  const matRefs = useRef<Map<number, THREE.MeshStandardMaterial>>(new Map());
  const lineMatRefs = useRef<Map<number, THREE.LineBasicMaterial>>(new Map());
  const ringRef = useRef<THREE.Group | null>(null);
  const [hoveredId, setHoveredId] = useState<number | null>(null);

  const restCamPos = useMemo(
    () => (cameraPosition ? new THREE.Vector3(...cameraPosition) : DEFAULT_CAM_POS.clone()),
    [cameraPosition]
  );
  const restCamTarget = useMemo(
    () => (cameraTarget ? new THREE.Vector3(...cameraTarget) : DEFAULT_CAM_TARGET.clone()),
    [cameraTarget]
  );

  // Build geometries ONCE (expensive step), update colors/heights dynamically!
  const { wards, maxDist } = useMemo(
    () => buildWardMeshes(geojson, layer),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [geojson]
  );

  // Live target colors & heights for smooth layer transitions
  const targets = useMemo(() => {
    const custom = customLayerSpecs?.[layer];
    const spec = LAYER_SPECS[layer];
    const map = new Map<number, { color: THREE.Color; height: number }>();
    for (const w of wards) {
      const val = custom ? custom.getValue(w.props) : getMetricValue(w.props, layer);
      if (val == null || !Number.isFinite(val)) {
        map.set(w.wardId, {
          color: new THREE.Color(missingColor),
          height: baseExtrusionHeight * 0.65,
        });
        continue;
      }
      const stops = custom ? custom.stops : spec.stops;
      const col = new THREE.Color(interpolateColor(val, stops));
      let t: number;
      if (custom) {
        t = (val - custom.min) / Math.max(1e-9, custom.max - custom.min);
        if (custom.invertHeight) t = 1 - t;
        t = Math.max(0.03, Math.min(1.0, t));
      } else {
        t = getNormalizedHeight(w.props, layer);
      }
      const h = baseExtrusionHeight + t * maxExtrusionHeight;
      map.set(w.wardId, { color: col, height: h });
    }
    return map;
  }, [wards, layer, customLayerSpecs, missingColor, baseExtrusionHeight, maxExtrusionHeight]);

  // Eased transition tracking (~650 ms on layer change)
  const transitionRef = useRef<{
    elapsed: number;
    duration: number;
    active: boolean;
    fromHeights: Map<number, number>;
    fromColors: Map<number, THREE.Color>;
  }>({
    elapsed: 0,
    duration: Math.max(0.1, transitionDurationMs / 1000),
    active: false,
    fromHeights: new Map(),
    fromColors: new Map(),
  });
  const firstTargetsRef = useRef(true);

  useEffect(() => {
    if (firstTargetsRef.current) {
      firstTargetsRef.current = false;
      return;
    }
    const tr = transitionRef.current;
    tr.duration = Math.max(0.1, transitionDurationMs / 1000);
    if (prefersReducedMotion()) {
      tr.active = false;
      return;
    }
    tr.fromHeights.clear();
    tr.fromColors.clear();
    for (const w of wards) {
      const mesh = meshRefs.current.get(w.wardId);
      const mat = matRefs.current.get(w.wardId);
      if (mesh) tr.fromHeights.set(w.wardId, mesh.scale.y);
      if (mat) tr.fromColors.set(w.wardId, mat.color.clone());
    }
    tr.elapsed = 0;
    tr.active = true;
  }, [targets, wards, transitionDurationMs]);

  // Animation state stored in ref (zero per-frame React rerenders)
  const animRef = useRef({
    boundaryOpacity: cinematic && !skipIntro ? 0.0 : subtleGrid ? 0.52 : 0.42,
    surfaceOpacity: cinematic && !skipIntro ? 0.0 : 1.0,
    extrudeFactor: cinematic && !skipIntro ? 0.04 : 1.0,
    colorBlend: cinematic && !skipIntro ? 0.0 : 1.0,
    progress: cinematic && !skipIntro ? 0.0 : 1.0,
    introActive: cinematic && !skipIntro,
    focusActive: false,
    focusPos: restCamPos.clone(),
    focusTarget: restCamTarget.clone(),
  });

  // Dispose geometries & materials cleanly on unmount
  useEffect(() => {
    return () => {
      for (const w of wards) {
        w.geometry.dispose();
        w.lineGeometry.dispose();
      }
      matRefs.current.forEach((m) => m.dispose());
      lineMatRefs.current.forEach((m) => m.dispose());
    };
  }, [wards]);

  // GSAP cinematic intro timeline
  useEffect(() => {
    const shouldSkip = !cinematic || skipIntro || prefersReducedMotion();
    const state = animRef.current;
    gsap.killTweensOf(state);

    if (shouldSkip) {
      state.boundaryOpacity = subtleGrid ? 0.52 : 0.42;
      state.surfaceOpacity = 1.0;
      state.extrudeFactor = 1.0;
      state.colorBlend = 1.0;
      state.progress = 1.0;
      state.introActive = false;
      camera.position.copy(restCamPos);
      if (controlsRef.current) {
        controlsRef.current.target.copy(restCamTarget);
        controlsRef.current.update();
      }
      onIntroProgress?.(1);
      onIntroComplete?.();
      return;
    }

    // Start from dramatic high-overhead outline vantage
    state.boundaryOpacity = 0.0;
    state.surfaceOpacity = 0.0;
    state.extrudeFactor = 0.03;
    state.colorBlend = 0.0;
    state.progress = 0.0;
    state.introActive = true;
    camera.position.set(0.4, 15.8, 3.2);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }

    const tl = gsap.timeline({
      onUpdate: () => onIntroProgress?.(state.progress),
      onComplete: () => {
        state.introActive = false;
        onIntroProgress?.(1);
        onIntroComplete?.();
      },
    });

    tl.to(state, { progress: 1.0, duration: 8.2, ease: "none" }, 0)
      .to(state, { boundaryOpacity: 0.78, duration: 1.8, ease: "power2.out" }, 0.3)
      .to(state, { surfaceOpacity: 1.0, duration: 1.4, ease: "power2.inOut" }, 1.9)
      .to(state, { extrudeFactor: 1.0, duration: 2.3, ease: "power3.out" }, 2.9)
      .to(state, { colorBlend: 1.0, duration: 1.8, ease: "power2.inOut" }, 4.5)
      .to(state, { boundaryOpacity: 0.42, duration: 1.4, ease: "power1.out" }, 5.5)
      .to(
        camera.position,
        {
          x: DEFAULT_CAM_POS.x,
          y: DEFAULT_CAM_POS.y,
          z: DEFAULT_CAM_POS.z,
          duration: 5.4,
          ease: "power3.inOut",
          onUpdate: () => {
            if (controlsRef.current) {
              controlsRef.current.target.copy(DEFAULT_CAM_TARGET);
              controlsRef.current.update();
            }
          },
        },
        2.2
      );

    return () => {
      tl.kill();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cinematic, skipIntro, replayKey]);

  // Camera reset trigger
  useEffect(() => {
    if (resetCameraKey === 0) return;
    const state = animRef.current;
    state.focusActive = true;
    state.focusPos.copy(restCamPos);
    state.focusTarget.copy(restCamTarget);
  }, [resetCameraKey, restCamPos, restCamTarget]);

  // Focus camera gently on selected ward (or smoothly pull back when cleared)
  useEffect(() => {
    if (animRef.current.introActive) return;
    const state = animRef.current;
    if (selectedWardId == null) {
      if (subtleGrid) {
        state.focusActive = true;
        state.focusPos.copy(restCamPos);
        state.focusTarget.copy(restCamTarget);
      }
      return;
    }
    const found = wards.find((w) => w.wardId === selectedWardId);
    if (!found) return;
    const [cx, cz] = found.centroid;
    state.focusActive = true;
    state.focusTarget.set(cx, 0.28, cz);
    state.focusPos.set(cx + (subtleGrid ? 4.8 : 3.8), subtleGrid ? 6.4 : 5.2, cz + (subtleGrid ? 5.8 : 4.8));
  }, [selectedWardId, wards, subtleGrid, restCamPos, restCamTarget]);

  // Lightweight GPU update loop with timed 650 ms layer transition easing
  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const state = animRef.current;
    const lerpSpeed = 1 - Math.exp(-9 * dt);
    const tr = transitionRef.current;
    let trEase = 1;
    if (tr.active) {
      tr.elapsed = Math.min(tr.duration, tr.elapsed + dt);
      const u = tr.elapsed / tr.duration;
      trEase = 1 - Math.pow(1 - u, 3); // easeOutCubic
      if (u >= 1) tr.active = false;
    }

    if (ringRef.current && !subtleGrid) {
      ringRef.current.rotation.y += dt * 0.025;
    }

    if (state.focusActive && controlsRef.current) {
      camera.position.lerp(state.focusPos, 1 - Math.exp(-4.5 * dt));
      controlsRef.current.target.lerp(state.focusTarget, 1 - Math.exp(-4.5 * dt));
      controlsRef.current.update();
      if (
        camera.position.distanceTo(state.focusPos) < 0.05 &&
        controlsRef.current.target.distanceTo(state.focusTarget) < 0.05
      ) {
        state.focusActive = false;
      }
    }

    for (const w of wards) {
      const tgt = targets.get(w.wardId);
      if (!tgt) continue;
      const mesh = meshRefs.current.get(w.wardId);
      const mat = matRefs.current.get(w.wardId);
      const lmat = lineMatRefs.current.get(w.wardId);
      if (!mesh || !mat || !lmat) continue;

      // Center-outward stagger during intro
      const dNorm = w.distFromCenter / maxDist;
      const localRise = state.introActive
        ? Math.max(0.03, Math.min(1.0, (state.extrudeFactor - dNorm * 0.35) / 0.65))
        : 1.0;

      const desiredH = Math.max(0.025, tgt.height * localRise);
      if (tr.active && !state.introActive) {
        const fh = tr.fromHeights.get(w.wardId) ?? desiredH;
        const fc = tr.fromColors.get(w.wardId) ?? tgt.color;
        mesh.scale.y = fh + (desiredH - fh) * trEase;
        mat.color.copy(fc).lerp(tgt.color, trEase);
      } else {
        mesh.scale.y += (desiredH - mesh.scale.y) * lerpSpeed;
        SCRATCH_COLOR.copy(SLATE_COLOR).lerp(tgt.color, state.colorBlend);
        mat.color.lerp(SCRATCH_COLOR, lerpSpeed);
      }
      mat.opacity = state.surfaceOpacity;
      mat.transparent = state.surfaceOpacity < 0.995;

      const isHover = hoveredId === w.wardId;
      const isSelected = selectedWardId === w.wardId;
      if (isSelected) {
        mat.emissive.lerp(SELECTED_EMISSIVE, lerpSpeed);
        mat.emissiveIntensity = subtleGrid ? 0.24 : 0.36;
      } else if (isHover) {
        mat.emissive.lerp(HOVER_EMISSIVE, lerpSpeed);
        mat.emissiveIntensity = subtleGrid ? 0.16 : 0.28;
      } else {
        mat.emissive.lerp(BLACK_COLOR, lerpSpeed);
        mat.emissiveIntensity = 0.0;
      }

      lmat.opacity = isSelected ? 0.95 : isHover ? 0.85 : state.boundaryOpacity;
      lmat.color.set(isSelected || isHover ? "#54D6F5" : outlineColor);
    }
  });

  // Expose lightweight pointer coordinates
  const _ = size;
  void _;

  return (
    <>
      <color attach="background" args={["#030711"]} />
      <fog attach="fog" args={["#030711", subtleGrid ? 22 : 16, subtleGrid ? 48 : 36]} />

      {/* Refined architectural studio lighting */}
      <ambientLight intensity={subtleGrid ? 0.72 : 0.62} color="#DDE7F5" />
      <directionalLight position={[11, 20, 10]} intensity={subtleGrid ? 1.1 : 1.35} color="#F8FAFC" />
      <directionalLight position={[-12, 10, -10]} intensity={subtleGrid ? 0.38 : 0.55} color="#9AC6E6" />
      <hemisphereLight args={[subtleGrid ? "#BBD6ED" : "#54D6F5", "#07152B", subtleGrid ? 0.4 : 0.32]} />

      {/* Subtle architectural reference rings on ground datum */}
      <group ref={ringRef} position={[0, -0.02, 0]}>
        {(subtleGrid ? [6.8, 8.8] : [6.2, 7.6, 9.2]).map((r, idx) => (
          <mesh key={r} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[r - 0.012, r, 96]} />
            <meshBasicMaterial
              color={subtleGrid ? "#64748B" : "#54D6F5"}
              transparent
              opacity={subtleGrid ? (idx === 0 ? 0.08 : 0.04) : idx === 0 ? 0.14 : idx === 1 ? 0.08 : 0.04}
              side={THREE.DoubleSide}
            />
          </mesh>
        ))}
      </group>

      {/* Subtle planar datum grid */}
      <gridHelper
        args={subtleGrid ? [28, 20, "#15253B", "#0B1626"] : [24, 24, "#103C80", "#0A1B33"]}
        position={[0, -0.03, 0]}
      />

      {/* Real 225 extruded Bengaluru wards */}
      <group>
        {wards.map((w) => (
          <mesh
            key={w.wardId}
            ref={(el) => {
              if (el) meshRefs.current.set(w.wardId, el);
            }}
            geometry={w.geometry}
            scale={[1, 0.05, 1]}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHoveredId(w.wardId);
              document.body.style.cursor = "pointer";
              onHover({ props: w.props, x: e.clientX, y: e.clientY });
            }}
            onPointerMove={(e) => {
              e.stopPropagation();
              onHover({ props: w.props, x: e.clientX, y: e.clientY });
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              setHoveredId((cur) => (cur === w.wardId ? null : cur));
              document.body.style.cursor = "auto";
              onHover(null);
            }}
            onClick={(e) => {
              e.stopPropagation();
              onSelectWard?.(w.wardId);
            }}
          >
            <meshStandardMaterial
              ref={(el) => {
                if (el) matRefs.current.set(w.wardId, el);
              }}
              color="#0A2547"
              roughness={subtleGrid ? 0.68 : 0.52}
              metalness={subtleGrid ? 0.1 : 0.22}
              transparent
              opacity={0.95}
            />
            <lineSegments geometry={w.lineGeometry}>
              <lineBasicMaterial
                ref={(el) => {
                  if (el) lineMatRefs.current.set(w.wardId, el);
                }}
                color={outlineColor}
                transparent
                opacity={subtleGrid ? 0.52 : 0.42}
              />
            </lineSegments>
          </mesh>
        ))}
      </group>

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.07}
        minDistance={4.2}
        maxDistance={21}
        maxPolarAngle={Math.PI / 2.18}
        minPolarAngle={0.22}
        onStart={() => {
          animRef.current.focusActive = false;
        }}
      />
    </>
  );
}

export function BengaluruCity3D({
  geojson,
  layer,
  selectedWardId = null,
  onSelectWard,
  cinematic = false,
  skipIntro = false,
  replayKey = 0,
  resetCameraKey = 0,
  onIntroComplete,
  onIntroProgress,
  heightClass = "h-full min-h-[480px]",
  customLayerSpecs,
  maxExtrusionHeight,
  baseExtrusionHeight,
  subtleGrid = false,
  cameraPosition,
  cameraTarget,
  missingColor = "#26303D",
  transitionDurationMs = 650,
  outlineColor = "#0F2948",
}: BengaluruCity3DProps) {
  const [webglOk, setWebglOk] = useState<boolean>(() => detectWebGLSupport());
  const [hoverInfo, setHoverInfo] = useState<{
    props: WardFeatureProperties;
    x: number;
    y: number;
  } | null>(null);

  const initialCam = cameraPosition ?? [DEFAULT_CAM_POS.x, DEFAULT_CAM_POS.y, DEFAULT_CAM_POS.z];
  const activeCustom = customLayerSpecs?.[layer];

  if (!webglOk) {
    return (
      <div className={`relative w-full ${heightClass}`}>
        <div className="absolute top-3 left-3 z-20 hairline-panel px-3 py-1.5 text-xs text-[#E2E8F0]">
          WebGL is unavailable — showing 2D map fallback
        </div>
        <BengaluruMap2D
          geojson={geojson}
          layer={layer}
          selectedWardId={selectedWardId}
          onSelectWard={onSelectWard}
          customStops={activeCustom?.stops}
          missingColor={missingColor}
          heightClass={heightClass}
        />
      </div>
    );
  }

  return (
    <div
      className={`relative w-full overflow-hidden bg-[#030711] ${heightClass}`}
      aria-label="Interactive 3D extruded model of 225 historical BBMP 2023 Bengaluru wards"
    >
      <Canvas
        dpr={[1, 1.75]}
        camera={{ position: initialCam, fov: subtleGrid ? 35 : 38, near: 0.1, far: 120 }}
        gl={{
          antialias: true,
          alpha: false,
          powerPreference: "high-performance",
        }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            setWebglOk(false);
          });
        }}
      >
        <CityScene
          geojson={geojson}
          layer={layer}
          selectedWardId={selectedWardId}
          onSelectWard={onSelectWard}
          onHover={setHoverInfo}
          cinematic={cinematic}
          skipIntro={skipIntro}
          replayKey={replayKey}
          resetCameraKey={resetCameraKey}
          onIntroComplete={onIntroComplete}
          onIntroProgress={onIntroProgress}
          customLayerSpecs={customLayerSpecs}
          maxExtrusionHeight={maxExtrusionHeight}
          baseExtrusionHeight={baseExtrusionHeight}
          subtleGrid={subtleGrid}
          cameraPosition={cameraPosition}
          cameraTarget={cameraTarget}
          missingColor={missingColor}
          transitionDurationMs={transitionDurationMs}
          outlineColor={outlineColor}
        />
      </Canvas>

      {hoverInfo && (
        <div
          className="fixed z-50 pointer-events-none hairline-panel px-3.5 py-2.5 text-xs shadow-2xl border-[#54D6F5]/40 max-w-[260px]"
          style={{
            left: Math.min(window.innerWidth - 280, hoverInfo.x + 14),
            top: Math.max(12, hoverInfo.y - 76),
          }}
        >
          {activeCustom ? (
            <>
              <div className="font-display text-[13px] font-medium text-[#F1F5F9]">
                {hoverInfo.props.ward_name}
              </div>
              <div className="text-[11px] text-[#CBD5E1]/80 mt-0.5">
                Ward {hoverInfo.props.ward_id} · {activeCustom.label}
              </div>
              <div className="font-mono text-[12px] text-[#54D6F5] tabular mt-1">
                {activeCustom.formatValue(activeCustom.getValue(hoverInfo.props))}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-display font-medium text-[#F1F5F9]">
                  <span className="font-mono text-[#54D6F5] mr-1.5 text-[11px]">
                    #{hoverInfo.props.ward_id}
                  </span>
                  {hoverInfo.props.ward_name}
                </span>
                <span className="font-mono text-[10px] text-[#94A3B8]">
                  Rank #{hoverInfo.props.priority_rank}
                </span>
              </div>
              <div className="mt-1 flex gap-3 font-mono text-[10px] text-[#94A3B8] tabular">
                <span>
                  P <strong className="text-[#F1F5F9]">{fmtNum(hoverInfo.props.priority_score, 1)}</strong>
                </span>
                <span>
                  LST <strong className="text-[#F97316]">{fmtTemp(hoverInfo.props.LST_C_mean, 1)}</strong>
                </span>
                <span>
                  NDVI <strong className="text-[#22C55E]">{fmtNum(hoverInfo.props.ndvi_primary, 2)}</strong>
                </span>
                <span>
                  HS <strong className="text-[#FACC15]">{fmtPct(hoverInfo.props.hotspot_persistence_pct, 1)}</strong>
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
