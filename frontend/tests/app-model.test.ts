import test from 'node:test';
import assert from 'node:assert/strict';
import { asNewForm, blankForm, defaultPreferences, fromRecord, localDate, parseForm, parsePreferences, toRecord, weekDates } from '../src/app/model.ts';
import { fromCase } from './helpers.ts';

test('form retains every set and optional original text, with no numeric coercion', () => {
  const original = fromCase();
  const form = fromRecord(original);
  const record = toRecord(form);
  assert.deepEqual(record.sets.map(s => [s.id, s.load.value, s.reps, s.kind]), original.sets.map(s => [s.id, s.load.value, s.reps, s.kind]));
  assert.equal(record.session.rawText, original.session.rawText);
  form.exercises[0]!.sets[0]!.weight = '-';
  assert.equal(parseForm(form).exercises[0]!.sets[0]!.weight, '-');
  assert.throws(() => toRecord(form), TypeError);
});
test('new-form recovery preserves raw inputs but generates new identities', () => {
  const old = fromRecord(fromCase()); const fresh = asNewForm(old);
  assert.notEqual(fresh.id, old.id); assert.equal(fresh.expectedRevision, null);
  assert.notEqual(fresh.exercises[0]!.id, old.exercises[0]!.id);
  assert.notEqual(fresh.exercises[0]!.sets[0]!.id, old.exercises[0]!.sets[0]!.id);
  assert.equal(fresh.exercises[0]!.sets[0]!.weight, '20');
});
test('invalid settings and unknown fields are rejected', () => {
  for (const patch of [{ weeklyGoal: 0 }, { weeklyGoal: 1.5 }, { timeZone: 'bad' }, { weekStartsOn: 4 }, { apiKey: 'must-not-be-stored' }]) {
    assert.throws(() => parsePreferences({ ...defaultPreferences(), ...patch }));
  }
  const form = blankForm(defaultPreferences());
  assert.throws(() => parseForm({ ...form, execute: 'do something' }));
});
test('calendar boundaries use calendar dates, week preference and explicitly chosen timezone', () => {
  assert.deepEqual(weekDates('2026-11-24', 1), ['2026-11-23','2026-11-24','2026-11-25','2026-11-26','2026-11-27','2026-11-28','2026-11-29']);
  assert.equal(weekDates('2026-11-29', 0)[0], '2026-11-29');
  assert.equal(localDate(new Date('2026-11-23T17:00:00Z'), 'Asia/Shanghai'), '2026-11-24');
  assert.equal(localDate(new Date('2026-11-23T17:00:00Z'), 'America/New_York'), '2026-11-23');
});
