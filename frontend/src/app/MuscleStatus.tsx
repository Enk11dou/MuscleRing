import {useState} from 'react';
import type {WorkoutRepository} from '../data/index.ts';
import {BANDS,bandFor,loadLabel,loadText} from '../domain/fatigue.ts';
import type {FatigueMap,RegionLoad} from '../domain/fatigue.ts';
import {REGION_LABELS} from '../domain/regions.ts';
import type {RegionId} from '../domain/regions.ts';
import {FEELINGS} from '../domain/muscle-feedback.ts';
import type {Feeling,BodyPreferences} from '../domain/muscle-feedback.ts';
import type {priorities} from './body-priority.ts';

export function FatigueLegend(){
  return <div className="load-legend" aria-label="疲劳估计分档">
    {BANDS.map(b=><span key={b.label}><i style={{background:b.color}}/>{b.label}</span>)}
    <span><i/>数据不足</span>
  </div>;
}

export function PriorityList({groups,open}:{groups:ReturnType<typeof priorities>;open:(id:RegionId)=>void}){
  const row=(label:string,ids:RegionId[])=>ids.length>0&&<div data-kind={label}><span>{label}</span>{ids.map(id=>
    <button key={id} aria-label={'查看'+REGION_LABELS[id]+'详情'} onClick={()=>open(id)}>{REGION_LABELS[id]}</button>)}</div>;
  return <div className="today-focus">
    {row('自评仍疲劳',groups.tired)}
    {row('留意负荷',groups.high)}
    {row('优先考虑',groups.candidates)}
  </div>;
}
function progressText(volume:number|undefined,goal:number,load:RegionLoad){
  const count=volume??(load.bounds&&!load.missingRoles?0:null);
  return (count??'—')+' / '+goal+' 组'+(count!==null&&count>=goal?' · 已达标':'');
}
export function GoalList({goals,volumes,loads,open}:{
  goals:BodyPreferences['goals'];volumes:Map<RegionId,number>;loads:FatigueMap;open:(id:RegionId)=>void;
}){
  const ids=Object.keys(goals) as RegionId[];
  if(!ids.length)return null;
  return <section className="volume-goals" aria-label="近7天目标">
    {ids.map(id=><button key={id} onClick={()=>open(id)}>
      <span>{REGION_LABELS[id]}</span>
      <span>{progressText(volumes.get(id),goals[id]!,loads.get(id)!)} ›</span>
    </button>)}
  </section>;
}
function elapsed(hours:number){
  if(hours<1)return Math.floor(hours*60)+' 分钟前';
  if(hours<48)return Math.floor(hours)+' 小时前';
  return Math.floor(hours/24)+' 天前';
}
interface Props {
  load:RegionLoad;region:RegionId;date:string;repo:WorkoutRepository;body:BodyPreferences;
  volume:number|undefined;changed:()=>void;
}
export function MuscleStatus({load,region,date,repo,body,volume,changed}:Props){
  const feeling=body.feelings[region]??null;
  const goal=body.goals[region]??null;
  const [draft,setDraft]=useState(goal?.toString()??'');
  const [originalGoal,setOriginalGoal]=useState(goal);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function write(action:()=>Promise<void>){
    if(busy)return;
    setBusy(true);setError('');
    try{await action();changed();}
    catch(e){setError(e instanceof TypeError?e.message:'保存失败，请刷新后重试。');}
    finally{setBusy(false);}
  }
  function choose(next:Feeling){
    return write(()=>repo.setFeedback(date,region,next===feeling?null:next,feeling));
  }
  const {bounds,last,hours,missingTime,missingRoles,unrated}=load;
  const band=bounds&&!missingRoles?bandFor(bounds[1]):null;
  return <>
    <div className="load-summary">
      <div><small>疲劳估计</small><strong style={{color:band?.color??'#b2b2b8'}}>{loadLabel(load)}</strong></div>
      <div><small>{missingRoles?'已计入部分':'剩余负荷'} · 试算</small><strong>{loadText(load)}</strong></div>
    </div>
    <p className="load-last">上次训练　{last?last.localDate+' '+(last.endTime??'时间未知'):'暂无关联记录'}
      {hours!==null&&' · '+elapsed(hours)}
    </p>
    {bounds&&<div className="load-trend"><small>若无新增训练</small>
      <span>12 小时后 <b>{loadText(load,12)}</b></span><span>24 小时后 <b>{loadText(load,24)}</b></span>
    </div>}
    {missingTime>0&&<p className="muted">近7天有 {missingTime} 组缺少明确时间，按训练当天可能的时间范围试算。跨档时地图按上限着色。</p>}
    {!missingTime&&bounds&&bounds[0]!==bounds[1]&&<p className="muted">早期记录缺少明确时间，负荷按可能范围试算。</p>}
    {missingRoles>0&&<p className="muted">近7天有 {missingRoles} 组未分权重，保留已知负荷，暂不分档。</p>}
    <div className="feeling-title">今天的感受 <small aria-live="polite">{busy?'…':feeling?'已保存 · 再点取消':'选填'}</small></div>
    <div className="feeling-group" role="group" aria-label="今日肌群状态">
      {FEELINGS.map(f=><button type="button" key={f} disabled={busy} aria-pressed={feeling===f} onClick={()=>void choose(f)}>{f}</button>)}
    </div>
    {feeling==='仍然疲劳'&&<p className="feel-warning">今天不列入优先考虑，原始估计保留。</p>}
    <details className="rolling-goal">
      <summary onClick={()=>{setDraft(goal?.toString()??'');setOriginalGoal(goal);}}>近7天目标 <b>{goal===null?'设置目标':progressText(volume,goal,load)}</b></summary>
      <form onSubmit={event=>{
        event.preventDefault();
        const form=event.currentTarget;
        const n=draft.trim()===''?null:Number(draft);
        void write(async()=>{
          await repo.setRollingGoal(region,n,originalGoal);
          form.closest('details')?.removeAttribute('open');
        });
      }}>
        <input aria-label="近7天目标组数" inputMode="decimal" type="number" min="0.5" step="0.5" value={draft} onChange={e=>setDraft(e.target.value)} placeholder="留空取消"/>
        <button type="submit" className="secondary" disabled={busy}>保存目标</button>
      </form>
      <small>个人加权组数目标，按最近7天滚动。留空保存可取消。</small>
    </details>
    {error&&<p role="alert">{error}</p>}
    <details className="load-method">
      <summary>试算与排序依据</summary>
      <p>按完成组累计，主力 ×1、协同 ×0.5，标记热身再乘 0.5。每次训练的负荷从结束时间起每 24 小时减半，历次剩余负荷相加。</p>
      <p>单组 RPE ≤6 乘 0.75，超过 6 到 8 或未填乘 1，超过 8 乘 1.25。近7天可计入的组中有 {unrated} 组未填 RPE。</p>
      <p>低于 2 为低，达到 2、4、8 依次为中、高、很高。按原值分档。未关联或缺权重的组不计入，缺记可能低估负荷。</p>
      <p>优先考虑仅从有记录、估计低且未自评仍疲劳的部位中选择。优先显示目标进度较低的部位，其次按近7天加权组数从少到多列出，已达标不列入。</p>
      <p>疲劳从 2026 年 12 月 19 日起试算，不能判断是否已恢复。整场耗能和每日感受不改变公式。反馈按日期和部位保存在本机，随备份导出。</p>
    </details>
  </>;
}
