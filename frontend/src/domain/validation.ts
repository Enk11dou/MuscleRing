import { validRegionMapping } from './regions.ts';
import type { ValidationIssue, ValidationResult, WorkoutRecord } from './model.ts';

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const nonempty = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;
const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

function realDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function timeZone(value: unknown): boolean {
  if (!nonempty(value)) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; }
  catch { return false; }
}

/** Validate external data before computing; never coerce missing values to zero. */
export function validateWorkout(input: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];
  const issue = (path: string, code: string, message: string): void => {
    issues.push({ path, code, message });
  };
  const expect = (condition: boolean, path: string, message: string): void => {
    if (!condition) issue(path, 'invalid_value', message);
  };
  const fields = (value: Record<string, unknown>, allowed: string[], path: string): void => {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) issue(path + '.' + key, 'unknown_field', '不支持的字段，请核对而非静默丢弃');
    }
  };
  const optionalText = (value: Record<string, unknown>, key: string, path: string): void => {
    if (Object.hasOwn(value, key)) expect(typeof value[key] === 'string', path + '.' + key, '应为文本');
  };
  if (!object(input)) return { ok: false, issues: [{ path: '$', code: 'invalid_type', message: '应为训练对象' }] };
  fields(input, ['schemaVersion', 'session', 'exercises', 'sets'], '$');
  expect(input.schemaVersion === 1, '$.schemaVersion', '不支持的数据版本');
  if (!object(input.session)) issue('$.session', 'invalid_type', '缺少训练信息');
  else {
    const s = input.session;
    fields(s, ['id', 'localDate', 'timeZone', 'revision', 'notes', 'rawText', 'effort', 'endTime', 'durationMinutes'], '$.session');
    if ('effort' in s) expect(positive(s.effort) && s.effort <= 10, '$.session.effort', '耗能评级为1–10的整数');
    if ('durationMinutes' in s) expect(positive(s.durationMinutes) && s.durationMinutes <= 1440, '$.session.durationMinutes', '时长为1–1440分钟');
    if ('endTime' in s) expect(typeof s.endTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.endTime), '$.session.endTime', '结束时间格式无效');
    expect(nonempty(s.id), '$.session.id', '需要稳定 ID');
    expect(realDate(s.localDate), '$.session.localDate', '需要有效的 YYYY-MM-DD 日期');
    expect(timeZone(s.timeZone), '$.session.timeZone', '需要有效时区');
    expect(typeof s.revision === 'number' && Number.isSafeInteger(s.revision) && s.revision >= 0,
      '$.session.revision', 'revision 应为非负安全整数');
    optionalText(s, 'notes', '$.session'); optionalText(s, 'rawText', '$.session');
  }

  const entries = new Map<string, Record<string, unknown>>();
  const entryPositions: unknown[] = [];
  const setPositions = new Map<string, unknown[]>();
  if (!Array.isArray(input.exercises)) issue('$.exercises', 'invalid_type', '应为动作条目数组');
  else Array.from(input.exercises).forEach((e: unknown, i: number) => {
    const path = '$.exercises[' + i + ']';
    if (!object(e)) { issue(path, 'invalid_type', '应为动作条目'); return; }
    fields(e, ['id', 'sessionId', 'exerciseId', 'rawName', 'position', 'regionMapping'], path);
    expect(nonempty(e.id), path + '.id', '需要稳定 ID');
    if (nonempty(e.id)) {
      if (entries.has(e.id)) issue(path + '.id', 'duplicate_id', '动作条目 ID 重复');
      entries.set(e.id, e);
    }
    expect(nonempty(e.sessionId) && object(input.session) && e.sessionId === input.session.id,
      path + '.sessionId', '动作条目必须关联当前训练');
    expect(e.exerciseId === null || nonempty(e.exerciseId), path + '.exerciseId', '应为动作 ID 或 null');
    if (Object.hasOwn(e, 'regionMapping')) expect(validRegionMapping(e.regionMapping), path + '.regionMapping', '动作部位或权重格式无效');
    expect(nonempty(e.rawName), path + '.rawName', '保留原始动作名称');
    expect(positive(e.position), path + '.position', '顺序应为正安全整数');
    entryPositions.push(e.position);
  });

  const ids = new Set<string>();
  if (!Array.isArray(input.sets)) issue('$.sets', 'invalid_type', '应为逐组数组');
  else Array.from(input.sets).forEach((s: unknown, i: number) => {
    const path = '$.sets[' + i + ']';
    if (!object(s)) { issue(path, 'invalid_type', '应为训练组'); return; }
    fields(s, ['id', 'exerciseEntryId', 'position', 'kind', 'status', 'load', 'reps', 'rpe', 'notes', 'sourceText'], path);
    if ('effort' in s) expect(positive(s.effort) && s.effort <= 10, '$.session.effort', '耗能评级为1–10的整数');
    if ('durationMinutes' in s) expect(positive(s.durationMinutes) && s.durationMinutes <= 1440, '$.session.durationMinutes', '时长为1–1440分钟');
    if ('endTime' in s) expect(typeof s.endTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.endTime), '$.session.endTime', '结束时间格式无效');
    expect(nonempty(s.id), path + '.id', '需要稳定 ID');
    if (nonempty(s.id)) {
      if (ids.has(s.id)) issue(path + '.id', 'duplicate_id', '组 ID 重复');
      ids.add(s.id);
    }
    expect(nonempty(s.exerciseEntryId) && entries.has(s.exerciseEntryId), path + '.exerciseEntryId', '组关联了不存在的动作条目');
    expect(positive(s.position), path + '.position', '顺序应为正安全整数');
    if (nonempty(s.exerciseEntryId)) {
      const positions = setPositions.get(s.exerciseEntryId) ?? [];
      positions.push(s.position); setPositions.set(s.exerciseEntryId, positions);
    }
    expect(['warmup', 'working', 'drop', 'unknown'].includes(s.kind as string), path + '.kind', '未知组类型');
    expect(['completed', 'planned', 'skipped'].includes(s.status as string), path + '.status', '未知完成状态');
    expect(s.reps === null || positive(s.reps), path + '.reps', '次数为正安全整数或 null');
    if (Object.hasOwn(s,'rpe')) expect(s.rpe===null || typeof s.rpe==='number' && Number.isFinite(s.rpe) && s.rpe>=0 && s.rpe<=10,path+'.rpe','RPE为0–10的数字或空值');
    optionalText(s, 'notes', path); optionalText(s, 'sourceText', path);
    if (!object(s.load)) { issue(path + '.load', 'invalid_type', '需要保留负重对象及未知值'); return; }
    const l = s.load;
    fields(l, ['value', 'unit', 'basis', 'implementCount'], path + '.load');
    expect(l.value === null || typeof l.value === 'number' && Number.isFinite(l.value) && l.value >= 0,
      path + '.load.value', '重量为有限非负数或 null');
    expect(l.unit === null || l.unit === 'kg' || l.unit === 'lb', path + '.load.unit', '单位为 kg、lb 或 null');
    expect(['total_external', 'per_implement', 'bodyweight', 'assisted', 'unknown'].includes(l.basis as string),
      path + '.load.basis', '需要明确计重语义或 unknown');
    expect(l.implementCount === null || positive(l.implementCount), path + '.load.implementCount', '数量为正安全整数或 null');
  });
  const contiguous = (positions: unknown[]): boolean => {
    if (!positions.every(positive)) return false;
    return positions.toSorted((a, b) => a - b).every((p, i) => p === i + 1);
  };
  if (!contiguous(entryPositions)) issue('$.exercises', 'invalid_order', '动作顺序应唯一且从 1 连续编号');
  for (const [id, positions] of setPositions) {
    if (!contiguous(positions)) issue('$.sets', 'invalid_order', '动作条目 ' + id + ' 的组顺序应唯一且从 1 连续编号');
  }
  if (issues.length) return { ok: false, issues };
  // Every accepted field was checked above. Clone so callers cannot mutate their input through the result.
  return { ok: true, value: structuredClone(input) as unknown as WorkoutRecord };
}

export class WorkoutValidationError extends Error {
  readonly issues: readonly ValidationIssue[];
  constructor(issues: readonly ValidationIssue[]) {
    super('训练数据校验失败'); this.name = 'WorkoutValidationError'; this.issues = issues;
  }
}

export function parseWorkout(input: unknown): WorkoutRecord {
  const result = validateWorkout(input);
  if (!result.ok) throw new WorkoutValidationError(result.issues);
  return result.value;
}
