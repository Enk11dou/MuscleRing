import type { SetRecord, WorkoutRecord } from './model.ts';
import { parseWorkout } from './validation.ts';
import { normalizeExternalLoad } from './normalization.ts';
import type { LoadSkipReason } from './normalization.ts';
import { resolveMapping } from './mapping.ts';
import type { MappingState } from './mapping.ts';

export const ALGORITHM_VERSION = 'record-statistics-v1';

export interface SummaryOptions {
  readonly mapping?: unknown;
  readonly targetRegionIds?: readonly string[];
  readonly allowSyntheticMappingForTests?: boolean;
}

export interface CoverageSummary {
  readonly mapReady: boolean;
  readonly scope: 'production' | 'test';
  readonly complete: boolean;
  readonly regionCounts: Readonly<Record<string, number>> | null;
  readonly coveredRegionIds: readonly string[];
  readonly coveredTargetCount: number | null;
  readonly targetCount: number;
  readonly ratio: number | null;
  readonly knownLowerBoundRatio: number | null;
  readonly unmappedSetIds: readonly string[];
  readonly gaps: readonly string[];
}

export interface ExternalVolumeSummary {
  readonly subtotalKgReps: number | null;
  readonly partial: boolean;
  readonly skippedSetIds: readonly string[];
  readonly issues: readonly { readonly setId: string; readonly reason: LoadSkipReason }[];
  readonly normalizedLoads: readonly { readonly setId: string; readonly externalKg: number | null }[];
}

export interface WorkoutSummary {
  readonly sessionId: string;
  readonly recordRevision: number;
  readonly algorithmVersion: string;
  readonly mappingVersion: string | null;
  readonly recordedSetCount: number;
  readonly completedSetCount: number;
  readonly excludedSetIds: readonly string[];
  readonly coverage: CoverageSummary;
  readonly externalVolume: ExternalVolumeSummary;
  readonly experimentalLoadScore: {
    readonly enabled: false; readonly value: null; readonly formulaVersion: null;
    readonly reason: 'formula_pending';
  };
}

function volume(sets: readonly SetRecord[]): ExternalVolumeSummary {
  const issues: { setId: string; reason: LoadSkipReason }[] = [];
  const normalizedLoads: { setId: string; externalKg: number | null }[] = [];
  let subtotal: number | null = null;
  for (const set of sets) {
    const normalized = normalizeExternalLoad(set.load);
    normalizedLoads.push({ setId: set.id, externalKg: normalized.externalKg });
    if (normalized.reason !== null) { issues.push({ setId: set.id, reason: normalized.reason }); continue; }
    if (set.reps === null) { issues.push({ setId: set.id, reason: 'unknown_reps' }); continue; }
    const value = normalized.externalKg * set.reps;
    const next: number = (subtotal ?? 0) + value;
    if (!Number.isFinite(value) || !Number.isFinite(next)) {
      issues.push({ setId: set.id, reason: 'numeric_overflow' }); continue;
    }
    subtotal = next;
  }
  return { subtotalKgReps: subtotal, partial: issues.length > 0,
    skippedSetIds: issues.map(i => i.setId), issues, normalizedLoads };
}

function coverage(record: WorkoutRecord, sets: readonly SetRecord[], mapping: MappingState,
  targetIds: readonly string[]): CoverageSummary {
  const targets = new Set(targetIds);
  if (!mapping.ready) return {
    mapReady: false, scope: mapping.scope, complete: false, regionCounts: null,
    coveredRegionIds: [], coveredTargetCount: null, targetCount: targets.size,
    ratio: null, knownLowerBoundRatio: null, unmappedSetIds: sets.map(s => s.id), gaps: mapping.gaps,
  };
  const entries = new Map(record.exercises.map(e => [e.id, e]));
  const counts = new Map(mapping.regions.map(r => [r.id, 0]));
  const unmapped: string[] = [];
  const gaps = new Set<string>();
  const unknownTargets = [...targets].filter(t => !counts.has(t));
  for (const target of unknownTargets) gaps.add('unsupported_target:' + target);
  for (const set of sets) {
    const exerciseId = entries.get(set.exerciseEntryId)!.exerciseId;
    const m = exerciseId === null ? undefined : mapping.mappings.get(exerciseId);
    if (!m || m.reviewStatus !== 'reviewed') {
      unmapped.push(set.id); gaps.add('missing_or_unreviewed_mapping:' + set.id); continue;
    }
    const unique = new Set(m.regionIds);
    const unsupported = [...unique].filter(id => !counts.has(id));
    if (unique.size === 0 || unsupported.length > 0 || m.mappingGaps.length > 0) {
      unmapped.push(set.id); gaps.add('incomplete_mapping:' + set.id);
      for (const id of unsupported) gaps.add('unsupported_region:' + id);
      for (const gap of m.mappingGaps) gaps.add('mapping_gap:' + gap);
    }
    for (const id of unique) if (counts.has(id)) counts.set(id, counts.get(id)! + 1);
  }
  const covered = [...counts].filter(([, count]) => count > 0).map(([id]) => id);
  const coveredTargets = covered.filter(id => targets.has(id)).length;
  const lowerBound = targets.size === 0 || unknownTargets.length > 0 ? null : coveredTargets / targets.size;
  const complete = unmapped.length === 0 && unknownTargets.length === 0;
  return {
    mapReady: true, scope: mapping.scope, complete, regionCounts: Object.fromEntries(counts),
    coveredRegionIds: covered, coveredTargetCount: unknownTargets.length ? null : coveredTargets,
    targetCount: targets.size, ratio: complete ? lowerBound : null, knownLowerBoundRatio: lowerBound,
    unmappedSetIds: unmapped, gaps: [...gaps],
  };
}

/** Pure, per-session calculation. No network, clock, storage, inferred physiology, or cache. */
export function calculateWorkoutSummary(input: unknown, options: SummaryOptions = {}): WorkoutSummary {
  const record = parseWorkout(input);
  const targets = options.targetRegionIds ?? [];
  if (!Array.isArray(targets) || Array.from(targets).some(t => typeof t !== 'string' || t.trim().length === 0)) {
    throw new TypeError('目标区域应为明确的区域 ID 数组');
  }
  const mapping = resolveMapping(options.mapping, options.allowSyntheticMappingForTests === true);
  const entries = new Map(record.exercises.map(e => [e.id, e.position]));
  const ordered = record.sets.toSorted((a, b) =>
    entries.get(a.exerciseEntryId)! - entries.get(b.exerciseEntryId)! || a.position - b.position);
  const completed = ordered.filter(s => s.status === 'completed');
  return {
    sessionId: record.session.id, recordRevision: record.session.revision,
    algorithmVersion: ALGORITHM_VERSION, mappingVersion: mapping.version,
    recordedSetCount: ordered.length, completedSetCount: completed.length,
    excludedSetIds: ordered.filter(s => s.status !== 'completed').map(s => s.id),
    coverage: coverage(record, completed, mapping, targets), externalVolume: volume(completed),
    experimentalLoadScore: { enabled: false, value: null, formulaVersion: null, reason: 'formula_pending' },
  };
}
