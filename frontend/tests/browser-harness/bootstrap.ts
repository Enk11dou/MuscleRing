import { recommendation } from '../../src/domain/recommendation.ts';
import { localDate, defaultPreferences } from '../../src/app/model.ts';
import { WorkoutRepository } from '../../src/data/index.ts';
import { calculateWorkoutSummary, updateSet, removeSet } from '../../src/domain/index.ts';
import type { WorkoutRecord } from '../../src/domain/index.ts';

const connections = new Map<string, WorkoutRepository>();
const api = {
  async open(name: string, key = 'primary') {
    connections.get(key)?.close();
    connections.set(key, await WorkoutRepository.open({ name }));
  },
  close(key = 'primary') { connections.get(key)?.close(); connections.delete(key); },
  repo(key = 'primary') {
    const repo = connections.get(key);
    if (!repo) throw new Error('Missing test connection');
    return repo;
  },
  calculateWorkoutSummary, updateSet, removeSet, recommendation, localDate, defaultPreferences,
};

declare global {
  interface Window {
    storageTest: typeof api;
    retainedInput?: WorkoutRecord;
  }
}
window.storageTest = api;
