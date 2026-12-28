import test from 'node:test';
import assert from 'node:assert/strict';
import { exerciseHistory, previousHistoryEntry, comparePerformance } from '../src/domain/performance.ts';
import { blankForm, blankSet, defaultPreferences, toRecord } from '../src/app/model.ts';
import { COMMON_EXERCISES } from '../src/domain/exercises.ts';
import type { WorkoutRecord } from '../src/domain/model.ts';
import type { FormSet } from '../src/app/model.ts';

function record(id: string, date: string, patch: Partial<FormSet> = {}, count = 2, exerciseId: string | null = COMMON_EXERCISES[0]!.id) {
  const f = blankForm(defaultPreferences()); f.id = id; f.localDate = date;
  f.exercises[0]!.rawName = '卧推'; f.exercises[0]!.exerciseId = exerciseId;
  f.exercises[0]!.sets = Array.from({ length: count }, () => ({ ...blankSet('kg'), weight: '40', reps: '8', kind: 'working', basis: 'total_external', ...patch }));
  return toRecord(f);
}
function compare(a: WorkoutRecord, b: WorkoutRecord, confirmed = true) {
  const current = exerciseHistory([a], a.exercises[0]!.exerciseId)[0]!;
  const previous = exerciseHistory([b], b.exercises[0]!.exerciseId)[0]!;
  return comparePerformance(current, previous, confirmed);
}

test('V11-02/03: comparable same-weight and same-rep differences are per set, never an overall score', () => {
  const old = record('old', '2026-11-20');
  const current = record('new', '2026-11-24', { reps: '10' });
  const before = structuredClone([current, old]);
  assert.deepEqual(compare(current, old).pairs.map(p => [p.type, p.repDelta]), [['same_weight', 2], ['same_weight', 2]]);
  assert.deepEqual(compare(record('up', '2026-11-24', { weight: '42' }), old).pairs.map(p => [p.type, p.weightDeltaKg]), [['same_reps', 2], ['same_reps', 2]]);
  assert.equal(compare(record('down', '2026-11-24', { reps: '6' }), old).pairs[0]!.repDelta, -2);
  assert.equal(compare(record('same', '2026-11-24'), old).pairs[0]!.type, 'unchanged');
  assert.equal(compare(record('mixed', '2026-11-24', { weight: '42', reps: '10' }), old).pairs[0]!.type, 'both_changed');
  assert.deepEqual([current, old], before);
});

test('V11-04: equipment/variant confirmation is pair-scoped, different identity never merges', () => {
  const old = record('old', '2026-11-20'); const current = record('new', '2026-11-24');
  assert.ok(compare(current, old, false).reasons.includes('context'));
  assert.ok(compare(current, record('other', '2026-11-20', {}, 2, COMMON_EXERCISES[1]!.id)).reasons.includes('different_exercise'));
  const result = compare(current, old);
  assert.equal(result.contextEvidence, 'pair_user_confirmation');
  assert.deepEqual(result.inputRefs.map(r => r.sessionId), ['new', 'old']);
});

for (const [name, patch, reason] of [
  ['unknown basis', { basis: 'unknown' }, 'basis'], ['assisted', { basis: 'assisted' }, 'basis'],
  ['bodyweight', { basis: 'bodyweight' }, 'basis'], ['missing weight', { weight: '' }, 'values'],
  ['missing unit', { unit: null }, 'values'], ['missing reps', { reps: '' }, 'values'],
] as const) test('V11-04/06: ' + name + ' does not fabricate comparisons', () => {
  const result = compare(record('new', '2026-11-24', patch), record('old', '2026-11-20'));
  assert.equal(result.status, 'not_comparable'); assert.ok(result.reasons.includes(reason)); assert.deepEqual(result.pairs, []);
});

test('V11-05: dates select only strictly earlier records; multiple nearest sessions and same-day order are ambiguous', () => {
  const a = record('z', '2026-11-24'); const b = record('a', '2026-11-20'); const c = record('b', '2026-11-20');
  let h = exerciseHistory([b, a], COMMON_EXERCISES[0]!.id);
  assert.equal(previousHistoryEntry(h, h[0]!)?.record.session.id, 'a');
  h = exerciseHistory([a, b, c], COMMON_EXERCISES[0]!.id);
  assert.equal(previousHistoryEntry(h, h[0]!), null);
  assert.ok(compare(a, record('same-day', '2026-11-24')).reasons.includes('date_order'));
  assert.ok(compare(a, record('future', '2026-11-25')).reasons.includes('date_order'));
});

test('V11-06: changed counts/statuses and repeated occurrences do not force pairing; history keeps every set', () => {
  const a = record('new', '2026-11-24'); const b = record('old', '2026-11-20');
  assert.ok(compare(record('changed', '2026-11-24', {}, 3), b).reasons.includes('structure'));
  assert.ok(compare(record('planned', '2026-11-24', { status: 'planned' }), b).reasons.includes('structure'));
  const current = exerciseHistory([a], COMMON_EXERCISES[0]!.id)[0]!;
  const previous = exerciseHistory([b], COMMON_EXERCISES[0]!.id)[0]!;
  assert.ok(comparePerformance({ ...current, occurrence: 2 }, previous, true).reasons.includes('occurrence'));
  const planned = record('full', '2026-11-24', { status: 'planned' }, 3);
  assert.equal(exerciseHistory([planned], COMMON_EXERCISES[0]!.id)[0]!.sets.length, 3);
  assert.equal(compare(planned, record('plan-old', '2026-11-20', { status: 'planned' }, 3)).status, 'not_comparable');
});

test('units compare without display rounding or multiplying per-implement strength', () => {
  const old = record('old', '2026-11-20', { weight: '100', unit: 'lb' });
  assert.equal(compare(record('new', '2026-11-24', { weight: '45.359237' }), old).pairs[0]!.type, 'unchanged');
  const a = record('a', '2026-11-24', { basis: 'per_implement', weight: '22', count: '2' });
  const b = record('b', '2026-11-20', { basis: 'per_implement', weight: '20', count: '2' });
  assert.equal(compare(a, b).pairs[0]!.weightDeltaKg, 2);
  assert.ok(compare(a, record('other', '2026-11-20', { basis: 'per_implement', count: '' })).reasons.includes('count'));
  assert.ok(compare(a, record('other', '2026-11-20', { basis: 'per_implement', count: '1' })).reasons.includes('count'));
});

test('unconfirmed identical raw names do not join history; editing/deleting affects recomputed results', () => {
  const a = record('a', '2026-11-24'); const b = record('b', '2026-11-20');
  const custom = record('custom', '2026-11-21', {}, 2, null);
  assert.equal(exerciseHistory([a, b, custom], COMMON_EXERCISES[0]!.id).length, 2);
  assert.deepEqual(exerciseHistory([custom], null), []);
  const h = exerciseHistory([a], COMMON_EXERCISES[0]!.id);
  assert.equal(previousHistoryEntry(h, h[0]!), null);
  assert.deepEqual(comparePerformance(h[0]!, null).reasons, ['no_previous']);
  assert.equal(compare(record('edited', '2026-11-24', { weight: '41' }), b).pairs[0]!.weightDeltaKg, 1);
});

test('legacy group tags do not gate objective per-set comparisons',()=>{for(const kind of ['unknown','warmup','drop'] as const){assert.equal(compare(record('new','2026-11-24',{kind}),record('old','2026-11-20')).status,'comparable');}});
