import { readFileSync } from 'node:fs';
import type { MappingCatalog, SetRecord, WorkoutRecord } from '../src/domain/index.ts';

export function fixture<T>(name: string): T {
  return JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8')) as T;
}

export interface FixtureCase {
  id: string;
  rawText?: string;
  exerciseId: string | null;
  sets: Omit<SetRecord, 'exerciseEntryId'>[];
  expected: {
    recordedSetCount: number;
    completedSetCount: number;
    normalizedExternalKg?: number[];
    externalVolume: { subtotalKgReps: number | null; partial: boolean; skippedSetIds: string[] };
    syntheticCoverage?: { mapReady: boolean; regionCounts: Record<string, number>;
      coveredTargetCount: number; targetCount: number; ratio: number };
    experimentalLoadScore?: object;
    productionCoverage?: { mapReady: boolean; ratio: null; unmappedSetIds: string[] };
  };
}

export const workoutCases = fixture<{ cases: FixtureCase[] }>('workout_cases.json').cases;

export function fromCase(c: FixtureCase = workoutCases[0]!): WorkoutRecord {
  return {
    schemaVersion: 1,
    session: { id: c.id, localDate: '2026-11-24', timeZone: 'Asia/Shanghai', revision: 0,
      ...(c.rawText ? { rawText: c.rawText } : {}) },
    exercises: [{ id: c.id + '-entry', sessionId: c.id, exerciseId: c.exerciseId,
      rawName: '合成测试动作', position: 1 }],
    sets: c.sets.map(s => ({ ...structuredClone(s), exerciseEntryId: c.id + '-entry' })),
  };
}

const synthetic = fixture<{ version: string; targetRegions: string[]; mappings: Record<string, string[]> }>('synthetic_mapping.json');
export const targets = synthetic.targetRegions;
export function syntheticCatalog(): MappingCatalog {
  return {
    version: synthetic.version, synthetic: true,
    regions: targets.map(id => ({ id, label: id, viewPaths: [], source: 'synthetic fixture only',
      license: 'test data; not anatomical assets', reviewStatus: 'reviewed' })),
    mappings: Object.entries(synthetic.mappings).map(([exerciseId, regionIds]) => ({
      exerciseId, regionIds, reviewStatus: 'reviewed', mappingGaps: [],
    })),
  };
}

export function testOptions() {
  return { mapping: syntheticCatalog(), targetRegionIds: targets, allowSyntheticMappingForTests: true };
}
