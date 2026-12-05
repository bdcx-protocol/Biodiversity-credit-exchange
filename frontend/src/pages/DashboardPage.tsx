import { useEffect, useState } from "react";
import { usePolygons } from "../hooks/usePolygons";
import { useSoroban } from "../hooks/useSoroban";
import PolygonMap from "../components/PolygonMap";
import {
  fetchTotalSupply,
  fetchBuyOrders,
  fetchSellOrders,
  contractLink,
  CONTRACT_IDS,
} from "../lib/contracts";

const READ_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";

function StatCard({
  label,
  value,
  loading,
}: {
  label: string;
  value: string | number;
  loading?: boolean;
}) {
  return (
    <div
      style={{
        background: "#fff",
        borderRadius: 10,
        padding: "18px 20px",
        boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
        flex: "1 1 180px",
      }}
    >
      <div style={{ fontSize: 13, color: "#888", marginBottom: 4 }}>{label}</div>
      <div
        style={{
          fontSize: 26,
          fontWeight: 700,
          color: loading ? "#bbb" : "#1a3a2a",
        }}
      >
        {loading ? "…" : value}
      </div>
    </div>
  );
}

function ContractBadge({
  name,
  id,
}: {
  name: string;
  id: string;
}) {
  if (!id) return null;
  return (
    <a
      href={contractLink(id)}
      target="_blank"
      rel="noopener noreferrer"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        background: "#f0f7f3",
        border: "1px solid #c8e6c9",
        borderRadius: 6,
        padding: "4px 10px",
        fontSize: 12,
        color: "#1a3a2a",
        textDecoration: "none",
        fontFamily: "monospace",
      }}
    >
      {name}: {id.slice(0, 6)}…{id.slice(-4)} ↗
    </a>
  );
}

export default function DashboardPage() {
  const { polygons, loading: polygonsLoading } = usePolygons();
  const { publicKey } = useSoroban();
  const [totalSupply, setTotalSupply] = useState<number | null>(null);
  const [activeOrders, setActiveOrders] = useState<number | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const source = publicKey ?? READ_SOURCE;

    async function load() {
      try {
        const [supply, buys, sells] = await Promise.all([
          fetchTotalSupply(source),
          fetchBuyOrders(source),
          fetchSellOrders(source),
        ]);
        if (!cancelled) {
          setTotalSupply(supply);
          const openOrders = [...buys, ...sells].filter(
            (o) => o.status === "Open"
          ).length;
          setActiveOrders(openOrders);
          setStatsLoading(false);
        }
      } catch {
        if (!cancelled) setStatsLoading(false);
      }
    }

    load();
    return () => { cancelled = true; };
  }, [publicKey]);

  return (
    <div>
      <h2 style={{ marginTop: 0, marginBottom: 8, color: "#1a3a2a" }}>
        Dashboard
      </h2>
      <p style={{ margin: "0 0 20px", color: "#666", fontSize: 14 }}>
        Live data from Stellar Testnet — 5 deployed Soroban contracts
      </p>

      {/* Contract badges */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          marginBottom: 20,
        }}
      >
        <ContractBadge name="bdc-token" id={CONTRACT_IDS.bdcToken} />
        <ContractBadge name="mrv-oracle" id={CONTRACT_IDS.mrvOracle} />
        <ContractBadge name="approval-gov" id={CONTRACT_IDS.approvalGov} />
        <ContractBadge name="retirement" id={CONTRACT_IDS.retirement} />
        <ContractBadge name="marketplace" id={CONTRACT_IDS.marketplace} />
      </div>

      {/* Stats */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 16,
          marginBottom: 24,
        }}
      >
        <StatCard
          label="Total BDCs Minted"
          value={totalSupply ?? "—"}
          loading={statsLoading}
        />
        <StatCard
          label="Active Polygons"
          value={polygons.filter((p) => p.status === "active").length}
          loading={polygonsLoading}
        />
        <StatCard
          label="Open Market Orders"
          value={activeOrders ?? "—"}
          loading={statsLoading}
        />
        <StatCard
          label="BDCs Retired"
          value={
            totalSupply != null
              ? polygons.reduce(
                  (acc, p) => acc + (p.credits ?? 0),
                  0
                )
              : "—"
          }
          loading={statsLoading || polygonsLoading}
        />
      </div>

      {/* Map */}
      <div style={{ marginBottom: 24 }}>
        <PolygonMap polygons={polygons} height={420} />
        {polygonsLoading && (
          <p style={{ color: "#888", fontSize: 13, margin: "8px 0 0" }}>
            Loading habitat polygons from Testnet…
          </p>
        )}
      </div>

      {/* Polygon table */}
      {polygons.length > 0 && (
        <div
          style={{
            background: "#fff",
            borderRadius: 10,
            padding: 20,
            boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
          }}
        >
          <h3 style={{ margin: "0 0 12px", fontSize: 16, color: "#1a3a2a" }}>
            Registered Habitat Polygons
          </h3>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ textAlign: "left", color: "#888", fontSize: 13 }}>
                <th style={{ padding: "6px 8px" }}>Name</th>
                <th style={{ padding: "6px 8px" }}>Biome</th>
                <th style={{ padding: "6px 8px" }}>Area (ha)</th>
                <th style={{ padding: "6px 8px" }}>Credits Minted</th>
                <th style={{ padding: "6px 8px" }}>Country</th>
                <th style={{ padding: "6px 8px" }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {polygons.map((p) => (
                <tr key={p.id} style={{ borderTop: "1px solid #f0f0f0" }}>
                  <td style={{ padding: "10px 8px", fontSize: 14, fontWeight: 500 }}>
                    {p.name}
                  </td>
                  <td style={{ padding: "10px 8px", fontSize: 14 }}>{p.biome}</td>
                  <td style={{ padding: "10px 8px", fontSize: 14 }}>
                    {p.areaHa.toLocaleString()}
                  </td>
                  <td style={{ padding: "10px 8px", fontSize: 14 }}>
                    {p.credits.toLocaleString()}
                  </td>
                  <td style={{ padding: "10px 8px", fontSize: 14 }}>{p.country}</td>
                  <td style={{ padding: "10px 8px", fontSize: 14 }}>
                    <span
                      style={{
                        color: p.status === "active" ? "#2d7d46" : "#c0392b",
                        fontWeight: 600,
                      }}
                    >
                      {p.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
