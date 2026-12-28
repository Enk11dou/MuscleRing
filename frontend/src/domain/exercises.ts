/** Built-in names only. No reviewed anatomical mapping or automatic load assumptions. */
export interface CommonExercise {
  readonly id: string;
  readonly name: string;
  readonly equipment: string;
  readonly aliases: readonly string[];
}
const rows: readonly (readonly [string, string, string, readonly string[]])[] = [
  ['barbell-bench', '杠铃卧推', '杠铃', ['平板杠铃卧推', 'bench press', '卧推']],
  ['dumbbell-bench', '哑铃卧推', '哑铃', ['平板哑铃卧推', '卧推']],
  ['smith-bench', '史密斯卧推', '史密斯机', ['史密斯机卧推', '卧推']],
  ['incline-barbell-bench', '上斜杠铃卧推', '杠铃', ['上斜卧推']],
  ['incline-dumbbell-bench', '上斜哑铃卧推', '哑铃', ['上斜卧推']],
  ['machine-chest-press', '器械推胸', '固定器械', ['坐姿推胸', '推胸机']],
  ['cable-fly', '绳索夹胸', '绳索', ['龙门架夹胸', '夹胸']],
  ['pec-deck', '蝴蝶机夹胸', '固定器械', ['夹胸机', '夹胸']],
  ['push-up', '俯卧撑', '徒手', ['俯卧撑']],
  ['lat-pulldown', '高位下拉', '下拉器械', ['下拉', 'lat pulldown']],
  ['seated-cable-row', '坐姿绳索划船', '绳索', ['坐姿划船', '绳索划船', '划船']],
  ['barbell-row', '杠铃划船', '杠铃', ['俯身杠铃划船', '划船']],
  ['dumbbell-row', '哑铃划船', '哑铃', ['单臂哑铃划船', '划船']],
  ['machine-row', '器械划船', '固定器械', ['划船机力量训练', '划船']],
  ['pull-up', '引体向上', '单杠', ['正手引体', '引体']],
  ['assisted-pull-up', '辅助引体向上', '辅助器械', ['助力引体', '引体']],
  ['cable-face-pull', '绳索面拉', '绳索', ['面拉', 'face pull']],
  ['barbell-squat', '杠铃深蹲', '杠铃', ['杠铃后蹲', '深蹲']],
  ['smith-squat', '史密斯深蹲', '史密斯机', ['史密斯机深蹲', '深蹲']],
  ['goblet-squat', '高脚杯深蹲', '哑铃或壶铃', ['杯式深蹲', '深蹲']],
  ['leg-press', '腿举', '腿举器械', ['倒蹬', '蹬腿']],
  ['leg-extension', '腿屈伸', '固定器械', ['坐姿腿屈伸', '腿伸展']],
  ['seated-leg-curl', '坐姿腿弯举', '固定器械', ['腿弯举']],
  ['lying-leg-curl', '俯卧腿弯举', '固定器械', ['腿弯举']],
  ['barbell-deadlift', '杠铃传统硬拉', '杠铃', ['传统硬拉', '硬拉']],
  ['barbell-rdl', '杠铃罗马尼亚硬拉', '杠铃', ['罗马尼亚硬拉', 'rdl', '硬拉']],
  ['barbell-hip-thrust', '杠铃臀推', '杠铃', ['臀推']],
  ['standing-calf-raise', '站姿提踵', '未限定', ['提踵']],
  ['barbell-overhead-press', '杠铃推举', '杠铃', ['肩推', '推肩']],
  ['dumbbell-shoulder-press', '哑铃肩推', '哑铃', ['哑铃推举', '肩推', '推肩']],
  ['machine-shoulder-press', '器械肩推', '固定器械', ['肩推', '推肩']],
  ['dumbbell-lateral-raise', '哑铃侧平举', '哑铃', ['侧平举']],
  ['cable-lateral-raise', '绳索侧平举', '绳索', ['侧平举']],
  ['reverse-pec-deck', '蝴蝶机反向飞鸟', '固定器械', ['反向蝴蝶机', '反向飞鸟']],
  ['barbell-curl', '杠铃弯举', '杠铃', ['二头弯举', '弯举']],
  ['dumbbell-curl', '哑铃弯举', '哑铃', ['二头弯举', '弯举']],
  ['hammer-curl', '哑铃锤式弯举', '哑铃', ['锤式弯举', '锤弯', '弯举']],
  ['cable-curl', '绳索弯举', '绳索', ['二头弯举', '弯举']],
  ['cable-triceps-pushdown', '绳索三头下压', '绳索', ['绳索下压', '三头下压']],
  ['cable-overhead-extension', '绳索过顶臂屈伸', '绳索', ['过顶臂屈伸']],
  ['crunch', '卷腹', '徒手', ['腹部卷曲']],
  ['hanging-knee-raise', '悬垂举膝', '单杠', ['悬垂提膝']],
];
export const COMMON_EXERCISES: readonly CommonExercise[] = rows.map(([id, name, equipment, aliases]) =>
  ({ id: 'common-v1:' + id, name, equipment, aliases }));
export function commonExercise(id: string | null): CommonExercise | undefined {
  return COMMON_EXERCISES.find(item => item.id === id);
}
const normalize = (text: string) => text.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '');
/** Candidates only. Even an exact alias never binds a record automatically. */
export function searchExercises(query: string): readonly CommonExercise[] {
  const needle = normalize(query);
  if (!needle) return COMMON_EXERCISES;
  return COMMON_EXERCISES.map((item, index) => {
    const names = [item.name, ...item.aliases].map(normalize);
    const rank = normalize(item.name) === needle ? 0 : names.includes(needle) ? 1
      : names.some(name => name.includes(needle)) ? 2 : normalize(item.equipment).includes(needle) ? 3 : 4;
    return { item, rank, index };
  }).filter(hit => hit.rank < 4).sort((a, b) => a.rank - b.rank || a.index - b.index).map(hit => hit.item);
}
