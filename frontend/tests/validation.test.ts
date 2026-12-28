import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateWorkoutSummary, parseWorkout, validateWorkout } from '../src/domain/index.ts';
import { fixture, fromCase } from './helpers.ts';

const validations = fixture<{ cases: { id: string; expected: string; value?: unknown }[] }>('validation_cases.json');
for (const c of validations.cases) {
  test('A18/' + c.id + ': ' + c.expected, () => {
    // Deliberately mutable, untrusted boundary data: bypass compile-time types to exercise runtime validation.
    const record = structuredClone(fromCase()) as unknown as {
      session: Record<string, unknown>; exercises: Record<string, unknown>[];
      sets: (Record<string, unknown> & { load: Record<string, unknown> })[];
    };
    const first = record.sets[0]!;
    switch (c.id) {
      case 'V01': first.load.value = c.value; break;
      case 'V02': first.reps = c.value; break;
      case 'V03': first.load.unit = c.value; break;
      case 'V04': first.position = c.value; break;
      case 'V05': record.sets[1]!.id = first.id; break;
      case 'V06': first.exerciseEntryId = 'orphan'; break;
      case 'V07': first.load.value = Infinity; break;
      case 'V08': first.load.value = null; first.reps = null; break;
      case 'V09': first.load.basis = 'per_implement'; first.load.implementCount = null; break;
      case 'V10': record.sets[1]!.position = first.position; break;
      default: assert.fail('New validation fixture needs a scenario: ' + c.id);
    }
    const result = validateWorkout(record);
    if (c.id === 'V08' || c.id === 'V09') {
      assert.equal(result.ok, true);
      const actual = calculateWorkoutSummary(record).externalVolume;
      assert.equal(actual.partial, true);
      assert.ok(actual.skippedSetIds.includes('s1'));
      if (result.ok && c.id === 'V08') {
        assert.equal(result.value.sets[0]!.reps, null);
        assert.equal(result.value.sets[0]!.load.value, null);
      }
    } else {
      assert.equal(result.ok, false);
      if (!result.ok) assert.ok(result.issues.length > 0);
    }
  });
}

test('A03/domain: no RIR or max-test parameter required; clone preserves notes and source text', () => {
  const base = fromCase();
  const record = { ...base, session: { ...base.session, notes: '备注' },
    sets: base.sets.map(s => ({ ...s, notes: '热身也保留', sourceText: '原文片段' })) };
  const parsed = parseWorkout(record);
  assert.deepEqual(parsed, record);
  assert.equal(Object.hasOwn(parsed.sets[0]!, 'rir'), false);
});

test('malformed external inputs reject with paths rather than coercing or silently dropping data', () => {
  for (const input of [null, [], 'training', 0, {}, { ...fromCase(), schemaVersion: 2 },
    { ...fromCase(), sets: null }, { ...fromCase(), exercises: null },
    { ...fromCase(), sets: [null] }, { ...fromCase(), session: null }]) {
    const result = validateWorkout(input);
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.issues.every(i => i.path.startsWith('$')));
  }
  const base = fromCase();
  for (const patch of [
    { reps: undefined }, { reps: '10' }, { load: null },
    { load: { ...base.sets[0]!.load, value: NaN } },
    { load: { ...base.sets[0]!.load, value: '20' } },
    { load: { ...base.sets[0]!.load, implementCount: 1.5 } },
    { load: { ...base.sets[0]!.load, unit: undefined } },
    { load: { ...base.sets[0]!.load, basis: 'inferred_stimulus' } },
    { newUnknownData: 'must not be discarded' },
  ]) {
    assert.equal(validateWorkout({ ...base, sets: [{ ...base.sets[0]!, ...patch }, ...base.sets.slice(1)] }).ok, false);
  }
});

test('session dates, timezones, revisions, exercise foreign keys and order are validated', () => {
  const base = fromCase();
  for (const patch of [{ localDate: '2026-02-30' }, { localDate: '2026-2-01' },
    { timeZone: 'not-a-timezone' }, { revision: -1 }, { revision: 0.5 }]) {
    assert.equal(validateWorkout({ ...base, session: { ...base.session, ...patch } }).ok, false);
  }
  assert.equal(validateWorkout({ ...base, session: { ...base.session, localDate: '2024-02-29' } }).ok, true);
  assert.equal(validateWorkout({ ...base, exercises: [{ ...base.exercises[0]!, sessionId: 'other' }] }).ok, false);
  assert.equal(validateWorkout({ ...base, exercises: [{ ...base.exercises[0]!, position: 2 }] }).ok, false);
  assert.equal(validateWorkout({ ...base, exercises: [base.exercises[0]!, { ...base.exercises[0]!, position: 2 }] }).ok, false);
  assert.equal(validateWorkout({ ...base, sets: [{ ...base.sets[0]!, position: 5 }] }).ok, false);
});

test('sparse arrays and inherited fields cannot evade boundary validation', () => {
  assert.equal(validateWorkout({ ...fromCase(), sets: new Array(1) }).ok, false);
  assert.equal(validateWorkout({ ...fromCase(), exercises: new Array(1) }).ok, false);
  const inherited = Object.create(fromCase().session) as unknown;
  assert.equal(validateWorkout({ ...fromCase(), session: inherited }).ok, false);
  assert.throws(() => calculateWorkoutSummary(fromCase(), { targetRegionIds: new Array(1) }), TypeError);
});

test('AI fixture expected structured drafts are representable; this does not test text parsing', () => {
  const ai = fixture<{ cases: { id: string; text: string; expectedSetPairs?: [number, number][];
    expectedReps?: number[]; expectedLoadValues?: null[] }[] }>('ai_cases.json');
  for (const c of ai.cases.filter(c => c.id === 'AI01' || c.id === 'AI03')) {
    const base = fromCase();
    const pairs = c.expectedSetPairs ?? c.expectedReps!.map((reps, i) => [c.expectedLoadValues![i]!, reps]);
    const record = { ...base, session: { ...base.session, rawText: c.text }, sets: pairs.map((pair, i) => ({
      ...base.sets[0]!, id: c.id + '-' + i, position: i + 1,
      load: { ...base.sets[0]!.load, value: pair[0] }, reps: pair[1],
    })) };
    const parsed = parseWorkout(record);
    assert.deepEqual(parsed.sets.map(s => [s.load.value, s.reps]), pairs);
    assert.equal(parsed.session.rawText, c.text);
  }
});
