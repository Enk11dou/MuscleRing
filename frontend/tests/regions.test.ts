import test from 'node:test';
import assert from 'node:assert/strict';
import { REGION_LABELS, recordedRegions, regionEntries } from '../src/domain/regions.ts';
import { blankForm, defaultPreferences, fromRecord, parseForm, toRecord } from '../src/app/model.ts';
import { parseWorkout } from '../src/domain/index.ts';
import { fromCase } from './helpers.ts';

test('confirmed region tags preserve all sets through form, storage representation and edit', () => {
  const form = fromRecord(fromCase());
  form.exercises[0]!.regionIds = ['chest', 'triceps'];
  const record = toRecord(form);
  assert.deepEqual(recordedRegions([record]), ['chest', 'triceps']);
  assert.deepEqual(regionEntries([record], 'chest')[0]!.sets, record.sets);
  assert.deepEqual(fromRecord(record).exercises[0]!.regionIds, ['chest', 'triceps']);
  const edited = fromRecord(record); edited.exercises[0]!.regionIds = ['lats'];
  assert.deepEqual(recordedRegions([toRecord(edited)]), ['lats']);
  assert.deepEqual(recordedRegions([]), []);
});
test('unannotated legacy exercises and planned/skipped groups do not light a muscle', () => {
  const original = fromCase();
  assert.deepEqual(recordedRegions([original]), []);
  const form = fromRecord(original); form.exercises[0]!.regionIds = ['chest'];
  for (const s of form.exercises[0]!.sets) s.status = 'planned';
  const record = toRecord(form);
  assert.deepEqual(recordedRegions([record]), []);
  assert.equal(regionEntries([record], 'chest')[0]!.sets.length, original.sets.length);
});
test('all supported tags validate; duplicates, unsupported regions and unconfirmed provenance reject', () => {
  assert.equal(Object.keys(REGION_LABELS).length, 17);
  const form = blankForm(defaultPreferences()); form.exercises[0]!.rawName = '用户自定义动作';
  form.exercises[0]!.regionIds = Object.keys(REGION_LABELS) as (keyof typeof REGION_LABELS)[];
  const record = toRecord(form); assert.doesNotThrow(() => parseWorkout(record));
  for (const regionIds of [['chest', 'chest'], ['front_delt'], ['__proto__'], [null]]) {
    const bad = structuredClone(form); Object.assign(bad.exercises[0]!, { regionIds });
    assert.throws(() => parseForm(bad)); assert.throws(() => toRecord(bad));
  }
  const bad = structuredClone(record); Object.assign(bad.exercises[0]!.regionMapping!, { source: 'ai_verified' });
  assert.throws(() => parseWorkout(bad));
});

test('heatmap bins count completed associations, preserving unknown loads and all statuses', async () => {
  const { regionHeatLevel, regionActivities } = await import('../src/domain/regions.ts');
  assert.deepEqual([0, 1, 3, 4, 7, 8, 50].map(n => regionHeatLevel(n).intensity), [0, 30, 30, 60, 60, 100, 100]);
  const form = fromRecord(fromCase());
  const exercise = form.exercises[0]!;
  exercise.regionIds = ['chest', 'triceps'];
  const template = exercise.sets[0]!;
  exercise.sets = Array.from({ length: 10 }, (_, i) => ({ ...structuredClone(template), id: 'heat-set-' + i,
    kind: (['warmup', 'working', 'drop', 'unknown'] as const)[i % 4]!,
    status: i === 8 ? 'planned' : i === 9 ? 'skipped' : 'completed', weight: '', reps: '' }));
  const record = toRecord(form);
  const stats = regionActivities([record]);
  const chest = stats.find(a => a.region === 'chest')!;
  assert.equal(chest.completed, 8); assert.equal(chest.intensity, 100);
  assert.deepEqual(chest.kinds, { warmup: 2, working: 2, drop: 2, unknown: 2 });
  assert.equal(chest.planned, 1); assert.equal(chest.skipped, 1);
  assert.deepEqual({ ...stats.find(a => a.region === 'triceps'), region: 'chest' }, chest);
  assert.equal(stats.find(a => a.region === 'lats')!.intensity, 0);
  assert.equal(regionEntries([record], 'chest')[0]!.sets.length, 10);
  for (const set of exercise.sets) { set.weight = '99'; set.reps = '20'; }
  assert.deepEqual(regionActivities([toRecord(form)]), stats);
  exercise.sets.splice(0, 5);
  assert.equal(regionActivities([toRecord(form)]).find(a => a.region === 'chest')!.intensity, 30);
  exercise.regionIds = [];
  assert.ok(regionActivities([toRecord(form)]).every(a => a.completed === 0));
  assert.ok(regionActivities([]).every(a => a.intensity === 0));
});

test('legacy shoulders stay unclassified; shoulder heads round-trip independently', () => {
  const form=fromRecord(fromCase());
  form.exercises[0]!.regionIds=['shoulders'];
  const old=toRecord(form);
  assert.deepEqual(recordedRegions([old]), ['shoulders']);
  assert.equal(regionEntries([old], 'shoulder_front').length, 0);
  form.exercises[0]!.regionIds=['shoulder_front','shoulder_side','shoulder_rear'];
  const saved=parseWorkout(toRecord(form));
  assert.deepEqual(fromRecord(saved).exercises[0]!.regionIds, form.exercises[0]!.regionIds);
  assert.equal(regionEntries([saved], 'shoulders').length, 0);
  assert.deepEqual(saved.sets, old.sets);
});
