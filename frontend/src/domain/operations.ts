import type { SetRecord, WorkoutRecord } from './model.ts';
import { parseWorkout } from './validation.ts';

export class RevisionConflictError extends Error {
  constructor() { super('训练记录已变化，请核对后重试'); this.name = 'RevisionConflictError'; }
}

function begin(input: unknown, expectedRevision: number): WorkoutRecord {
  const record = parseWorkout(input);
  if (record.session.revision !== expectedRevision) throw new RevisionConflictError();
  return record;
}

function finish(record: WorkoutRecord, sets: readonly SetRecord[]): WorkoutRecord {
  return parseWorkout({ ...record, session: { ...record.session, revision: record.session.revision + 1 }, sets });
}

export type SetPatch = Partial<Pick<SetRecord, 'kind' | 'status' | 'load' | 'reps' | 'notes' | 'sourceText'>>;

/** Patch fields only; ID, parent and position cannot be replaced accidentally. */
export function updateSet(input: unknown, setId: string, patch: SetPatch, expectedRevision: number): WorkoutRecord {
  const record = begin(input, expectedRevision);
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)
    || Object.keys(patch).some(k => !['kind', 'status', 'load', 'reps', 'notes', 'sourceText'].includes(k))) {
    throw new TypeError('不能通过修改组内容替换 ID、关联或顺序');
  }
  if (!record.sets.some(s => s.id === setId)) throw new RangeError('组不存在');
  return finish(record, record.sets.map(s => s.id === setId ? { ...s, ...patch } : s));
}

export function removeSet(input: unknown, setId: string, expectedRevision: number): WorkoutRecord {
  const record = begin(input, expectedRevision);
  const removed = record.sets.find(s => s.id === setId);
  if (!removed) throw new RangeError('组不存在');
  const sets = record.sets.filter(s => s.id !== setId).map(s =>
    s.exerciseEntryId === removed.exerciseEntryId && s.position > removed.position
      ? { ...s, position: s.position - 1 } : s);
  return finish(record, sets);
}

export function appendSet(input: unknown, exerciseEntryId: string,
  set: Omit<SetRecord, 'exerciseEntryId' | 'position'>, expectedRevision: number): WorkoutRecord {
  const record = begin(input, expectedRevision);
  if (!record.exercises.some(e => e.id === exerciseEntryId)) throw new RangeError('动作条目不存在');
  if (Object.hasOwn(set, 'exerciseEntryId') || Object.hasOwn(set, 'position')) throw new TypeError('组关联和顺序由操作确定');
  const position = record.sets.filter(s => s.exerciseEntryId === exerciseEntryId).length + 1;
  return finish(record, [...record.sets, { ...set, exerciseEntryId, position }]);
}

export function reorderSets(input: unknown, exerciseEntryId: string,
  orderedSetIds: readonly string[], expectedRevision: number): WorkoutRecord {
  const record = begin(input, expectedRevision);
  if (!record.exercises.some(e => e.id === exerciseEntryId)) throw new RangeError('动作条目不存在');
  const existing = record.sets.filter(s => s.exerciseEntryId === exerciseEntryId);
  if (orderedSetIds.length !== existing.length || new Set(orderedSetIds).size !== existing.length
    || existing.some(s => !orderedSetIds.includes(s.id))) throw new TypeError('重排必须保留该条目的全部组 ID');
  const positions = new Map(orderedSetIds.map((id, i) => [id, i + 1]));
  return finish(record, record.sets.map(s => s.exerciseEntryId === exerciseEntryId
    ? { ...s, position: positions.get(s.id)! } : s));
}
