import test from 'node:test';
import assert from 'node:assert/strict';
import { setStrengthReference, strengthReferences, EPLEY_POLICY } from '../src/domain/strength.ts';
import { exerciseHistory } from '../src/domain/performance.ts';
import type { SetRecord } from '../src/domain/model.ts';
import { calculateWorkoutSummary } from '../src/domain/summary.ts';
import { fromCase } from './helpers.ts';
const source = { sessionId: 'strength-fixture', revision: 3, entryId: 'entry' };
const set: SetRecord = { id: 'group', exerciseEntryId: 'entry', position: 1, kind: 'working', status: 'completed',
  load: { value: 40, unit: 'kg', basis: 'total_external', implementCount: null }, reps: 10 };

test('V11-07: Epley reference is versioned, source-linked, uncalibrated and never a true baseline', () => {
  const before = structuredClone(set); const r = setStrengthReference(set, source);
  assert.equal(r.status, 'reference'); assert.ok(Math.abs(r.valueKg! - 53.33333333333333) < 1e-10);
  assert.equal(r.kind, 'estimated'); assert.equal(r.experimental, true); assert.equal(r.formulaApplied, true);
  assert.equal(r.calibrationStatus, 'uncalibrated'); assert.equal(r.effortEvidence, 'unknown');
  assert.equal(r.validationError.value, null); assert.equal(r.abilityBaselineKg, null); assert.equal(r.relativeLoad, null);
  assert.equal(r.formulaVersion, 'epley-1over30-v1'); assert.deepEqual(r.domainPolicy, EPLEY_POLICY);
  assert.deepEqual(r.inputRef, { ...source, setId: 'group' }); assert.deepEqual(set, before);
});

test('V11-08: one rep is an observed completed load, without applying a max estimate', () => {
  const r = setStrengthReference({ ...set, reps: 1 }, source);
  assert.equal(r.status, 'recorded_single'); assert.equal(r.observedSingleKg, 40); assert.equal(r.valueKg, null);
  assert.equal(r.kind, 'recorded'); assert.equal(r.experimental, false); assert.equal(r.formulaApplied, false);
  assert.equal(r.abilityBaselineKg, null);
});

for (const [label, input, reason] of [
  ['11 reps', { ...set, reps: 11 }, 'outside_range'],
  ['missing reps', { ...set, reps: null }, 'invalid_reps'],
  ['zero reps', { ...set, reps: 0 }, 'invalid_reps'],
  ['fractional reps', { ...set, reps: 1.5 }, 'invalid_reps'],
  ['planned', { ...set, status: 'planned' }, 'not_completed'],
  ['skipped', { ...set, status: 'skipped' }, 'not_completed'],
  ['unknown basis', { ...set, load: { ...set.load, basis: 'unknown' } }, 'unsupported_basis'],
  ['bodyweight', { ...set, load: { ...set.load, basis: 'bodyweight' } }, 'unsupported_basis'],
  ['assistance', { ...set, load: { ...set.load, basis: 'assisted' } }, 'unsupported_basis'],
  ['missing weight', { ...set, load: { ...set.load, value: null } }, 'missing_weight'],
  ['zero external weight', { ...set, load: { ...set.load, value: 0 } }, 'nonpositive_weight'],
  ['missing unit', { ...set, load: { ...set.load, unit: null } }, 'missing_unit'],
  ['missing implement count', { ...set, load: { ...set.load, basis: 'per_implement', implementCount: null } }, 'unknown_count'],
  ['overflow', { ...set, load: { ...set.load, value: Number.MAX_VALUE } }, 'numeric_overflow'],
  ['underflow', { ...set, load: { ...set.load, value: Number.MIN_VALUE, unit: 'lb' } }, 'numeric_overflow'],
] as const) test('V11-08: ' + label + ' retains an explicit unavailable reason', () => {
  const r = setStrengthReference(input, source);
  assert.equal(r.status, 'unavailable'); assert.equal(r.valueKg, null); assert.equal(r.observedSingleKg, null);
  assert.ok(r.reasons.includes(reason)); assert.equal(r.formulaApplied, false);
});

test('V11-09/10: per-implement basis never multiplies estimates; pounds normalize without rounding', () => {
  const r = setStrengthReference({ ...set, load: { value: 20, unit: 'kg', basis: 'per_implement', implementCount: 2 } }, source);
  assert.ok(Math.abs(r.valueKg! - 26.666666666666666) < 1e-10); assert.equal(r.loadBasis, 'per_implement');
  assert.equal(r.implementCount, 2);
  const lb = setStrengthReference({ ...set, load: { ...set.load, value: 100, unit: 'lb' } }, source);
  assert.ok(Math.abs(lb.valueKg! - 100 * .45359237 * (1 + 10 / 30)) < 1e-10);
  const record = fromCase();
  const volume = (load: SetRecord['load']) => calculateWorkoutSummary({ ...record,
    sets: [{ ...set, exerciseEntryId: record.exercises[0]!.id, load }] }).externalVolume.subtotalKgReps;
  assert.equal(volume({ value: 20, unit: 'kg', basis: 'per_implement', implementCount: 2 }), 400);
  assert.ok(Math.abs(volume({ value: 100, unit: 'lb', basis: 'total_external', implementCount: null })! - 453.59237) < 1e-9);
});

test('unknown group kind and nonmaximal wording never infer RIR, calibration or true ability', () => {
  const r = setStrengthReference({ ...set, kind: 'unknown', notes: '还可以再做几次，并没有尽力' }, source);
  assert.equal(r.status, 'reference'); assert.equal(r.calibrationStatus, 'uncalibrated'); assert.equal(r.effortEvidence, 'unknown');
  assert.ok(!r.limitations.some(s => s.includes('组类型'))); assert.equal(r.abilityBaselineKg, null);
});

test('all original groups remain; edit/delete and changed revision recompute from source without cache', () => {
  const base = fromCase();
  const r = { ...base, exercises: base.exercises.map(e => ({ ...e, exerciseId: 'common-v1:barbell-bench' })) };
  const entry = exerciseHistory([r], 'common-v1:barbell-bench')[0]!;
  const before = structuredClone(entry);
  assert.equal(strengthReferences(entry).length, entry.sets.length); assert.deepEqual(entry, before);
  const changed = { ...entry, record: { ...entry.record, session: { ...entry.record.session, revision: 4 } },
    sets: [{ ...set, load: { ...set.load, value: 45 } }] };
  const reference = strengthReferences(changed)[0]!;
  assert.equal(reference.valueKg, 60); assert.equal(reference.inputRef.revision, 4);
  assert.deepEqual(strengthReferences({ ...entry, sets: [] }), []);
});

test('legacy group types never change an estimate or mutate original metadata',()=>{const kinds=['warmup','working','drop','unknown'] as const;for(const kind of kinds){const input={...set,kind};const before=structuredClone(input);assert.equal(setStrengthReference(input,source).valueKg,setStrengthReference(set,source).valueKg);assert.deepEqual(input,before);}});
