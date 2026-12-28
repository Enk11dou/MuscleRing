import type {SetRecord, WorkoutRecord} from '../domain/model.ts';
import {personalName} from '../domain/personal-exercises.ts';
import type {PersonalExercises} from '../domain/personal-exercises.ts';

export interface RecalledExercise {
  name: string;
  aliases: string[];
  date: string;
  sessions: {id: string; sets: SetRecord[]}[];
}

/** References remain outside the form and the AI payload. Dates have no intraday ordering. */
export function recallExercises(records: readonly WorkoutRecord[], personal: PersonalExercises,
  current: {id: string; localDate: string; expectedRevision: number | null}): RecalledExercise[] {
  const groups = new Map<string, RecalledExercise>();
  const eligible = records.filter(r => r.session.id !== current.id &&
    (current.expectedRevision === null ? r.session.localDate <= current.localDate : r.session.localDate < current.localDate))
    .sort((a,b) => b.session.localDate.localeCompare(a.session.localDate));
  for (const record of eligible) {
    for (const entry of [...record.exercises].sort((a,b) => a.position-b.position)) {
      const sets = record.sets.filter(s => s.exerciseEntryId === entry.id && s.status === 'completed').sort((a,b) => a.position-b.position);
      const name = personalName(entry.rawName, personal);
      if (!name || !sets.length) continue;
      let item = groups.get(name);
      if (!item) {
        item = {name, aliases: [...(personal.groups.find(g => g.name === name)?.aliases ?? [name])], date: record.session.localDate, sessions: []};
        groups.set(name, item);
      }
      if (!item.aliases.includes(entry.rawName.trim())) item.aliases.push(entry.rawName.trim());
      if (item.date !== record.session.localDate) continue;
      let session = item.sessions.find(s => s.id === record.session.id);
      if (!session) { session = {id: record.session.id, sets: []}; item.sessions.push(session); }
      session.sets.push(...sets);
    }
  }
  return [...groups.values()];
}

export function recalledSetText(set: SetRecord): string {
  const {value,unit,basis} = set.load;
  const weight = value === null ? (basis === 'bodyweight' ? '自重' : '重量未记录') : `${value}${unit ?? '（单位未记）'}`;
  const qualifier = basis === 'assisted' ? '辅助 ' : basis === 'per_implement' ? '每只 ' : basis === 'bodyweight' && value !== null ? '自重 · ' : '';
  return `${qualifier}${weight} × ${set.reps === null ? '次数未记录' : set.reps+'次'}`;
}

export interface ExerciseCompletion {item: RecalledExercise; start: number; end: number; score: number}
/** Only replace a bounded name token near the caret, never numbers or another clause. */
export function exerciseCompletions(text: string, caret: number, history: readonly RecalledExercise[]): ExerciseCompletion[] {
  caret = Math.max(0, Math.min(caret, text.length));
  const separators = /[，,。；;\n！？!?]|然后|接着|以及|和/g;
  let start = 0;
  for (const match of text.slice(0,caret).matchAll(separators)) start = match.index! + match[0].length;
  let end = caret;
  while (end < text.length && /[\p{L}]/u.test(text[end]!)) end++;
  const tokens = [...text.slice(start,end).matchAll(/[\p{L}]+/gu)];
  for (const token of tokens.reverse()) {
    const raw = token[0];
    const prefix = raw.match(/^(?:(?:今天|昨天|刚才|刚刚|早上|上午|中午|下午|晚上|现在|接下来|帮我|我|想要|想|准备|打算|需要|要|先|再|记录一下|记录|一下|一个|一组|做了|做|练了|练|添加|增加|修改|改成))*/u)![0];
    const term = raw.slice(prefix.length).replace(/(?:(?:做了|做|练了|练|一下|一组|两组|三组|四组|五组|六组|七组|八组|九组|十组))+$/u,'');
    // Skip units, but never jump over another name to replace an earlier exercise.
    if (/^(?:kg|lb|lbs|公斤|千克|磅|斤|次|组|组数|次数|重量|做了|做|练了|练|个|下)$/iu.test(raw)) continue;
    if (term.length < 2) return [];
    const matches = history.flatMap(item => {
      const labels = [item.name,...item.aliases];
      if (!labels.some(label => label.toLocaleLowerCase().includes(term.toLocaleLowerCase()))) return [];
      const exact = labels.some(label => label.toLocaleLowerCase() === term.toLocaleLowerCase());
      return [{item, start: start+token.index!+prefix.length, end: start+token.index!+prefix.length+term.length, score: exact ? 0 : 1}];
    });
    if (matches.length) return matches.sort((a,b) => a.score-b.score || b.item.date.localeCompare(a.item.date)).slice(0,3);
    return [];
  }
  return [];
}
