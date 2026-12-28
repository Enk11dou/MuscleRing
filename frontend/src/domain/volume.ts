import type { WorkoutRecord, SetKind } from './model.ts';
import { normalizeExternalLoad } from './normalization.ts';
import { REGION_LABELS, regionEntries } from './regions.ts';
import type { RegionId } from './regions.ts';
import type { Planning } from './planning.ts';
export function weeklyVolume(records: readonly WorkoutRecord[], start: string, end: string) {
  const scoped = records.filter(r => r.session.localDate >= start && r.session.localDate <= end);
  const kinds: Record<SetKind, number> = { warmup: 0, working: 0, drop: 0, unknown: 0 };
  const groups = new Map<string, { key: string; name: string; exerciseId: string | null; basis: string; implementCount: number | null; completed: number; subtotalKgReps: number | null; skipped: { setId: string; reason: string; date: string; position: number }[] }>();
  let completed = 0, planned = 0, skipped = 0;
  for (const record of scoped) for (const e of record.exercises) for (const set of record.sets.filter(s => s.exerciseEntryId === e.id)) {
    if (set.status !== 'completed') { if (set.status === 'planned') planned++; else skipped++; continue; }
    completed++; kinds[set.kind]++;
    const key = JSON.stringify([e.exerciseId ?? [record.session.id, e.id], set.load.basis, set.load.implementCount]);
    const g = groups.get(key) ?? { key, name: e.rawName, exerciseId: e.exerciseId, basis: set.load.basis, implementCount: set.load.implementCount, completed: 0, subtotalKgReps: null, skipped: [] };
    g.completed++;
    const n = normalizeExternalLoad(set.load);
    const amount = n.externalKg === null || set.reps === null ? null : n.externalKg * set.reps;
    if (n.reason || set.reps === null || amount === null || !Number.isFinite(amount) || !Number.isFinite((g.subtotalKgReps ?? 0) + amount))
      g.skipped.push({ setId: set.id, date: record.session.localDate, position: set.position, reason: n.reason ?? (set.reps === null ? 'unknown_reps' : 'numeric_overflow') });
    else g.subtotalKgReps = (g.subtotalKgReps ?? 0) + amount;
    groups.set(key, g);
  }
  return { start, end, completed, planned, skipped, kinds, groups: [...groups.values()], unassociatedCompleted: scoped.reduce((n, r) => n + r.sets.filter(s => s.status === 'completed' && !r.exercises.find(e => e.id === s.exerciseEntryId)?.regionMapping?.regionIds.length).length, 0) };
}
export function targetProgress(records: readonly WorkoutRecord[], planning: Planning | null, start: string, end: string) {
  const scoped = records.filter(r => r.session.localDate >= start && r.session.localDate <= end);
  const unknown = weeklyVolume(records, start, end).unassociatedCompleted;
  return (Object.keys(REGION_LABELS) as RegionId[]).map(regionId => {
    const goal = planning?.regionGoals.find(g => g.regionId === regionId && g.start === start && g.end === end) ?? null;
    const sets = regionEntries(scoped, regionId).flatMap(e => e.sets).filter(s => s.status === 'completed');
    const eligibleSets = goal ? sets.length : null;
    return { regionId, goal, associatedSets: sets.length, eligibleSets, ratio: goal ? eligibleSets! / goal.targetSets : null,
      reached: !!goal && eligibleSets! >= goal.targetSets, partial: unknown > 0, unassociatedCompleted: unknown };
  });
}
export type TargetProgress = ReturnType<typeof targetProgress>[number];
