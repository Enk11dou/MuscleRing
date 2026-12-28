import type { WorkoutRecord } from './model.ts';
import type { Planning } from './planning.ts';
import { boundedText, integer, strictFields } from './planning.ts';
import { exerciseHistory, previousHistoryEntry, comparePerformance } from './performance.ts';
import { POUNDS_TO_KG } from './normalization.ts';
export const RECOMMENDATION_VERSION = 'user-plan-progression-v1';
export const REASON_TEXT = {
  no_history: '还没有该标准动作的已确认记录。', symptom_text: '近期记录包含疼痛或不适相关文字，先核对，不自动递增。', profile_missing: '目标、训练偏好或身体限制尚未明确，先保留原安排。',
  limits_present: '你记录了身体限制，暂不自动提出递增负荷。', plan_missing: '尚未设置该动作的自选组数与次数范围。',
  context_missing: '最近两次记录尚不能直接比较，请核对条件和缺项。', structure_changed: '完成组与计划或计重方式不一致，先核对实际安排。',
  decline: '可比组的表现有下降，本次不递增；原因尚不确定。', below_range: '部分已完成组低于你设定的次数范围，先维持并核对。',
  add_reps: '在原重量下，按你确认的次数范围尝试增加一次，最高不超过计划上限。',
  add_weight: '连续两次达到你设定的次数上限，可考虑按你选择的器械步长增加重量。',
  no_step: '已到次数上限，但没有明确可用的加重步长，暂不猜重量。',
  repeat: '先重复当前安排，收集更多可比记录。',
} as const;
export type ReasonCode = keyof typeof REASON_TEXT;
export interface ProposedSet { weight: number; unit: 'kg' | 'lb'; basis: 'total_external' | 'per_implement'; implementCount: number | null; reps: number }
export interface Candidate { experimental: true; engineVersion: typeof RECOMMENDATION_VERSION; exerciseId: string; action: 'maintain' | 'increase_reps' | 'increase_weight';
  parameters: ProposedSet[] | null; reasonCodes: ReasonCode[]; sourceRefs: { sessionId: string; revision: number; entryId: string }[]; evidenceKey: string }
export function evidenceKey(records: readonly WorkoutRecord[], planning: Planning | null, scope: string) {
  return JSON.stringify([scope, planning?.revision ?? null, records.map(r => [r.session.id, r.session.revision]).toSorted((a,b) => String(a[0]).localeCompare(String(b[0])))]);
}
export function recommendation(records: readonly WorkoutRecord[], planning: Planning | null, exerciseId: string, scope: string, contextConfirmed = false): Candidate {
  const history = exerciseHistory(records.filter(r => r.session.localDate <= scope.slice(0,10)), exerciseId);
  const current = history[0];
  const previous = current ? previousHistoryEntry(history, current) : null;
  const candidate: Candidate = { experimental: true, engineVersion: RECOMMENDATION_VERSION, exerciseId, action: 'maintain', parameters: null,
    reasonCodes: [], sourceRefs: [current, previous].filter(e => !!e).map(e => ({ sessionId: e.record.session.id, revision: e.record.session.revision, entryId: e.exercise.id })), evidenceKey: evidenceKey(records, planning, scope) };
  const stop = (reason: ReasonCode) => { candidate.action = 'maintain'; candidate.parameters = null; candidate.reasonCodes = [reason]; return candidate; };
  if (!current) return stop('no_history');
  // Same-day latest records cannot be ordered from random IDs.
  if (history.filter(e => e.record.session.localDate === current.record.session.localDate && e.occurrence === current.occurrence).length > 1) return stop('context_missing');
  if (!planning?.goalText.trim() || !planning.preferenceText.trim() || planning.limitationsText === null) return stop('profile_missing');
  if (planning.limitationsText.trim()) return stop('limits_present');
  if (history.slice(0,2).some(e => /疼|痛|受伤|伤病|不适/.test([e.record.session.rawText,e.record.session.notes,...e.sets.map(s=>s.notes)].join(' ')))) return stop('symptom_text');
  if (planning.preferenceText === '维持当前安排') return stop('repeat');
  if (!['按次数优先递增','按可用步长递增'].includes(planning.preferenceText)) return stop('profile_missing');
  const plan = planning.exercisePlans.find(p => p.exerciseId === exerciseId);
  if (!plan) return stop('plan_missing');
  const comparison = comparePerformance(current, previous, contextConfirmed);
  if (comparison.status !== 'comparable') return stop('context_missing');
  const working = current.sets.filter(s => s.status === 'completed');
  const old = previous!.sets.filter(s => s.status === 'completed');
  if (working.length !== plan.sets || working.some(s => s.load.basis !== plan.basis || s.load.implementCount !== plan.implementCount || s.load.value === null || s.load.unit === null || s.reps === null)) return stop('structure_changed');
  const values = working.map(s => s.load.value! * (s.load.unit === 'lb' ? POUNDS_TO_KG : 1) / (plan.unit === 'lb' ? POUNDS_TO_KG : 1));
  if (values.some(w => !Number.isFinite(w) || w <= 0 || Math.abs(w - values[0]!) > 1e-8)) return stop('structure_changed');
  if (comparison.pairs.some(p => (p.type === 'both_changed' || p.weightDeltaKg < 0 || p.repDelta < 0))) return stop('decline');
  if (working.some(s => s.reps! > plan.maxReps)) return stop('structure_changed');
  if (working.some(s => s.reps! < plan.minReps)) return stop('below_range');
  let weights = values; let reps = working.map(s => Math.min(plan.maxReps, s.reps! + 1));
  if (working.every(s => s.reps! >= plan.maxReps) && old.every(s => s.reps! >= plan.maxReps) && comparison.pairs.every(p => p.weightDeltaKg === 0)) {
    if (planning.preferenceText !== '按可用步长递增') return stop('repeat');
    if (plan.weightStep === null) return stop('no_step');
    weights = values.map(v => v + plan.weightStep!); reps = working.map(() => plan.minReps);
    candidate.action = 'increase_weight'; candidate.reasonCodes = ['add_weight'];
  } else if (working.some(s => s.reps! < plan.maxReps)) { candidate.action = 'increase_reps'; candidate.reasonCodes = ['add_reps']; }
  else return stop('repeat');
  if (weights.some(w => !Number.isFinite(w) || w > 100000)) return stop('structure_changed');
  candidate.parameters = weights.map((weight,i) => ({ weight, reps: reps[i]!, unit: plan.unit, basis: plan.basis, implementCount: plan.implementCount }));
  return candidate;
}
export interface AcceptedSuggestion { schemaVersion: 1; id: string; createdAt: string; scope: string; contextConfirmed: boolean; candidate: Candidate }
export function parseAccepted(value: unknown): AcceptedSuggestion {
  strictFields(value, ['schemaVersion','id','createdAt','scope','contextConfirmed','candidate']);
  const a = value as unknown as AcceptedSuggestion;
  if (a.schemaVersion !== 1 || typeof a.contextConfirmed !== 'boolean' || !boundedText(a.id,100) || !a.id || !boundedText(a.createdAt,100) || Number.isNaN(Date.parse(a.createdAt)) || !boundedText(a.scope,200)) throw new TypeError('建议记录无效');
  const c = a.candidate;
  strictFields(c,['experimental','engineVersion','exerciseId','action','parameters','reasonCodes','sourceRefs','evidenceKey']);
  if (c.experimental !== true || c.engineVersion !== RECOMMENDATION_VERSION || !boundedText(c.exerciseId,200) || !c.exerciseId || !['maintain','increase_reps','increase_weight'].includes(c.action) || !boundedText(c.evidenceKey,1000000)
    || !Array.isArray(c.reasonCodes) || !c.reasonCodes.length || c.reasonCodes.length > 5 || c.reasonCodes.some(code => !Object.hasOwn(REASON_TEXT,code))
    || !Array.isArray(c.sourceRefs) || c.sourceRefs.length > 2 || !(c.parameters === null || Array.isArray(c.parameters) && c.parameters.length > 0 && c.parameters.length <= 30)) throw new TypeError('建议内容无效');
  if ((c.action === 'maintain') !== (c.parameters === null)) throw new TypeError('建议参数无效');
  for (const ref of c.sourceRefs) { strictFields(ref,['sessionId','revision','entryId']); if (!boundedText(ref.sessionId,200) || !boundedText(ref.entryId,200) || !integer(ref.revision,0,Number.MAX_SAFE_INTEGER)) throw new TypeError('建议依据无效'); }
  for (const p of c.parameters ?? []) { strictFields(p,['weight','unit','basis','implementCount','reps']); if (!Number.isFinite(p.weight) || p.weight <= 0 || p.weight > 100000 || !['kg','lb'].includes(p.unit) || !integer(p.reps,1,50)
    || !['total_external','per_implement'].includes(p.basis) || !(p.basis === 'total_external' ? p.implementCount === null : integer(p.implementCount,1,20))) throw new TypeError('建议组参数无效'); }
  return structuredClone(a);
}
