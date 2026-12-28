import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMON_EXERCISES, commonExercise, searchExercises } from '../src/domain/exercises.ts';
import { chooseCommonExercise, fromRecord, toRecord, parseForm } from '../src/app/model.ts';
import { fromCase } from './helpers.ts';

test('common exercise IDs and names are unique; ambiguous names only return candidates', () => {
  assert.equal(COMMON_EXERCISES.length, 42);
  assert.equal(new Set(COMMON_EXERCISES.map(e => e.id)).size, COMMON_EXERCISES.length);
  assert.equal(new Set(COMMON_EXERCISES.map(e => e.name)).size, COMMON_EXERCISES.length);
  const bench = searchExercises('卧推').map(e => e.name);
  for (const name of ['杠铃卧推', '哑铃卧推', '史密斯卧推']) assert.ok(bench.includes(name));
  assert.equal(searchExercises('高位下拉')[0]!.name, '高位下拉');
  assert.equal(searchExercises('LAT  PULLDOWN')[0]!.name, '高位下拉');
  assert.equal(searchExercises('面拉')[0]!.name, '绳索面拉');
  assert.ok(searchExercises('哑铃').every(e => e.name.includes('哑铃') || e.equipment.includes('哑铃')));
  assert.deepEqual(searchExercises('我的独特自定义动作'), []);
  assert.deepEqual(searchExercises(''), COMMON_EXERCISES);
  assert.equal(commonExercise('external:legacy'), undefined);
  assert.equal(commonExercise(null), undefined);
});

test('user-confirmed identity preserves raw wording, all sets, regions and round-trips', () => {
  const form = fromRecord(fromCase()); const original = form.exercises[0]!;
  original.rawName = '卧推'; original.regionIds = ['chest']; original.exerciseId = null;
  const before = structuredClone(form);
  const choice = searchExercises('杠铃卧推')[0]!;
  // Merely searching cannot mutate or bind the original record.
  assert.deepEqual(form, before);
  form.exercises[0] = chooseCommonExercise(original, choice.id);
  assert.equal(form.exercises[0].rawName, '卧推');
  assert.equal(form.exercises[0].exerciseId, choice.id);
  assert.deepEqual(form.exercises[0].sets, original.sets);
  assert.deepEqual(form.exercises[0].regionIds, original.regionIds);
  const restored = fromRecord(toRecord(parseForm(form)));
  assert.equal(restored.exercises[0]!.exerciseId, choice.id);
  assert.equal(restored.exercises[0]!.rawName, '卧推');
  assert.deepEqual(restored.exercises[0]!.sets, original.sets);
  assert.equal(chooseCommonExercise({ ...original, rawName: '' }, choice.id).rawName, choice.name);
  assert.throws(() => chooseCommonExercise(original, 'invented-id'));
});
