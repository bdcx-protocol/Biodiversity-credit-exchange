import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { HabitatPolygon } from "../hooks/usePolygons";

interface Props {
  polygons: HabitatPolygon[];
  height?: number;
  onPolygonClick?: (polygon: HabitatPolygon) => void;
}

const BIOME_COLOR_MAP: Record<string, string> = {
  "Tropical Forest": "#2d7d46",
  "Temperate Forest": "#1b5e20",
  Grassland: "#a4c639",
  Wetland: "#4a90d9",
  Mangrove: "#00695c",
  "Coral Reef": "#e91e63",
  Other: "#888888",
};

function buildGeoJSON(polygons: HabitatPolygon[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: polygons.map((p) => ({
      type: "Feature",
      properties: { ...p },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [p.bbox[0], p.bbox[1]],
            [p.bbox[2], p.bbox[1]],
            [p.bbox[2], p.bbox[3]],
            [p.bbox[0], p.bbox[3]],
            [p.bbox[0], p.bbox[1]],
          ],
        ],
      },
    })),
  };
}

export default function PolygonMap({
  polygons,
  height = 400,
  onPolygonClick,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [hovered, setHovered] = useState<HabitatPolygon | null>(null);
  // Track whether the map style is loaded so polygon updates are safe
  const [styleReady, setStyleReady] = useState(false);

  // ── Initialise map (once) ──────────────────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
      center: [0, 20],
      zoom: 1.5,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl(), "top-right");
    mapRef.current = map;

    // Fix the race: set styleReady only once the style has fully loaded.
    map.on("style.load", () => setStyleReady(true));

    return () => {
      setStyleReady(false);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // ── Update polygon layer whenever data or style changes ───────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;

    const SOURCE_ID = "bdcx-polygons";
    const geojson = buildGeoJSON(polygons);

    if (map.getSource(SOURCE_ID)) {
      (map.getSource(SOURCE_ID) as maplibregl.GeoJSONSource).setData(geojson);
      return;
    }

    // Add source + layers
    map.addSource(SOURCE_ID, { type: "geojson", data: geojson });
    void BIOME_COLOR_MAP; // available for future biome-based expressions

    map.addLayer({
      id: "polygons-fill",
      type: "fill",
      source: SOURCE_ID,
      paint: {
        "fill-color": [
          "match",
          ["get", "biome"],
          "Tropical Forest",   "#2d7d46",
          "Temperate Forest",  "#1b5e20",
          "Grassland",         "#a4c639",
          "Wetland",           "#4a90d9",
          "Mangrove",          "#00695c",
          "Coral Reef",        "#e91e63",
          /* default */        "#888888",
        ] as maplibregl.DataDrivenPropertyValueSpecification<string>,
        "fill-opacity": 0.35,
      },
    });

    map.addLayer({
      id: "polygons-outline",
      type: "line",
      source: SOURCE_ID,
      paint: {
        "line-color": "#1a3a2a",
        "line-width": 1.5,
        "line-opacity": 0.75,
      },
    });

    map.on("mouseenter", "polygons-fill", (e) => {
      map.getCanvas().style.cursor = "pointer";
      const props = e.features?.[0]?.properties;
      if (props) {
        setHovered(props as HabitatPolygon);
      }
    });

    map.on("mouseleave", "polygons-fill", () => {
      map.getCanvas().style.cursor = "";
      setHovered(null);
    });

    map.on("click", "polygons-fill", (e) => {
      const props = e.features?.[0]?.properties as HabitatPolygon | undefined;
      if (props && onPolygonClick) onPolygonClick(props);
    });
  }, [polygons, styleReady, onPolygonClick]);

  return (
    <div
      style={{
        position: "relative",
        borderRadius: 8,
        overflow: "hidden",
        border: "1px solid #e0e0e0",
      }}
    >
      <div ref={containerRef} style={{ width: "100%", height }} />

      {hovered && (
        <div
          style={{
            position: "absolute",
            bottom: 12,
            left: 12,
            background: "rgba(255,255,255,0.97)",
            padding: "10px 14px",
            borderRadius: 8,
            fontSize: 13,
            boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
            pointerEvents: "none",
            lineHeight: 1.5,
          }}
        >
          <strong>{hovered.name}</strong>
          <br />
          {hovered.biome} · {Number(hovered.areaHa).toLocaleString()} ha
          <br />
          {Number(hovered.credits).toLocaleString()} credits minted ·{" "}
          {hovered.country}
          <br />
          <span
            style={{
              color: hovered.status === "active" ? "#2d7d46" : "#c0392b",
              fontWeight: 600,
            }}
          >
            {hovered.status}
          </span>
        </div>
      )}
    </div>
  );
}
