#![allow(dead_code)]
use soroban_sdk::{
    symbol_short, xdr::ToXdr, Address, Bytes, BytesN, Env, IntoVal, Symbol, Val, Vec,
};

use crate::types::BdcTokenValue;

const INSTANCE_LIFETIME_THRESHOLD: u32 = 17_280;
const INSTANCE_BUMP_AMOUNT: u32 = 518_400;
const PERSISTENT_LIFETIME_THRESHOLD: u32 = 17_280;
const PERSISTENT_BUMP_AMOUNT: u32 = 518_400;

pub fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_LIFETIME_THRESHOLD, INSTANCE_BUMP_AMOUNT);
}

pub fn bump_persistent<K: IntoVal<Env, Val>>(env: &Env, key: &K) {
    env.storage().persistent().extend_ttl(
        key,
        PERSISTENT_LIFETIME_THRESHOLD,
        PERSISTENT_BUMP_AMOUNT,
    );
}

pub fn admin_key() -> Symbol {
    symbol_short!("Admin")
}

pub fn token_id_counter_key() -> Symbol {
    symbol_short!("TIDC")
}

pub fn total_supply_key() -> Symbol {
    symbol_short!("TSup")
}

pub fn authorized_minter_key() -> Symbol {
    symbol_short!("AMnt")
}

pub fn authorized_burner_key() -> Symbol {
    symbol_short!("ABrn")
}

// Admin
pub fn write_admin(env: &Env, admin: &Address) {
    env.storage().instance().set(&admin_key(), admin);
    bump_instance(env);
}

pub fn read_admin(env: &Env) -> Address {
    env.storage()
        .instance()
        .get(&admin_key())
        .expect("Admin not set")
}

pub fn has_admin(env: &Env) -> bool {
    env.storage().instance().has(&admin_key())
}

// Token ID Counter
pub fn write_token_id_counter(env: &Env, count: u64) {
    env.storage()
        .instance()
        .set(&token_id_counter_key(), &count);
    bump_instance(env);
}

pub fn read_token_id_counter(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&token_id_counter_key())
        .expect("Token ID counter not set")
}

// Total Supply
pub fn write_total_supply(env: &Env, count: u64) {
    env.storage().instance().set(&total_supply_key(), &count);
    bump_instance(env);
}

pub fn read_total_supply(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&total_supply_key())
        .expect("Total supply not set")
}

// Authorized Minter
pub fn write_authorized_minter(env: &Env, minter: &Address) {
    env.storage()
        .instance()
        .set(&authorized_minter_key(), minter);
    bump_instance(env);
}

pub fn read_authorized_minter(env: &Env) -> Address {
    env.storage()
        .instance()
        .get(&authorized_minter_key())
        .expect("Authorized minter not set")
}

pub fn has_authorized_minter(env: &Env) -> bool {
    env.storage().instance().has(&authorized_minter_key())
}

// Authorized burner
pub fn write_authorized_burner(env: &Env, burner: &Address) {
    env.storage()
        .instance()
        .set(&authorized_burner_key(), burner);
    bump_instance(env);
}

pub fn read_authorized_burner(env: &Env) -> Address {
    env.storage()
        .instance()
        .get(&authorized_burner_key())
        .unwrap()
}

pub fn has_authorized_burner(env: &Env) -> bool {
    env.storage().instance().has(&authorized_burner_key())
}

// Token storage keys (prefix 0x01 + token_id big-endian)
pub fn token_storage_key(env: &Env, token_id: u64) -> Bytes {
    let mut key = Bytes::new(env);
    key.append(&Bytes::from_slice(env, &[0x01]));
    let id_bytes = token_id.to_be_bytes();
    key.append(&Bytes::from_slice(env, &id_bytes));
    key
}

pub fn write_token(env: &Env, token_id: u64, token: &BdcTokenValue) {
    let key = token_storage_key(env, token_id);
    env.storage().persistent().set(&key, token);
    bump_persistent(env, &key);
}

pub fn read_token(env: &Env, token_id: u64) -> Option<BdcTokenValue> {
    let key = token_storage_key(env, token_id);
    env.storage().persistent().get(&key)
}

pub fn has_token(env: &Env, token_id: u64) -> bool {
    let key = token_storage_key(env, token_id);
    env.storage().persistent().has(&key)
}

// Owner count keys (prefix 0x02 + owner address XDR)
pub fn owner_count_key(env: &Env, owner: &Address) -> Bytes {
    let mut key = Bytes::new(env);
    key.append(&Bytes::from_slice(env, &[0x02]));
    key.append(&owner.to_xdr(env));
    key
}

pub fn write_owner_count(env: &Env, owner: &Address, count: u64) {
    let key = owner_count_key(env, owner);
    env.storage().persistent().set(&key, &count);
    bump_persistent(env, &key);
}

pub fn read_owner_count(env: &Env, owner: &Address) -> u64 {
    let key = owner_count_key(env, owner);
    env.storage().persistent().get(&key).unwrap_or(0)
}

// Polygon token count keys (prefix 0x03 + polygon_id XDR)
pub fn polygon_token_count_key(env: &Env, polygon_id: &BytesN<32>) -> Bytes {
    let mut key = Bytes::new(env);
    key.append(&Bytes::from_slice(env, &[0x03]));
    key.append(&polygon_id.to_xdr(env));
    key
}

pub fn write_polygon_token_count(env: &Env, polygon_id: &BytesN<32>, count: u64) {
    let key = polygon_token_count_key(env, polygon_id);
    env.storage().persistent().set(&key, &count);
    bump_persistent(env, &key);
}

pub fn read_polygon_token_count(env: &Env, polygon_id: &BytesN<32>) -> u64 {
    let key = polygon_token_count_key(env, polygon_id);
    env.storage().persistent().get(&key).unwrap_or(0)
}

// Owner token IDs index (prefix 0x04 + owner address XDR)
pub fn owner_tokens_key(env: &Env, owner: &Address) -> Bytes {
    let mut key = Bytes::new(env);
    key.append(&Bytes::from_slice(env, &[0x04]));
    key.append(&owner.to_xdr(env));
    key
}

pub fn read_owner_tokens(env: &Env, owner: &Address) -> Vec<u64> {
    let key = owner_tokens_key(env, owner);
    env.storage()
        .persistent()
        .get(&key)
        .unwrap_or_else(|| Vec::new(env))
}

pub fn write_owner_tokens(env: &Env, owner: &Address, tokens: &Vec<u64>) {
    let key = owner_tokens_key(env, owner);
    env.storage().persistent().set(&key, tokens);
    bump_persistent(env, &key);
}

pub fn add_owner_token(env: &Env, owner: &Address, token_id: u64) {
    let mut tokens = read_owner_tokens(env, owner);
    tokens.push_back(token_id);
    write_owner_tokens(env, owner, &tokens);
}

pub fn remove_owner_token(env: &Env, owner: &Address, token_id: u64) {
    let tokens = read_owner_tokens(env, owner);
    let mut updated = Vec::new(env);
    for i in 0..tokens.len() {
        let id = tokens.get(i).unwrap();
        if id != token_id {
            updated.push_back(id);
        }
    }
    write_owner_tokens(env, owner, &updated);
}
