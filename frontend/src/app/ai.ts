import {aiFetch} from './ai-fetch.ts';
import {reportDebugFailure} from './ai-debug-report.ts';
import { validRegions } from '../domain/regions.ts';
import type { WorkoutForm, FormExercise } from './model.ts';
import { uid, parseForm, toRecord } from './model.ts';

export interface ParsedDraft {
  requestId: string; status: 'review_needed' | 'clarification_needed';
  exercises: FormExercise[]; unresolved: string[]; warnings: string[];
}
export async function parseText(text: string, form: WorkoutForm, signal: AbortSignal): Promise<ParsedDraft> {
  const requestId = uid();
  const response = await aiFetch('/api/v1/parse-workout', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId, text }), signal,
  });
  try {
  const data = await response.json() as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : '解析未成功，原文已保留');
  if (data.requestId !== requestId || !['review_needed', 'clarification_needed'].includes(data.status as string)
    || !Array.isArray(data.exercises) || !Array.isArray(data.unresolved) || !Array.isArray(data.warnings)
    || ![...data.unresolved, ...data.warnings].every(x => typeof x === 'string')) throw new Error('AI结果格式无效，原文已保留');
  const exercises = decodeExercises(data.exercises,text,form);
  return { requestId, status: data.status as ParsedDraft['status'], exercises,
    unresolved: data.unresolved as string[], warnings: data.warnings as string[] };
  } catch(error) {
    if(response.ok){
      const message=error instanceof Error?error.message:'';
      const code=message==='AI动作无法核对'?'exercise_source':message==='AI关联部位无效'?'region_mapping':message==='AI组信息无法核对'?'set_source':message==='AI结果格式无效，原文已保留'?'response_contract':'record_validation';
      reportDebugFailure(response.headers.get('X-MuscleRing-Debug-ID'),code);
    }
    throw error;
  }
}

export function decodeExercises(values: unknown[], text:string, form:WorkoutForm):FormExercise[] {
  const exercises: FormExercise[] = values.map((value: unknown) => {
    const e = value as { rawName: string; exerciseId: null; regionIds?: unknown; sets: { position: number; kind: string; status: string;
      load: { value: number | null; unit: string | null; basis: string; implementCount: number | null };
      reps: number | null; sourceText: string }[] };
    if (!e || typeof e.rawName !== 'string' || !text.includes(e.rawName) || e.exerciseId !== null || !Array.isArray(e.sets) || e.sets.length === 0) throw new Error('AI动作无法核对');
    if (e.regionIds !== undefined && !validRegions(e.regionIds)) throw new Error('AI关联部位无效');
    return { id: uid(), rawName: e.rawName, exerciseId: null, regionIds: e.regionIds ?? [], suggestedSecondary:null, sets: e.sets.map((s, i) => {
      if (!s || s.position !== i + 1 || typeof s.sourceText !== 'string' || !s.sourceText || !text.includes(s.sourceText) || !s.load
        || !(s.load.value === null || typeof s.load.value === 'number') || !(s.reps === null || typeof s.reps === 'number')
        || !(s.load.implementCount === null || typeof s.load.implementCount === 'number')) throw new Error('AI组信息无法核对');
      return { id: uid(), kind: s.kind, status: form.intent === 'plan' ? 'planned' : s.status, weight: s.load.value === null ? '' : String(s.load.value),
        reps: s.reps === null ? '' : String(s.reps), unit: s.load.unit, basis: s.load.basis,
        count: s.load.implementCount === null ? '' : String(s.load.implementCount), notes: '', sourceText: s.sourceText };
    }) } as FormExercise;
  });
  if (exercises.length) toRecord(parseForm({ ...form, exercises }));
  return exercises;
}
