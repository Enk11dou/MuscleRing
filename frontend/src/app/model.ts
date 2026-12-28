import {createId as uid} from './id.ts';
import { commonExercise } from '../domain/exercises.ts';
import { validRegions, validRoles } from '../domain/regions.ts';
import type { RegionId } from '../domain/regions.ts';
import type { LoadBasis, SetKind, SetStatus, WorkoutRecord } from '../domain/index.ts';
import { parseWorkout } from '../domain/index.ts';

export interface Preferences {
  unit: 'kg' | 'lb'; timeZone: string; weekStartsOn: 0 | 1;
  weeklyGoal: number | null; onboarded: boolean;
}
export interface FormSet {
  id: string; kind: SetKind; status: SetStatus; weight: string; reps: string;
  unit: 'kg' | 'lb' | null; basis: LoadBasis; count: string; notes: string; sourceText: string; rpe?:string;
}
export interface FormExercise { id: string; rawName: string; exerciseId: string | null; regionIds?: RegionId[]; secondaryIds?: RegionId[]; suggestedSecondary?: RegionId[]|null; autoMapped?:true; sets: FormSet[] }
export interface WorkoutForm {
  intent?: 'record' | 'plan' | 'execute_plan';
  id: string; expectedRevision: number | null; localDate: string; timeZone: string;
  effort?:number; endTime?:string; durationMinutes?:number;
  rawText: string; notes: string; exercises: FormExercise[];
}
export {uid};
export function localDate(date = new Date(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)!.value;
  return get('year') + '-' + get('month') + '-' + get('day');
}
// Only a new same-day workout has a usable save-time estimate.
export function atFirstSave(form:WorkoutForm, now:Date):WorkoutForm {
  if(form.expectedRevision!==null || form.endTime!==undefined || form.localDate!==localDate(now,form.timeZone))return form;
  const endTime=new Intl.DateTimeFormat('en-GB',{
    timeZone:form.timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'
  }).format(now);
  return {...form,endTime};
}
export function defaultPreferences(): Preferences {
  return { unit: 'kg', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, weekStartsOn: 1, weeklyGoal: null, onboarded: false };
}
export function parsePreferences(value: unknown): Preferences {
  const p = value as Preferences;
  if (!p || typeof p !== 'object' || !['kg', 'lb'].includes(p.unit) || ![0, 1].includes(p.weekStartsOn)
    || Object.keys(p).some(k => !['unit', 'timeZone', 'weekStartsOn', 'weeklyGoal', 'onboarded'].includes(k))
    || typeof p.onboarded !== 'boolean' || !(p.weeklyGoal === null || Number.isSafeInteger(p.weeklyGoal) && p.weeklyGoal > 0 && p.weeklyGoal <= 14)) throw new TypeError('偏好格式无效');
  new Intl.DateTimeFormat('en', { timeZone: p.timeZone });
  if (typeof p.timeZone !== 'string' || !p.timeZone) throw new TypeError('时区无效');
  return { unit: p.unit, timeZone: p.timeZone, weekStartsOn: p.weekStartsOn, weeklyGoal: p.weeklyGoal, onboarded: p.onboarded };
}
export function blankSet(unit: 'kg' | 'lb'): FormSet {
  return { id: uid(), kind: 'unknown', status: 'completed', weight: '', reps: '', unit, basis: 'unknown', count: '', notes: '', sourceText: '' };
}
export function blankForm(p: Preferences): WorkoutForm {
  return { id: uid(), expectedRevision: null, localDate: localDate(new Date(), p.timeZone), timeZone: p.timeZone, rawText: '', notes: '',
    exercises: [{ id: uid(), rawName: '', exerciseId: null, sets: [blankSet(p.unit)] }] };
}
function numeric(text: string): number | null {
  if (!text.trim()) return null;
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text.trim())) throw new TypeError('请检查重量、次数及器械数量；未知请留空');
  return Number(text);
}
function sessionDetails(s:Pick<WorkoutForm,'effort'|'endTime'|'durationMinutes'>) {
  return {...(s.effort!==undefined?{effort:s.effort}:{}),...(s.endTime!==undefined?{endTime:s.endTime}:{}),
    ...(s.durationMinutes!==undefined?{durationMinutes:s.durationMinutes}:{})};
}
export function toRecord(form: WorkoutForm): WorkoutRecord {
  if (form.exercises.length === 0 || form.exercises.some(e => !e.rawName.trim() || e.sets.length === 0)) throw new TypeError('请填写动作名称，每个动作至少保留一组');
  return parseWorkout({ schemaVersion: 1, session: { ...sessionDetails(form), id: form.id, localDate: form.localDate, timeZone: form.timeZone,
    revision: form.expectedRevision ?? 0, notes: form.notes, rawText: form.rawText },
    exercises: form.exercises.map((e, i) => ({ id: e.id, sessionId: form.id, exerciseId: e.exerciseId, rawName: e.rawName, position: i + 1, ...(e.regionIds !== undefined && e.suggestedSecondary===undefined ? { regionMapping: { source: e.autoMapped?'automatic':'user_confirmed', regionIds:e.regionIds, ...(e.secondaryIds ? {version:'body-regions-v2',secondaryIds:e.secondaryIds} : {version:'body-regions-v1'}) } } : {}) })),
    sets: form.exercises.flatMap(e => e.sets.map((s, i) => ({ id: s.id, exerciseEntryId: e.id, position: i + 1, kind: s.kind,
      status: s.status, reps: numeric(s.reps), load: { value: numeric(s.weight), unit: s.unit, basis: s.basis, implementCount: numeric(s.count) },
      notes: s.notes, sourceText: s.sourceText, ...(s.rpe!==undefined?{rpe:numeric(s.rpe)}:{}) }))) });
}
export function fromRecord(r: WorkoutRecord): WorkoutForm {
  return { ...sessionDetails(r.session), id: r.session.id, expectedRevision: r.session.revision, localDate: r.session.localDate, timeZone: r.session.timeZone,
    rawText: r.session.rawText ?? '', notes: r.session.notes ?? '', exercises: r.exercises.map(e => ({ id: e.id, rawName: e.rawName, exerciseId: e.exerciseId, ...(e.regionMapping ? { regionIds: [...e.regionMapping.regionIds], ...(e.regionMapping.source==='automatic'?{autoMapped:true as const}:{}), ...(e.regionMapping.secondaryIds?{secondaryIds:[...e.regionMapping.secondaryIds]}:{}) } : {}),
      sets: r.sets.filter(s => s.exerciseEntryId === e.id).map(s => ({ id: s.id, kind: s.kind, status: s.status,
        weight: s.load.value === null ? '' : String(s.load.value), reps: s.reps === null ? '' : String(s.reps), unit: s.load.unit,
        basis: s.load.basis, count: s.load.implementCount === null ? '' : String(s.load.implementCount), notes: s.notes ?? '', sourceText: s.sourceText ?? '', ...(s.rpe!==undefined?{rpe:s.rpe===null?'':String(s.rpe)}:{}) })) })) };
}
/** Persist raw strings as well as invalid in-progress numeric input. Never execute or render it as HTML. */
export function parseForm(value: unknown): WorkoutForm {
  const f = value as WorkoutForm;
  const string = (s: unknown) => typeof s === 'string' && s.length <= 20_000;
  if (!f || !string(f.id) || !f.id || !string(f.localDate) || !string(f.timeZone) || !string(f.notes) || !string(f.rawText)
    || Object.keys(f).some(k => !['id', 'expectedRevision', 'localDate', 'timeZone', 'rawText', 'notes', 'exercises', 'intent','effort','endTime','durationMinutes'].includes(k))
    || (f.effort!==undefined&&(!Number.isInteger(f.effort)||f.effort<1||f.effort>10))
    || (f.durationMinutes!==undefined&&(!Number.isInteger(f.durationMinutes)||f.durationMinutes<1||f.durationMinutes>1440))
    || (f.endTime!==undefined&&(typeof f.endTime!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(f.endTime)))
    || (Object.hasOwn(f, 'intent') && !['record', 'plan', 'execute_plan'].includes(f.intent!))
    || !(f.expectedRevision === null || Number.isSafeInteger(f.expectedRevision) && f.expectedRevision >= 0)
    || !Array.isArray(f.exercises) || f.exercises.length > 100) throw new TypeError('草稿格式无效');
  const ids = new Set<string>();
  for (const e of f.exercises) {
    if (!e || !string(e.id) || !e.id || ids.has(e.id) || !string(e.rawName) || !(e.exerciseId === null || string(e.exerciseId))
      || Object.keys(e).some(k => !['id', 'rawName', 'exerciseId', 'regionIds', 'sets','secondaryIds','suggestedSecondary','autoMapped'].includes(k))
      || (Object.hasOwn(e, 'regionIds') && !validRegions(e.regionIds))
      || (e.autoMapped!==undefined&&(e.autoMapped!==true||!e.secondaryIds))
      || (e.secondaryIds!==undefined&&!validRoles(e.regionIds,e.secondaryIds))
      || (e.suggestedSecondary!==undefined&&(e.secondaryIds!==undefined||!validRegions(e.regionIds)||(e.suggestedSecondary!==null&&!validRoles(e.regionIds,e.suggestedSecondary))))
      || !Array.isArray(e.sets) || e.sets.length > 500) throw new TypeError('草稿动作无效');
    ids.add(e.id);
    for (const s of e.sets) {
      if (!s || !string(s.id) || !s.id || ids.has(s.id) || ![s.weight, s.reps, s.count, s.notes, s.sourceText].every(string)
        || Object.keys(s).some(k => !['id', 'kind', 'status', 'weight', 'reps', 'unit', 'basis', 'count', 'notes', 'sourceText', 'rpe'].includes(k))
        || (s.rpe!==undefined&&!string(s.rpe)) || !['kg', 'lb', null].includes(s.unit) || !['unknown', 'warmup', 'working', 'drop'].includes(s.kind)
        || !['completed', 'planned', 'skipped'].includes(s.status)
        || !['unknown', 'total_external', 'per_implement', 'bodyweight', 'assisted'].includes(s.basis)) throw new TypeError('草稿组格式无效');
      ids.add(s.id);
    }
  }
  return structuredClone(f);
}
export function asNewForm(value: WorkoutForm): WorkoutForm {
  return { ...parseForm(value), id: uid(), expectedRevision: null,
    exercises: value.exercises.map(e => ({ ...e, id: uid(), sets: e.sets.map(s => ({ ...s, id: uid() })) })) };
}
export function shiftDate(date: string, days: number): string {
  const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10);
}
export function weekDates(date: string, startsOn: 0 | 1): string[] {
  const day = new Date(date + 'T12:00:00Z').getUTCDay();
  const first = shiftDate(date, -((day - startsOn + 7) % 7));
  return Array.from({ length: 7 }, (_, i) => shiftDate(first, i));
}

/** Explicit user selection only; preserve original wording, all sets and user-reviewed regions. */
export function chooseCommonExercise(exercise: FormExercise, id: string): FormExercise {
  const item = commonExercise(id);
  if (!item) throw new TypeError('未找到该常用动作');
  return { ...exercise, exerciseId: item.id, rawName: exercise.rawName.trim() ? exercise.rawName : item.name };
}
