/**
 * usePolygons.ts — Live on-chain habitat polygon data from mrv-oracle.
 *
 * Queries mrv-oracle::list_polygons() first; falls back to the deterministic
 * seeded polygon IDs if the deployed contract predates list_polygons().
 */
import { useEffect, useState, useCallback } from "react";
import {
  fetchPolygon,
  fetchPolygonIds,
  type OnChainPolygon,
} from "../lib/contracts";

export interface HabitatPolygon {
  id: string; // hex polygon_id
  name: string;
  bbox: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  biome: string;
  credits: number;
  creditsRetired: number;
  areaHa: number;
  country: string;
  status: "active" | "closed";
}

const BIOME_LABELS: Record<number, string> = {
  0: "Tropical Forest",
  1: "Temperate Forest",
  2: "Grassland",
  3: "Wetland",
  4: "Mangrove",
  5: "Coral Reef",
  6: "Other",
};

const KNOWN_POLYGON_NAMES: Record<string, string> = {
  [toHex32("amazon-basin-01")]: "Amazon Basin Reserve",
  [toHex32("costarica-corr-01")]: "Costa Rica Corridor",
  [toHex32("kenya-mangrove-01")]: "Kenya Mangrove Project",
};

const SEEDED_POLYGON_IDS: Array<{ hex: string; name: string }> = [
  { hex: toHex32("amazon-basin-01"), name: "Amazon Basin Reserve" },
  { hex: toHex32("costarica-corr-01"), name: "Costa Rica Corridor" },
  { hex: toHex32("kenya-mangrove-01"), name: "Kenya Mangrove Project" },
];

function toHex32(s: string): string {
  const bytes = new TextEncoder().encode(s);
  const padded = new Uint8Array(32);
  padded.set(bytes.subarray(0, 32));
  return Array.from(padded)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function decodeHexName(hex: string): string {
  if (KNOWN_POLYGON_NAMES[hex]) return KNOWN_POLYGON_NAMES[hex];
  try {
    const bytes: number[] = [];
    for (let i = 0; i < hex.length; i += 2) {
      const b = parseInt(hex.slice(i, i + 2), 16);
      if (b === 0) break;
      bytes.push(b);
    }
    const decoded = new TextDecoder().decode(new Uint8Array(bytes)).trim();
    return decoded || `${hex.slice(0, 8)}…`;
  } catch {
    return `${hex.slice(0, 8)}…`;
  }
}

function polygonToDisplay(
  raw: OnChainPolygon,
  name: string
): HabitatPolygon {
  const bb = raw.bounding_box;
  return {
    id: raw.polygon_id,
    name,
    bbox: [bb.min_lon, bb.min_lat, bb.max_lon, bb.max_lat],
    biome: BIOME_LABELS[raw.biome] ?? "Other",
    credits: raw.total_credits_minted,
    creditsRetired: raw.total_credits_retired,
    areaHa: raw.area_ha,
    country: raw.country,
    status: raw.active ? "active" : "closed",
  };
}

const READ_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";

export function usePolygons(): {
  polygons: HabitatPolygon[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
} {
  const [polygons, setPolygons] = useState<HabitatPolygon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const refresh = useCallback(() => setReloadTick((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    async function load() {
      const onChainIds = await fetchPolygonIds(READ_SOURCE);
      const targets =
        onChainIds.length > 0
          ? onChainIds.map((hex) => ({ hex, name: decodeHexName(hex) }))
          : SEEDED_POLYGON_IDS;

      const results: HabitatPolygon[] = [];
      for (const { hex, name } of targets) {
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

    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  return { polygons, loading, error, refresh };
}
