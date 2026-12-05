/**
 * contracts.ts — typed Soroban contract client for all 5 BDCX contracts.
 *
 * Uses @stellar/stellar-sdk rpc.Server to simulate, sign, and submit transactions.
 * Every write function returns a TxResult with the tx hash and a Stellar Expert link.
 */
import {
  Contract,
  rpc as SorobanRpc,
  Transaction,
  TransactionBuilder,
  xdr,
  Address,
  nativeToScVal,
  scValToNative,
  BASE_FEE,
} from "@stellar/stellar-sdk";

// ── Environment ──────────────────────────────────────────────────────────────
export const NETWORK = import.meta.env.VITE_NETWORK ?? "testnet";
export const RPC_URL =
  import.meta.env.VITE_RPC_URL ?? "https://soroban-testnet.stellar.org";
export const NETWORK_PASSPHRASE =
  import.meta.env.VITE_NETWORK_PASSPHRASE ??
  "Test SDF Network ; September 2015";

export const CONTRACT_IDS = {
  bdcToken: import.meta.env.VITE_CONTRACT_BDC_TOKEN ?? "",
  mrvOracle: import.meta.env.VITE_CONTRACT_MRV_ORACLE ?? "",
  approvalGov: import.meta.env.VITE_CONTRACT_APPROVAL_GOV ?? "",
  retirement: import.meta.env.VITE_CONTRACT_RETIREMENT ?? "",
  marketplace: import.meta.env.VITE_CONTRACT_MARKETPLACE ?? "",
};

export const PAYMENT_TOKEN = import.meta.env.VITE_PAYMENT_TOKEN ?? "";

export const STELLAR_EXPERT_BASE = `https://stellar.expert/explorer/${NETWORK}`;

// ── RPC singleton ─────────────────────────────────────────────────────────────
let _rpc: SorobanRpc.Server | null = null;
export function getRpc(): SorobanRpc.Server {
  if (!_rpc) _rpc = new SorobanRpc.Server(RPC_URL, { allowHttp: false });
  return _rpc;
}

// ── Types ─────────────────────────────────────────────────────────────────────
export interface TxResult {
  hash: string;
  explorerUrl: string;
  returnValue?: unknown;
}

export interface OnChainPolygon {
  polygon_id: string; // hex
  bounding_box: { min_lat: number; max_lat: number; min_lon: number; max_lon: number };
  area_ha: number;
  biome: number;
  country: string;
  active: boolean;
  total_credits_minted: number;
  total_credits_retired: number;
  last_survey_timestamp: number | null;
}

export interface OnChainOrder {
  order_id: number;
  trader: string;
  side: "Buy" | "Sell";
  price: bigint;
  initial_qty: number;
  remaining_qty: number;
  timestamp: number;
  status: "Open" | "Filled" | "Cancelled";
  biome_filter: number | null;
  vintage_filter: number | null;
}

export interface RetirementReceipt {
  receipt_id: string;
  retirer: string;
  token_ids: number[];
  polygon_id: string;
  total_credits: number;
  timestamp: number;
  block_height: number;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
export function txLink(hash: string): string {
  return `${STELLAR_EXPERT_BASE}/tx/${hash}`;
}

export function contractLink(id: string): string {
  return `${STELLAR_EXPERT_BASE}/contract/${id}`;
}

/** Build, simulate, sign (via Freighter), and submit a transaction. */
export async function invokeContract(
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  sourceAddress: string,
  signTxFn: (xdrStr: string) => Promise<string>
): Promise<TxResult> {
  const rpc = getRpc();
  const account = await rpc.getAccount(sourceAddress);

  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(300)
    .build();

  // Simulate to get resource fees
  const sim = await rpc.simulateTransaction(tx);
  if (SorobanRpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation failed: ${sim.error}`);
  }

  const prepared = SorobanRpc.assembleTransaction(tx, sim).build();
  const signedXdr = await signTxFn(prepared.toXDR());

  const signedTx = new Transaction(signedXdr, NETWORK_PASSPHRASE);
  const sendResult = await rpc.sendTransaction(signedTx);
  if (sendResult.status === "ERROR") {
    throw new Error(`Submit failed: ${JSON.stringify(sendResult)}`);
  }

  // Poll for confirmation
  let getResult = await rpc.getTransaction(sendResult.hash);
  let attempts = 0;
  while (
    getResult.status === SorobanRpc.Api.GetTransactionStatus.NOT_FOUND &&
    attempts < 30
  ) {
    await new Promise((r) => setTimeout(r, 2000));
    getResult = await rpc.getTransaction(sendResult.hash);
    attempts++;
  }

  if (getResult.status === SorobanRpc.Api.GetTransactionStatus.FAILED) {
    throw new Error(
      `Transaction failed: ${sendResult.hash}`
    );
  }

  const returnValue =
    getResult.status === SorobanRpc.Api.GetTransactionStatus.SUCCESS &&
    getResult.returnValue
      ? scValToNative(getResult.returnValue)
      : undefined;

  return {
    hash: sendResult.hash,
    explorerUrl: txLink(sendResult.hash),
    returnValue,
  };
}

/** Read-only simulate (no signing needed). */
async function readContract(
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  sourceAddress: string
): Promise<unknown> {
  const rpc = getRpc();
  const account = await rpc.getAccount(sourceAddress);
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(300)
    .build();

  const sim = await rpc.simulateTransaction(tx);
  if (SorobanRpc.Api.isSimulationError(sim)) {
    throw new Error(`Read simulation failed: ${sim.error}`);
  }
  if (!SorobanRpc.Api.isSimulationSuccess(sim) || !sim.result) return null;
  return scValToNative(sim.result.retval);
}

// ── BDC Token reads ───────────────────────────────────────────────────────────
export async function fetchTotalSupply(source: string): Promise<number> {
  const result = await readContract(
    CONTRACT_IDS.bdcToken,
    "total_supply",
    [],
    source
  );
  return Number(result ?? 0);
}

export async function fetchBalanceOf(
  owner: string,
  source: string
): Promise<number> {
  const result = await readContract(
    CONTRACT_IDS.bdcToken,
    "balance_of",
    [nativeToScVal(owner, { type: "address" })],
    source
  );
  return Number(result ?? 0);
}

export async function fetchTokensByOwner(
  owner: string,
  source: string,
  start = 0,
  limit = 50
): Promise<number[]> {
  const result = await readContract(
    CONTRACT_IDS.bdcToken,
    "tokens_by_owner",
    [
      nativeToScVal(owner, { type: "address" }),
      nativeToScVal(start, { type: "u64" }),
      nativeToScVal(limit, { type: "u64" }),
    ],
    source
  );
  return (result as number[]) ?? [];
}

// ── MRV Oracle reads ──────────────────────────────────────────────────────────
export async function fetchPolygon(
  polygonIdHex: string,
  source: string
): Promise<OnChainPolygon | null> {
  try {
    const bytes = Buffer.from(polygonIdHex, "hex");
    const result = await readContract(
      CONTRACT_IDS.mrvOracle,
      "get_polygon",
      [xdr.ScVal.scvBytes(bytes)],
      source
    ) as Record<string, unknown> | null;
    if (!result) return null;
    const bb = result["bounding_box"] as Record<string, number>;
    return {
      polygon_id: polygonIdHex,
      bounding_box: {
        min_lat: Number(bb["min_lat"]) / 1e7,
        max_lat: Number(bb["max_lat"]) / 1e7,
        min_lon: Number(bb["min_lon"]) / 1e7,
        max_lon: Number(bb["max_lon"]) / 1e7,
      },
      area_ha: Number(result["area_ha"]),
      biome: Number(result["biome"]),
      country: (result["country"] as number[])
        ? String.fromCharCode(...(result["country"] as number[]))
        : "??",
      active: Boolean(result["active"]),
      total_credits_minted: Number(result["total_credits_minted"]),
      total_credits_retired: Number(result["total_credits_retired"]),
      last_survey_timestamp: result["last_survey_timestamp"]
        ? Number(result["last_survey_timestamp"])
        : null,
    };
  } catch {
    return null;
  }
}

// ── Marketplace reads ─────────────────────────────────────────────────────────
export async function fetchBuyOrders(
  source: string
): Promise<OnChainOrder[]> {
  try {
    const result = await readContract(
      CONTRACT_IDS.marketplace,
      "get_buy_orders",
      [],
      source
    );
    return normalizeOrders(result as unknown[]);
  } catch {
    return [];
  }
}

export async function fetchSellOrders(
  source: string
): Promise<OnChainOrder[]> {
  try {
    const result = await readContract(
      CONTRACT_IDS.marketplace,
      "get_sell_orders",
      [],
      source
    );
    return normalizeOrders(result as unknown[]);
  } catch {
    return [];
  }
}

function normalizeOrders(raw: unknown[]): OnChainOrder[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((o: unknown) => {
    const order = o as Record<string, unknown>;
    return {
      order_id: Number(order["order_id"]),
      trader: String(order["trader"]),
      side: (order["side"] as Record<string, unknown>)?.Buy !== undefined
        ? "Buy"
        : "Sell",
      price: BigInt(String(order["price"])),
      initial_qty: Number(order["initial_qty"]),
      remaining_qty: Number(order["remaining_qty"]),
      timestamp: Number(order["timestamp"]),
      status: String(
        Object.keys(order["status"] as Record<string, unknown>)[0]
      ) as "Open" | "Filled" | "Cancelled",
      biome_filter:
        order["biome_filter"] != null ? Number(order["biome_filter"]) : null,
      vintage_filter:
        order["vintage_filter"] != null
          ? Number(order["vintage_filter"])
          : null,
    };
  });
}

// ── Marketplace writes ────────────────────────────────────────────────────────
export const ORDER_SIDES = {
  Buy: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Buy")]),
  Sell: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Sell")]),
};

export async function placeOrder(
  trader: string,
  side: "Buy" | "Sell",
  price: bigint,
  qty: number,
  signTxFn: (xdr: string) => Promise<string>
): Promise<TxResult> {
  const sideVal = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(side)]);
  const restrictionVal = xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("GoodTillCancelled"),
  ]);
  return invokeContract(
    CONTRACT_IDS.marketplace,
    "place_order",
    [
      nativeToScVal(trader, { type: "address" }),
      sideVal,
      nativeToScVal(price, { type: "i128" }),
      nativeToScVal(qty, { type: "u64" }),
      restrictionVal,
      xdr.ScVal.scvVoid(), // biome_filter: None
      xdr.ScVal.scvVoid(), // vintage_filter: None
    ],
    trader,
    signTxFn
  );
}

// ── Retirement writes ─────────────────────────────────────────────────────────
export async function retireCredits(
  retirer: string,
  tokenIds: number[],
  polygonIdHex: string,
  purpose: string,
  signTxFn: (xdr: string) => Promise<string>
): Promise<TxResult> {
  const tokenIdsVal = xdr.ScVal.scvVec(
    tokenIds.map((id) => nativeToScVal(id, { type: "u64" }))
  );
  const polygonIdVal = xdr.ScVal.scvBytes(
    Buffer.from(polygonIdHex, "hex")
  );
  const now = Math.floor(Date.now() / 1000);
  const claimDataVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("jurisdiction"),
      val: xdr.ScVal.scvString("GLOBAL"),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("period_end"),
      val: nativeToScVal(now, { type: "u64" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("period_start"),
      val: nativeToScVal(now - 86400 * 365, { type: "u64" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("purpose"),
      val: xdr.ScVal.scvString(purpose),
    }),
  ]);

  return invokeContract(
    CONTRACT_IDS.retirement,
    "retire",
    [
      nativeToScVal(retirer, { type: "address" }),
      tokenIdsVal,
      polygonIdVal,
      claimDataVal,
    ],
    retirer,
    signTxFn
  );
}

// ── Governance reads ──────────────────────────────────────────────────────────
export async function fetchProposal(
  proposalId: number,
  source: string
): Promise<Record<string, unknown> | null> {
  try {
    const result = await readContract(
      CONTRACT_IDS.approvalGov,
      "get_proposal",
      [nativeToScVal(proposalId, { type: "u64" })],
      source
    );
    return result as Record<string, unknown> | null;
  } catch {
    return null;
  }
}

export async function fetchProposalCount(source: string): Promise<number> {
  try {
    const result = await readContract(
      CONTRACT_IDS.approvalGov,
      "stakeholder_count",
      [],
      source
    );
    return Number(result ?? 0);
  } catch {
    return 0;
  }
}

// Re-export Address for use in hooks
export { Address };
export type { xdr };
