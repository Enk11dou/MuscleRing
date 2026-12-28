import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateWorkoutSummary, parseWorkout, updateSet, removeSet,
  appendSet, reorderSets, RevisionConflictError, WorkoutValidationError } from '../src/domain/index.ts';
import { fixture, fromCase, syntheticCatalog, testOptions, workoutCases, targets } from './helpers.ts';
import type { WorkoutRecord } from '../src/domain/index.ts';

for (const c of workoutCases) {
  test(c.id + ': full fixture record, individual sets and external arithmetic', () => {
    const record = fromCase(c);
    const original = structuredClone(record);
    const parsed = parseWorkout(record);
    assert.deepEqual(parsed, original);
    assert.notEqual(parsed, record);
    const actual = calculateWorkoutSummary(record, testOptions());
    assert.equal(actual.recordedSetCount, c.expected.recordedSetCount);
    assert.equal(actual.completedSetCount, c.expected.completedSetCount);
    const expected = c.expected.externalVolume;
    if (expected.subtotalKgReps === null) assert.equal(actual.externalVolume.subtotalKgReps, null);
    else assert.ok(Math.abs(actual.externalVolume.subtotalKgReps! - expected.subtotalKgReps) < 1e-8);
    assert.equal(actual.externalVolume.partial, expected.partial);
    assert.deepEqual(actual.externalVolume.skippedSetIds, expected.skippedSetIds);
    if (c.expected.normalizedExternalKg) {
      assert.deepEqual(actual.externalVolume.normalizedLoads.map(l => l.externalKg), c.expected.normalizedExternalKg);
    }
    if (c.expected.syntheticCoverage) {
      for (const [key, value] of Object.entries(c.expected.syntheticCoverage)) {
        assert.deepEqual(actual.coverage[key as keyof typeof actual.coverage], value);
      }
    }
    if (c.expected.experimentalLoadScore) assert.deepEqual(actual.experimentalLoadScore, c.expected.experimentalLoadScore);
    if (c.expected.productionCoverage) {
      const coverage = calculateWorkoutSummary(record).coverage;
      for (const [key, value] of Object.entries(c.expected.productionCoverage)) {
        assert.deepEqual(coverage[key as keyof typeof coverage], value);
      }
    }
    assert.deepEqual(record, original, 'parsing and computing must not mutate input');
  });
}

test('A04: edit and delete recompute 1420 -> 1460 -> 1100 without changing other set IDs', () => {
  const record = fromCase();
  const edited = updateSet(record, 's3', { load: { ...record.sets[2]!.load, value: 50 } }, 0);
  assert.equal(calculateWorkoutSummary(edited).externalVolume.subtotalKgReps, 1460);
  assert.equal(edited.session.revision, 1);
  const removed = removeSet(edited, 's4', 1);
  assert.equal(calculateWorkoutSummary(removed).externalVolume.subtotalKgReps, 1100);
  assert.deepEqual(removed.sets.map(s => s.id), ['s1', 's2', 's3']);
  assert.equal(removed.session.revision, 2);
  assert.equal(record.sets[2]!.load.value, 45);
});

test('append, reorder and middle deletion keep stable IDs and reindex only positions', () => {
  const { exerciseEntryId: _parent, position: _position, ...newSet } = fromCase().sets[0]!;
  const added = appendSet(fromCase(), 'W01-entry', { ...newSet, id: 's5', kind: 'drop' }, 0);
  assert.equal(added.sets.length, 5);
  assert.equal(added.sets[4]!.position, 5);
  const reordered = reorderSets(added, 'W01-entry', ['s5', 's1', 's2', 's3', 's4'], 1);
  assert.equal(reordered.sets.find(s => s.id === 's5')!.position, 1);
  const removed = removeSet(reordered, 's2', 2);
  assert.deepEqual(removed.sets.toSorted((a, b) => a.position - b.position).map(s => s.id), ['s5', 's1', 's3', 's4']);
  assert.equal(removed.sets.find(s => s.id === 's3')!.load.value, 45);
  assert.equal(removed.sets.find(s => s.id === 's5')!.kind, 'drop');
});

test('stale revisions and unknown IDs fail without mutation', () => {
  const record = fromCase();
  const original = structuredClone(record);
  assert.throws(() => updateSet(record, 's1', { reps: 20 }, 3), RevisionConflictError);
  assert.throws(() => removeSet(record, 'unknown', 0), RangeError);
  assert.throws(() => reorderSets(record, 'W01-entry', ['s1'], 0), TypeError);
  assert.deepEqual(record, original);
});

test('ID replacement and invalid updates fail rather than silently corrupting records', () => {
  assert.throws(() => updateSet(fromCase(), 's1', { id: 's9' } as never, 0), TypeError);
  assert.throws(() => updateSet(fromCase(), 's1', { reps: 0 }, 0), WorkoutValidationError);
  const { exerciseEntryId: _parent, position: _position, ...set } = fromCase().sets[0]!;
  assert.throws(() => appendSet(fromCase(), 'W01-entry', set, 0), WorkoutValidationError);
});

test('A05: duplicate targets and repeated regions never double-count a set', () => {
  const mapping = syntheticCatalog();
  const repeated = { ...mapping, mappings: [{ ...mapping.mappings[0]!, regionIds: ['abstract_a', 'abstract_a', 'abstract_b'] }] };
  const summary = calculateWorkoutSummary(fromCase(), { ...testOptions(), mapping: repeated,
    targetRegionIds: [...targets, targets[0]!] });
  assert.equal(summary.recordedSetCount, 4);
  assert.deepEqual(summary.coverage.regionCounts, { abstract_a: 4, abstract_b: 4, abstract_c: 0 });
  assert.equal(summary.coverage.ratio, 2 / 3);
  assert.equal(summary.coverage.scope, 'test');
});

test('A07: unresolved real map stays blocked and cannot expose fake zero counts', () => {
  const gaps = fixture('production_map_gaps.json');
  const coverage = calculateWorkoutSummary(fromCase(), { mapping: gaps }).coverage;
  assert.equal(coverage.mapReady, false);
  assert.equal(coverage.regionCounts, null);
  assert.equal(coverage.ratio, null);
  assert.ok(coverage.gaps.some(g => g.startsWith('G03')));
  assert.deepEqual(coverage.unmappedSetIds, ['s1', 's2', 's3', 's4']);
});

test('synthetic catalog is rejected by default even when version and mappings exist', () => {
  const result = calculateWorkoutSummary(fromCase(), { mapping: syntheticCatalog(), targetRegionIds: targets });
  assert.equal(result.coverage.mapReady, false);
  assert.equal(result.coverage.ratio, null);
  assert.ok(result.coverage.gaps.includes('synthetic_mapping_not_allowed'));
});

test('no targets means no ratio; empty valid record with targets means zero known coverage', () => {
  assert.equal(calculateWorkoutSummary(fromCase(), { ...testOptions(), targetRegionIds: [] }).coverage.ratio, null);
  const record = { ...fromCase(), sets: [] };
  const summary = calculateWorkoutSummary(record, testOptions());
  assert.equal(summary.coverage.ratio, 0);
  assert.equal(summary.externalVolume.subtotalKgReps, null);
  assert.equal(summary.externalVolume.partial, false);
});

test('partial mapping reports lower bound separately from complete coverage', () => {
  const mapping = syntheticCatalog();
  const partial = { ...mapping, mappings: [{ ...mapping.mappings[0]!,
    regionIds: ['abstract_a', 'unsupported'], mappingGaps: ['unresolved_subregion'] }] };
  const result = calculateWorkoutSummary(fromCase(), { ...testOptions(), mapping: partial });
  assert.equal(result.coverage.mapReady, true);
  assert.equal(result.coverage.complete, false);
  assert.equal(result.coverage.ratio, null);
  assert.equal(result.coverage.knownLowerBoundRatio, 1 / 3);
  assert.deepEqual(result.coverage.unmappedSetIds, ['s1', 's2', 's3', 's4']);
});

test('unknown action and pending mapping do not masquerade as complete zero coverage', () => {
  const unknown = { ...fromCase(), exercises: fromCase().exercises.map(e => ({ ...e, exerciseId: null })) };
  const result = calculateWorkoutSummary(unknown, testOptions());
  assert.equal(result.coverage.ratio, null);
  assert.equal(result.coverage.knownLowerBoundRatio, 0);
  const mapping = syntheticCatalog();
  const pending = { ...mapping, mappings: [{ ...mapping.mappings[0]!, reviewStatus: 'pending' }] };
  assert.equal(calculateWorkoutSummary(fromCase(), { ...testOptions(), mapping: pending }).coverage.complete, false);
});

test('unsupported targets cannot produce a target percentage', () => {
  const result = calculateWorkoutSummary(fromCase(), { ...testOptions(), targetRegionIds: ['unsupported'] });
  assert.equal(result.coverage.ratio, null);
  assert.equal(result.coverage.knownLowerBoundRatio, null);
  assert.equal(result.coverage.coveredTargetCount, null);
  assert.throws(() => calculateWorkoutSummary(fromCase(), { targetRegionIds: [null] as never }), TypeError);
});

test('incomplete or malformed catalogs fail closed; reviewed metadata does not bypass 14-region gate', () => {
  const synthetic = syntheticCatalog();
  for (const mapping of [
    { ...synthetic, synthetic: false },
    { ...synthetic, regions: [...synthetic.regions, synthetic.regions[0]!] },
    { ...synthetic, mappings: [...synthetic.mappings, synthetic.mappings[0]!] },
    { ...synthetic, regions: [{ ...synthetic.regions[0]!, reviewStatus: 'pending' }] },
    { ...synthetic, mappings: [{ exerciseId: 'fixture_bench' }] },
  ]) {
    assert.equal(calculateWorkoutSummary(fromCase(), { ...testOptions(), mapping }).coverage.mapReady, false);
  }
});

test('A06: coverage unaffected by missing load and all group kinds retained without RIR', () => {
  const record = { ...fromCase(), sets: fromCase().sets.map((s, i) => ({ ...s,
    kind: (['warmup', 'working', 'drop', 'unknown'] as const)[i]!,
    load: { ...s.load, value: null }, reps: null })) };
  const summary = calculateWorkoutSummary(record, testOptions());
  assert.equal(summary.recordedSetCount, 4);
  assert.equal(summary.coverage.ratio, 2 / 3);
  assert.equal(summary.externalVolume.subtotalKgReps, null);
  assert.deepEqual(summary.experimentalLoadScore, { enabled: false, value: null,
    formulaVersion: null, reason: 'formula_pending' });
});

test('explicit zero is known zero; unknown unit/count and assisted/bodyweight are never inferred', () => {
  const base = fromCase();
  const record = { ...base, sets: [base.sets[0]!] };
  const zero = updateSet(record, 's1', { load: { ...record.sets[0]!.load, value: 0 } }, 0);
  assert.equal(calculateWorkoutSummary(zero).externalVolume.subtotalKgReps, 0);
  for (const load of [
    { ...base.sets[0]!.load, unit: null },
    { ...base.sets[0]!.load, basis: 'per_implement' as const, implementCount: null },
    { ...base.sets[0]!.load, basis: 'bodyweight' as const },
    { ...base.sets[0]!.load, basis: 'assisted' as const },
  ]) {
    const summary = calculateWorkoutSummary(updateSet(record, 's1', { load }, 0));
    assert.equal(summary.externalVolume.subtotalKgReps, null);
    assert.equal(summary.externalVolume.partial, true);
  }
});

test('overflow is reported explicitly instead of Infinity/NaN or a fake total', () => {
  const record = fromCase();
  const overflow = updateSet(record, 's1', { load: { ...record.sets[0]!.load, value: Number.MAX_VALUE } }, 0);
  const summary = calculateWorkoutSummary(overflow);
  assert.equal(summary.externalVolume.partial, true);
  assert.deepEqual(summary.externalVolume.issues, [{ setId: 's1', reason: 'numeric_overflow' }]);
  assert.equal(summary.externalVolume.subtotalKgReps, 1120);
});

test('same name in separate entries preserves all groups and changes only the selected entry', () => {
  const record = fromCase();
  const multiple: WorkoutRecord = { ...record,
    exercises: [...record.exercises, { ...record.exercises[0]!, id: 'entry-2', position: 2 }],
    sets: [...record.sets, { ...record.sets[0]!, id: 'other-set', exerciseEntryId: 'entry-2' }] };
  const removed = removeSet(multiple, 's1', 0);
  assert.equal(removed.sets.find(s => s.id === 'other-set')!.position, 1);
  const summary = calculateWorkoutSummary(removed, testOptions());
  assert.equal(summary.recordedSetCount, 4);
  assert.equal(summary.externalVolume.subtotalKgReps, 1420);
});

test('deterministic summary orders by positions, does not read a clock or mutate data', () => {
  const original = fromCase();
  const shuffled = { ...original, sets: original.sets.toReversed() };
  const expected = calculateWorkoutSummary(original, testOptions());
  assert.deepEqual(calculateWorkoutSummary(original, testOptions()), expected);
  assert.deepEqual(calculateWorkoutSummary(shuffled, testOptions()), expected);
  const deepFreeze = (value: unknown): void => {
    if (value && typeof value === 'object') {
      Object.freeze(value); for (const v of Object.values(value)) deepFreeze(v);
    }
  };
  deepFreeze(original);
  assert.deepEqual(calculateWorkoutSummary(original, testOptions()), expected);
});
