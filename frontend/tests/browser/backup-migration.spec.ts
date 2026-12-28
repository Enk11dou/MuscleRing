import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fromCase } from '../helpers.ts';
import type {} from '../browser-harness/bootstrap.ts';

test('D01: real v1 -> v2 upgrade keeps every original set and schema marker', async ({ page }) => {
  await page.goto('/frontend/tests/browser-harness/'); await page.waitForFunction(() => !!window.storageTest);
  const name = 'migration-' + randomUUID();
  await page.evaluate(async ({ name, record }) => {
    await new Promise<void>((resolve, reject) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        db.createObjectStore('sessions', { keyPath: 'id' }).createIndex('localDate', 'localDate');
        db.createObjectStore('sessionExercises', { keyPath: 'id' }).createIndex('sessionId', 'sessionId');
        db.createObjectStore('sets', { keyPath: 'record.id' }).createIndex('sessionId', 'sessionId');
        db.createObjectStore('drafts', { keyPath: 'id' });
        db.createObjectStore('metadata', { keyPath: 'key' }).put({ key: 'schema', version: 1 });
        const tx = r.transaction!;
        tx.objectStore('sessions').add(record.session);
        record.exercises.forEach(e => tx.objectStore('sessionExercises').add(e));
        record.sets.forEach(s => tx.objectStore('sets').add({ sessionId: record.session.id, record: s }));
      };
      r.onsuccess = () => { r.result.close(); resolve(); }; r.onerror = () => reject(r.error);
    });
    await window.storageTest.open(name);
  }, { name, record: fromCase() });
  expect(await page.evaluate(() => window.storageTest.repo().get('W01'))).toEqual(fromCase());
  const backup = await page.evaluate(() => window.storageTest.repo().exportBackup());
  expect(backup.databaseVersion).toBe(2);
  expect(backup.stores.metadata).toContainEqual({ key: 'schema', version: 2 });
});

test('D02: bad v1 marker aborts migration without creating new stores', async ({ page }) => {
  await page.goto('/frontend/tests/browser-harness/'); await page.waitForFunction(() => !!window.storageTest);
  const name = 'migration-bad-' + randomUUID();
  const result = await page.evaluate(async name => {
    await new Promise<void>(resolve => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => {
        for (const store of ['sessions', 'sessionExercises', 'sets', 'drafts']) r.result.createObjectStore(store, { keyPath: 'id' });
        r.result.createObjectStore('metadata', { keyPath: 'key' }).put({ key: 'schema', version: 99 });
      };
      r.onsuccess = () => { r.result.close(); resolve(); };
    });
    let code = ''; try { await window.storageTest.open(name); } catch (e) { code = (e as { code: string }).code; }
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result); });
    const out = { code, version: db.version, stores: Array.from(db.objectStoreNames) }; db.close(); return out;
  }, name);
  expect(result.code).toBe('schema_mismatch'); expect(result.version).toBe(1); expect(result.stores).not.toContain('formDrafts');
});

test('D03: full backup roundtrip is lossless; invalid references and collision abort without partial import', async ({ page }) => {
  await page.goto('/frontend/tests/browser-harness/'); await page.waitForFunction(() => !!window.storageTest);
  await page.evaluate(name => window.storageTest.open(name), 'source-' + randomUUID());
  await page.evaluate(r => window.storageTest.repo().save(r, null), fromCase());
  const backup = await page.evaluate(() => window.storageTest.repo().exportBackup());
  await page.evaluate(name => window.storageTest.open(name), 'target-' + randomUUID());
  expect(await page.evaluate(b => window.storageTest.repo().importBackup(b), backup)).toBe(1);
  expect(await page.evaluate(() => window.storageTest.repo().get('W01'))).toEqual(fromCase());
  const failed = await page.evaluate(async b => {
    try { await window.storageTest.repo().importBackup(b); return false; } catch { return true; }
  }, backup);
  expect(failed).toBe(true);
  expect(await page.evaluate(() => window.storageTest.repo().list())).toEqual([fromCase()]);
  const bad = structuredClone(backup);
  (bad.stores.sets![0] as { record: { exerciseEntryId: string } }).record.exerciseEntryId = 'orphan';
  expect(await page.evaluate(async b => { try { await window.storageTest.repo().importBackup(b); return false; } catch { return true; } }, bad)).toBe(true);
  expect(await page.evaluate(() => window.storageTest.repo().list())).toEqual([fromCase()]);
});

test('D04: optional RPE and notes survive backup restore without adding RPE to legacy sets',async({page})=>{
 await page.goto('/frontend/tests/browser-harness/');await page.waitForFunction(()=>!!window.storageTest);
 const original=fromCase();const record={...original,sets:original.sets.map((s,i)=>i===0?{...s,rpe:7.5,notes:'本组有余力'}:s)};
 await page.evaluate(name=>window.storageTest.open(name),'rpe-source-'+randomUUID());
 await page.evaluate(r=>window.storageTest.repo().save(r,null),record);
 const backup=await page.evaluate(()=>window.storageTest.repo().exportBackup());
 await page.evaluate(name=>window.storageTest.open(name),'rpe-target-'+randomUUID());
 await page.evaluate(b=>window.storageTest.repo().importBackup(b),backup);
 expect(await page.evaluate(()=>window.storageTest.repo().get('W01'))).toEqual(record);
});
