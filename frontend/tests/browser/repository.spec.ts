import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fromCase, workoutCases } from '../helpers.ts';
import type { WorkoutRecord } from '../../src/domain/index.ts';
import type {} from '../browser-harness/bootstrap.ts';

const harness = '/frontend/tests/browser-harness/';
async function load(page: Page) {
  await page.goto(harness);
  await page.waitForFunction(() => !!window.storageTest);
}
async function open(page: Page, name: string) {
  await load(page);
  await page.evaluate(name => window.storageTest.open(name), name);
}
function anotherRecord(): WorkoutRecord {
  const base = fromCase();
  return { ...base, session: { ...base.session, id: 'second', localDate: '2026-11-23' },
    exercises: base.exercises.map(e => ({ ...e, id: 'second-entry', sessionId: 'second' })),
    sets: base.sets.map(s => ({ ...s, id: 'second-' + s.id, exerciseEntryId: 'second-entry' })) };
}

test('B01 / A09: commit, refresh and reopen restore all individual sets', async ({ page }) => {
  const name = 'musclering-test-' + randomUUID();
  const record = fromCase();
  await open(page, name);
  const saved = await page.evaluate(r => window.storageTest.repo().save(r, null), record);
  expect(saved.record).toEqual(record);
  await page.reload();
  await page.waitForFunction(() => !!window.storageTest);
  await page.evaluate(name => window.storageTest.open(name), name);
  const restored = await page.evaluate(id => window.storageTest.repo().get(id), record.session.id);
  expect(restored).toEqual(record);
  expect(await page.evaluate(() => window.storageTest.repo().list())).toEqual([record]);
});

test('B02: unknowns and noncompleted sets persist without coercion or loss', async ({ page }) => {
  await open(page, 'musclering-test-' + randomUUID());
  for (const c of [workoutCases[1]!, workoutCases[5]!]) {
    const record = fromCase(c);
    await page.evaluate(r => window.storageTest.repo().save(r, null), record);
    expect(await page.evaluate(id => window.storageTest.repo().get(id), record.session.id)).toEqual(record);
  }
});

test('B03: edits and deletion replace child rows atomically, then recompute from persisted values', async ({ page }) => {
  await open(page, 'musclering-test-' + randomUUID());
  await page.evaluate(r => window.storageTest.repo().save(r, null), fromCase());
  const actual = await page.evaluate(async () => {
    const repo = window.storageTest.repo();
    const initial = (await repo.get('W01'))!;
    const edited = window.storageTest.updateSet(initial, 's3', { load: { ...initial.sets[2]!.load, value: 50 } }, 0);
    const removed = window.storageTest.removeSet(edited, 's4', 1);
    const saved = await repo.save(removed, 0);
    const read = (await repo.get('W01'))!;
    return { saved, read, volume: window.storageTest.calculateWorkoutSummary(read).externalVolume.subtotalKgReps };
  });
  expect(actual.saved.record.session.revision).toBe(1);
  expect(actual.read.sets.map(s => s.id)).toEqual(['s1', 's2', 's3']);
  expect(actual.volume).toBe(1100);
});

test('B04 / A09: two tabs racing on one revision produce exactly one winner', async ({ page, context }) => {
  const name = 'musclering-test-' + randomUUID();
  await open(page, name);
  await page.evaluate(r => window.storageTest.repo().save(r, null), fromCase());
  const other = await context.newPage();
  await open(other, name);
  // Prepare both snapshots before either writes.
  const base = fromCase();
  const tries = await Promise.all([page, other].map((tab, i) => tab.evaluate(async ({ base, reps }) => {
    const draft = window.storageTest.updateSet(base, 's1', { reps }, 0);
    try { await window.storageTest.repo().save(draft, 0); return 'saved'; }
    catch (e) { return (e as Error).name; }
  }, { base, reps: 10 + i })));
  expect(tries.toSorted()).toEqual(['RevisionConflictError', 'saved']);
  expect((await page.evaluate(() => window.storageTest.repo().get('W01')))!.session.revision).toBe(1);
  // A stale tab cannot delete the winner either.
  expect(await other.evaluate(async () => {
    try { await window.storageTest.repo().delete('W01', 0); return 'deleted'; }
    catch (e) { return (e as Error).name; }
  })).toBe('RevisionConflictError');
});

test('B05 / A10: native uniqueness error rolls back replacement, without stealing other rows', async ({ page }) => {
  await open(page, 'musclering-test-' + randomUUID());
  const original = fromCase(); const second = anotherRecord();
  await page.evaluate(r => window.storageTest.repo().save(r, null), original);
  await page.evaluate(r => window.storageTest.repo().save(r, null), second);
  const collision = { ...original, sets: original.sets.map((s, i) => i === 2 ? { ...s, id: 'second-s1' } : s) };
  const error = await page.evaluate(async input => {
    window.retainedInput = input;
    try { await window.storageTest.repo().save(input, 0); return 'unexpected_success'; }
    catch (e) { return (e as { code: string }).code; }
  }, collision);
  expect(error).toBe('identity_collision');
  expect(await page.evaluate(() => window.storageTest.repo().list())).toEqual([original, second]);
  expect(await page.evaluate(() => window.retainedInput)).toEqual(collision);
});

test('B06: cascade delete leaves no children and prevents stale ID reuse', async ({ page }) => {
  const name = 'musclering-test-' + randomUUID();
  await open(page, name);
  await page.evaluate(r => window.storageTest.repo().save(r, null), fromCase());
  await page.evaluate(() => window.storageTest.repo().delete('W01', 0));
  expect(await page.evaluate(() => window.storageTest.repo().get('W01'))).toBeNull();
  const counts = await page.evaluate(async name => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    const tx = db.transaction(['sessions', 'sessionExercises', 'sets']);
    const counts = await Promise.all(['sessions', 'sessionExercises', 'sets'].map(store => new Promise<number>(resolve => {
      const r = tx.objectStore(store).count(); r.onsuccess = () => resolve(r.result);
    })));
    db.close(); return counts;
  }, name);
  expect(counts).toEqual([0, 0, 0]);
  expect(await page.evaluate(async r => {
    try { await window.storageTest.repo().save(r, null); return 'recreated'; }
    catch (e) { return (e as { code: string }).code; }
  }, fromCase())).toBe('identity_collision');
});

test('B07: durable draft reload, CAS protection and atomic clear on matching save', async ({ page }) => {
  const name = 'musclering-test-' + randomUUID();
  await open(page, name);
  const draft = { id: 'draft-1', token: 'one', expectedRevision: null, record: fromCase() };
  await page.evaluate(d => window.storageTest.repo().saveDraft(d, null), draft);
  await page.reload(); await page.waitForFunction(() => !!window.storageTest);
  await page.evaluate(name => window.storageTest.open(name), name);
  expect(await page.evaluate(() => window.storageTest.repo().getDraft('draft-1'))).toEqual(draft);
  const newer = { ...draft, token: 'two' };
  await page.evaluate(d => window.storageTest.repo().saveDraft(d, 'one'), newer);
  expect(await page.evaluate(async d => {
    try { await window.storageTest.repo().saveDraft(d, 'one'); return 'overwritten'; }
    catch (e) { return (e as Error).name; }
  }, { ...draft, token: 'three' })).toBe('DraftConflictError');
  const first = await page.evaluate(r => window.storageTest.repo().save(r, null, { id: 'draft-1', token: 'one' }), fromCase());
  expect(first.draftCleared).toBe(false);
  expect(await page.evaluate(() => window.storageTest.repo().getDraft('draft-1'))).toEqual(newer);
  const next = await page.evaluate(r => window.storageTest.repo().save(r, 0, { id: 'draft-1', token: 'two' }), first.record);
  expect(next.draftCleared).toBe(true);
  expect(await page.evaluate(() => window.storageTest.repo().getDraft('draft-1'))).toBeNull();
});

test('B08 / A10: simulated quota failure after queued writes rolls back and retains durable and memory drafts', async ({ page }) => {
  await open(page, 'musclering-test-' + randomUUID());
  await page.evaluate(r => window.storageTest.repo().save(r, null), fromCase());
  const input = { ...fromCase(), sets: fromCase().sets.map(s => ({ ...s, reps: 20 })) };
  await page.evaluate(d => window.storageTest.repo().saveDraft(d, null), {
    id: 'recover', token: 'one', expectedRevision: 0, record: input,
  });
  const error = await page.evaluate(async input => {
    window.retainedInput = input;
    const original = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (value: unknown, key?: IDBValidKey) {
      if (this.name === 'sets') throw new DOMException('simulated quota', 'QuotaExceededError');
      return key === undefined ? original.call(this, value) : original.call(this, value, key);
    };
    try {
      await window.storageTest.repo().save(input, 0, { id: 'recover', token: 'one' });
      return 'unexpected_success';
    } catch (e) { return (e as { code: string }).code; }
    finally { IDBObjectStore.prototype.add = original; }
  }, input);
  expect(error).toBe('quota_exceeded');
  expect(await page.evaluate(() => window.storageTest.repo().get('W01'))).toEqual(fromCase());
  expect((await page.evaluate(() => window.storageTest.repo().getDraft('recover')))!.record).toEqual(input);
  expect(await page.evaluate(() => window.retainedInput)).toEqual(input);
});

test('B09 / A09: already-loaded page reads and writes while offline without AI/network', async ({ page, context }) => {
  await open(page, 'musclering-test-' + randomUUID());
  await context.setOffline(true);
  try {
    await page.evaluate(r => window.storageTest.repo().save(r, null), fromCase());
    expect(await page.evaluate(() => window.storageTest.repo().get('W01'))).toEqual(fromCase());
    await page.evaluate(() => window.storageTest.repo().delete('W01', 0));
    expect(await page.evaluate(() => window.storageTest.repo().list())).toEqual([]);
  } finally { await context.setOffline(false); }
});

test('B10: newer database and malformed schema reject without resetting original data', async ({ page }) => {
  await load(page);
  for (const version of [2, 3]) {
    const name = 'musclering-test-' + randomUUID();
    await page.evaluate(async ({ name, version }) => {
      await new Promise<void>((resolve, reject) => {
        const r = indexedDB.open(name, version);
        r.onupgradeneeded = () => { r.result.createObjectStore('sentinel').add('keep', 'value'); };
        r.onsuccess = () => { r.result.close(); resolve(); }; r.onerror = () => reject(r.error);
      });
    }, { name, version });
    const error = await page.evaluate(async name => {
      try { await window.storageTest.open(name); return 'unexpected_success'; }
      catch (e) { return (e as { code: string }).code; }
    }, name);
    expect(error).toBe(version === 3 ? 'unsupported_version' : 'schema_mismatch');
    const sentinel = await page.evaluate(async name => {
      const db = await new Promise<IDBDatabase>(resolve => {
        const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result);
      });
      const value = await new Promise(resolve => {
        const r = db.transaction('sentinel').objectStore('sentinel').get('value'); r.onsuccess = () => resolve(r.result);
      });
      db.close(); return value;
    }, name);
    expect(sentinel).toBe('keep');
  }
});

test('B11: versionchange closes old connection and later operations fail clearly', async ({ page }) => {
  const name = 'musclering-test-' + randomUUID();
  await open(page, name);
  await page.evaluate(r => window.storageTest.repo().save(r, null), fromCase());
  await page.evaluate(async name => {
    await new Promise<void>((resolve, reject) => {
      const r = indexedDB.open(name, 3);
      r.onsuccess = () => { r.result.close(); resolve(); }; r.onerror = () => reject(r.error);
    });
  }, name);
  expect(await page.evaluate(async () => {
    try { await window.storageTest.repo().get('W01'); return 'unexpected_success'; }
    catch (e) { return (e as { code: string }).code; }
  })).toBe('closed');
});

test('B12: corrupt persisted record is reported, not silently hidden or cleared', async ({ page }) => {
  const name = 'musclering-test-' + randomUUID();
  await open(page, name);
  await page.evaluate(r => window.storageTest.repo().save(r, null), fromCase());
  await page.evaluate(async name => {
    const db = await new Promise<IDBDatabase>(resolve => {
      const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result);
    });
    const tx = db.transaction('sets', 'readwrite');
    tx.objectStore('sets').delete('s2');
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); });
    db.close();
  }, name);
  expect(await page.evaluate(async () => {
    try { await window.storageTest.repo().get('W01'); return 'unexpected_success'; }
    catch (e) { return (e as { code: string }).code; }
  })).toBe('data_integrity');
});

test('B13: in-flight save captures input and draft reference before caller edits them', async ({ page }) => {
  await open(page, 'musclering-test-' + randomUUID());
  const result = await page.evaluate(async record => {
    const repo = window.storageTest.repo();
    await repo.saveDraft({ id: 'draft-1', token: 'one', expectedRevision: null, record }, null);
    const clearDraft = { id: 'draft-1', token: 'one' };
    const pending = repo.save(record, null, clearDraft);
    clearDraft.id = 'another-draft'; clearDraft.token = 'changed';
    const mutable = record as unknown as { sets: { reps: number }[] };
    mutable.sets[0]!.reps = 99;
    const saved = await pending;
    return { saved, draft: await repo.getDraft('draft-1'), record: await repo.get('W01') };
  }, fromCase());
  expect(result.saved.draftCleared).toBe(true);
  expect(result.draft).toBeNull();
  expect(result.record).toEqual(fromCase());
});

test('scoped action deletion preserves other dates and actions; persisted recovery and conflicts', async ({page}) => {
  const dbName='musclering-delete-'+randomUUID();
  await open(page,dbName);
  const original=fromCase();
  const extra={...original.exercises[0]!,id:'other-action',rawName:'其他动作',position:2};
  const multi={...original,exercises:[...original.exercises,extra],sets:[...original.sets,{...original.sets[0]!,id:'other-set',exerciseEntryId:extra.id,position:1}]};
  await page.evaluate(async ({multi,other})=>{await window.storageTest.repo().save(multi,null);await window.storageTest.repo().save(other,null);},{multi,other:anotherRecord()});
  const receipt=await page.evaluate(async id=>window.storageTest.repo().removeAction('W01',id,0),original.exercises[0]!.id);
  const remaining=await page.evaluate(()=>window.storageTest.repo().get('W01'));
  expect(remaining!.exercises.map(e=>e.id)).toEqual(['other-action']);
  expect(remaining!.sets.map(s=>s.id)).toEqual(['other-set']);
  expect(await page.evaluate(()=>window.storageTest.repo().get('second'))).toEqual(anotherRecord());
  await page.reload();await page.waitForFunction(()=>!!window.storageTest);
  await page.evaluate(name=>window.storageTest.open(name),dbName);
  expect((await page.evaluate(()=>window.storageTest.repo().listDeletedActions())).length).toBe(1);
  await page.evaluate(key=>window.storageTest.repo().restoreAction(key),receipt.key);
  const restored=await page.evaluate(()=>window.storageTest.repo().get('W01'));
  expect(restored!.exercises).toEqual(multi.exercises);expect(restored!.sets).toEqual(multi.sets);
  // A stale confirmation must not delete anything.
  expect(await page.evaluate(async id=>{try{await window.storageTest.repo().removeAction('W01',id,0);return false;}catch{return true;}},extra.id)).toBe(true);
  const second=await page.evaluate(async id=>{const repo=window.storageTest.repo(),r=(await repo.get('W01'))!;return repo.removeAction('W01',id,r.session.revision);},extra.id);
  await page.evaluate(async()=>{const repo=window.storageTest.repo(),r=(await repo.get('W01'))!;await repo.save({...r,session:{...r.session,notes:'删除后的新修改'}},r.session.revision);});
  expect(await page.evaluate(async key=>{try{await window.storageTest.repo().restoreAction(key);return false;}catch{return true;}},second.key)).toBe(true);
  expect((await page.evaluate(()=>window.storageTest.repo().get('W01')))!.session.notes).toBe('删除后的新修改');
  expect((await page.evaluate(()=>window.storageTest.repo().listDeletedActions())).length).toBe(1);
  await page.evaluate(()=>window.storageTest.repo().exportBackup());
});

test('last action deletion restores empty session; consecutive undo retains all sets', async ({page})=>{
 await open(page,'musclering-delete-last-'+randomUUID());
 const original=fromCase();
 await page.evaluate(r=>window.storageTest.repo().save(r,null),original);
 const receipt=await page.evaluate(async id=>window.storageTest.repo().removeAction('W01',id,0),original.exercises[0]!.id);
 expect(await page.evaluate(()=>window.storageTest.repo().get('W01'))).toBeNull();
 await page.evaluate(key=>window.storageTest.repo().restoreAction(key),receipt.key);
 const restored=await page.evaluate(()=>window.storageTest.repo().get('W01'));
 expect(restored!.sets).toEqual(original.sets);expect(restored!.exercises).toEqual(original.exercises);
 expect(await page.evaluate(()=>window.storageTest.repo().listDeletedActions())).toEqual([]);
});

test('consecutive action deletions can undo in reverse order',async({page})=>{
 await open(page,'musclering-delete-chain-'+randomUUID());
 const original=fromCase();
 const second={...original.exercises[0]!,id:'chain-second',position:2};
 const record={...original,exercises:[...original.exercises,second],sets:[...original.sets,{...original.sets[0]!,id:'chain-set',exerciseEntryId:second.id,position:1}]};
 await page.evaluate(r=>window.storageTest.repo().save(r,null),record);
 await page.evaluate(async ids=>{
  const repo=window.storageTest.repo();
  const a=await repo.removeAction('W01',ids[0]!,0);
  const b=await repo.removeAction('W01',ids[1]!,1);
  await repo.restoreAction(b.key);await repo.restoreAction(a.key);
 },record.exercises.map(e=>e.id));
 const restored=await page.evaluate(()=>window.storageTest.repo().get('W01'));
 expect(restored!.exercises).toEqual(record.exercises);expect(restored!.sets).toEqual(record.sets);
});
