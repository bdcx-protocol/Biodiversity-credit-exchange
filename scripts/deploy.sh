#!/usr/bin/env bash
set -euo pipefail

###############################################################################
# scripts/deploy.sh — Deploy all BDCX contracts to Stellar Testnet (or mainnet)
#
# Prerequisites:
#   - Rust toolchain with wasm32-unknown-unknown target
#     rustup target add wasm32-unknown-unknown
#   - stellar CLI ≥ 30  (https://github.com/stellar/stellar-cli)
#   - A funded identity named "admin" (or pass a different name as arg 2)
#     stellar keys generate admin
#     stellar keys fund admin --network testnet          # Friendbot
#
# Usage:
#   ./scripts/deploy.sh [testnet|mainnet|local] [identity]
#
# Examples:
#   ./scripts/deploy.sh                     # testnet, admin identity
#   ./scripts/deploy.sh testnet deployer    # testnet, deployer identity
###############################################################################

NETWORK="${1:-testnet}"
ADMIN="${2:-admin}"

case "$NETWORK" in
    testnet)
        RPC_URL="https://soroban-testnet.stellar.org"
        NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
        # Testnet native XLM Stellar Asset Contract (the SAC for the native asset)
        # We use XLM-native as the payment token since it's always available on testnet.
        # To use wrapped USDC instead, deploy the USDC SAC and set PAYMENT_TOKEN_ID to that.
        PAYMENT_TOKEN_ID="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
        ;;
    mainnet)
        RPC_URL="https://soroban.stellar.org"
        NETWORK_PASSPHRASE="Public Global Stellar Network ; September 2015"
        PAYMENT_TOKEN_ID="${MAINNET_USDC_SAC:-}"   # supply via env
        if [[ -z "$PAYMENT_TOKEN_ID" ]]; then
            echo "ERROR: Set MAINNET_USDC_SAC env var to the mainnet USDC SAC contract ID"
            exit 1
        fi
        ;;
    local)
        RPC_URL="http://localhost:8000/soroban/rpc"
        NETWORK_PASSPHRASE="Standalone Network ; February 2017"
        PAYMENT_TOKEN_ID="${LOCAL_PAYMENT_TOKEN:-}"
        ;;
    *)
        echo "ERROR: Unknown network '$NETWORK'. Use: testnet, mainnet, or local"
        exit 1
        ;;
esac

echo "==> BDCX — Deploy to $NETWORK"
echo "    Identity : $ADMIN"
echo "    RPC URL  : $RPC_URL"
echo ""

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# ── 1. Prerequisites ─────────────────────────────────────────────────────────
command -v cargo   >/dev/null 2>&1 || { echo "ERROR: cargo not found";  exit 1; }
command -v stellar >/dev/null 2>&1 || { echo "ERROR: stellar CLI not found"; exit 1; }

if ! rustup target list --installed 2>/dev/null | grep -q "wasm32-unknown-unknown"; then
    echo "==> Adding wasm32-unknown-unknown target..."
    rustup target add wasm32-unknown-unknown
fi

# ── 2. Register network if needed ────────────────────────────────────────────
if ! stellar network ls 2>/dev/null | grep -q "^$NETWORK"; then
    echo "==> Adding network '$NETWORK'..."
    stellar network add \
        --rpc-url "$RPC_URL" \
        --network-passphrase "$NETWORK_PASSPHRASE" \
        "$NETWORK"
fi

# ── 3. Verify identity ───────────────────────────────────────────────────────
stellar keys address "$ADMIN" >/dev/null 2>&1 || {
    echo "ERROR: Identity '$ADMIN' not found."
    echo "       Create it with: stellar keys generate $ADMIN"
    exit 1
}
ADMIN_ADDR=$(stellar keys address "$ADMIN")
echo "    Admin address: $ADMIN_ADDR"

# Fund via Friendbot if on testnet and balance is low
if [[ "$NETWORK" == "testnet" ]]; then
    echo "==> Funding admin via Friendbot (safe to run multiple times)..."
    curl -sf "https://friendbot.stellar.org/?addr=$ADMIN_ADDR" -o /dev/null \
        && echo "    Funded." \
        || echo "    Already funded or Friendbot skipped."
fi

# ── 4. Build all contracts to WASM ───────────────────────────────────────────
echo ""
echo "==> Building all contracts (wasm32-unknown-unknown release)..."
cd "$REPO_ROOT"
# Explicitly list each contract package to exclude the integration-tests crate,
# which pulls in soroban-sdk testutils (incompatible with wasm32 target).
cargo build \
    --target wasm32-unknown-unknown \
    --release \
    -p bdc-token \
    -p mrv-oracle \
    -p approval-gov \
    -p retirement \
    -p marketplace \
    2>&1 | grep -E "(Compiling|Finished|^error)" | sed 's/^/    /'
echo "    Build complete."

WASM_DIR="$REPO_ROOT/target/wasm32-unknown-unknown/release"

echo "    Optimizing WASM binaries..."
for crate_wasm in bdc_token mrv_oracle approval_gov retirement marketplace; do
    stellar contract optimize --wasm "$WASM_DIR/${crate_wasm}.wasm" >/dev/null 2>&1
done

# ── 5. Deploy helper (captures the raw contract ID) ──────────────────────────
# stellar contract deploy prints the contract ID on stdout and progress on stderr
deploy_contract() {
    local name="$1"
    local wasm="$2"
    echo "    Deploying $name..." >&2
    local id
    id=$(stellar contract deploy \
        --wasm "$wasm" \
        --source-account "$ADMIN" \
        --network "$NETWORK" \
        2>/dev/null)
    # Strip any trailing whitespace / newlines
    id=$(echo "$id" | tr -d '[:space:]')
    if [[ -z "$id" ]]; then
        echo "ERROR: Failed to deploy $name ($wasm)" >&2
        exit 1
    fi
    echo "      → $id" >&2
    printf '%s' "$id"
}

# ── 6. Invoke helper (passes named args after the -- separator) ───────────────
invoke_fn() {
    local id="$1"
    local fn="$2"
    shift 2
    # "$@" are the named --arg-name value pairs passed after --
    stellar contract invoke \
        --id "$id" \
        --source-account "$ADMIN" \
        --network "$NETWORK" \
        -- "$fn" "$@" 2>/dev/null
}

# ── 7. Deploy all 5 contracts ─────────────────────────────────────────────────
echo ""
echo "==> Deploying contracts..."

BDC_TOKEN_ID=$(deploy_contract  "bdc-token"    "$WASM_DIR/bdc_token.optimized.wasm")
MRV_ORACLE_ID=$(deploy_contract "mrv-oracle"   "$WASM_DIR/mrv_oracle.optimized.wasm")
APPROVAL_GOV_ID=$(deploy_contract "approval-gov" "$WASM_DIR/approval_gov.optimized.wasm")
RETIREMENT_ID=$(deploy_contract "retirement"   "$WASM_DIR/retirement.optimized.wasm")
MARKETPLACE_ID=$(deploy_contract "marketplace" "$WASM_DIR/marketplace.optimized.wasm")

echo ""
echo "    ┌─────────────────────┬──────────────────────────────────────────────────────────┐"
printf "    │ %-19s │ %-56s │\n" "Contract" "Contract ID"
echo "    ├─────────────────────┼──────────────────────────────────────────────────────────┤"
printf "    │ %-19s │ %-56s │\n" "bdc-token"    "$BDC_TOKEN_ID"
printf "    │ %-19s │ %-56s │\n" "mrv-oracle"   "$MRV_ORACLE_ID"
printf "    │ %-19s │ %-56s │\n" "approval-gov" "$APPROVAL_GOV_ID"
printf "    │ %-19s │ %-56s │\n" "retirement"   "$RETIREMENT_ID"
printf "    │ %-19s │ %-56s │\n" "marketplace"  "$MARKETPLACE_ID"
printf "    │ %-19s │ %-56s │\n" "payment-token" "$PAYMENT_TOKEN_ID"
echo "    └─────────────────────┴──────────────────────────────────────────────────────────┘"

# ── 8. Initialize contracts ───────────────────────────────────────────────────
echo ""
echo "==> Initializing contracts..."

# bdc-token
echo "    Initializing bdc-token..."
invoke_fn "$BDC_TOKEN_ID" initialize --admin "$ADMIN_ADDR"

# mrv-oracle
echo "    Initializing mrv-oracle..."
invoke_fn "$MRV_ORACLE_ID" initialize --admin "$ADMIN_ADDR"
invoke_fn "$MRV_ORACLE_ID" set_bdc_token --addr "$BDC_TOKEN_ID"

# approval-gov  (min_weight=6, voting_period=7 days in seconds)
VOTING_PERIOD_SECS=$((7 * 24 * 60 * 60))
echo "    Initializing approval-gov (min_weight=6, voting_period=${VOTING_PERIOD_SECS}s)..."
invoke_fn "$APPROVAL_GOV_ID" initialize \
    --admin "$ADMIN_ADDR" \
    --min_weight 6 \
    --voting_period_secs "$VOTING_PERIOD_SECS"
invoke_fn "$APPROVAL_GOV_ID" set_bdc_token  --addr "$BDC_TOKEN_ID"
invoke_fn "$APPROVAL_GOV_ID" set_mrv_oracle --addr "$MRV_ORACLE_ID"

# Wire oracle back to gov
invoke_fn "$MRV_ORACLE_ID" set_approval_gov --addr "$APPROVAL_GOV_ID"

# Authorize approval-gov as the sole minter of BDC tokens
echo "    Authorizing approval-gov as BDC minter..."
invoke_fn "$BDC_TOKEN_ID" authorize_minter --minter "$APPROVAL_GOV_ID"

# retirement
echo "    Initializing retirement..."
invoke_fn "$RETIREMENT_ID" initialize --admin "$ADMIN_ADDR"
invoke_fn "$RETIREMENT_ID" set_bdc_token --addr "$BDC_TOKEN_ID"
invoke_fn "$RETIREMENT_ID" set_mrv_oracle --addr "$MRV_ORACLE_ID"
invoke_fn "$MRV_ORACLE_ID" set_retirement --addr "$RETIREMENT_ID"

echo "    Authorizing retirement as BDC burner..."
invoke_fn "$BDC_TOKEN_ID" authorize_burner --burner "$RETIREMENT_ID"

# marketplace — uses XLM-native SAC (or the USDC SAC on mainnet) as payment token
# The fee vault is the admin's own account for now; update to a multisig treasury later.
echo "    Initializing marketplace (payment_token=$PAYMENT_TOKEN_ID)..."
invoke_fn "$MARKETPLACE_ID" initialize   --admin "$ADMIN_ADDR"
invoke_fn "$MARKETPLACE_ID" set_bdc_token  --addr "$BDC_TOKEN_ID"
invoke_fn "$MARKETPLACE_ID" set_usdc_token --addr "$PAYMENT_TOKEN_ID"
invoke_fn "$MARKETPLACE_ID" set_fee_vault  --addr "$ADMIN_ADDR"

echo ""
echo "==> All contracts initialized."

# ── 9. Write deployment artefacts ─────────────────────────────────────────────
DEPLOY_JSON="$REPO_ROOT/deployments/testnet.json"
mkdir -p "$REPO_ROOT/deployments"
cat > "$DEPLOY_JSON" <<JSON
{
  "network": "$NETWORK",
  "rpcUrl": "$RPC_URL",
  "networkPassphrase": "$NETWORK_PASSPHRASE",
  "adminAddress": "$ADMIN_ADDR",
  "contracts": {
    "bdcToken":    "$BDC_TOKEN_ID",
    "mrvOracle":   "$MRV_ORACLE_ID",
    "approvalGov": "$APPROVAL_GOV_ID",
    "retirement":  "$RETIREMENT_ID",
    "marketplace": "$MARKETPLACE_ID"
  },
  "paymentToken":  "$PAYMENT_TOKEN_ID"
}
JSON
echo "    Written: deployments/testnet.json"

FRONTEND_ENV="$REPO_ROOT/frontend/.env.testnet"
cat > "$FRONTEND_ENV" <<ENV
VITE_NETWORK=testnet
VITE_RPC_URL=$RPC_URL
VITE_NETWORK_PASSPHRASE=$NETWORK_PASSPHRASE
VITE_CONTRACT_BDC_TOKEN=$BDC_TOKEN_ID
VITE_CONTRACT_MRV_ORACLE=$MRV_ORACLE_ID
VITE_CONTRACT_APPROVAL_GOV=$APPROVAL_GOV_ID
VITE_CONTRACT_RETIREMENT=$RETIREMENT_ID
VITE_CONTRACT_MARKETPLACE=$MARKETPLACE_ID
VITE_PAYMENT_TOKEN=$PAYMENT_TOKEN_ID
ENV
echo "    Written: frontend/.env.testnet"
cp "$FRONTEND_ENV" "$REPO_ROOT/frontend/.env.local"
echo "    Written: frontend/.env.local"

# Also write a workspace-root .env
cat > "$REPO_ROOT/.env" <<ENV
BDC_TOKEN_ID=$BDC_TOKEN_ID
MRV_ORACLE_ID=$MRV_ORACLE_ID
APPROVAL_GOV_ID=$APPROVAL_GOV_ID
RETIREMENT_ID=$RETIREMENT_ID
MARKETPLACE_ID=$MARKETPLACE_ID
PAYMENT_TOKEN_ID=$PAYMENT_TOKEN_ID
ADMIN=$ADMIN_ADDR
NETWORK=$NETWORK
ENV
echo "    Written: .env"

echo ""
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║  BDCX deployment complete on $NETWORK                    ║"
echo "║  Verify on Stellar Expert:                                   ║"
printf "║  https://stellar.expert/explorer/%s/contract/%s\n" "$NETWORK" "$BDC_TOKEN_ID"
echo "║                                                              ║"
echo "║  Next step: run scripts/seed-testnet.sh to populate data     ║"
echo "╚══════════════════════════════════════════════════════════════╝"
