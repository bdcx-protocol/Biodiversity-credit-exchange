/**
 * GovernancePage.tsx — MRV → Approve → Mint flow for SCF reviewers.
 *
 * Shows the on-chain governance proposal state and allows an admin/stakeholder to:
 *   1. View proposal details (state, votes, credit qty).
 *   2. Vote to approve a proposal.
 *   3. Close a proposal once the voting deadline passes.
 *
 * The full Submit MRV → Propose path runs via scripts/seed-testnet.sh on the
 * backend; this page shows the resulting on-chain state and lets the reviewer
 * interact with governance.
 */
import { useEffect, useState } from "react";
import { useSoroban } from "../hooks/useSoroban";
import {
  CONTRACT_IDS,
  NETWORK_PASSPHRASE,
  contractLink,
  invokeContract,
  getRpc,
} from "../lib/contracts";
import {
  Contract,
  TransactionBuilder,
  BASE_FEE,
  xdr,
  nativeToScVal,
  scValToNative,
} from "@stellar/stellar-sdk";
import { rpc as SorobanRpc } from "@stellar/stellar-sdk";

const READ_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";

const PROPOSAL_STATES: Record<number, { label: string; color: string }> = {
  0: { label: "Draft", color: "#888" },
  1: { label: "Voting", color: "#f5a623" },
  2: { label: "Approved", color: "#2d7d46" },
  3: { label: "Rejected", color: "#c0392b" },
  4: { label: "Cancelled", color: "#888" },
};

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
  const account = await rpc.getAccount(source);
  const contract = new Contract(CONTRACT_IDS.approvalGov);

  // Fetch proposals 1–20 (stop at first 404)
  const results: ProposalSummary[] = [];
  for (let id = 1; id <= 20; id++) {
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
      if (!SorobanRpc.Api.isSimulationSuccess(sim) || !sim.result) break;
      const val = scValToNative(sim.result.retval) as Record<string, unknown>;
      results.push({
        proposal_id: Number(val["proposal_id"]),
        credit_qty: Number(val["credit_qty"]),
        state: Number(
          Object.values(val["state"] as Record<string, unknown>)[0] ?? 0
        ),
        weighted_total_approve: Number(val["weighted_total_approve"]),
        weighted_total_reject: Number(val["weighted_total_reject"]),
        voting_deadline: Number(val["voting_deadline"]),
        beneficiary: String(val["beneficiary"]),
        biome: Number(val["biome"]),
        vintage_year: Number(val["vintage_year"]),
      });
    } catch {
      break;
    }
  }
  return results;
}

export default function GovernancePage() {
  const { connected, publicKey, signTx } = useSoroban();
  const [proposals, setProposals] = useState<ProposalSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionTx, setActionTx] = useState<{ hash: string; url: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);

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

  useEffect(() => { loadProposals(); }, [publicKey]); // eslint-disable-line

  async function vote(proposalId: number, approve: boolean) {
    if (!publicKey) return;
    setActing(true);
    setActionTx(null);
    setActionError(null);
    try {
      // comment_hash: 32 zero bytes
      const commentHash = xdr.ScVal.scvBytes(Buffer.alloc(32));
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
      setActionTx({ hash: result.hash, url: result.explorerUrl });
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
      setActionTx({ hash: result.hash, url: result.explorerUrl });
      await loadProposals();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : String(e));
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
        Each MRV survey submission creates a governance proposal that stakeholders
        vote on. Approval triggers on-chain BDC token minting.{" "}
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
        <strong style={{ color: "#1a3a2a" }}>Mint → Approve → Trade → Retire flow:</strong>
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
          <p style={{ color: "#aaa", fontSize: 14 }}>Fetching proposals from Testnet…</p>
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
              const st = PROPOSAL_STATES[p.state] ?? { label: "Unknown", color: "#888" };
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
          ✓ Transaction submitted.{" "}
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
            <code style={{ background: "#f5f5f5", padding: "1px 5px", borderRadius: 3 }}>
              ./scripts/seed-testnet.sh
            </code>{" "}
            (requires the stellar CLI identity used for deployment)
          </li>
          <li>
            <strong>Vote on a proposal</strong> — come back here and vote Approve
            on the generated proposal (admin is registered as lead ecologist with
            weight 4; the min threshold is 6, so a single admin vote won't meet
            threshold — register additional stakeholders via the CLI to reach
            threshold or lower it)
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
