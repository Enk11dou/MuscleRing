import {SwipeAction} from './SwipeAction.tsx';
import {statisticDate} from './statistic-date.ts';
import { useEffect, useState } from 'react';
import type { WorkoutRecord } from '../domain/model.ts';
import { actionStatistics } from '../domain/statistics.ts';
import { rollingRange } from './training-load.ts';
import { localDate } from './model.ts';
import type { Preferences } from './model.ts';
import { exerciseProgress } from '../domain/progress.ts';
import type { ExerciseProgress } from '../domain/progress.ts';
import { EPLEY_POLICY } from '../domain/strength.ts';
import { Modal } from './ui.tsx';
import { recordedTonnage } from '../domain/recorded-tonnage.ts';
import { Weight } from './Weight.tsx';
const statuses={completed:'完成',planned:'计划',skipped:'跳过'};
export function TrainingStats({openAllRecords,records,identityRecords,manageExercises,prefs,openRecord,deleteAction}:{openAllRecords:()=>void;records:readonly WorkoutRecord[];identityRecords:readonly WorkoutRecord[];manageExercises:()=>void;prefs:Preferences;openRecord:(id:string)=>void;deleteAction:(name:string,entries:{sessionId:string;exerciseId:string}[])=>void}){
 const [progressDetail,setProgressDetail]=useState<ExerciseProgress|null>(null);
 const [period,setPeriod]=useState('week');const [expanded,setExpanded]=useState<string|null>(null);
 const [clock,setClock]=useState(()=>new Date());
 useEffect(()=>{const timer=setInterval(()=>setClock(new Date()),30000);return()=>clearInterval(timer);},[]);
 const today=localDate(clock,prefs.timeZone);
 const {start,end}=rollingRange(today,period);
 const groups=actionStatistics(identityRecords,start,end).map(g=>({...g,name:g.entries[0]!.exercise.exerciseId!.slice('personal:'.length)})).filter(g=>g.completed>0).sort((a,b)=>{const last=(g:typeof a)=>g.entries.find(e=>e.sets.some(s=>s.status==='completed'))!.record.session.localDate;return last(b).localeCompare(last(a))||a.name.localeCompare(b.name,'zh-CN');});
 const totalSessions=records.filter(r=>r.session.localDate>=start&&r.session.localDate<=end&&r.sets.some(s=>s.status==='completed')).length;
 return <><div className="page-heading"><h1>训练统计</h1><button className="text-button" onClick={openAllRecords}>全部记录</button></div>
  <div className="stats-period" aria-label="统计范围">{[['week','近7天'],['previous','前7天'],['four','近28天']].map(([value,label])=><button key={value} className={period===value?'active':''} aria-pressed={period===value} onClick={()=>{setPeriod(value!);setExpanded(null);}}>{label}</button>)}</div>
  <div className="stats-list-toolbar"><small>{start} — {end}</small><button className="secondary merge-actions" onClick={manageExercises}>合并动作</button></div>
  <div className="stats-totals"><div><span>训练次数</span><p><strong>{totalSessions}</strong> 次</p></div><div><span>完成组数</span><p><strong>{groups.reduce((n,g)=>n+g.completed,0)}</strong> 组</p></div></div>

  <section className="action-statistics action-cards compact-actions" aria-label="动作汇总">
   {groups.length ? groups.map(g=>{
    const progress=exerciseProgress(identityRecords,g.entries[0]!.exercise.exerciseId??null,g.entries[0]!.exercise.rawName,end);
    const tonnage=recordedTonnage(g.entries.flatMap(e=>e.sets));
    const ready=progress.status==='estimated';
    const rounded=ready?Math.round(progress.percent!*10)/10:0;
    const sessions=[...new Map(g.entries.map(e=>[e.record.session.id,e.record])).values()];
    return <SwipeAction key={g.key} name={g.name} enabled={expanded!==g.key} remove={()=>deleteAction(g.name,g.entries.map(e=>({sessionId:e.record.session.id,exerciseId:e.exercise.id})))}><article className="action-card compact-action"><div className="action-summary-row">
     <button className="action-card-toggle" aria-expanded={expanded===g.key} onClick={()=>setExpanded(expanded===g.key?null:g.key)}><span><strong>{g.name}</strong><small>练了 {g.trainingCount} 次 · 完成 {g.completed} 组</small></span><span className="action-card-chevron"><span className="sr-only">{expanded===g.key?'收起':'展开'}</span><span aria-hidden="true">›</span></span></button>
     <div className="action-metrics"><div className="tonnage-stat" aria-label={g.name+'训练吨位'} title="逐组记录重量×次数，lb换算为kg；不乘器械数量，自重/辅助及信息不全的组不计。仅作记录量参考。"><strong>{tonnage.kgReps===null?'—':tonnage.kgReps.toLocaleString('zh-CN',{maximumFractionDigits:1})}<span> kg·次</span></strong><small>{period==='week'?'近7天':period==='previous'?'前7天':'近28天'}吨位{tonnage.omitted>0?' · '+(tonnage.included?'部分':'待补全'):''}</small></div>
     {progress.status!=='single'  && <button className={'progress-badge '+(ready?(rounded>0?'positive':rounded<0?'negative':'neutral'):'neutral')} aria-label={g.name+'估算表现变化'} onClick={()=>setProgressDetail(progress)}><strong>{ready?(rounded===0?'持平':`${rounded>0?'↑ +':'↓ '}${rounded.toFixed(1)}%`):progress.status==='estimated'?'待确认':'暂不可比'}</strong><small>{ready?'估算表现':'查看依据'}</small></button>}</div></div>
     {expanded===g.key && <div className="stats-expanded"><p className="tonnage-explanation">记录吨位＝各完成组的记录重量×次数，统一换算kg，不乘器械数量。{tonnage.omitted>0?`${tonnage.omitted}组因自重、辅助或数值不全等未计入。`:null}仅供同动作、同记重方式比较，不表示肌肉实际受力或训练效果。</p>{!g.linked && <p className="muted">尚未确认标准动作，按原名汇总，不判断力量进步。</p>}
      {sessions.map(record=>{
       const entries=g.entries.filter(e=>e.record.session.id===record.session.id);
       const sameDay=sessions.filter(r=>r.session.localDate===record.session.localDate);
       const sets=entries.flatMap(e=>e.sets);
       return <details className="stats-session" key={record.session.id}>
        <summary><span>{statisticDate(record.session.localDate,today,prefs.weekStartsOn)}{sameDay.length>1 && <small> · 记录 {sameDay.findIndex(r=>r.session.id===record.session.id)+1}</small>}</span><span>{sets.filter(s=>s.status==='completed').length} 组完成{sets.some(s=>s.status!=='completed')&&<small> · 共{sets.length}组</small>}<i aria-hidden="true">›</i></span></summary>
        <div className="stats-session-content">{entries.map(entry=><section key={entry.exercise.id}>
         {entries.length>1 && <h3>{entry.exercise.rawName} · 动作序号 {entry.exercise.position}</h3>}
         <div className="stats-set-head" aria-hidden="true"><span>组</span><span>重量</span><span>次数</span></div>
         {entry.sets.map(s=><div className="stats-set" key={s.id}><span className="stats-set-index">{s.position}</span><span><Weight set={s} unit={prefs.unit}/><small>{statuses[s.status]}</small></span><span>{s.reps??'—'}<small>{s.reps===null?'未记录':'次'}</small>{s.rpe!==undefined&&s.rpe!==null&&<small>RPE {s.rpe}</small>}</span></div>)}
         {entry.sets.filter(s=>s.notes).map(s=><p className="stats-set-note" key={s.id}>第{s.position}组 · {s.notes}</p>)}
        </section>)}<button className="action-edit" onClick={()=>openRecord(record.session.id)}>修改这次训练</button></div>
       </details>;
      })}

     </div>}
    </article></SwipeAction>;
   }) : <div className="card empty"><h2>这段时间还没有训练记录</h2><p>记录后会自动出现在这里，也可以切换时间范围。</p></div>}
  </section>
 {progressDetail && <Modal title="估算表现变化" close={()=>setProgressDetail(null)}>
  {progressDetail.status==='estimated' ? <>
   <p className="muted">比较最近两次训练各自最高的已完成组记录估算值，不按组类型筛选。仅计划或跳过的组不参与；全部原始组保留。</p>
   {[['上次',progressDetail.previous!],['这次',progressDetail.current!]].map(([label,sample])=>{const item=sample as NonNullable<ExerciseProgress['current']>;return <section className="progress-evidence" key={String(label)}><h3>{String(label)} · {item.record.session.localDate}</h3><p>第{item.set.position}组 · <Weight set={item.set} unit={prefs.unit}/> × {item.set.reps}次</p><p>记录估算值 {item.valueKg.toFixed(2)} kg</p></section>;})}
   <p className="muted">{progressDetail.reason}</p><p className="progress-result">估算表现变化：{(progressDetail.percent!>0?'+':'')+progressDetail.percent!.toFixed(1)}%</p>
   <details className="heat-rules"><summary>计算方式</summary><p>Epley：{EPLEY_POLICY.expression}。按记录的重量数值换算为kg，不乘器械数量。变化率＝（这次估算值÷上次估算值−1）×100%。2–10次是本产品保守展示范围，不代表普遍有效范围。</p></details>
   <p className="muted">实验性、未校准估算，不是真实极限能力或生理进步。努力程度未知；下降不等于力量退步。按个人动作名称归档；同名默认同一动作，请保持一致的重量记录习惯；若器械或变式不同请分开命名。</p>
  </> : <p>{progressDetail.reason}</p>}
 </Modal>}
 </>;
}
