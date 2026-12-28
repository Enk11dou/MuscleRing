import type { Load } from './model.ts';

export const POUNDS_TO_KG = 0.45359237;
export type LoadSkipReason =
  | 'unknown_weight' | 'unknown_unit' | 'unknown_implement_count'
  | 'unsupported_load_basis' | 'numeric_overflow' | 'unknown_reps';
export type NormalizedLoad =
  | { readonly externalKg: number; readonly reason: null }
  | { readonly externalKg: null; readonly reason: LoadSkipReason };

/** Call after record validation. No inferred bodyweight, assistance, or implement count. */
export function normalizeExternalLoad(load: Load): NormalizedLoad {
  if (load.basis !== 'total_external' && load.basis !== 'per_implement') {
    return { externalKg: null, reason: 'unsupported_load_basis' };
  }
  if (load.value === null) return { externalKg: null, reason: 'unknown_weight' };
  if (load.unit === null) return { externalKg: null, reason: 'unknown_unit' };
  if (load.basis === 'per_implement' && load.implementCount === null) {
    return { externalKg: null, reason: 'unknown_implement_count' };
  }
  const count = load.basis === 'per_implement' ? load.implementCount! : 1;
  const externalKg = load.value * (load.unit === 'lb' ? POUNDS_TO_KG : 1) * count;
  return Number.isFinite(externalKg)
    ? { externalKg, reason: null }
    : { externalKg: null, reason: 'numeric_overflow' };
}
