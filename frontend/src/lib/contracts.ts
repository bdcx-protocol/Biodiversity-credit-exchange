/**
 * contracts.ts — typed Soroban contract client for all 5 BDCX contracts.
 *
 * Uses @stellar/stellar-sdk rpc.Server to simulate, sign, and submit transactions.
 * Every write function returns a TxResult with the tx hash and a Stellar Expert link.
 */
import {
  Account,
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

// ── Browser-safe byte helpers (no Node Buffer) ───────────────────────────────
export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/i, "").trim();
  if (clean.length % 2 !== 0) {
    throw new Error("Invalid hex string length");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) {
      throw new Error("Invalid hex character");
    }
    out[i] = byte;
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array | ArrayLike<number>): string {
  return Array.from(bytes)
    .map((b) => (b & 0xff).toString(16).padStart(2, "0"))
    .join("");
}

export function utf8ToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

export function zeroBytes32(): Uint8Array {
  return new Uint8Array(32);
}

export function textToBytes32(str: string): Uint8Array {
  const encoded = utf8ToBytes(str);
  const out = new Uint8Array(32);
  out.set(encoded.subarray(0, 32));
  return out;
}

export function scvBytes(bytes: Uint8Array): xdr.ScVal {
  return nativeToScVal(bytes, { type: "bytes" });
}

function decodeText(val: unknown, fallback = ""): string {
  if (typeof val === "string") return val;
  if (val instanceof Uint8Array || Array.isArray(val)) {
    return new TextDecoder().decode(Uint8Array.from(val as ArrayLike<number>));
  }
  return fallback;
}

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
  claim_period_start: number;
  claim_period_end: number;
  purpose: string;
  jurisdiction: string;
  merkle_root: string;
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
    throw new Error(`Transaction failed: ${sendResult.hash}`);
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

/** Read-only simulate (no signing or funded source account needed). */
async function readContract(
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  sourceAddress: string
): Promise<unknown> {
  const rpc = getRpc();
  const account = new Account(sourceAddress, "0");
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
  return ((result as Array<number | bigint>) ?? []).map(Number);
}

// ── MRV Oracle reads & writes ─────────────────────────────────────────────────
export async function fetchPolygonIds(source: string): Promise<string[]> {
  try {
    const result = await readContract(
      CONTRACT_IDS.mrvOracle,
      "list_polygons",
      [],
      source
    );
    if (!Array.isArray(result)) return [];
    return result.map((entry) =>
      bytesToHex(Uint8Array.from(entry as ArrayLike<number>))
    );
  } catch {
    return [];
  }
}

export async function fetchPolygon(
  polygonIdHex: string,
  source: string
): Promise<OnChainPolygon | null> {
  try {
    const bytes = hexToBytes(polygonIdHex);
    const result = (await readContract(
      CONTRACT_IDS.mrvOracle,
      "get_polygon",
      [scvBytes(bytes)],
      source
    )) as Record<string, unknown> | null;
    if (!result) return null;
    const bb = result["bounding_box"] as Record<string, number | bigint>;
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
      country: decodeText(result["country"], "??"),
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

export async function registerPolygon(
  admin: string,
  params: {
    polygonIdSlug: string;
    geometryCid: string;
    minLat: number;
    maxLat: number;
    minLon: number;
    maxLon: number;
    areaHa: number;
    biome: number;
    countryCode: string;
    projectSlug?: string;
  },
  signTxFn: (xdr: string) => Promise<string>
): Promise<TxResult> {
  const polygonId = textToBytes32(params.polygonIdSlug);
  const geometryCid = utf8ToBytes(params.geometryCid || "bafybeibdcxdefault");
  const country = utf8ToBytes(
    params.countryCode.toUpperCase().padEnd(2, "X").slice(0, 2)
  );
  const projectId = textToBytes32(params.projectSlug || "bdcx-pilot-2026");

  // BoundingBox struct fields in alphabetical order
  const bboxVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_lat"),
      val: nativeToScVal(Math.round(params.maxLat * 1e7), { type: "i64" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_lon"),
      val: nativeToScVal(Math.round(params.maxLon * 1e7), { type: "i64" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("min_lat"),
      val: nativeToScVal(Math.round(params.minLat * 1e7), { type: "i64" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("min_lon"),
      val: nativeToScVal(Math.round(params.minLon * 1e7), { type: "i64" }),
    }),
  ]);

  return invokeContract(
    CONTRACT_IDS.mrvOracle,
    "register_polygon",
    [
      scvBytes(polygonId),
      scvBytes(geometryCid),
      bboxVal,
      nativeToScVal(params.areaHa, { type: "u64" }),
      xdr.ScVal.scvU32(params.biome),
      scvBytes(country),
      scvBytes(projectId),
    ],
    admin,
    signTxFn
  );
}

// ── Marketplace reads & writes ────────────────────────────────────────────────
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

function parseOrderSide(raw: unknown): "Buy" | "Sell" {
  if (typeof raw === "number") return raw === 0 ? "Buy" : "Sell";
  if (Array.isArray(raw)) return raw[0] === "Buy" ? "Buy" : "Sell";
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if ("Buy" in obj) return "Buy";
  }
  return "Sell";
}

function parseOrderStatus(raw: unknown): "Open" | "Filled" | "Cancelled" {
  if (typeof raw === "number") {
    if (raw === 0) return "Open";
    if (raw === 1) return "Filled";
    return "Cancelled";
  }
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    return raw[0] as "Open" | "Filled" | "Cancelled";
  }
  if (raw && typeof raw === "object") {
    const first = Object.keys(raw as Record<string, unknown>)[0];
    if (first === "Open" || first === "Filled" || first === "Cancelled") {
      return first;
    }
  }
  return "Open";
}

function normalizeOrders(raw: unknown[]): OnChainOrder[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((o: unknown) => {
    const order = o as Record<string, unknown>;
    return {
      order_id: Number(order["order_id"]),
      trader: String(order["trader"]),
      side: parseOrderSide(order["side"]),
      price: BigInt(String(order["price"])),
      initial_qty: Number(order["initial_qty"]),
      remaining_qty: Number(order["remaining_qty"]),
      timestamp: Number(order["timestamp"]),
      status: parseOrderStatus(order["status"]),
      biome_filter:
        order["biome_filter"] != null ? Number(order["biome_filter"]) : null,
      vintage_filter:
        order["vintage_filter"] != null
          ? Number(order["vintage_filter"])
          : null,
    };
  });
}

export async function placeOrder(
  trader: string,
  side: "Buy" | "Sell",
  price: bigint,
  qty: number,
  signTxFn: (xdr: string) => Promise<string>,
  restriction: 0 | 1 | 2 = 0,
  biomeFilter: number | null = null,
  vintageFilter: number | null = null
): Promise<TxResult> {
  const sideVal = xdr.ScVal.scvU32(side === "Buy" ? 0 : 1);
  const restrictionVal = xdr.ScVal.scvU32(restriction);
  const biomeVal =
    biomeFilter != null ? xdr.ScVal.scvU32(biomeFilter) : xdr.ScVal.scvVoid();
  const vintageVal =
    vintageFilter != null
      ? xdr.ScVal.scvU32(vintageFilter)
      : xdr.ScVal.scvVoid();

  return invokeContract(
    CONTRACT_IDS.marketplace,
    "place_order",
    [
      nativeToScVal(trader, { type: "address" }),
      sideVal,
      nativeToScVal(price, { type: "i128" }),
      nativeToScVal(qty, { type: "u64" }),
      restrictionVal,
      biomeVal,
      vintageVal,
    ],
    trader,
    signTxFn
  );
}

export async function cancelOrder(
  trader: string,
  orderId: number,
  signTxFn: (xdr: string) => Promise<string>
): Promise<TxResult> {
  return invokeContract(
    CONTRACT_IDS.marketplace,
    "cancel_order",
    [nativeToScVal(orderId, { type: "u64" })],
    trader,
    signTxFn
  );
}

export async function matchOrders(
  caller: string,
  buyId: number,
  sellId: number,
  signTxFn: (xdr: string) => Promise<string>
): Promise<TxResult> {
  return invokeContract(
    CONTRACT_IDS.marketplace,
    "match_orders",
    [
      nativeToScVal(buyId, { type: "u64" }),
      nativeToScVal(sellId, { type: "u64" }),
    ],
    caller,
    signTxFn
  );
}

export async function autoMatch(
  caller: string,
  signTxFn: (xdr: string) => Promise<string>
): Promise<TxResult> {
  return invokeContract(
    CONTRACT_IDS.marketplace,
    "auto_match",
    [],
    caller,
    signTxFn
  );
}

// ── Retirement reads & writes ─────────────────────────────────────────────────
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
  const polygonIdVal = scvBytes(hexToBytes(polygonIdHex));
  const now = Math.floor(Date.now() / 1000);
  const claimDataVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("jurisdiction"),
      val: scvBytes(utf8ToBytes("GLOBAL")),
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
      val: scvBytes(utf8ToBytes(purpose)),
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

export async function fetchTotalRetired(source: string): Promise<number> {
  try {
    const result = await readContract(
      CONTRACT_IDS.retirement,
      "total_retired",
      [],
      source
    );
    return Number(result ?? 0);
  } catch {
    return 0;
  }
}

export async function fetchReceiptsByRetirer(
  retirer: string,
  source: string
): Promise<string[]> {
  try {
    const result = await readContract(
      CONTRACT_IDS.retirement,
      "receipts_by_retirer",
      [nativeToScVal(retirer, { type: "address" })],
      source
    );
    if (!Array.isArray(result)) return [];
    return result.map((entry) =>
      bytesToHex(Uint8Array.from(entry as ArrayLike<number>))
    );
  } catch {
    return [];
  }
}

export async function fetchReceipt(
  receiptIdHex: string,
  source: string
): Promise<RetirementReceipt | null> {
  try {
    const bytes = hexToBytes(receiptIdHex);
    const result = (await readContract(
      CONTRACT_IDS.retirement,
      "get_receipt",
      [scvBytes(bytes)],
      source
    )) as Record<string, unknown> | null;
    if (!result) return null;
    return {
      receipt_id: bytesToHex(
        Uint8Array.from(result["receipt_id"] as ArrayLike<number>)
      ),
      retirer: String(result["retirer"]),
      token_ids: ((result["token_ids"] as Array<number | bigint>) ?? []).map(
        Number
      ),
      polygon_id: bytesToHex(
        Uint8Array.from(result["polygon_id"] as ArrayLike<number>)
      ),
      total_credits: Number(result["total_credits"]),
      claim_period_start: Number(result["claim_period_start"]),
      claim_period_end: Number(result["claim_period_end"]),
      purpose: decodeText(result["purpose"]),
      jurisdiction: decodeText(result["jurisdiction"]),
      merkle_root: bytesToHex(
        Uint8Array.from(result["merkle_root"] as ArrayLike<number>)
      ),
      timestamp: Number(result["timestamp"]),
      block_height: Number(result["block_height"]),
    };
  } catch {
    return null;
  }
}

// ── Governance reads & writes ─────────────────────────────────────────────────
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
      "proposal_count",
      [],
      source
    );
    return Number(result ?? 0);
  } catch {
    return 0;
  }
}

export async function vetoProposal(
  voter: string,
  proposalId: number,
  signTxFn: (xdr: string) => Promise<string>
): Promise<TxResult> {
  return invokeContract(
    CONTRACT_IDS.approvalGov,
    "veto",
    [
      nativeToScVal(voter, { type: "address" }),
      nativeToScVal(proposalId, { type: "u64" }),
    ],
    voter,
    signTxFn
  );
}

// Re-export Address for use in hooks
export { Address };
export type { xdr };
