/**
 * useSoroban.ts — Shared Stellar wallet context hook.
 */
import { useSorobanContext, type SorobanState } from "../context/SorobanContext";

export type { SorobanState };

export function useSoroban(): SorobanState {
  return useSorobanContext();
}
