import { useEffect, useState } from "react";
import { useSoroban } from "../hooks/useSoroban";
import {
  fetchBuyOrders,
  fetchSellOrders,
  placeOrder,
  type OnChainOrder,
} from "../lib/contracts";

const READ_SOURCE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";

const BIOME_LABELS: Record<number, string> = {
  0: "Tropical Forest",
  1: "Temperate Forest",
  2: "Grassland",
  3: "Wetland",
  4: "Mangrove",
  5: "Coral Reef",
  6: "Other",
};

function formatPrice(price: bigint): string {
  // Price is stored as stroops (1/10_000_000 XLM) × qty, so display in XLM
  return (Number(price) / 1e7).toFixed(4);
}

function OrderRow({ order }: { order: OnChainOrder }) {
  return (
    <tr style={{ borderTop: "1px solid #f0f0f0" }}>
      <td style={{ padding: "10px 8px", fontSize: 14 }}>#{order.order_id}</td>
      <td
        style={{
          padding: "10px 8px",
          fontSize: 14,
          fontWeight: 600,
          color: order.side === "Buy" ? "#2d7d46" : "#c0392b",
        }}
      >
        {order.side}
      </td>
      <td style={{ padding: "10px 8px", fontSize: 14 }}>
        {formatPrice(order.price)} XLM
      </td>
      <td style={{ padding: "10px 8px", fontSize: 14 }}>
        {order.remaining_qty} / {order.initial_qty}
      </td>
      <td style={{ padding: "10px 8px", fontSize: 13, color: "#888" }}>
        {order.biome_filter != null
          ? BIOME_LABELS[order.biome_filter] ?? `Biome ${order.biome_filter}`
          : "Any"}
      </td>
      <td
        style={{
          padding: "10px 8px",
          fontSize: 12,
          fontFamily: "monospace",
          color: "#888",
        }}
      >
        {order.trader.slice(0, 6)}…{order.trader.slice(-4)}
      </td>
    </tr>
  );
}

export default function MarketplacePage() {
  const { connected, publicKey, signTx } = useSoroban();
  const [buyOrders, setBuyOrders] = useState<OnChainOrder[]>([]);
  const [sellOrders, setSellOrders] = useState<OnChainOrder[]>([]);
  const [loading, setLoading] = useState(true);

  // Place order form state
  const [orderSide, setOrderSide] = useState<"Buy" | "Sell">("Buy");
  const [orderPrice, setOrderPrice] = useState("");
  const [orderQty, setOrderQty] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [txResult, setTxResult] = useState<{ hash: string; url: string } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const source = publicKey ?? READ_SOURCE;

  async function loadOrders() {
    setLoading(true);
    try {
      const [buys, sells] = await Promise.all([
        fetchBuyOrders(source),
        fetchSellOrders(source),
      ]);
      setBuyOrders(buys.filter((o) => o.status === "Open"));
      setSellOrders(sells.filter((o) => o.status === "Open"));
    } catch {
      /* silently show empty */
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicKey]);

  const bestBid = buyOrders.reduce<OnChainOrder | null>(
    (best, o) => (!best || o.price > best.price ? o : best),
    null
  );
  const bestAsk = sellOrders.reduce<OnChainOrder | null>(
    (best, o) => (!best || o.price < best.price ? o : best),
    null
  );

  async function handlePlaceOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!connected || !publicKey) return;
    setSubmitting(true);
    setSubmitError(null);
    setTxResult(null);
    try {
      const priceXlm = parseFloat(orderPrice);
      const qty = parseInt(orderQty, 10);
      if (isNaN(priceXlm) || isNaN(qty) || qty < 1) {
        throw new Error("Invalid price or quantity");
      }
      // Convert price to stroops (i128 as bigint)
      const priceSt = BigInt(Math.round(priceXlm * 1e7));
      const result = await placeOrder(publicKey, orderSide, priceSt, qty, signTx);
      setTxResult({ hash: result.hash, url: result.explorerUrl });
      setOrderPrice("");
      setOrderQty("");
      await loadOrders();
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <h2 style={{ marginTop: 0, marginBottom: 20, color: "#1a3a2a" }}>
        Marketplace
      </h2>

      {/* Best bid / ask */}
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
            flex: "1 1 180px",
            background: "#fff",
            borderRadius: 10,
            padding: "14px 20px",
            boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
          }}
        >
          <div style={{ fontSize: 12, color: "#888" }}>Best Bid</div>
          <div style={{ fontSize: 24, fontWeight: 700, color: "#2d7d46" }}>
            {loading
              ? "…"
              : bestBid
              ? `${formatPrice(bestBid.price)} XLM`
              : "—"}
          </div>
        </div>
        <div
          style={{
            flex: "1 1 180px",
            background: "#fff",
            borderRadius: 10,
            padding: "14px 20px",
            boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
          }}
        >
          <div style={{ fontSize: 12, color: "#888" }}>Best Ask</div>
          <div style={{ fontSize: 24, fontWeight: 700, color: "#c0392b" }}>
            {loading
              ? "…"
              : bestAsk
              ? `${formatPrice(bestAsk.price)} XLM`
              : "—"}
          </div>
        </div>
        <div style={{ flex: "1 1 180px" }} />
        <button
          onClick={loadOrders}
          disabled={loading}
          style={{
            alignSelf: "center",
            background: "#f5f5f5",
            border: "1px solid #ddd",
            borderRadius: 6,
            padding: "7px 16px",
            cursor: loading ? "not-allowed" : "pointer",
            fontSize: 13,
          }}
        >
          {loading ? "Loading…" : "↻ Refresh"}
        </button>
      </div>

      {/* Place order form */}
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
          Place Order
        </h3>
        {!connected ? (
          <p style={{ color: "#888", fontSize: 14 }}>
            Connect a wallet to place orders.
          </p>
        ) : (
          <form
            onSubmit={handlePlaceOrder}
            style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}
          >
            <div>
              <label
                style={{ display: "block", fontSize: 12, color: "#888", marginBottom: 4 }}
              >
                Side
              </label>
              <select
                value={orderSide}
                onChange={(e) => setOrderSide(e.target.value as "Buy" | "Sell")}
                style={{
                  padding: "8px 12px",
                  borderRadius: 6,
                  border: "1px solid #ccc",
                  fontSize: 14,
                }}
              >
                <option value="Buy">Buy</option>
                <option value="Sell">Sell</option>
              </select>
            </div>
            <div>
              <label
                style={{ display: "block", fontSize: 12, color: "#888", marginBottom: 4 }}
              >
                Price (XLM per credit)
              </label>
              <input
                type="number"
                step="0.0001"
                min="0"
                placeholder="e.g. 5.0"
                value={orderPrice}
                onChange={(e) => setOrderPrice(e.target.value)}
                required
                style={{
                  padding: "8px 12px",
                  borderRadius: 6,
                  border: "1px solid #ccc",
                  fontSize: 14,
                  width: 140,
                }}
              />
            </div>
            <div>
              <label
                style={{ display: "block", fontSize: 12, color: "#888", marginBottom: 4 }}
              >
                Quantity (credits)
              </label>
              <input
                type="number"
                step="1"
                min="1"
                placeholder="e.g. 10"
                value={orderQty}
                onChange={(e) => setOrderQty(e.target.value)}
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
            <button
              type="submit"
              disabled={submitting}
              style={{
                background: orderSide === "Buy" ? "#2d7d46" : "#c0392b",
                color: "#fff",
                border: "none",
                borderRadius: 8,
                padding: "9px 24px",
                fontSize: 14,
                fontWeight: 600,
                cursor: submitting ? "not-allowed" : "pointer",
              }}
            >
              {submitting ? "Submitting…" : `Place ${orderSide} Order`}
            </button>
          </form>
        )}

        {txResult && (
          <div
            style={{
              marginTop: 14,
              padding: "10px 14px",
              background: "#e6f4ea",
              borderRadius: 6,
              fontSize: 14,
              color: "#1e7e34",
            }}
          >
            ✓ Order placed!{" "}
            <a href={txResult.url} target="_blank" rel="noopener noreferrer">
              View on Stellar Expert ↗
            </a>
          </div>
        )}
        {submitError && (
          <div
            style={{
              marginTop: 14,
              padding: "10px 14px",
              background: "#fce8e6",
              borderRadius: 6,
              fontSize: 14,
              color: "#c5221f",
            }}
          >
            ✗ {submitError}
          </div>
        )}
      </div>

      {/* Order book */}
      <div
        style={{
          display: "flex",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        {/* Buy orders */}
        <div
          style={{
            flex: 1,
            background: "#fff",
            borderRadius: 10,
            padding: 20,
            boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
            minWidth: 320,
          }}
        >
          <h3
            style={{
              margin: "0 0 12px",
              fontSize: 15,
              color: "#2d7d46",
            }}
          >
            Buy Orders ({buyOrders.length})
          </h3>
          {loading ? (
            <p style={{ color: "#aaa", fontSize: 14 }}>Loading…</p>
          ) : buyOrders.length === 0 ? (
            <p style={{ color: "#aaa", fontSize: 14 }}>No open buy orders.</p>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ color: "#888", fontSize: 12, textAlign: "left" }}>
                  <th style={{ padding: "4px 8px" }}>#</th>
                  <th style={{ padding: "4px 8px" }}>Side</th>
                  <th style={{ padding: "4px 8px" }}>Price</th>
                  <th style={{ padding: "4px 8px" }}>Qty</th>
                  <th style={{ padding: "4px 8px" }}>Biome</th>
                  <th style={{ padding: "4px 8px" }}>Trader</th>
                </tr>
              </thead>
              <tbody>
                {buyOrders.map((o) => (
                  <OrderRow key={o.order_id} order={o} />
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Sell orders */}
        <div
          style={{
            flex: 1,
            background: "#fff",
            borderRadius: 10,
            padding: 20,
            boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
            minWidth: 320,
          }}
        >
          <h3
            style={{
              margin: "0 0 12px",
              fontSize: 15,
              color: "#c0392b",
            }}
          >
            Sell Orders ({sellOrders.length})
          </h3>
          {loading ? (
            <p style={{ color: "#aaa", fontSize: 14 }}>Loading…</p>
          ) : sellOrders.length === 0 ? (
            <p style={{ color: "#aaa", fontSize: 14 }}>No open sell orders.</p>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ color: "#888", fontSize: 12, textAlign: "left" }}>
                  <th style={{ padding: "4px 8px" }}>#</th>
                  <th style={{ padding: "4px 8px" }}>Side</th>
                  <th style={{ padding: "4px 8px" }}>Price</th>
                  <th style={{ padding: "4px 8px" }}>Qty</th>
                  <th style={{ padding: "4px 8px" }}>Biome</th>
                  <th style={{ padding: "4px 8px" }}>Trader</th>
                </tr>
              </thead>
              <tbody>
                {sellOrders.map((o) => (
                  <OrderRow key={o.order_id} order={o} />
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
