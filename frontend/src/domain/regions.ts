import type { WorkoutRecord, SetRecord, ExerciseEntry } from './model.ts';

// Vendor silhouette retains fourteen groups; shoulder-head associations are independent data tags.
export const REGION_LABELS = {
  chest: '胸肌', shoulders: '肩部（未细分）', shoulder_front: '肩前束', shoulder_side: '肩中束', shoulder_rear: '肩后束', biceps: '肱二头肌', triceps: '肱三头肌', forearms: '前臂',
  abs: '腹直肌', obliques: '腹斜肌', upper_back: '中上背', lats: '背阔肌', lower_back: '下背部',
  glutes: '臀部', quads: '股四头肌', hamstrings: '腘绳肌', calves: '小腿',
} as const;
export type RegionId = keyof typeof REGION_LABELS;
export function validRegions(value: unknown): value is RegionId[] {
  return Array.isArray(value) && value.length <= Object.keys(REGION_LABELS).length && new Set(value).size === value.length
    && Array.from(value).every(id => typeof id === 'string' && Object.hasOwn(REGION_LABELS, id));
}
export interface RegionMapping {
  readonly source: 'user_confirmed' | 'automatic';
  readonly version: 'body-regions-v1' | 'body-regions-v2';
  readonly secondaryIds?: readonly RegionId[];
  readonly regionIds: readonly RegionId[];
}
export function validRoles(ids:unknown, secondary:unknown):boolean {
  return validRegions(ids) && validRegions(secondary) && secondary.length < ids.length
    && secondary.every(id=>ids.includes(id))
    && !(ids.includes('shoulders') && ids.some(id=>id.startsWith('shoulder_')));
}
export function validRegionMapping(value: unknown): value is RegionMapping {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  if (r.version==='body-regions-v2') return (r.source==='user_confirmed'||r.source==='automatic')
    && Object.keys(r).every(k=>['source','version','regionIds','secondaryIds'].includes(k))
    && validRoles(r.regionIds,r.secondaryIds);
  return Object.keys(r).every(k => ['source', 'version', 'regionIds'].includes(k))
    && r.source === 'user_confirmed' && r.version === 'body-regions-v1' && validRegions(r.regionIds);
}
export interface RegionEntry {
  readonly record: WorkoutRecord; readonly exercise: ExerciseEntry; readonly sets: readonly SetRecord[];
}
/** Associations confirmed on save, not a curated anatomical model or physiological score. */
export function regionEntries(records: readonly WorkoutRecord[], region: string): RegionEntry[] {
  return records.flatMap(record => record.exercises
    .filter(e => e.regionMapping?.regionIds.some(id => id === region))
    .map(exercise => ({ record, exercise, sets: record.sets.filter(s => s.exerciseEntryId === exercise.id) })));
}
export function recordedRegions(records: readonly WorkoutRecord[]): RegionId[] {
  return (Object.keys(REGION_LABELS) as RegionId[]).filter(id => regionEntries(records, id)
    .some(e => e.sets.some(s => s.status === 'completed')));
}

// Display bins only: these thresholds are not training targets or physiological claims.
export const REGION_HEAT_LEVELS = [
  { label: '暂无', min: 0, intensity: 0 },
  { label: '1–3组', min: 1, intensity: 30 },
  { label: '4–7组', min: 4, intensity: 60 },
  { label: '8组及以上', min: 8, intensity: 100 },
] as const;
export function regionHeatLevel(completed: number) {
  return REGION_HEAT_LEVELS[completed >= 8 ? 3 : completed >= 4 ? 2 : completed >= 1 ? 1 : 0]!;
}
export interface RegionActivity {
  readonly region: RegionId;
  readonly completed: number;
  readonly kinds: Readonly<Record<SetRecord['kind'], number>>;
  readonly planned: number;
  readonly skipped: number;
  readonly intensity: number;
}
/** A set counts once in each confirmed associated region; never a load allocation. */
export function regionActivities(records: readonly WorkoutRecord[]): RegionActivity[] {
  return (Object.keys(REGION_LABELS) as RegionId[]).map(region => {
    const sets = regionEntries(records, region).flatMap(entry => entry.sets);
    const kinds = { warmup: 0, working: 0, drop: 0, unknown: 0 };
    let completed = 0, planned = 0, skipped = 0;
    for (const set of sets) {
      if (set.status === 'completed') { completed++; kinds[set.kind]++; }
      else if (set.status === 'planned') planned++;
      else if (set.status === 'skipped') skipped++;
    }
    return { region, completed, kinds, planned, skipped, intensity: regionHeatLevel(completed).intensity };
  });
}
