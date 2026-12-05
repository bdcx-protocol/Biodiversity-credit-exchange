use soroban_sdk::{contracttype, Address, Bytes, BytesN, Vec};

#[derive(Clone, Debug)]
#[contracttype]
pub struct Point {
    pub lat: i64,
    pub lon: i64,
}

#[derive(Clone, Debug)]
#[contracttype]
pub struct ClaimData {
    pub period_start: u64,
    pub period_end: u64,
    pub purpose: Bytes,
    pub jurisdiction: Bytes,
}

#[derive(Clone, Debug)]
#[contracttype]
pub struct RetirementReceipt {
    pub receipt_id: BytesN<32>,
    pub retirer: Address,
    pub token_ids: Vec<u64>,
    pub polygon_id: BytesN<32>,
    pub total_credits: u64,
    pub claim_period_start: u64,
    pub claim_period_end: u64,
    pub purpose: Bytes,
    pub jurisdiction: Bytes,
    pub merkle_root: BytesN<32>,
    pub timestamp: u64,
    pub block_height: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[contracttype]
pub enum Biome {
    TropicalForest = 0,
    TemperateForest = 1,
    Grassland = 2,
    Wetland = 3,
    Mangrove = 4,
    CoralReef = 5,
    Other = 6,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[contracttype]
pub enum BdcState {
    Active = 0,
    Retired = 1,
}

#[derive(Clone, Debug)]
#[contracttype]
pub struct BdcMetadata {
    pub token_id: u64,
    pub polygon_id: BytesN<32>,
    pub methodology_id: BytesN<8>,
    pub survey_ipfs_cid: Bytes,
    pub baseline_bsi: u32,
    pub current_bsi: u32,
    pub area_ha_contribution: u64,
    pub biome: Biome,
    pub vintage_year: u32,
    pub vintage_quarter: u32,
    pub approval_governance_id: Address,
    pub metadata_uri: Bytes,
    pub state: BdcState,
    pub retired_at: Option<u64>,
    pub retirement_receipt: Option<BytesN<32>>,
}
