import type { WorkoutRecord } from '../domain/model.ts';
import { Icon } from './ui.tsx';
import { dailyCompletedSets } from '../domain/daily-sets.ts';
/** All bars count actual completed sets, independent of weight, kind, and mapped region. */
export function WeeklySets({records,days,today,openStats,compact=false}:{compact?:boolean;records:readonly WorkoutRecord[];days:readonly string[];today:string;openStats:()=>void}) {
 const counts=dailyCompletedSets(records,days);
 const max=Math.max(1,...counts.map(d=>d.sets));
 const weekday=(date:string)=>new Date(date+'T12:00:00Z').getUTCDay();
 return <button type="button" className={compact?"weekly-sets mini-overview-card mini-daily":"weekly-sets"} onClick={openStats} aria-label={'本周每天完成组数，点击查看训练统计。'+counts.map(d=>d.date+'：'+d.sets+'组').join('；')}>
  {compact?<><span className="mini-card-heading"><Icon name="week" size={15}/><strong>每天组数</strong></span><span className="mini-daily-total">{counts.reduce((n,d)=>n+d.sets,0)}<small>组</small></span></>:<span className="weekly-sets-heading"><strong>本周 · 每天完成组数</strong><span>统计 <span aria-hidden="true">›</span></span></span>}
  <span className="weekly-sets-plot" aria-hidden="true">{counts.map(d=><span className={'weekly-sets-day'+(d.date===today?' today':'')} key={d.date} data-date={d.date} data-sets={d.sets}>
   <span className="weekly-sets-value">{d.sets}</span><span className="weekly-sets-track"><span className={'weekly-sets-bar'+(d.sets===0?' is-zero':'')} style={{height:d.sets===0?'2px':Math.max(4,d.sets/max*(compact?34:60))+'px'}}/></span><span className="weekly-sets-label">{compact?(d.date===today?'今':'日一二三四五六'[weekday(d.date)]):d.date===today?'今天':'周'+'日一二三四五六'[weekday(d.date)]}</span>
  </span>)}</span>
 {compact&&<span className="mini-card-footer">本周完成</span>}
 </button>;
}
