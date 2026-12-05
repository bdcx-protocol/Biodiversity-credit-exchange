/**
 * usePolygons.ts — Live on-chain habitat polygon data from mrv-oracle.
 *
 * The on-chain contract indexes polygons by their BytesN<32> ID.  We maintain
 * a known list of seeded polygon IDs (derived from seed-testnet.sh) and fetch
 * each one via get_polygon().  Falls back to empty array gracefully if the RPC
 * is unavailable or the contract is not yet seeded.
 */
import { useEffect, useState } from "react";
import { fetchPolygon, type OnChainPolygon } from "../lib/contracts";

export interface HabitatPolygon {
  id: string;        // hex polygon_id
  name: string;
  bbox: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  biome: string;
  credits: number;
  areaHa: number;
  country: string;
  status: "active" | "closed";
}

// Biome codes → labels (matches bdc-token Biome enum)
const BIOME_LABELS: Record<number, string> = {
  0: "Tropical Forest",
  1: "Temperate Forest",
  2: "Grassland",
  3: "Wetland",
  4: "Mangrove",
  5: "Coral Reef",
  6: "Other",
};

// Known seeded polygon IDs (hex-encoded BytesN<32>, matching seed-testnet.sh)
// These are the same deterministic IDs derived from the seed script.
const SEEDED_POLYGON_IDS: Array<{ hex: string; name: string }> = [
  {
    // "amazon-basin-01" padded to 32 bytes
    hex: toHex32("amazon-basin-01"),
    name: "Amazon Basin Reserve",
  },
  {
    // "costarica-corr-01" padded to 32 bytes
    hex: toHex32("costarica-corr-01"),
    name: "Costa Rica Corridor",
  },
  {
    // "kenya-mangrove-01" padded to 32 bytes
    hex: toHex32("kenya-mangrove-01"),
    name: "Kenya Mangrove Project",
  },
];

function toHex32(s: string): string {
  const bytes = new TextEncoder().encode(s);
  const padded = new Uint8Array(32);
  padded.set(bytes.subarray(0, 32));
  return Array.from(padded)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function polygonToDisplay(
  raw: OnChainPolygon,
  name: string
): HabitatPolygon {
  const bb = raw.bounding_box;
  return {
    id: raw.polygon_id,
    name,
    // bbox format for PolygonMap: [minLon, minLat, maxLon, maxLat]
    bbox: [bb.min_lon, bb.min_lat, bb.max_lon, bb.max_lat],
    biome: BIOME_LABELS[raw.biome] ?? "Other",
    credits: raw.total_credits_minted,
    areaHa: raw.area_ha,
    country: raw.country,
    status: raw.active ? "active" : "closed",
  };
}

// A dummy public key for read-only simulations (no signing needed)
const READ_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";

export function usePolygons(): {
  polygons: HabitatPolygon[];
  loading: boolean;
  error: string | null;
} {
  const [polygons, setPolygons] = useState<HabitatPolygon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    async function load() {
      const results: HabitatPolygon[] = [];
      for (const { hex, name } of SEEDED_POLYGON_IDS) {
        const raw = await fetchPolygon(hex, READ_SOURCE);
        if (raw && !cancelled) {
          results.push(polygonToDisplay(raw, name));
        }
      }
      if (!cancelled) {
        setPolygons(results);
        setLoading(false);
        if (results.length === 0) {
          setError(
            "No polygons found on-chain. Run scripts/seed-testnet.sh to populate."
          );
        }
      }
    }

    load().catch((e: unknown) => {
      if (!cancelled) {
        setError(e instanceof Error ? e.message : "Failed to load polygons");
        setLoading(false);
      }
    });

    return () => { cancelled = true; };
  }, []);

  return { polygons, loading, error };
}
