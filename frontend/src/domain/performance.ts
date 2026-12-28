import type { WorkoutRecord, ExerciseEntry, SetRecord } from './model.ts';
import { POUNDS_TO_KG } from './normalization.ts';

export const PERFORMANCE_VERSION = 'paired-records-v1';
export interface ExerciseHistoryEntry {
  readonly key: string;
  readonly record: WorkoutRecord;
  readonly exercise: ExerciseEntry;
  readonly occurrence: number;
  readonly sets: readonly SetRecord[];
}
export function exerciseHistory(records: readonly WorkoutRecord[], exerciseId: string | null): ExerciseHistoryEntry[] {
  if (!exerciseId) return [];
  return records.flatMap(record => record.exercises.filter(e => e.exerciseId === exerciseId)
    .toSorted((a, b) => a.position - b.position).map((exercise, i) => ({
      key: JSON.stringify([record.session.id, exercise.id]), record, exercise, occurrence: i + 1,
      sets: record.sets.filter(s => s.exerciseEntryId === exercise.id).toSorted((a, b) => a.position - b.position),
    }))).toSorted((a, b) => b.record.session.localDate.localeCompare(a.record.session.localDate)
      || a.record.session.id.localeCompare(b.record.session.id) || a.exercise.position - b.exercise.position);
}
/** ID order is only stable rendering order, never evidence of chronology on the same date. */
export function previousHistoryEntry(history: readonly ExerciseHistoryEntry[], current: ExerciseHistoryEntry) {
  const earlier = history.filter(e => e.record.session.localDate < current.record.session.localDate);
  const nearestDate = earlier.map(e => e.record.session.localDate).toSorted().at(-1);
  const candidates = earlier.filter(e => e.record.session.localDate === nearestDate && e.occurrence === current.occurrence);
  return candidates.length === 1 ? candidates[0]! : null;
}
export const COMPARISON_REASONS = {
  no_previous: '没有选定更早的训练记录。',
  different_exercise: '标准动作未确认或不同，不能直接比较。',
  date_order: '同日先后未记录，不能把所选记录认定为上一次。',
  occurrence: '动作在训练中的出现次序不同，暂不逐组配对。',
  context: '尚未确认两次使用相同器械、动作变式及完成标准。',
  structure: '组数、完成状态或组序发生变化，暂不强行逐组配对。',
  no_completed: '没有可配对的已完成组。',
  kind: '组类型不同，暂不把热身、正式等组混在一起比较。',
  basis: '计重方式未知、不支持或两次不同。',
  count: '每只器械的数量未知或不同。',
  values: '重量、单位或次数缺失，不能计算差值。',
  overflow: '数值超出可计算范围。',
} as const;
export type ComparisonReason = keyof typeof COMPARISON_REASONS;
export interface PerformancePair {
  readonly position: number;
  readonly currentSetId: string;
  readonly previousSetId: string;
  readonly kind: SetRecord['kind'];
  readonly loadBasis: SetRecord['load']['basis'];
  readonly type: 'same_weight' | 'same_reps' | 'unchanged' | 'both_changed';
  readonly weightDeltaKg: number;
  readonly repDelta: number;
}
export interface PerformanceComparison {
  readonly algorithmVersion: typeof PERFORMANCE_VERSION;
  readonly status: 'comparable' | 'not_comparable';
  readonly reasons: readonly ComparisonReason[];
  readonly pairs: readonly PerformancePair[];
  readonly inputRefs: readonly { sessionId: string; revision: number; entryId: string }[];
  readonly contextEvidence: 'pair_user_confirmation' | 'unknown';
}
/** A transient explicit pair confirmation never writes inferred context into either record. */
export function comparePerformance(current: ExerciseHistoryEntry, previous: ExerciseHistoryEntry | null,
  contextConfirmed = false): PerformanceComparison {
  const reasons = new Set<ComparisonReason>();
  const refs = [current, ...(previous ? [previous] : [])].map(e => ({ sessionId: e.record.session.id,
    revision: e.record.session.revision, entryId: e.exercise.id }));
  const result = (pairs: PerformancePair[] = []): PerformanceComparison => ({ algorithmVersion: PERFORMANCE_VERSION,
    status: reasons.size ? 'not_comparable' : 'comparable', reasons: [...reasons], pairs: reasons.size ? [] : pairs,
    inputRefs: refs, contextEvidence: contextConfirmed ? 'pair_user_confirmation' : 'unknown' });
  if (!previous) { reasons.add('no_previous'); return result(); }
  if (!current.exercise.exerciseId || current.exercise.exerciseId !== previous.exercise.exerciseId) reasons.add('different_exercise');
  if (previous.record.session.localDate >= current.record.session.localDate) reasons.add('date_order');
  if (current.occurrence !== previous.occurrence) reasons.add('occurrence');
  if (!contextConfirmed) reasons.add('context');
  if (current.sets.length !== previous.sets.length || current.sets.some((s, i) =>
    s.position !== previous.sets[i]?.position || s.status !== previous.sets[i]?.status)) reasons.add('structure');
  const completed = current.sets.filter(s => s.status === 'completed');
  if (!completed.length) reasons.add('no_completed');
  if (reasons.size) return result();
  const pairs: PerformancePair[] = [];
  for (const set of completed) {
    const old = previous.sets.find(s => s.position === set.position)!;
    const a = set.load, b = old.load;
    if (!['total_external', 'per_implement'].includes(a.basis) || a.basis !== b.basis) { reasons.add('basis'); continue; }
    if (a.basis === 'per_implement' && (a.implementCount === null || b.implementCount === null || a.implementCount !== b.implementCount)) {
      reasons.add('count'); continue;
    }
    if (a.value === null || b.value === null || a.unit === null || b.unit === null || set.reps === null || old.reps === null) {
      reasons.add('values'); continue;
    }
    // Strength comparison retains per-implement units; do not multiply by implementCount.
    const weightDeltaKg = a.value * (a.unit === 'lb' ? POUNDS_TO_KG : 1) - b.value * (b.unit === 'lb' ? POUNDS_TO_KG : 1);
    if (!Number.isFinite(weightDeltaKg)) { reasons.add('overflow'); continue; }
    const sameWeight = Math.abs(weightDeltaKg) < 1e-8;
    const repDelta = set.reps - old.reps;
    pairs.push({ position: set.position, currentSetId: set.id, previousSetId: old.id, kind: set.kind,
      loadBasis: a.basis, type: sameWeight ? repDelta === 0 ? 'unchanged' : 'same_weight' : repDelta === 0 ? 'same_reps' : 'both_changed',
      weightDeltaKg: sameWeight ? 0 : weightDeltaKg, repDelta });
  }
  return result(pairs);
}
