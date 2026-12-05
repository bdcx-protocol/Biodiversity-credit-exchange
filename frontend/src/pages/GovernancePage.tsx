/**
 * GovernancePage.tsx — MRV → Approve → Mint flow & Admin polygon registration.
 */
import { useEffect, useState } from "react";
import { useSoroban } from "../hooks/useSoroban";
import {
  CONTRACT_IDS,
  NETWORK_PASSPHRASE,
  contractLink,
  invokeContract,
  fetchProposalCount,
  vetoProposal,
  registerPolygon,
  scvBytes,
  zeroBytes32,
  getRpc,
} from "../lib/contracts";
import {
  Account,
  Contract,
  TransactionBuilder,
  BASE_FEE,
  nativeToScVal,
  scValToNative,
  rpc as SorobanRpc,
} from "@stellar/stellar-sdk";

const READ_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";

const PROPOSAL_STATES: Record<number, { label: string; color: string }> = {
  0: { label: "Draft", color: "#888" },
  1: { label: "Voting", color: "#f5a623" },
  2: { label: "Approved", color: "#2d7d46" },
  3: { label: "Rejected", color: "#c0392b" },
  4: { label: "Cancelled", color: "#888" },
};

const STATE_NAME_TO_CODE: Record<string, number> = {
  Draft: 0,
  Voting: 1,
  Approved: 2,
  Rejected: 3,
  Cancelled: 4,
};

function parseProposalState(raw: unknown): number {
  if (typeof raw === "number") return raw;
  if (typeof raw === "bigint") return Number(raw);
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    return STATE_NAME_TO_CODE[raw[0]] ?? 0;
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const key = Object.keys(obj)[0];
    if (key && key in STATE_NAME_TO_CODE) return STATE_NAME_TO_CODE[key];
    const firstVal = Object.values(obj)[0];
    if (typeof firstVal === "number") return firstVal;
  }
  return 0;
}

interface ProposalSummary {
  proposal_id: number;
  credit_qty: number;
  state: number;
  weighted_total_approve: number;
  weighted_total_reject: number;
  voting_deadline: number;
  beneficiary: string;
  biome: number;
  vintage_year: number;
}

async function fetchProposals(source: string): Promise<ProposalSummary[]> {
  const rpc = getRpc();
  const count = await fetchProposalCount(source);
  const limit = count > 0 ? count : 20;
  const account = new Account(source, "0");
  const contract = new Contract(CONTRACT_IDS.approvalGov);

  const results: ProposalSummary[] = [];
  for (let id = 1; id <= limit; id++) {
    try {
      const tx = new TransactionBuilder(account, {
        fee: BASE_FEE,
        networkPassphrase: NETWORK_PASSPHRASE,
      })
        .addOperation(
          contract.call("get_proposal", nativeToScVal(id, { type: "u64" }))
        )
        .setTimeout(300)
        .build();

      const sim = await rpc.simulateTransaction(tx);
      if (!SorobanRpc.Api.isSimulationSuccess(sim) || !sim.result) {
        if (count === 0) break;
        continue;
      }
      const val = scValToNative(sim.result.retval) as Record<string, unknown>;
      results.push({
        proposal_id: Number(val["proposal_id"]),
        credit_qty: Number(val["credit_qty"]),
        state: parseProposalState(val["state"]),
        weighted_total_approve: Number(val["weighted_total_approve"]),
        weighted_total_reject: Number(val["weighted_total_reject"]),
        voting_deadline: Number(val["voting_deadline"]),
        beneficiary: String(val["beneficiary"]),
        biome: Number(val["biome"]),
        vintage_year: Number(val["vintage_year"]),
      });
    } catch {
      if (count === 0) break;
    }
  }
  return results;
}

export default function GovernancePage() {
  const { connected, publicKey, signTx } = useSoroban();
  const [proposals, setProposals] = useState<ProposalSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionTx, setActionTx] = useState<{
    message: string;
    hash: string;
    url: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);

  // Admin polygon registration collapsible state
  const [showAdminPoly, setShowAdminPoly] = useState(false);
  const [polySlug, setPolySlug] = useState("");
  const [polyCid, setPolyCid] = useState("");
  const [polyArea, setPolyArea] = useState("1000");
  const [polyBiome, setPolyBiome] = useState("0");
  const [polyCountry, setPolyCountry] = useState("BR");
  const [minLat, setMinLat] = useState("-5.0");
  const [maxLat, setMaxLat] = useState("-4.0");
  const [minLon, setMinLon] = useState("-62.0");
  const [maxLon, setMaxLon] = useState("-61.0");

  const source = publicKey ?? READ_SOURCE;

  async function loadProposals() {
    setLoading(true);
    try {
      const ps = await fetchProposals(source);
      setProposals(ps);
    } catch {
      setProposals([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProposals();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicKey]);

  async function vote(proposalId: number, approve: boolean) {
    if (!publicKey) return;
    setActing(true);
    setActionTx(null);
    setActionError(null);
    try {
      const commentHash = scvBytes(zeroBytes32());
      const result = await invokeContract(
        CONTRACT_IDS.approvalGov,
        "vote",
        [
          nativeToScVal(publicKey, { type: "address" }),
          nativeToScVal(proposalId, { type: "u64" }),
          nativeToScVal(approve, { type: "bool" }),
          commentHash,
        ],
        publicKey,
        signTx
      );
      setActionTx({
        message: "Vote submitted.",
        hash: result.hash,
        url: result.explorerUrl,
      });
      await loadProposals();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setActing(false);
    }
  }

  async function veto(proposalId: number) {
    if (!publicKey) return;
    setActing(true);
    setActionTx(null);
    setActionError(null);
    try {
      const result = await vetoProposal(publicKey, proposalId, signTx);
      setActionTx({
        message: `Community veto applied to Proposal #${proposalId}.`,
        hash: result.hash,
        url: result.explorerUrl,
      });
      await loadProposals();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setActing(false);
    }
  }

  async function closeProposal(proposalId: number) {
    if (!publicKey) return;
    setActing(true);
    setActionTx(null);
    setActionError(null);
    try {
      const result = await invokeContract(
        CONTRACT_IDS.approvalGov,
        "close_proposal",
        [
          nativeToScVal(publicKey, { type: "address" }),
          nativeToScVal(proposalId, { type: "u64" }),
        ],
        publicKey,
        signTx
      );
      setActionTx({
        message: `Proposal #${proposalId} closed.`,
        hash: result.hash,
        url: result.explorerUrl,
      });
      await loadProposals();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setActing(false);
    }
  }

  async function handleRegisterPolygon(e: React.FormEvent) {
    e.preventDefault();
    if (!publicKey) return;
    setActing(true);
    setActionTx(null);
    setActionError(null);
    try {
      const result = await registerPolygon(
        publicKey,
        {
          polygonIdSlug: polySlug.trim(),
          geometryCid: polyCid.trim() || "bafybeibdcxdefault",
          minLat: parseFloat(minLat),
          maxLat: parseFloat(maxLat),
          minLon: parseFloat(minLon),
          maxLon: parseFloat(maxLon),
          areaHa: parseInt(polyArea, 10),
          biome: parseInt(polyBiome, 10),
          countryCode: polyCountry,
        },
        signTx
      );
      setActionTx({
        message: `Polygon "${polySlug.trim()}" registered on-chain.`,
        hash: result.hash,
        url: result.explorerUrl,
      });
      setPolySlug("");
      setPolyCid("");
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setActing(false);
    }
  }

  const now = Math.floor(Date.now() / 1000);

  return (
    <div>
      <h2 style={{ marginTop: 0, marginBottom: 8, color: "#1a3a2a" }}>
        Governance / MRV Flow
      </h2>
      <p style={{ margin: "0 0 20px", fontSize: 14, color: "#666" }}>
        Each MRV survey submission creates a governance proposal that
        stakeholders vote on. Approval triggers on-chain BDC token minting.{" "}
        <a
          href={contractLink(CONTRACT_IDS.approvalGov)}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: "#1a3a2a" }}
        >
          View approval-gov contract ↗
        </a>
      </p>

      {/* Flow diagram */}
      <div
        style={{
          background: "#f0f7f3",
          border: "1px solid #c8e6c9",
          borderRadius: 10,
          padding: "16px 20px",
          marginBottom: 24,
          fontSize: 14,
        }}
      >
        <strong style={{ color: "#1a3a2a" }}>
          Mint → Approve → Trade → Retire flow:
        </strong>
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            marginTop: 10,
            flexWrap: "wrap",
          }}
        >
          {[
            "1. Register polygon (MRV oracle)",
            "→",
            "2. Submit survey (MRV oracle)",
            "→",
            "3. Proposal created (approval-gov)",
            "→",
            "4. Stakeholders vote",
            "→",
            "5. BDC tokens minted (bdc-token)",
            "→",
            "6. Trade on marketplace",
            "→",
            "7. Retire credits (retirement)",
          ].map((step, i) =>
            step === "→" ? (
              <span key={i} style={{ color: "#2d7d46", fontWeight: 700 }}>
                {step}
              </span>
            ) : (
              <span
                key={i}
                style={{
                  background: "#fff",
                  border: "1px solid #c8e6c9",
                  borderRadius: 6,
                  padding: "4px 10px",
                  fontSize: 12,
                  color: "#1a3a2a",
                }}
              >
                {step}
              </span>
            )
          )}
        </div>
      </div>

      {/* Proposal list */}
      <div
        style={{
          background: "#fff",
          borderRadius: 10,
          padding: 20,
          boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
          marginBottom: 20,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 16,
          }}
        >
          <h3 style={{ margin: 0, fontSize: 16, color: "#1a3a2a" }}>
            On-Chain Proposals
          </h3>
          <button
            onClick={loadProposals}
            disabled={loading}
            style={{
              background: "#f5f5f5",
              border: "1px solid #ddd",
              borderRadius: 6,
              padding: "6px 14px",
              cursor: loading ? "not-allowed" : "pointer",
              fontSize: 13,
            }}
          >
            {loading ? "Loading…" : "↻ Refresh"}
          </button>
        </div>

        {loading ? (
          <p style={{ color: "#aaa", fontSize: 14 }}>
            Fetching proposals from Testnet…
          </p>
        ) : proposals.length === 0 ? (
          <div>
            <p style={{ color: "#aaa", fontSize: 14 }}>
              No proposals found on-chain yet.
            </p>
            <p style={{ fontSize: 13, color: "#888", marginTop: 8 }}>
              Run{" "}
              <code
                style={{
                  background: "#f5f5f5",
                  padding: "2px 6px",
                  borderRadius: 4,
                }}
              >
                ./scripts/seed-testnet.sh
              </code>{" "}
              to submit a sample MRV survey and create an initial proposal.
            </p>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {proposals.map((p) => {
              const st = PROPOSAL_STATES[p.state] ?? {
                label: "Unknown",
                color: "#888",
              };
              const deadline = new Date(p.voting_deadline * 1000);
              const expired = now > p.voting_deadline;
              return (
                <div
                  key={p.proposal_id}
                  style={{
                    border: "1px solid #e8e8e8",
                    borderRadius: 8,
                    padding: 16,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <div>
                      <span
                        style={{
                          fontWeight: 700,
                          fontSize: 15,
                          color: "#1a3a2a",
                        }}
                      >
                        Proposal #{p.proposal_id}
                      </span>
                      <span
                        style={{
                          marginLeft: 10,
                          background: st.color,
                          color: "#fff",
                          fontSize: 11,
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: 4,
                        }}
                      >
                        {st.label}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, color: "#888" }}>
                      Deadline: {deadline.toLocaleString()}{" "}
                      {expired ? "(expired)" : ""}
                    </div>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      gap: 24,
                      marginTop: 10,
                      flexWrap: "wrap",
                      fontSize: 14,
                    }}
                  >
                    <div>
                      <span style={{ color: "#888" }}>Credits: </span>
                      <strong>{p.credit_qty.toLocaleString()}</strong>
                    </div>
                    <div>
                      <span style={{ color: "#888" }}>Vintage: </span>
                      {p.vintage_year}
                    </div>
                    <div>
                      <span style={{ color: "#888" }}>Approve weight: </span>
                      <strong style={{ color: "#2d7d46" }}>
                        {p.weighted_total_approve}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: "#888" }}>Reject weight: </span>
                      <strong style={{ color: "#c0392b" }}>
                        {p.weighted_total_reject}
                      </strong>
                    </div>
                  </div>

                  {/* Actions */}
                  {connected && p.state === 1 /* Voting */ && (
                    <div
                      style={{
                        marginTop: 12,
                        display: "flex",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <button
                        onClick={() => vote(p.proposal_id, true)}
                        disabled={acting}
                        style={{
                          background: "#2d7d46",
                          color: "#fff",
                          border: "none",
                          borderRadius: 6,
                          padding: "7px 18px",
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: acting ? "not-allowed" : "pointer",
                        }}
                      >
                        ✓ Vote Approve
                      </button>
                      <button
                        onClick={() => vote(p.proposal_id, false)}
                        disabled={acting}
                        style={{
                          background: "#c0392b",
                          color: "#fff",
                          border: "none",
                          borderRadius: 6,
                          padding: "7px 18px",
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: acting ? "not-allowed" : "pointer",
                        }}
                      >
                        ✗ Vote Reject
                      </button>
                      <button
                        onClick={() => veto(p.proposal_id)}
                        disabled={acting}
                        style={{
                          background: "#fff",
                          color: "#c0392b",
                          border: "1px solid #c0392b",
                          borderRadius: 6,
                          padding: "7px 18px",
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: acting ? "not-allowed" : "pointer",
                        }}
                        title="Requires stakeholder with community veto power"
                      >
                        ⚠ Community Veto
                      </button>
                      {(expired || publicKey != null) && (
                        <button
                          onClick={() => closeProposal(p.proposal_id)}
                          disabled={acting}
                          style={{
                            background: "#f5f5f5",
                            color: "#555",
                            border: "1px solid #ccc",
                            borderRadius: 6,
                            padding: "7px 18px",
                            fontSize: 13,
                            cursor: acting ? "not-allowed" : "pointer",
                          }}
                        >
                          Close Proposal
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Tx feedback */}
      {actionTx && (
        <div
          style={{
            padding: "12px 16px",
            background: "#e6f4ea",
            borderRadius: 8,
            fontSize: 14,
            color: "#1e7e34",
            marginBottom: 12,
          }}
        >
          ✓ {actionTx.message}{" "}
          <a href={actionTx.url} target="_blank" rel="noopener noreferrer">
            View on Stellar Expert ↗
          </a>
        </div>
      )}
      {actionError && (
        <div
          style={{
            padding: "12px 16px",
            background: "#fce8e6",
            borderRadius: 8,
            fontSize: 14,
            color: "#c5221f",
            marginBottom: 12,
          }}
        >
          ✗ {actionError}
        </div>
      )}

      {/* Admin: Register Habitat Polygon */}
      <div
        style={{
          background: "#fff",
          borderRadius: 10,
          padding: 20,
          boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
          marginBottom: 20,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <h3 style={{ margin: 0, fontSize: 16, color: "#1a3a2a" }}>
            Admin: Register Habitat Polygon
          </h3>
          <button
            type="button"
            onClick={() => setShowAdminPoly((s) => !s)}
            style={{
              background: "#f5f5f5",
              border: "1px solid #ddd",
              borderRadius: 6,
              padding: "5px 12px",
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {showAdminPoly ? "Hide" : "Show Form"}
          </button>
        </div>

        {showAdminPoly && (
          <form onSubmit={handleRegisterPolygon} style={{ marginTop: 16 }}>
            {!connected ? (
              <p style={{ color: "#888", fontSize: 14 }}>
                Connect the MRV Oracle admin wallet to register a polygon.
              </p>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                  gap: 12,
                }}
              >
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "#888" }}>
                    Polygon Slug ID
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. borneo-peat-01"
                    value={polySlug}
                    onChange={(e) => setPolySlug(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "7px 10px",
                      borderRadius: 6,
                      border: "1px solid #ccc",
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "#888" }}>
                    Geometry IPFS CID
                  </label>
                  <input
                    type="text"
                    placeholder="bafybei..."
                    value={polyCid}
                    onChange={(e) => setPolyCid(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "7px 10px",
                      borderRadius: 6,
                      border: "1px solid #ccc",
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "#888" }}>
                    Area (ha)
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={polyArea}
                    onChange={(e) => setPolyArea(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "7px 10px",
                      borderRadius: 6,
                      border: "1px solid #ccc",
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "#888" }}>
                    Biome
                  </label>
                  <select
                    value={polyBiome}
                    onChange={(e) => setPolyBiome(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "7px 10px",
                      borderRadius: 6,
                      border: "1px solid #ccc",
                    }}
                  >
                    <option value="0">Tropical Forest</option>
                    <option value="1">Temperate Forest</option>
                    <option value="2">Grassland</option>
                    <option value="3">Wetland</option>
                    <option value="4">Mangrove</option>
                    <option value="5">Coral Reef</option>
                    <option value="6">Other</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "#888" }}>
                    Country (ISO-2)
                  </label>
                  <input
                    type="text"
                    maxLength={2}
                    required
                    value={polyCountry}
                    onChange={(e) => setPolyCountry(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "7px 10px",
                      borderRadius: 6,
                      border: "1px solid #ccc",
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "#888" }}>
                    Min Lat
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    required
                    value={minLat}
                    onChange={(e) => setMinLat(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "7px 10px",
                      borderRadius: 6,
                      border: "1px solid #ccc",
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "#888" }}>
                    Max Lat
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    required
                    value={maxLat}
                    onChange={(e) => setMaxLat(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "7px 10px",
                      borderRadius: 6,
                      border: "1px solid #ccc",
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "#888" }}>
                    Min Lon
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    required
                    value={minLon}
                    onChange={(e) => setMinLon(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "7px 10px",
                      borderRadius: 6,
                      border: "1px solid #ccc",
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "#888" }}>
                    Max Lon
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    required
                    value={maxLon}
                    onChange={(e) => setMaxLon(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "7px 10px",
                      borderRadius: 6,
                      border: "1px solid #ccc",
                    }}
                  />
                </div>
                <div style={{ display: "flex", alignItems: "flex-end" }}>
                  <button
                    type="submit"
                    disabled={acting || !polySlug.trim()}
                    style={{
                      background: "#1a3a2a",
                      color: "#fff",
                      border: "none",
                      borderRadius: 6,
                      padding: "8px 18px",
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: acting ? "not-allowed" : "pointer",
                    }}
                  >
                    {acting ? "Submitting…" : "Register Polygon"}
                  </button>
                </div>
              </div>
            )}
          </form>
        )}
      </div>

      {/* Instructions for reviewer */}
      <div
        style={{
          background: "#fff",
          borderRadius: 10,
          padding: 20,
          boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
        }}
      >
        <h3 style={{ margin: "0 0 12px", fontSize: 16, color: "#1a3a2a" }}>
          SCF Reviewer: Demo Walkthrough
        </h3>
        <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 2, fontSize: 14 }}>
          <li>
            <strong>Get testnet XLM</strong> — click "Get Testnet XLM ↗" in the
            header or visit{" "}
            <a
              href="https://friendbot.stellar.org"
              target="_blank"
              rel="noopener noreferrer"
            >
              friendbot.stellar.org
            </a>
          </li>
          <li>
            <strong>Connect Freighter</strong> — click "Connect Wallet" →
            switch Freighter to Testnet network
          </li>
          <li>
            <strong>Seed data</strong> — run{" "}
            <code
              style={{
                background: "#f5f5f5",
                padding: "1px 5px",
                borderRadius: 3,
              }}
            >
              ./scripts/seed-testnet.sh
            </code>{" "}
            (requires the stellar CLI identity used for deployment)
          </li>
          <li>
            <strong>Vote on a proposal</strong> — come back here and vote Approve
            on the generated proposal (admin is registered as lead ecologist
            with weight 4; the min threshold is 6, so a single admin vote won't
            meet threshold — register additional stakeholders via the CLI to
            reach threshold or lower it)
          </li>
          <li>
            <strong>Trade</strong> — go to Marketplace and place a Buy or Sell
            order once BDC tokens are minted
          </li>
          <li>
            <strong>Retire</strong> — go to Portfolio, click a polygon on the
            map, and retire credits to generate an on-chain receipt
          </li>
        </ol>
      </div>
    </div>
  );
}
