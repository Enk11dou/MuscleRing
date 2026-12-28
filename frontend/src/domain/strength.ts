import type { SetRecord } from './model.ts';
import type { ExerciseHistoryEntry } from './performance.ts';
import { POUNDS_TO_KG } from './normalization.ts';

/** An explicit software formula variant, not an assertion of personal predictive accuracy. */
export const EPLEY_POLICY = {
  formulaId: 'epley', formulaVersion: 'epley-1over30-v1',
  expression: 'w * (1 + reps / 30)', minReps: 2, maxReps: 10,
  rangeEvidence: 'conservative_product_display_policy_not_universal_validation',
} as const;
export const STRENGTH_REASONS = {
  not_completed: '计划或跳过组不作已完成能力参考',
  warmup: '热身组已保留，不用于这项估算',
  unsupported_basis: '计重方式未知、自重或辅助量，暂不估算',
  unknown_count: '每只器械数量未明确，暂不估算',
  missing_weight: '重量未提供',
  missing_unit: '重量单位未提供',
  nonpositive_weight: '零或无效外部负重不用于e1RM参考',
  invalid_reps: '次数未知或不是有效正整数',
  outside_range: '超过首版2–10次的展示范围',
  numeric_overflow: '数值超出可计算范围',
} as const;
export type StrengthReason = keyof typeof STRENGTH_REASONS;
export interface StrengthReference {
  readonly status: 'reference' | 'recorded_single' | 'unavailable';
  readonly valueKg: number | null;
  readonly observedSingleKg: number | null;
  readonly kind: 'estimated' | 'recorded' | 'unavailable';
  readonly experimental: boolean;
  readonly formulaApplied: boolean;
  readonly formulaId: typeof EPLEY_POLICY.formulaId;
  readonly formulaVersion: typeof EPLEY_POLICY.formulaVersion;
  readonly domainPolicy: typeof EPLEY_POLICY;
  readonly calibrationStatus: 'uncalibrated';
  readonly effortEvidence: 'unknown';
  readonly abilityBaselineKg: null;
  readonly relativeLoad: null;
  readonly validationError: { readonly value: null; readonly reason: 'individual_error_not_established' };
  readonly loadBasis: SetRecord['load']['basis'];
  readonly implementCount: number | null;
  readonly position: number;
  readonly reasons: readonly StrengthReason[];
  readonly limitations: readonly string[];
  readonly inputRef: { readonly sessionId: string; readonly revision: number; readonly entryId: string; readonly setId: string };
}
/** No RIR inference, cross-machine pooling, max selection, or writes to source records. */
export function setStrengthReference(set: SetRecord, source: { sessionId: string; revision: number; entryId: string }): StrengthReference {
  const reasons: StrengthReason[] = [];
  const l = set.load;
  const limitations = ['训练组公式外推，不是真实极限或能力下界', '努力程度、器械与动作条件未校准', '个人预测误差未知，不用于自动加重'];
  if (set.status !== 'completed') reasons.push('not_completed');
  if (l.basis !== 'total_external' && l.basis !== 'per_implement') reasons.push('unsupported_basis');
  if (l.basis === 'per_implement' && (l.implementCount === null || !Number.isSafeInteger(l.implementCount) || l.implementCount < 1)) reasons.push('unknown_count');
  if (l.value === null) reasons.push('missing_weight');
  else if (!Number.isFinite(l.value) || l.value <= 0) reasons.push('nonpositive_weight');
  if (l.unit !== 'kg' && l.unit !== 'lb') reasons.push('missing_unit');
  if (set.reps === null || !Number.isSafeInteger(set.reps) || set.reps < 1) reasons.push('invalid_reps');
  else if (set.reps > EPLEY_POLICY.maxReps) reasons.push('outside_range');
  let valueKg: number | null = null, observedSingleKg: number | null = null;
  let status: StrengthReference['status'] = 'unavailable';
  if (!reasons.length) {
    // Preserve per-implement basis: multiplying by two would change what the reference means.
    const wKg = l.value! * (l.unit === 'lb' ? POUNDS_TO_KG : 1);
    if (!Number.isFinite(wKg) || wKg <= 0) reasons.push('numeric_overflow');
    else if (set.reps === 1) { observedSingleKg = wKg; status = 'recorded_single'; }
    else {
      const estimate = wKg * (1 + set.reps! / 30);
      if (!Number.isFinite(estimate)) reasons.push('numeric_overflow');
      else { valueKg = estimate; status = 'reference'; }
    }
  }
  return { status, valueKg, observedSingleKg, kind: status === 'reference' ? 'estimated' : status === 'recorded_single' ? 'recorded' : 'unavailable',
    experimental: status === 'reference', formulaApplied: status === 'reference',
    formulaId: EPLEY_POLICY.formulaId, formulaVersion: EPLEY_POLICY.formulaVersion, domainPolicy: EPLEY_POLICY,
    calibrationStatus: 'uncalibrated', effortEvidence: 'unknown', abilityBaselineKg: null, relativeLoad: null,
    validationError: { value: null, reason: 'individual_error_not_established' },
    loadBasis: l.basis, implementCount: l.implementCount, position: set.position, reasons, limitations,
    inputRef: { ...source, setId: set.id } };
}
export function strengthReferences(entry: Pick<ExerciseHistoryEntry, 'record' | 'exercise' | 'sets'>): StrengthReference[] {
  return entry.sets.map(set => setStrengthReference(set, { sessionId: entry.record.session.id,
    revision: entry.record.session.revision, entryId: entry.exercise.id }));
}
