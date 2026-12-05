import { NavLink } from "react-router-dom";
import { useSoroban } from "../hooks/useSoroban";
import { NETWORK } from "../lib/contracts";

const linkStyle: React.CSSProperties = {
  textDecoration: "none",
  color: "#ccc",
  fontWeight: 500,
  fontSize: 15,
  padding: "8px 16px",
  borderRadius: 6,
  transition: "background 0.15s",
};

const activeStyle: React.CSSProperties = {
  ...linkStyle,
  color: "#fff",
  background: "rgba(255,255,255,0.12)",
};

function truncate(pk: string): string {
  return `${pk.slice(0, 4)}…${pk.slice(-4)}`;
}

export default function Header() {
  const { connected, publicKey, xlmBalance, connect, disconnect } =
    useSoroban();

  return (
    <header
      style={{
        background: "#1a3a2a",
        padding: "0 24px",
        display: "flex",
        alignItems: "center",
        height: 56,
        gap: 24,
        position: "sticky",
        top: 0,
        zIndex: 100,
      }}
    >
      <strong style={{ color: "#fff", fontSize: 18, letterSpacing: 1 }}>
        BDCX
      </strong>

      {/* Testnet badge */}
      {NETWORK === "testnet" && (
        <span
          style={{
            background: "#f5a623",
            color: "#1a1a1a",
            fontSize: 10,
            fontWeight: 700,
            padding: "2px 6px",
            borderRadius: 4,
            letterSpacing: 0.5,
            textTransform: "uppercase",
          }}
        >
          Testnet
        </span>
      )}

      <nav style={{ display: "flex", gap: 4 }}>
        <NavLink
          to="/"
          end
          style={({ isActive }) => (isActive ? activeStyle : linkStyle)}
        >
          Dashboard
        </NavLink>
        <NavLink
          to="/marketplace"
          style={({ isActive }) => (isActive ? activeStyle : linkStyle)}
        >
          Marketplace
        </NavLink>
        <NavLink
          to="/portfolio"
          style={({ isActive }) => (isActive ? activeStyle : linkStyle)}
        >
          Portfolio
        </NavLink>
        <NavLink
          to="/governance"
          style={({ isActive }) => (isActive ? activeStyle : linkStyle)}
        >
          Governance
        </NavLink>
      </nav>

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Wallet section */}
      {connected && publicKey ? (
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {xlmBalance != null && (
            <span style={{ color: "#aaa", fontSize: 13 }}>
              {xlmBalance} XLM
            </span>
          )}
          <div
            style={{
              background: "rgba(255,255,255,0.1)",
              borderRadius: 8,
              padding: "5px 12px",
              color: "#fff",
              fontSize: 13,
              fontFamily: "monospace",
              cursor: "pointer",
            }}
            title={publicKey}
          >
            {truncate(publicKey)}
          </div>
          <button
            onClick={disconnect}
            style={{
              background: "transparent",
              border: "1px solid rgba(255,255,255,0.3)",
              color: "#ccc",
              borderRadius: 6,
              padding: "5px 12px",
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Disconnect
          </button>
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <a
            href={`https://friendbot.stellar.org`}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: "#aaa",
              fontSize: 12,
              textDecoration: "none",
            }}
          >
            Get Testnet XLM ↗
          </a>
          <button
            onClick={connect}
            style={{
              background: "#2d7d46",
              border: "none",
              color: "#fff",
              borderRadius: 8,
              padding: "7px 18px",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Connect Wallet
          </button>
        </div>
      )}
    </header>
  );
}
