import { useEffect, useState } from "react";
import { useSoroban } from "../hooks/useSoroban";
import { usePolygons } from "../hooks/usePolygons";
import PolygonMap from "../components/PolygonMap";
import {
  fetchBalanceOf,
  fetchTokensByOwner,
  retireCredits,
  getRpc,
  CONTRACT_IDS,
  contractLink,
} from "../lib/contracts";
import type { HabitatPolygon } from "../hooks/usePolygons";

const READ_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";

interface RetirementRecord {
  hash: string;
  url: string;
  polygon: string;
  credits: number;
  date: string;
}

export default function PortfolioPage() {
  const { connected, publicKey, signTx } = useSoroban();
  const { polygons } = usePolygons();

  const [balance, setBalance] = useState<number | null>(null);
  const [tokenIds, setTokenIds] = useState<number[]>([]);
  const [balanceLoading, setBalanceLoading] = useState(false);

  // Retire form
  const [selectedPolygon, setSelectedPolygon] = useState<HabitatPolygon | null>(null);
  const [retireQty, setRetireQty] = useState("");
  const [retirePurpose, setRetirePurpose] = useState("");
  const [retiring, setRetiring] = useState(false);
  const [retireError, setRetireError] = useState<string | null>(null);
  const [retirements, setRetirements] = useState<RetirementRecord[]>([]);

  // Claim verification
  const [claimId, setClaimId] = useState("");
  const [verifyResult, setVerifyResult] = useState<"verified" | "not-found" | null>(null);
  const [verifying, setVerifying] = useState(false);

  const source = publicKey ?? READ_SOURCE;

  useEffect(() => {
    if (!publicKey) {
      setBalance(null);
      setTokenIds([]);
      return;
    }
    let cancelled = false;
    setBalanceLoading(true);

    async function load() {
      try {
        const [bal, ids] = await Promise.all([
          fetchBalanceOf(publicKey!, source),
          fetchTokensByOwner(publicKey!, source, 0, 100),
        ]);
        if (!cancelled) {
          setBalance(bal);
          setTokenIds(ids);
        }
      } catch {
        if (!cancelled) setBalance(null);
      } finally {
        if (!cancelled) setBalanceLoading(false);
      }
    }

    load();
    return () => { cancelled = true; };
  }, [publicKey, source]);

  async function handleRetire(e: React.FormEvent) {
    e.preventDefault();
    if (!publicKey || !selectedPolygon) return;
    setRetiring(true);
    setRetireError(null);

    try {
      const qty = parseInt(retireQty, 10);
      if (isNaN(qty) || qty < 1) throw new Error("Invalid quantity");
      if (qty > tokenIds.length) {
        throw new Error(`You only hold ${tokenIds.length} BDC tokens`);
      }

      const idsToRetire = tokenIds.slice(0, qty);
      const result = await retireCredits(
        publicKey,
        idsToRetire,
        selectedPolygon.id,
        retirePurpose || "Corporate biodiversity offsetting",
        signTx
      );

      setRetirements((prev) => [
        {
          hash: result.hash,
          url: result.explorerUrl,
          polygon: selectedPolygon.name,
          credits: qty,
          date: new Date().toISOString().slice(0, 10),
        },
        ...prev,
      ]);

      setRetireQty("");
      setRetirePurpose("");
      // Refresh balance
      const [newBal, newIds] = await Promise.all([
        fetchBalanceOf(publicKey, source),
        fetchTokensByOwner(publicKey, source, 0, 100),
      ]);
      setBalance(newBal);
      setTokenIds(newIds);
    } catch (err: unknown) {
      setRetireError(err instanceof Error ? err.message : String(err));
    } finally {
      setRetiring(false);
    }
  }

  async function handleVerifyClaim() {
    setVerifying(true);
    setVerifyResult(null);
    try {
      const rpc = getRpc();
      // Attempt to fetch the retirement receipt via the contract read.
      // We simulate a call to retirement::get_receipt with the provided hash.
      // If the contract returns data, the claim is verified; if it panics, not found.
      const cleanId = claimId.trim();
      if (!cleanId) { setVerifyResult("not-found"); return; }

      const { Contract, TransactionBuilder, BASE_FEE, xdr } =
        await import("@stellar/stellar-sdk");
      const account = await rpc.getAccount(READ_SOURCE);
      const contract = new Contract(CONTRACT_IDS.retirement);
      const bytes = Buffer.from(cleanId.replace(/^0x/, ""), "hex");
      const tx = new TransactionBuilder(account, {
        fee: BASE_FEE,
        networkPassphrase: "Test SDF Network ; September 2015",
      })
        .addOperation(contract.call("get_receipt", xdr.ScVal.scvBytes(bytes)))
        .setTimeout(300)
        .build();

      const { rpc: SorobanRpc } = await import("@stellar/stellar-sdk");
      const sim = await rpc.simulateTransaction(tx);
      setVerifyResult(
        SorobanRpc.Api.isSimulationSuccess(sim) && sim.result
          ? "verified"
          : "not-found"
      );
    } catch {
      setVerifyResult("not-found");
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div>
      <h2 style={{ marginTop: 0, marginBottom: 20, color: "#1a3a2a" }}>
        Portfolio
      </h2>

      {/* Holdings */}
      <div
        style={{
          display: "flex",
          gap: 16,
          marginBottom: 24,
          flexWrap: "wrap",
        }}
      >
        <div
          style={{
            background: "#fff",
            borderRadius: 10,
            padding: "18px 20px",
            boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
            flex: "1 1 200px",
          }}
        >
          <div style={{ fontSize: 13, color: "#888", marginBottom: 4 }}>
            BDC Holdings
          </div>
          <div
            style={{
              fontSize: 26,
              fontWeight: 700,
              color: balanceLoading ? "#bbb" : "#1a3a2a",
            }}
          >
            {!connected
              ? "—"
              : balanceLoading
              ? "…"
              : (balance ?? 0).toLocaleString()}
          </div>
          {!connected && (
            <div style={{ fontSize: 12, color: "#aaa", marginTop: 4 }}>
              Connect wallet to view
            </div>
          )}
        </div>

        <div
          style={{
            background: "#fff",
            borderRadius: 10,
            padding: "18px 20px",
            boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
            flex: "1 1 200px",
          }}
        >
          <div style={{ fontSize: 13, color: "#888", marginBottom: 4 }}>
            Retired (this session)
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, color: "#1a3a2a" }}>
            {retirements.reduce((s, r) => s + r.credits, 0).toLocaleString()}
          </div>
        </div>
      </div>

      {/* Map */}
      <div style={{ marginBottom: 24 }}>
        <PolygonMap
          polygons={polygons}
          height={300}
          onPolygonClick={(p) => setSelectedPolygon(p)}
        />
        <p style={{ fontSize: 12, color: "#888", margin: "6px 0 0" }}>
          Click a polygon to select it for retirement
        </p>
      </div>

      {/* Retire credits form */}
      <div
        style={{
          background: "#fff",
          borderRadius: 10,
          padding: 20,
          boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
          marginBottom: 24,
        }}
      >
        <h3 style={{ margin: "0 0 16px", fontSize: 16, color: "#1a3a2a" }}>
          Retire Credits
        </h3>

        {!connected ? (
          <p style={{ color: "#888", fontSize: 14 }}>
            Connect a wallet to retire credits.
          </p>
        ) : (balance ?? 0) === 0 && !balanceLoading ? (
          <p style={{ color: "#888", fontSize: 14 }}>
            Your wallet holds no BDC tokens. Credits are minted after MRV surveys
            are approved in the Governance tab.
          </p>
        ) : (
          <form onSubmit={handleRetire}>
            <div style={{ marginBottom: 12 }}>
              <label
                style={{ display: "block", fontSize: 13, color: "#888", marginBottom: 4 }}
              >
                Polygon (click map to select)
              </label>
              <div
                style={{
                  padding: "8px 12px",
                  border: "1px solid #ccc",
                  borderRadius: 6,
                  fontSize: 14,
                  background: selectedPolygon ? "#f0f7f3" : "#f9f9f9",
                  color: selectedPolygon ? "#1a3a2a" : "#aaa",
                }}
              >
                {selectedPolygon ? selectedPolygon.name : "No polygon selected"}
              </div>
            </div>

            <div
              style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}
            >
              <div>
                <label
                  style={{
                    display: "block",
                    fontSize: 13,
                    color: "#888",
                    marginBottom: 4,
                  }}
                >
                  Credits to retire
                </label>
                <input
                  type="number"
                  min="1"
                  max={balance ?? 1}
                  value={retireQty}
                  onChange={(e) => setRetireQty(e.target.value)}
                  required
                  style={{
                    padding: "8px 12px",
                    borderRadius: 6,
                    border: "1px solid #ccc",
                    fontSize: 14,
                    width: 120,
                  }}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label
                  style={{
                    display: "block",
                    fontSize: 13,
                    color: "#888",
                    marginBottom: 4,
                  }}
                >
                  Purpose (optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Corporate net-zero 2026"
                  value={retirePurpose}
                  onChange={(e) => setRetirePurpose(e.target.value)}
                  style={{
                    padding: "8px 12px",
                    borderRadius: 6,
                    border: "1px solid #ccc",
                    fontSize: 14,
                    width: "100%",
                  }}
                />
              </div>
              <button
                type="submit"
                disabled={retiring || !selectedPolygon}
                style={{
                  background: "#1a3a2a",
                  color: "#fff",
                  border: "none",
                  borderRadius: 8,
                  padding: "9px 24px",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: retiring || !selectedPolygon ? "not-allowed" : "pointer",
                  opacity: !selectedPolygon ? 0.5 : 1,
                }}
              >
                {retiring ? "Retiring…" : "Retire Credits"}
              </button>
            </div>
          </form>
        )}

        {retireError && (
          <div
            style={{
              marginTop: 12,
              padding: "10px 14px",
              background: "#fce8e6",
              borderRadius: 6,
              color: "#c5221f",
              fontSize: 14,
            }}
          >
            ✗ {retireError}
          </div>
        )}
      </div>

      {/* Retirement history */}
      <div
        style={{
          background: "#fff",
          borderRadius: 10,
          padding: 20,
          boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
          marginBottom: 24,
        }}
      >
        <h3 style={{ margin: "0 0 12px", fontSize: 16, color: "#1a3a2a" }}>
          Retirement History (this session)
        </h3>
        {retirements.length === 0 ? (
          <p style={{ color: "#aaa", fontSize: 14 }}>No retirements yet.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ textAlign: "left", color: "#888", fontSize: 13 }}>
                <th style={{ padding: "6px 8px" }}>Tx Hash</th>
                <th style={{ padding: "6px 8px" }}>Polygon</th>
                <th style={{ padding: "6px 8px" }}>Credits</th>
                <th style={{ padding: "6px 8px" }}>Date</th>
              </tr>
            </thead>
            <tbody>
              {retirements.map((r) => (
                <tr key={r.hash} style={{ borderTop: "1px solid #f0f0f0" }}>
                  <td
                    style={{
                      padding: "10px 8px",
                      fontSize: 13,
                      fontFamily: "monospace",
                    }}
                  >
                    <a
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: "#1a3a2a" }}
                    >
                      {r.hash.slice(0, 8)}…{r.hash.slice(-6)} ↗
                    </a>
                  </td>
                  <td style={{ padding: "10px 8px", fontSize: 14 }}>
                    {r.polygon}
                  </td>
                  <td style={{ padding: "10px 8px", fontSize: 14 }}>
                    {r.credits}
                  </td>
                  <td style={{ padding: "10px 8px", fontSize: 14, color: "#888" }}>
                    {r.date}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Claim verification */}
      <div
        style={{
          background: "#fff",
          borderRadius: 10,
          padding: 20,
          boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
        }}
      >
        <h3 style={{ margin: "0 0 12px", fontSize: 16, color: "#1a3a2a" }}>
          On-Chain Claim Verification
        </h3>
        <p style={{ fontSize: 13, color: "#666", margin: "0 0 12px" }}>
          Enter a retirement receipt ID (hex, 32 bytes) to verify it exists
          on-chain in the{" "}
          <a
            href={contractLink(CONTRACT_IDS.retirement)}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#1a3a2a" }}
          >
            retirement contract ↗
          </a>
          .
        </p>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            type="text"
            placeholder="e.g. a1b2c3…64 hex chars"
            value={claimId}
            onChange={(e) => {
              setClaimId(e.target.value);
              setVerifyResult(null);
            }}
            style={{
              flex: 1,
              padding: "8px 12px",
              borderRadius: 6,
              border: "1px solid #ccc",
              fontSize: 14,
              fontFamily: "monospace",
            }}
          />
          <button
            onClick={handleVerifyClaim}
            disabled={verifying || !claimId.trim()}
            style={{
              padding: "8px 20px",
              borderRadius: 6,
              border: "none",
              background: "#1a3a2a",
              color: "#fff",
              fontSize: 14,
              fontWeight: 600,
              cursor: verifying || !claimId.trim() ? "not-allowed" : "pointer",
            }}
          >
            {verifying ? "Checking…" : "Verify"}
          </button>
        </div>

        {verifyResult && (
          <div
            style={{
              marginTop: 12,
              padding: "10px 14px",
              borderRadius: 6,
              background: verifyResult === "verified" ? "#e6f4ea" : "#fce8e6",
              color: verifyResult === "verified" ? "#1e7e34" : "#c5221f",
              fontSize: 14,
            }}
          >
            {verifyResult === "verified"
              ? "✓ Claim verified on-chain."
              : "✗ Receipt not found on-chain. Check the ID."}
          </div>
        )}
      </div>
    </div>
  );
}
