import { useEffect, useState, useCallback } from "react";
import { useSoroban } from "../hooks/useSoroban";
import { usePolygons, type HabitatPolygon } from "../hooks/usePolygons";
import PolygonMap from "../components/PolygonMap";
import {
  fetchBalanceOf,
  fetchTokensByOwner,
  fetchReceiptsByRetirer,
  fetchReceipt,
  retireCredits,
  bytesToHex,
  CONTRACT_IDS,
  contractLink,
  type RetirementReceipt,
} from "../lib/contracts";

const READ_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";

export default function PortfolioPage() {
  const { connected, publicKey, signTx } = useSoroban();
  const { polygons } = usePolygons();

  const [balance, setBalance] = useState<number | null>(null);
  const [tokenIds, setTokenIds] = useState<number[]>([]);
  const [balanceLoading, setBalanceLoading] = useState(false);

  // Retire form
  const [selectedPolygon, setSelectedPolygon] = useState<HabitatPolygon | null>(
    null
  );
  const [retireQty, setRetireQty] = useState("");
  const [retirePurpose, setRetirePurpose] = useState("");
  const [retiring, setRetiring] = useState(false);
  const [retireError, setRetireError] = useState<string | null>(null);
  const [retireSuccess, setRetireSuccess] = useState<{
    receiptId: string;
    txUrl: string;
  } | null>(null);

  // On-chain retirement history
  const [receipts, setReceipts] = useState<RetirementReceipt[]>([]);
  const [receiptsLoading, setReceiptsLoading] = useState(false);

  // Claim verification
  const [claimId, setClaimId] = useState("");
  const [verifiedReceipt, setVerifiedReceipt] =
    useState<RetirementReceipt | null>(null);
  const [verifyStatus, setVerifyStatus] = useState<
    "verified" | "not-found" | null
  >(null);
  const [verifying, setVerifying] = useState(false);

  const source = publicKey ?? READ_SOURCE;

  const loadPortfolio = useCallback(async () => {
    if (!publicKey) {
      setBalance(null);
      setTokenIds([]);
      setReceipts([]);
      return;
    }
    setBalanceLoading(true);
    setReceiptsLoading(true);
    try {
      const [bal, ids, receiptIds] = await Promise.all([
        fetchBalanceOf(publicKey, source),
        fetchTokensByOwner(publicKey, source, 0, 100),
        fetchReceiptsByRetirer(publicKey, source),
      ]);
      setBalance(bal);
      setTokenIds(ids);

      const loaded = await Promise.all(
        receiptIds.map((rid) => fetchReceipt(rid, source))
      );
      setReceipts(
        loaded.filter((r): r is RetirementReceipt => r !== null).reverse()
      );
    } catch {
      setBalance(null);
    } finally {
      setBalanceLoading(false);
      setReceiptsLoading(false);
    }
  }, [publicKey, source]);

  useEffect(() => {
    loadPortfolio();
  }, [loadPortfolio]);

  async function handleRetire(e: React.FormEvent) {
    e.preventDefault();
    if (!publicKey || !selectedPolygon) return;
    setRetiring(true);
    setRetireError(null);
    setRetireSuccess(null);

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

      let receiptId = "";
      if (result.returnValue) {
        receiptId = bytesToHex(
          Uint8Array.from(result.returnValue as ArrayLike<number>)
        );
      }

      setRetireSuccess({ receiptId, txUrl: result.explorerUrl });
      if (receiptId) {
        setClaimId(receiptId);
      }
      setRetireQty("");
      setRetirePurpose("");
      await loadPortfolio();
    } catch (err: unknown) {
      setRetireError(err instanceof Error ? err.message : String(err));
    } finally {
      setRetiring(false);
    }
  }

  async function verifyReceiptById(idToCheck: string) {
    const cleanId = idToCheck.trim().replace(/^0x/i, "");
    if (!cleanId) {
      setVerifyStatus("not-found");
      setVerifiedReceipt(null);
      return;
    }
    setVerifying(true);
    setVerifyStatus(null);
    setVerifiedReceipt(null);
    try {
      const receipt = await fetchReceipt(cleanId, source);
      if (receipt) {
        setVerifiedReceipt(receipt);
        setVerifyStatus("verified");
      } else {
        setVerifyStatus("not-found");
      }
    } catch {
      setVerifyStatus("not-found");
    } finally {
      setVerifying(false);
    }
  }

  function polygonNameForId(hex: string): string {
    const found = polygons.find((p) => p.id === hex);
    return found ? found.name : `${hex.slice(0, 8)}…`;
  }

  const totalRetiredByUser = receipts.reduce(
    (s, r) => s + r.total_credits,
    0
  );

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
            Retired (On-Chain)
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, color: "#1a3a2a" }}>
            {!connected
              ? "—"
              : receiptsLoading
              ? "…"
              : totalRetiredByUser.toLocaleString()}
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
                style={{
                  display: "block",
                  fontSize: 13,
                  color: "#888",
                  marginBottom: 4,
                }}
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
              style={{
                display: "flex",
                gap: 12,
                flexWrap: "wrap",
                alignItems: "flex-end",
              }}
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
                  cursor:
                    retiring || !selectedPolygon ? "not-allowed" : "pointer",
                  opacity: !selectedPolygon ? 0.5 : 1,
                }}
              >
                {retiring ? "Retiring…" : "Retire Credits"}
              </button>
            </div>
          </form>
        )}

        {retireSuccess && (
          <div
            style={{
              marginTop: 12,
              padding: "10px 14px",
              background: "#e6f4ea",
              borderRadius: 6,
              color: "#1e7e34",
              fontSize: 14,
            }}
          >
            ✓ Credits retired!{" "}
            {retireSuccess.receiptId && (
              <>
                Receipt ID:{" "}
                <code style={{ fontSize: 12 }}>
                  {retireSuccess.receiptId}
                </code>{" "}
              </>
            )}
            <a
              href={retireSuccess.txUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              View tx ↗
            </a>
          </div>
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

      {/* On-chain retirement history */}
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
          On-Chain Retirement Receipts
        </h3>
        {!connected ? (
          <p style={{ color: "#aaa", fontSize: 14 }}>
            Connect a wallet to load your retirement receipts.
          </p>
        ) : receiptsLoading ? (
          <p style={{ color: "#aaa", fontSize: 14 }}>Loading receipts…</p>
        ) : receipts.length === 0 ? (
          <p style={{ color: "#aaa", fontSize: 14 }}>No retirements yet.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ textAlign: "left", color: "#888", fontSize: 13 }}>
                <th style={{ padding: "6px 8px" }}>Receipt ID</th>
                <th style={{ padding: "6px 8px" }}>Polygon</th>
                <th style={{ padding: "6px 8px" }}>Credits</th>
                <th style={{ padding: "6px 8px" }}>Purpose</th>
                <th style={{ padding: "6px 8px" }}>Date</th>
                <th style={{ padding: "6px 8px" }} />
              </tr>
            </thead>
            <tbody>
              {receipts.map((r) => (
                <tr
                  key={r.receipt_id}
                  style={{ borderTop: "1px solid #f0f0f0" }}
                >
                  <td
                    style={{
                      padding: "10px 8px",
                      fontSize: 12,
                      fontFamily: "monospace",
                    }}
                    title={r.receipt_id}
                  >
                    {r.receipt_id.slice(0, 10)}…{r.receipt_id.slice(-8)}
                  </td>
                  <td style={{ padding: "10px 8px", fontSize: 14 }}>
                    {polygonNameForId(r.polygon_id)}
                  </td>
                  <td style={{ padding: "10px 8px", fontSize: 14 }}>
                    {r.total_credits}
                  </td>
                  <td style={{ padding: "10px 8px", fontSize: 13, color: "#555" }}>
                    {r.purpose || "—"}
                  </td>
                  <td
                    style={{ padding: "10px 8px", fontSize: 13, color: "#888" }}
                  >
                    {new Date(r.timestamp * 1000).toISOString().slice(0, 10)}
                  </td>
                  <td style={{ padding: "10px 8px", textAlign: "right" }}>
                    <button
                      type="button"
                      onClick={() => {
                        setClaimId(r.receipt_id);
                        verifyReceiptById(r.receipt_id);
                      }}
                      style={{
                        background: "#f0f7f3",
                        border: "1px solid #c8e6c9",
                        borderRadius: 5,
                        padding: "4px 10px",
                        fontSize: 12,
                        color: "#1a3a2a",
                        cursor: "pointer",
                      }}
                    >
                      Verify
                    </button>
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
              setVerifyStatus(null);
              setVerifiedReceipt(null);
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
            onClick={() => verifyReceiptById(claimId)}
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

        {verifyStatus === "verified" && verifiedReceipt && (
          <div
            style={{
              marginTop: 12,
              padding: "12px 14px",
              borderRadius: 6,
              background: "#e6f4ea",
              color: "#1e7e34",
              fontSize: 13,
              lineHeight: 1.6,
            }}
          >
            <strong>✓ Claim verified on-chain</strong>
            <div>Retirer: <code>{verifiedReceipt.retirer}</code></div>
            <div>
              Polygon: {polygonNameForId(verifiedReceipt.polygon_id)} · Credits:{" "}
              <strong>{verifiedReceipt.total_credits}</strong>
            </div>
            <div>Purpose: {verifiedReceipt.purpose || "—"}</div>
            <div>
              Merkle Root: <code>{verifiedReceipt.merkle_root}</code>
            </div>
          </div>
        )}
        {verifyStatus === "not-found" && (
          <div
            style={{
              marginTop: 12,
              padding: "10px 14px",
              borderRadius: 6,
              background: "#fce8e6",
              color: "#c5221f",
              fontSize: 14,
            }}
          >
            ✗ Receipt not found on-chain. Check the ID.
          </div>
        )}
      </div>
    </div>
  );
}
