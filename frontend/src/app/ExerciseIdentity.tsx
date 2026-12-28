import { useState } from 'react';
import { COMMON_EXERCISES, commonExercise, searchExercises } from '../domain/exercises.ts';
import type { CommonExercise } from '../domain/exercises.ts';
import { chooseCommonExercise } from './model.ts';
import type { FormExercise } from './model.ts';
import { Modal } from './ui.tsx';

export function ExerciseIdentity({ exercise, change }: {
  exercise: FormExercise; change: (fn: (e: FormExercise) => FormExercise) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = commonExercise(exercise.exerciseId);
  const candidates = exercise.rawName.trim() ? searchExercises(exercise.rawName).slice(0, 3) : [];
  function choose(item: CommonExercise) {
    change(e => chooseCommonExercise(e, item.id)); setOpen(false);
  }
  return <div className="exercise-identity">
    {exercise.exerciseId ? <div className="identity-selected"><span>{selected ? `已关联：${selected.name}` : '已关联的动作暂未收录'}</span><button className="text-button" onClick={() => change(e => ({ ...e, exerciseId: null }))}>取消关联</button></div>
      : candidates.length > 0 && <div className="identity-candidates"><span>可选的动作库参考，不影响同名归档</span><div>{candidates.map(item => <button key={item.id} className="candidate-button" onClick={() => choose(item)} aria-label={'确认使用' + item.name}>{item.name}</button>)}</div></div>}
    <button className="text-button" onClick={() => { setQuery(exercise.rawName); setOpen(true); }}>{exercise.exerciseId ? '更换标准动作' : '选择常用动作'}</button>
    {open && <Modal title="常用动作库" close={() => setOpen(false)}>
      <p>选择仅用于动作库和部位参考，不影响个人动作归档。原名称、各组数值和部位标注保留，计重方式仍需单独核对。</p>
      <label className="field">搜索常用动作<input autoFocus value={query} placeholder="名称、简称或器械" onChange={event => setQuery(event.target.value)}/></label>
      <div className="catalog-toolbar"><small>{COMMON_EXERCISES.length} 个预置动作 · 支持自定义名称</small>{query && <button className="text-button" onClick={() => setQuery('')}>查看全部</button>}</div>
      <div className="exercise-catalog">{searchExercises(query).map(item => <button key={item.id} className="catalog-row" aria-label={'选择' + item.name} onClick={() => choose(item)}><span>{item.name}</span><small>{item.equipment}{exercise.exerciseId === item.id ? ' · 已选择' : ''}</small></button>)}
        {searchExercises(query).length === 0 && <p className="catalog-empty">没有找到。可以关闭动作库，直接填写自己的动作名称。</p>}</div>
      <button className="secondary wide" onClick={() => setOpen(false)}>暂不选择，返回记录</button>
    </Modal>}
  </div>;
}
