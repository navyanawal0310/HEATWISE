import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import type { LayerKey, WardGeoJSON } from "@/types/api";
import { getMetricValue, interpolateColor, LAYER_SPECS } from "@/utils/colors";
import { fmtNum, fmtPct, fmtTemp } from "@/utils/format";

export interface BengaluruMap2DProps {
  geojson: WardGeoJSON;
  layer?: LayerKey;
  selectedWardId?: number | null;
  onSelectWard?: (wardId: number) => void;
  /** Optional custom value override per ward_id (for history year, suitability, budget allocation) */
  customValues?: Record<number, number | null>;
  customStops?: Array<[number, string]>;
  customFormatter?: (val: number | undefined, props: any) => string;
  missingColor?: string;
  basemap?: "dark" | "satellite";
  heightClass?: string;
}

function computeGeoJsonBounds(geojson: WardGeoJSON): [[number, number], [number, number]] {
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
  return [
    [minLon, minLat],
    [maxLon, maxLat],
  ];
}

export function BengaluruMap2D({
  geojson,
  layer = "priority",
  selectedWardId = null,
  onSelectWard,
  customValues,
  customStops,
  customFormatter,
  missingColor = "#26303D",
  basemap = "dark",
  heightClass = "h-full min-h-[460px]",
}: BengaluruMap2DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const coloredGeoJSON = useMemo(() => {
    const spec = LAYER_SPECS[layer];
    const stops = customStops ?? spec.stops;
    return {
      ...geojson,
      features: geojson.features.map((f) => {
        const wid = f.properties.ward_id;
        const val = customValues ? customValues[wid] : getMetricValue(f.properties, layer);
        const fill = val != null && Number.isFinite(val) ? interpolateColor(val, stops) : missingColor;
        return {
          ...f,
          properties: {
            ...f.properties,
            _fillColor: fill,
            _metricVal: val ?? null,
          },
        };
      }),
    };
  }, [geojson, layer, customValues, customStops, missingColor]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    // Key-free, watermark-free minimal architectural dark style by default.
    // External satellite imagery is mounted only when basemap="satellite".
    const sources: Record<string, maplibregl.SourceSpecification> = {};
    const layers: maplibregl.LayerSpecification[] = [
      {
        id: "bg",
        type: "background",
        paint: { "background-color": "#050C18" },
      },
    ];

    if (basemap === "satellite") {
      sources.esri = {
        type: "raster",
        tiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        ],
        tileSize: 256,
        attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
      };
      layers.push({
        id: "basemap-sat",
        type: "raster",
        source: "esri",
        paint: { "raster-opacity": 0.92 },
      });
    }

    const style: maplibregl.StyleSpecification = {
      version: 8,
      sources,
      layers,
    };

    const initialBounds = computeGeoJsonBounds(geojson);
    const map = new maplibregl.Map({
      container: containerRef.current,
      style,
      bounds: initialBounds,
      fitBoundsOptions: { padding: 28 },
      minZoom: 8.5,
      maxZoom: 17,
      attributionControl: false,
    });
    if (basemap === "satellite") {
      map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
    } else {
      map.addControl(
        new maplibregl.AttributionControl({
          compact: true,
          customAttribution: "Boundaries: 2023 BBMP · Data: USGS/ESA/JRC/ECMWF",
        }),
        "bottom-right"
      );
    }
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
    });
    popupRef.current = popup;
    mapRef.current = map;

    map.on("load", () => {
      map.addSource("wards", {
        type: "geojson",
        data: coloredGeoJSON as any,
      });

      map.addLayer({
        id: "wards-fill",
        type: "fill",
        source: "wards",
        paint: {
          "fill-color": ["get", "_fillColor"],
          "fill-opacity": basemap === "satellite" ? 0.35 : 0.92,
        },
      });

      map.addLayer({
        id: "wards-outline",
        type: "line",
        source: "wards",
        paint: {
          "line-color": basemap === "satellite" ? "#54D6F5" : "#0B1626",
          "line-width": basemap === "satellite" ? 1.2 : 0.75,
          "line-opacity": basemap === "satellite" ? 0.9 : 0.85,
        },
      });

      map.addLayer({
        id: "wards-selected",
        type: "line",
        source: "wards",
        filter: ["==", ["get", "ward_id"], selectedWardId ?? -1],
        paint: {
          "line-color": "#54D6F5",
          "line-width": 2.6,
        },
      });

      map.fitBounds(initialBounds, { padding: 28, duration: 0 });
      setMapReady(true);
    });

    return () => {
      popup.remove();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update GeoJSON data when layer/customValues change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource("wards") as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(coloredGeoJSON as any);
  }, [coloredGeoJSON, mapReady]);

  // Update basemap toggle cleanly if it changes after mount
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (basemap === "satellite" && !map.getSource("esri")) {
      map.addSource("esri", {
        type: "raster",
        tiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        ],
        tileSize: 256,
        attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
      });
      map.addLayer(
        {
          id: "basemap-sat",
          type: "raster",
          source: "esri",
          paint: { "raster-opacity": 0.92 },
        },
        "wards-fill"
      );
    } else if (map.getLayer("basemap-sat")) {
      map.setPaintProperty("basemap-sat", "raster-opacity", basemap === "satellite" ? 0.92 : 0);
    }
    if (map.getLayer("wards-fill")) {
      map.setPaintProperty("wards-fill", "fill-opacity", basemap === "satellite" ? 0.35 : 0.92);
    }
    if (map.getLayer("wards-outline")) {
      map.setPaintProperty("wards-outline", "line-color", basemap === "satellite" ? "#54D6F5" : "#0B1626");
      map.setPaintProperty("wards-outline", "line-width", basemap === "satellite" ? 1.2 : 0.75);
    }
  }, [basemap, mapReady]);

  // Update selected outline & gently center
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (map.getLayer("wards-selected")) {
      map.setFilter("wards-selected", ["==", ["get", "ward_id"], selectedWardId ?? -1]);
    }
  }, [selectedWardId, mapReady]);

  // Attach hover/click listeners keeping latest callback & formatter
  useEffect(() => {
    const map = mapRef.current;
    const popup = popupRef.current;
    if (!map || !popup || !mapReady) return;

    const onMove = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      const f = e.features?.[0];
      if (!f) return;
      map.getCanvas().style.cursor = "pointer";
      const p: any = f.properties;
      const valLine = customFormatter
        ? customFormatter(p._metricVal == null ? undefined : Number(p._metricVal), p)
        : `Priority ${fmtNum(Number(p.priority_score), 1)} (#${p.priority_rank}) · LST ${fmtTemp(Number(p.LST_C_mean), 1)} · Hotspots ${fmtPct(Number(p.hotspot_persistence_pct), 1)}`;
      popup
        .setLngLat(e.lngLat)
        .setHTML(
          `<div style="font-size:11px">
            <div style="font-family:'Space Grotesk',sans-serif;font-weight:600;color:#F1F5F9;margin-bottom:2px">
              <span style="color:#54D6F5;font-family:'JetBrains Mono',monospace;margin-right:4px">#${p.ward_id}</span>${p.ward_name}
            </div>
            <div style="color:#94A3B8;font-family:'JetBrains Mono',monospace;font-size:10px">${valLine}</div>
          </div>`
        )
        .addTo(map);
    };

    const onLeave = () => {
      map.getCanvas().style.cursor = "";
      popup.remove();
    };

    const onClick = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      const f = e.features?.[0];
      if (f?.properties?.ward_id && onSelectWard) {
        onSelectWard(Number(f.properties.ward_id));
      }
    };

    map.on("mousemove", "wards-fill", onMove);
    map.on("mouseleave", "wards-fill", onLeave);
    map.on("click", "wards-fill", onClick);
    return () => {
      map.off("mousemove", "wards-fill", onMove);
      map.off("mouseleave", "wards-fill", onLeave);
      map.off("click", "wards-fill", onClick);
    };
  }, [mapReady, onSelectWard, customFormatter]);

  return (
    <div className={`relative w-full overflow-hidden bg-[#030711] ${heightClass}`}>
      <div ref={containerRef} className="w-full h-full" aria-label="Interactive Bengaluru 225-ward choropleth map" />
    </div>
  );
}
