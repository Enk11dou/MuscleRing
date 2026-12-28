import type {FormExercise} from './model.ts';

// Prefer the last newly added exercise, otherwise follow the edited row or the nearest
// surviving neighbour. IDs, not labels or array indexes, distinguish duplicate names.
export function selectionAfterChange(before: FormExercise[], after: FormExercise[], current: string | null) {
  const old = new Map(before.map(e => [e.id,e]));
  const added = after.findLast(e => !old.has(e.id));
  const changed = after.find(e => JSON.stringify(old.get(e.id)) !== JSON.stringify(e));
  const index = Math.max(0, before.findIndex(e => e.id === current));
  return (added ?? changed ?? after.find(e => e.id === current) ?? after[Math.min(index, after.length-1)])?.id ?? null;
}
