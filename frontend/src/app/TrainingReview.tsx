import {useState} from 'react';
import {REGION_LABELS} from '../domain/regions.ts';
import type {RegionId} from '../domain/regions.ts';
import {roles,roleText} from './training-load.ts';
import type {Roles} from './training-load.ts';

type Pick = {source:string;value:Roles};
export function RolePicker({initial,apply}:{initial:Pick|null;apply:(choice:Pick|null)=>void}){
  const [error,setError]=useState('');
  const value=initial?.value;
  function toggle(id:RegionId){
    const ids=value?.regionIds??[],secondary=value?.secondaryIds??[];
    const primary=ids.filter(i=>!secondary.includes(i));
    // Keep at least one primary when switching an individual muscle to secondary.
    if(primary.includes(id)&&primary.length===1&&secondary.length){
      setError('请先添加另一个主力部位，或先取消协同部位。');return;
    }
    let next:Roles|null;
    if(secondary.includes(id))next=roles(primary,secondary.filter(i=>i!==id));
    else if(primary.includes(id))next=primary.length===1?null:roles(primary.filter(i=>i!==id),[...secondary,id]);
    else next=roles([...primary,id],secondary);
    if(!next&&!ids.includes(id)){setError('肩部未细分和肩束不能同时选择。');return;}
    setError('');
    apply(next?{source:'手动',value:next}:null);
  }
  return <div className="role-picker">
    {initial&&<p className="role-summary">{initial.source} · {roleText(initial.value)}</p>}
    <small>点按切换主力 ×1、协同 ×½ 或取消。手动修改优先。</small>
    <div className="role-grid">{(Object.keys(REGION_LABELS) as RegionId[]).map(id=>{
      const state=value?.secondaryIds.includes(id)?'协同':value?.regionIds.includes(id)?'主力':'';
      return <button type="button" key={id} data-role={state} onClick={()=>toggle(id)}>{REGION_LABELS[id]}{state==='协同'?' ½':state?' 1':''}</button>
    })}</div>
    {error&&<p role="alert">{error}</p>}
  </div>;
}

export function EffortRating({effort,setEffort}:{effort:number;setEffort:(value:number)=>void}){
  const tone=effort===0?'#99999f':effort<=3?'#beff28':effort<=6?'#ffdc59':effort<=8?'#ff9945':'#ff7066';
  const level=!effort?'选填':effort<=3?'轻松':effort<=6?'适中':effort<=8?'较难':'极限';
  function rateAt(track:HTMLDivElement,x:number){
    const {left,width}=track.getBoundingClientRect();
    setEffort(Math.min(10,Math.max(1,Math.floor((x-left)*10/width)+1)));
  }
  return <div className="effort-rating">
      <div className="effort-score"><span>整场耗能评级</span>
        <strong style={{color:tone}}>{effort||'—'}</strong>
        <span>{level}</span>
      </div>
      <div className="effort-bars" style={{color:tone}}
        onPointerDown={event=>{
          if(!event.isPrimary||event.button!==0)return;
          event.currentTarget.setPointerCapture(event.pointerId);
          rateAt(event.currentTarget,event.clientX);
        }}
        onPointerMove={event=>{
          if(event.currentTarget.hasPointerCapture(event.pointerId))rateAt(event.currentTarget,event.clientX);
        }}>
        {Array.from({length:10},(_,i)=>
          <span key={i} aria-hidden="true" data-lit={i<effort} style={{height:14+i*4}}/>
        )}
        <input type="range" aria-label="整场耗能评级" aria-valuetext={effort?effort+' 分，'+level:'未评级'}
          min="0" max="10" step="1" value={effort} onChange={event=>setEffort(Number(event.target.value))}/>
      </div>
      <div className="effort-scale"><span>1 轻松</span>
        {effort?<button type="button" onClick={()=>setEffort(0)}>清除评级</button>:<span>点按或滑动</span>}
        <span>10 极限</span>
      </div>
  </div>;
}
