import { StrengthReferences } from './StrengthReferences.tsx';
import { useState } from 'react';
import type { WorkoutRecord } from '../domain/model.ts';
import { commonExercise } from '../domain/exercises.ts';
import { exerciseHistory, previousHistoryEntry, comparePerformance, COMPARISON_REASONS } from '../domain/performance.ts';
import type { ExerciseHistoryEntry, PerformancePair } from '../domain/performance.ts';
import { Modal } from './ui.tsx';
import { Weight } from './Weight.tsx';
const statuses = { completed: '完成', planned: '计划', skipped: '跳过' };
function pairText(pair: PerformancePair, unit: 'kg' | 'lb') {
  if (pair.type === 'unchanged') return '重量和次数相同';
  if (pair.type === 'both_changed') return '重量、次数均变化，暂不判定提升';
  if (pair.type === 'same_weight') return `同重量${pair.repDelta > 0 ? '多' : '少'}做 ${Math.abs(pair.repDelta)} 次`;
  const delta = Math.abs(pair.weightDeltaKg) / (unit === 'lb' ? 0.45359237 : 1);
  const display = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4, maximumSignificantDigits: 8 }).format(delta);
  return `同次数${pair.weightDeltaKg > 0 ? '增加' : '减少'} ${display} ${unit}${pair.loadBasis === 'per_implement' ? ' / 只' : ''}`;
}
export function ExerciseHistory({ records, sessionId, entryId, unit, close, openRecord }: {
  records: readonly WorkoutRecord[]; sessionId: string; entryId: string; unit: 'kg' | 'lb'; close: () => void; openRecord: (id: string) => void;
}) {
  const source = records.find(r => r.session.id === sessionId);
  const entry = source?.exercises.find(e => e.id === entryId);
  const history = exerciseHistory(records, entry?.exerciseId ?? null);
  const current = history.find(e => e.record.session.id === sessionId && e.exercise.id === entryId);
  const [previousKey, setPreviousKey] = useState(() => current ? previousHistoryEntry(history, current)?.key ?? '' : '');
  // Consent is scoped to the pair AND both saved revisions, never a global claim about equipment.
  const [confirmedPair, setConfirmedPair] = useState('');
  const previous = history.find(e => e.key === previousKey) ?? null;
  const pairKey = current && previous ? JSON.stringify([current.key, current.record.session.revision, previous.key, previous.record.session.revision]) : '';
  const personal = entry?.exerciseId?.startsWith('personal:')===true;
  const comparison = current ? comparePerformance(current, previous, personal || !!pairKey && confirmedPair === pairKey) : null;
  const title = entry ? commonExercise(entry.exerciseId)?.name ?? entry.rawName : '动作历史';
  const options = history.filter(e => e.key !== current?.key && e.record.session.localDate <= (source?.session.localDate ?? ''));
  function label(item: ExerciseHistoryEntry) {
    const sameDate = history.filter(h => h.record.session.localDate === item.record.session.localDate).length > 1;
    return `${item.record.session.localDate} · ${item.exercise.rawName} · ${item.sets.length}组${sameDate ? ' · 同日记录' + (history.filter(h => h.record.session.localDate === item.record.session.localDate).findIndex(h => h.key === item.key) + 1) : ''}`;
  }
  return <Modal title={title + ' · 历史对比'} close={close}>
    {!current ? <p>这条记录已变化或解除动作关联，请关闭后重新打开。</p> : <>
      <p className="history-intro">当前：{source!.session.localDate} · {entry!.rawName}<br/>按个人动作归档；同名默认同一动作，异名仅在明确合并后归入。</p>
      <label className="field">对比记录<select aria-label="对比记录" value={previous?.key ?? ''} onChange={event => { setPreviousKey(event.target.value); setConfirmedPair(''); }}><option value="">请选择更早的记录</option>{options.map(item => <option key={item.key} value={item.key}>{label(item)}</option>)}</select></label>
      {previous && !personal && <label className="comparison-confirm"><input type="checkbox" checked={!!pairKey && confirmedPair === pairKey} onChange={event => setConfirmedPair(event.target.checked ? pairKey : '')}/>我确认两次器械、动作变式、单双侧及完成标准相同</label>}
      <section className="performance-result" aria-label="逐组比较结果">
        <h3>逐组变化</h3>
        {comparison?.status === 'comparable' ? <><div className="comparison-pairs">{comparison.pairs.map(pair => <p key={pair.currentSetId}>第{pair.position}组：{pairText(pair, unit)}</p>)}</div><small>基于本次条件确认的记录差值，不代表极限力量或训练效果。</small></> : <><p>暂不判断进步</p><ul>{comparison?.reasons.map(reason => <li key={reason}>{COMPARISON_REASONS[reason]}</li>)}</ul></>}
      </section>
      {history.some(item => history.some(other => other.key !== item.key && other.record.session.localDate === item.record.session.localDate)) && <p className="muted">同日先后未记录；列表编号仅方便区分，不代表训练先后。</p>}
      <div className="exercise-history-list">{history.map(item => <section className="history-session" key={item.key}>
        <div className="section-title"><h3>{item.record.session.localDate}{item.key === current.key ? ' · 当前' : item.key === previous?.key ? ' · 对比' : ''}</h3><small>{item.exercise.rawName} · 第{item.occurrence}次出现</small></div>
        <div className="history-sets">{item.sets.map(set => <div key={set.id}><span className="set-badge">{set.position}</span><span><Weight set={set} unit={unit}/> × {set.reps ?? '未知'} 次{set.load.basis === 'per_implement' && <small>器械数量：{set.load.implementCount ?? '未知'}</small>}{set.notes && <small>备注：{set.notes}</small>}{set.sourceText && <small>原文：{set.sourceText}</small>}</span><small>{statuses[set.status]}</small></div>)}</div>
        <StrengthReferences entry={item} unit={unit}/>
        <button className="action-edit" onClick={() => openRecord(item.record.session.id)}>查看或编辑这次训练</button>
      </section>)}</div>
      <p className="muted">全部组和原始单位保留。比较确认只作用于本次查看，不修改历史；计重缺失可到原记录核对。</p>
    </>}
  </Modal>;
}
