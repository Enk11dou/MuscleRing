import { REGION_LABELS } from './regions.ts';
import type { RegionId } from './regions.ts';
import type { SetKind } from './model.ts';
export interface RegionGoal { regionId: RegionId; start: string; end: string; targetSets: number; includedKinds: SetKind[] }
export interface ExercisePlan { exerciseId: string; sets: number; minReps: number; maxReps: number; weightStep: number | null;
  unit: 'kg' | 'lb'; basis: 'total_external' | 'per_implement'; implementCount: number | null }
export interface Planning { schemaVersion: 1; revision: number; goalText: string; preferenceText: string; limitationsText: string | null;
  regionGoals: RegionGoal[]; exercisePlans: ExercisePlan[] }
export const emptyPlanning = (): Planning => ({ schemaVersion: 1, revision: 0, goalText: '', preferenceText: '', limitationsText: null, regionGoals: [], exercisePlans: [] });
export function strictFields(v: unknown, fields: string[]): asserts v is Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== fields.length || Object.keys(v).some(k => !fields.includes(k))) throw new TypeError('安排字段无效');
}
export const boundedText = (s: unknown, max = 1000): s is string => typeof s === 'string' && s.length <= max;
export const integer = (n: unknown, min: number, max: number): n is number => Number.isSafeInteger(n) && (n as number) >= min && (n as number) <= max;
export function validDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s;
}
export function parsePlanning(value: unknown): Planning {
  strictFields(value, ['schemaVersion', 'revision', 'goalText', 'preferenceText', 'limitationsText', 'regionGoals', 'exercisePlans']);
  const p = value as unknown as Planning;
  if (p.schemaVersion !== 1 || !integer(p.revision, 0, Number.MAX_SAFE_INTEGER) || !boundedText(p.goalText) || !boundedText(p.preferenceText)
    || !(p.limitationsText === null || boundedText(p.limitationsText)) || !Array.isArray(p.regionGoals) || p.regionGoals.length > 1000
    || !Array.isArray(p.exercisePlans) || p.exercisePlans.length > 100) throw new TypeError('请检查目标、偏好和安排');
  const goals: RegionGoal[] = [];
  for (const g of p.regionGoals) {
    strictFields(g, ['regionId', 'start', 'end', 'targetSets', 'includedKinds']);
    if (!Object.hasOwn(REGION_LABELS, g.regionId) || !validDate(g.start) || !validDate(g.end)
      || Date.parse(g.end) - Date.parse(g.start) !== 6 * 86400000 || !integer(g.targetSets, 1, 500)
      || !Array.isArray(g.includedKinds) || !g.includedKinds.length || g.includedKinds.length > 4
      || new Set(g.includedKinds).size !== g.includedKinds.length || g.includedKinds.some(k => !['working', 'drop', 'warmup', 'unknown'].includes(k))) throw new TypeError('肌群目标需明确7天范围、正组数和计入类型');
    if (goals.some(old => old.regionId === g.regionId && old.start <= g.end && g.start <= old.end)) throw new TypeError('同一部位的目标日期不能重叠');
    goals.push(g);
  }
  const ids = new Set<string>();
  for (const e of p.exercisePlans) {
    strictFields(e, ['exerciseId', 'sets', 'minReps', 'maxReps', 'weightStep', 'unit', 'basis', 'implementCount']);
    if (!boundedText(e.exerciseId, 200) || !e.exerciseId.trim() || ids.has(e.exerciseId) || !integer(e.sets, 1, 30)
      || !integer(e.minReps, 1, 50) || !integer(e.maxReps, e.minReps, 50) || !['kg', 'lb'].includes(e.unit)
      || !['total_external', 'per_implement'].includes(e.basis) || !(e.weightStep === null || Number.isFinite(e.weightStep) && e.weightStep > 0 && e.weightStep <= 100)
      || !(e.basis === 'total_external' ? e.implementCount === null : integer(e.implementCount, 1, 20))) throw new TypeError('请检查动作计划的组数、次数范围及计重方式');
    ids.add(e.exerciseId);
  }
  return structuredClone(p);
}
