import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkoutRepository, StorageError } from '../src/data/index.ts';

test('storage unavailable: explicit failure when host has no IndexedDB, no fallback to localStorage', async () => {
  assert.equal(globalThis.indexedDB, undefined, 'this scenario runs in Node without a browser DB');
  await assert.rejects(WorkoutRepository.open(), (e: unknown) => e instanceof StorageError && e.code === 'unavailable');
});

test('storage access denied: factory SecurityError becomes a recoverable storage error', async () => {
  const factory = { open() { throw new DOMException('simulated access denial', 'SecurityError'); } } as unknown as IDBFactory;
  await assert.rejects(WorkoutRepository.open({ factory }), (e: unknown) => e instanceof StorageError && e.code === 'unavailable');
});
