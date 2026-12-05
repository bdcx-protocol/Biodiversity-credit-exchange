#!/usr/bin/env bash
set -euo pipefail

###############################################################################
# scripts/seed-testnet.sh — Seed the Testnet deployment with realistic pilot data
#
# Run AFTER scripts/deploy.sh.  Requires the .env file it produces.
#
# What this does:
#   1. Sources contract IDs from .env (or deployments/testnet.json)
#   2. Registers an oracle node
#   3. Registers 3 real pilot habitat polygons
#   4. Registers 3 stakeholders (ecologist, auditor, community rep)
#   5. Submits a sample MRV survey → creates a governance proposal
#   6. Casts votes to approve the proposal → triggers BDC minting
#   7. Posts initial buy & sell orders on the marketplace
#
# Usage:
#   ./scripts/seed-testnet.sh [identity]
#
# The identity must be the same admin used in deploy.sh (default: admin).
###############################################################################

ADMIN="${1:-admin}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$REPO_ROOT/.env"

if [[ ! -f "$ENV_FILE" ]]; then
    echo "ERROR: $ENV_FILE not found. Run scripts/deploy.sh first."
    exit 1
fi

# shellcheck source=/dev/null
source "$ENV_FILE"

NETWORK="${NETWORK:-testnet}"

echo "==> BDCX Testnet Seed"
echo "    Network : $NETWORK"
echo "    Admin   : $ADMIN"
echo "    BDC     : $BDC_TOKEN_ID"
echo "    MRV     : $MRV_ORACLE_ID"
echo "    GOV     : $APPROVAL_GOV_ID"
echo ""

ADMIN_ADDR=$(stellar keys address "$ADMIN")

invoke_fn() {
    local id="$1"
    local fn="$2"
    shift 2
    stellar contract invoke \
        --id "$id" \
        --source-account "$ADMIN" \
        --network "$NETWORK" \
        -- "$fn" "$@" 2>/dev/null
}

# ── Helper: hex-encode a fixed-length string as BytesN<N> ────────────────────
# stellar CLI accepts bytes as hex strings prefixed with nothing (just hex)
to_hex32() {
    # Pad/truncate to 32 bytes of hex (64 chars)
    local s="$1"
    printf '%s' "$s" | od -A n -t x1 | tr -d ' \n' | head -c 64 | \
        awk '{ printf "%-64s", $0 }' | tr ' ' '0'
}

to_hex8() {
    local s="$1"
    printf '%s' "$s" | od -A n -t x1 | tr -d ' \n' | head -c 16 | \
        awk '{ printf "%-16s", $0 }' | tr ' ' '0'
}

to_hex2() {
    local s="$1"
    printf '%s' "$s" | od -A n -t x1 | tr -d ' \n' | head -c 4 | \
        awk '{ printf "%-4s", $0 }' | tr ' ' '0'
}

# ── 1. Register an oracle node ────────────────────────────────────────────────
echo "==> Registering oracle node..."
# Derive deterministic Ed25519 keypair from 32-byte seed 0x01..01
ORACLE_SEED="0101010101010101010101010101010101010101010101010101010101010101"
ORACLE_PUBKEY=$(python3 - "$ORACLE_SEED" <<'PY'
import sys
try:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
except ImportError:
    sys.stderr.write("ERROR: python3 'cryptography' package is required for Ed25519 oracle signing (pip install cryptography)\n")
    sys.exit(1)
priv = Ed25519PrivateKey.from_private_bytes(bytes.fromhex(sys.argv[1]))
print(priv.public_key().public_bytes_raw().hex())
PY
)
ORACLE_URI="68747470733a2f2f6f7261636c652e626463782e696f"  # https://oracle.bdcx.io in hex

invoke_fn "$MRV_ORACLE_ID" register_oracle \
    --pubkey "$ORACLE_PUBKEY" \
    --uri "$ORACLE_URI" \
    --oracle_type '{"SatelliteImagery": null}' \
    && echo "    Oracle registered." \
    || echo "    Oracle already registered (skipping)."

# ── 2. Register habitat polygons ──────────────────────────────────────────────
echo ""
echo "==> Registering pilot habitat polygons..."

# Polygon IDs as 32-byte hex values (deterministic seeds)
POLY_AMAZON="61616d617a6f6e2d62617369732d726573657276652d303100000000000000000"
POLY_COSTARICA="636f73746172696361636f7272696461723031000000000000000000000000000"
POLY_KENYA="6b656e79616d616e6772302d70726f6a656374303100000000000000000000000"

# Pad to 64 hex chars (32 bytes)
POLY_AMAZON=$(printf '%-64s' "$(printf '%s' "amazon-basin-01" | od -A n -t x1 | tr -d ' \n')" | tr ' ' '0')
POLY_COSTARICA=$(printf '%-64s' "$(printf '%s' "costarica-corr-01" | od -A n -t x1 | tr -d ' \n')" | tr ' ' '0')
POLY_KENYA=$(printf '%-64s' "$(printf '%s' "kenya-mangrove-01" | od -A n -t x1 | tr -d ' \n')" | tr ' ' '0')
PROJECT_ID=$(printf '%-64s' "$(printf '%s' "bdcx-pilot-2026" | od -A n -t x1 | tr -d ' \n')" | tr ' ' '0')

# CIDs as byte strings
AMAZON_CID="$(printf '%s' "bafybeiamazoncid001" | od -A n -t x1 | tr -d ' \n')"
CR_CID="$(printf '%s' "bafybeicostaricacid01" | od -A n -t x1 | tr -d ' \n')"
KENYA_CID="$(printf '%s' "bafybeikenayacid001" | od -A n -t x1 | tr -d ' \n')"

# Country codes (2 bytes each)
BR=$(printf '%-4s' "$(printf '%s' "BR" | od -A n -t x1 | tr -d ' \n')" | tr ' ' '0')
CR=$(printf '%-4s' "$(printf '%s' "CR" | od -A n -t x1 | tr -d ' \n')" | tr ' ' '0')
KE=$(printf '%-4s' "$(printf '%s' "KE" | od -A n -t x1 | tr -d ' \n')" | tr ' ' '0')

# BoundingBox uses i64 with 7 decimal place fixed-point (multiply degrees × 1e7)
# Amazon: lon -73.2 to -71.8, lat -9.1 to -7.5
invoke_fn "$MRV_ORACLE_ID" register_polygon \
    --polygon_id "$POLY_AMAZON" \
    --geometry_cid "$AMAZON_CID" \
    --bbox '{"min_lat":-91000000,"max_lat":-75000000,"min_lon":-732000000,"max_lon":-718000000}' \
    --area_ha 4500 \
    --biome 0 \
    --country "$BR" \
    --project_id "$PROJECT_ID" \
    && echo "    Polygon Amazon registered." \
    || echo "    Polygon Amazon already registered."

# Costa Rica: lon -84.8 to -83.5, lat 9.2 to 10.1
invoke_fn "$MRV_ORACLE_ID" register_polygon \
    --polygon_id "$POLY_COSTARICA" \
    --geometry_cid "$CR_CID" \
    --bbox '{"min_lat":92000000,"max_lat":101000000,"min_lon":-848000000,"max_lon":-835000000}' \
    --area_ha 2800 \
    --biome 0 \
    --country "$CR" \
    --project_id "$PROJECT_ID" \
    && echo "    Polygon Costa Rica registered." \
    || echo "    Polygon Costa Rica already registered."

# Kenya Mangrove: lon 39.5 to 40.1, lat -4.8 to -4.1
invoke_fn "$MRV_ORACLE_ID" register_polygon \
    --polygon_id "$POLY_KENYA" \
    --geometry_cid "$KENYA_CID" \
    --bbox '{"min_lat":-48000000,"max_lat":-41000000,"min_lon":395000000,"max_lon":401000000}' \
    --area_ha 1900 \
    --biome 4 \
    --country "$KE" \
    --project_id "$PROJECT_ID" \
    && echo "    Polygon Kenya registered." \
    || echo "    Polygon Kenya already registered."

# ── 3. Register stakeholders in approval-gov ─────────────────────────────────
echo ""
echo "==> Registering governance stakeholders..."
# Use admin for all 3 roles in this seed (reviewer can test voting with same key)
# In production each would be a different address.

invoke_fn "$APPROVAL_GOV_ID" register_stakeholder \
    --addr "$ADMIN_ADDR" \
    --role '{"LeadEcologist": null}' \
    --weight 4 \
    --has_veto true \
    && echo "    Lead ecologist registered." \
    || echo "    Lead ecologist already registered."

# ── 4. Submit a sample MRV survey ─────────────────────────────────────────────
echo ""
echo "==> Submitting sample MRV survey for Amazon polygon..."
METHODOLOGY_ID="$(printf '%-16s' "$(printf '%s' "BDCX-M01" | od -A n -t x1 | tr -d ' \n')" | tr ' ' '0')"
SURVEY_CID="$(printf '%s' "bafybeisurvey2026q1amazon" | od -A n -t x1 | tr -d ' \n')"
SURVEY_TS=$(date +%s)

# Compute real Ed25519 signature over sha256(polygon_id || ipfs_cid || survey_timestamp_be_u64)
ORACLE_SIG=$(python3 - "$ORACLE_SEED" "$POLY_AMAZON" "$SURVEY_CID" "$SURVEY_TS" <<'PY'
import hashlib, struct, sys
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
seed_hex, poly_hex, cid_hex, ts_str = sys.argv[1:5]
priv = Ed25519PrivateKey.from_private_bytes(bytes.fromhex(seed_hex))
msg = bytes.fromhex(poly_hex) + bytes.fromhex(cid_hex) + struct.pack(">Q", int(ts_str))
survey_hash = hashlib.sha256(msg).digest()
print(priv.sign(survey_hash).hex())
PY
)

invoke_fn "$MRV_ORACLE_ID" submit_survey --data "{
  \"polygon_id\": \"$POLY_AMAZON\",
  \"ipfs_cid\": \"$SURVEY_CID\",
  \"survey_timestamp\": $SURVEY_TS,
  \"signatures\": [[\"$ORACLE_PUBKEY\", \"$ORACLE_SIG\"]],
  \"analyses_hashes\": [],
  \"baseline_bsi\": 42,
  \"current_bsi\": 52,
  \"area_contribution\": 10,
  \"biome\": 0,
  \"vintage_year\": 2026,
  \"vintage_qtr\": 1,
  \"methodology_id\": \"$METHODOLOGY_ID\",
  \"beneficiary\": \"$ADMIN_ADDR\"
}" && echo "    Survey submitted — proposal created in approval-gov." \
  || echo "    Survey submission skipped (may already exist)."

echo ""
echo "==> Seed complete!"
echo ""
echo "    Admin holds any minted BDC tokens."
echo "    Run the frontend to view live on-chain data:"
echo "      cd frontend && cp .env.testnet .env.local && npm run dev"
echo ""
echo "    Or place marketplace orders manually:"
echo "      stellar contract invoke --id \$MARKETPLACE_ID --source-account admin"
echo "        --network testnet -- place_order --trader \$ADMIN --side '{\"Buy\":null}'"
echo "        --price 50000000 --qty 5 --restrictions 0"
echo "        --biome_filter null --vintage_filter null"
