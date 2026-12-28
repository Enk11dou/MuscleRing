import {useState} from 'react';
import type {WorkoutRecord} from '../domain/model.ts';
import {weeklyRegionOverview,lifetimeOverview} from '../domain/home-overview.ts';
import {WeeklySets} from './WeeklySets.tsx';
import {Modal,Icon} from './ui.tsx';
const lifts=[{label:'卧推',names:['卧推','杠铃卧推','平板杠铃卧推']},{label:'深蹲',names:['深蹲','杠铃深蹲','杠铃后蹲']},{label:'硬拉',names:['硬拉','杠铃硬拉','传统硬拉','杠铃传统硬拉']}];
export function TrainingOverview({records,identityRecords,days,today,openStats}:{records:readonly WorkoutRecord[];identityRecords:readonly WorkoutRecord[];days:readonly string[];today:string;openStats:()=>void}){
 const [detail,setDetail]=useState<'regions'|'lifts'|null>(null);
 const week=weeklyRegionOverview(records,days),history=lifetimeOverview(identityRecords,today);
 const regionScale=20; // Display scale only, never a training target or physiological limit.
 // Pick one exact personal action; never pool differently named variants into one estimate.
 const bigThree=lifts.map(lift=>({...lift,action:history.actions.filter(a=>lift.names.includes(a.name)).toSorted((a,b)=>b.lastDate.localeCompare(a.lastDate)||lift.names.indexOf(a.name)-lift.names.indexOf(b.name))[0]}));
 const number=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:1});
 return <><section className="training-overview overview-mini-row" aria-label="训练概览">
  <WeeklySets compact records={records} days={days} today={today} openStats={openStats}/>
  <button className="mini-overview-card" aria-label="部位组数，查看本周各部位" onClick={()=>setDetail('regions')}>
   <span className="mini-card-heading"><Icon name="body" size={15}/><strong>部位组数</strong></span>
   <span className="mini-region-list">{week.regions.length?week.regions.slice(0,3).map(r=><span className="mini-region" key={r.region}><span><span>{r.label}</span><strong>{r.completed}<small>组</small></strong></span><span className="mini-region-track"><span style={{width:Math.min(100,r.completed/regionScale*100)+'%'}}/></span></span>):<span className="mini-empty">暂无部位记录</span>}</span>
   <span className="mini-card-footer">本周 · 20组刻度</span>
  </button>
  <button className="mini-overview-card" aria-label="长期三大项，查看卧推深蹲硬拉估算" onClick={()=>setDetail('lifts')}>
   <span className="mini-card-heading"><Icon name="spark" size={15}/><strong>长期三大项</strong></span>
   <span className="mini-lift-list">{bigThree.map(lift=><span key={lift.label}><span>{lift.label}</span><strong>{lift.action?.latest?number(lift.action.latest.valueKg):'—'}</strong></span>)}</span>
   <span className="mini-card-footer">估算 · kg</span>
  </button>
 </section>
 {detail==='regions'&&<Modal title="本周部位组数" close={()=>setDetail(null)}>
  <div className="overview-region-list">{week.regions.length?week.regions.map(r=><div className="overview-region" key={r.region} aria-label={r.label+' '+r.completed+'组'}><div><strong>{r.label}</strong><span>{r.completed}<small> 组</small></span></div><div className="overview-region-track" aria-hidden="true"><span style={{width:Math.min(100,r.completed/regionScale*100)+'%'}}/></div></div>):<p className="overview-empty">本周暂无关联部位记录</p>}</div>
  <p className="overview-footnote">{week.unmapped>0?`还有 ${week.unmapped} 组未标注部位。`:''}20组仅为显示刻度，不是训练目标或安全上限；超过20组仍保留真实组数。一组可关联多个部位，组数不可直接相加。</p>
 </Modal>}
 {detail==='lifts'&&<Modal title="长期三大项" close={()=>setDetail(null)}>
  <div className="overview-lifetime-total"><span>累计训练</span><strong>{history.sessions}<small> 次</small></strong></div>
  {bigThree.map(lift=><div className="overview-history" key={lift.label}><div className="overview-history-title"><strong>{lift.label}</strong><small>{lift.action?lift.action.name:'暂无记录'}</small></div>
   <div className="overview-history-value"><div><span>近期估算</span><strong>{lift.action?.latest?<>{number(lift.action.latest.valueKg)}<small> kg</small></>:'—'}</strong></div>{lift.action?.deltaKg!==null&&lift.action?.deltaKg!==undefined&&<div className={'overview-change '+(lift.action.deltaKg>0?'positive':lift.action.deltaKg<0?'negative':'neutral')}><strong>{lift.action.deltaKg===0?'持平':(lift.action.deltaKg>0?'+':'')+number(lift.action.deltaKg)+' kg'}</strong><small>较早期记录</small></div>}</div>
   {lift.action&&<p className="overview-history-context">{lift.action.latest?`${lift.action.lastDate} · 历史最高参考 ${number(lift.action.best!.valueKg)} kg（${lift.action.best!.date}）`:lift.action.reason}</p>}
  </div>)}
  <p className="overview-footnote">实验性 Epley 估算，不代表真实1RM或当前极限能力。不同名称、器械和变式不混算；“—”表示暂无可估算数据。</p>
 </Modal>}
 </>;
}
