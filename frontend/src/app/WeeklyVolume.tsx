import type { WorkoutRecord } from '../domain/model.ts';
import { weeklyVolume } from '../domain/volume.ts';
import { commonExercise } from '../domain/exercises.ts';
const reasons: Record<string,string> = { unknown_weight:'重量未知', unknown_unit:'单位未知',unknown_implement_count:'器械数量未知',unsupported_load_basis:'计重方式不支持外部容量算术',unknown_reps:'次数未知',numeric_overflow:'数值超出范围' };
export function WeeklyVolume({ records,start,end }: { records: readonly WorkoutRecord[]; start: string; end: string }) {
  const v = weeklyVolume(records,start,end);
  return <section className="card" aria-label="每周训练容量"><h2>本周训练容量</h2><p>{v.completed}组完成 · 计划{v.planned}组 · 跳过{v.skipped}组</p>
    {v.groups.length ? v.groups.map(g => <details className="volume-group" key={g.key}><summary>{commonExercise(g.exerciseId)?.name ?? g.name}<span>{g.completed}组 · {g.subtotalKgReps === null ? '容量未知' : new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(g.subtotalKgReps)+' kg·reps'}{g.skipped.length ? '（部分）' : ''}</span></summary><p>{g.basis === 'per_implement' ? `每只口径，器械数量${g.implementCount ?? '未知'}` : g.basis === 'total_external' ? '明确总外部负重口径' : '计重方式未明确或不用于外部容量算术'}。账面合计，不表示同类机器负荷可比或肌肉刺激。</p>{g.skipped.length > 0 && <ul>{g.skipped.map(s=><li key={s.setId}>{s.date} 第{s.position}组：{reasons[s.reason] ?? '未知缺项'}</li>)}</ul>}</details>) : <p>本周暂无已完成训练组。</p>}
    <small>容量仅为全部已完成组中可计算的外部负重×次数；不同动作或器械不能据此比较效果。{v.unassociatedCompleted > 0 && `另有${v.unassociatedCompleted}组未关联部位。`}</small>
  </section>;
}
