import type {Session,SetRecord,WorkoutRecord} from './model.ts';
import {REGION_LABELS} from './regions.ts';
import type {RegionId} from './regions.ts';

// User-approved trial parameters. Arbitrary load units, not a measure of recovery.
export const HALF_LIFE_HOURS=24;
export const BANDS=[
  {min:0,label:'低',color:'#a8ed54'},
  {min:2,label:'中',color:'#ffda55'},
  {min:4,label:'高',color:'#ff923c'},
  {min:8,label:'很高',color:'#ff525e'},
] as const;
export function bandFor(load:number){
  return BANDS.findLast(b=>load>=b.min)!;
}
export function initialLoad(set:SetRecord){
  if(set.status!=='completed')return 0;
  const rpe=set.rpe;
  const effort=rpe==null?1:rpe<=6?0.75:rpe>8?1.25:1;
  return effort*(set.kind==='warmup'?0.5:1);
}

const day=86400000;
const formatters=new Map<string,Intl.DateTimeFormat>();
// A local time in the recorded zone, not the display device's current zone.
// Check both adjacent offsets. Ambiguous or skipped DST times have no unique instant.
export function finishInstant(s:Session):number|null {
  if(!s.endTime)return null;
  let fmt=formatters.get(s.timeZone);
  if(!fmt){
    fmt=new Intl.DateTimeFormat('en-GB',{timeZone:s.timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    formatters.set(s.timeZone,fmt);
  }
  const wall=Date.parse(s.localDate+'T'+s.endTime+':00Z');
  const local=(time:number)=>{
    const p=Object.fromEntries(fmt.formatToParts(time).map(x=>[x.type,x.value]));
    return Date.parse(p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute+':00Z');
  };
  const offsets=new Set([wall-day,wall+day].map(t=>local(t)-t));
  const matches=[...offsets].map(offset=>wall-offset).filter(t=>local(t)===wall);
  return matches.length===1?matches[0]!:null;
}

export interface RegionLoad {
  last:Session|null;
  hours:number|null;
  remaining:number|null;
  bounds:readonly [number,number]|null;
  missingTime:number;
  missingRoles:number;
  unrated:number;
}
export type FatigueMap=Map<RegionId,RegionLoad>;
export function fatigueMap(records:readonly WorkoutRecord[],now:Date,today:string,since:string):FatigueMap {
  // End times are minute-resolution. Drop seconds on both sides of the comparison.
  const minute=Math.floor(now.getTime()/60000)*60000;
  const result:FatigueMap=new Map();
  for(const id of Object.keys(REGION_LABELS) as RegionId[]){
    result.set(id,{last:null,hours:null,remaining:null,bounds:null,missingTime:0,missingRoles:0,unrated:0});
  }
  for(const {session,sets,exercises} of records){
    if(session.localDate>today)continue;
    const time=finishInstant(session);
    if(time!==null&&time>minute)continue;
    const hours=time===null?null:(minute-time)/3600000;
    const recent=session.localDate>=since;
    // A backfill can end anywhere on the recorded local day, never after now.
    const earliest=time??finishInstant({...session,endTime:'00:00'});
    const latest=time??finishInstant({...session,endTime:'23:59'});
    if(earliest!==null&&earliest>minute)continue;
    const decay=(t:number)=>2**(-Math.max(0,minute-t)/3600000/HALF_LIFE_HOURS);
    const totals=new Map<string,{n:number;load:number;unrated:number}>();
    for(const set of sets){
      if(set.status!=='completed')continue;
      const t=totals.get(set.exerciseEntryId)??{n:0,load:0,unrated:0};
      t.n++;t.load+=initialLoad(set);
      if(set.rpe==null)t.unrated++;
      totals.set(set.exerciseEntryId,t);
    }
    for(const e of exercises){
      const t=totals.get(e.id),m=e.regionMapping;
      if(!t||!m)continue;
      for(const id of m.regionIds){
        const r=result.get(id)!;
        if(!r.last||session.localDate>r.last.localDate||
          (session.localDate===r.last.localDate&&r.hours!==null&&(hours===null||hours<r.hours))){
          r.last=session;r.hours=hours;
        }
        if(!m.secondaryIds){if(recent)r.missingRoles+=t.n;continue;}
        if(hours===null&&recent)r.missingTime+=t.n;
        if(recent)r.unrated+=t.unrated;
        const weight=m.secondaryIds.includes(id)?0.5:1;
        const load=t.load*weight;
        const [low,high]:readonly [number,number]=r.bounds??[0,0];
        // A midnight DST transition can invalidate a boundary. Widen conservatively.
        const wall=Date.parse(session.localDate+'T00:00Z');
        r.bounds=[low+load*decay(earliest??wall-day),high+load*decay(latest??wall+2*day)];
      }
    }
  }
  for(const r of result.values()){
    if(r.bounds&&r.bounds[0]===r.bounds[1]&&!r.missingRoles)r.remaining=r.bounds[0];
  }
  return result;
}

export function loadLabel(load:RegionLoad){
  if(!load.bounds||load.missingRoles)return '数据不足';
  const [a,b]=load.bounds.map(n=>bandFor(n).label);
  return a===b?a!:a+'至'+b;
}
export function loadText(load:RegionLoad,hours=0){
  if(!load.bounds)return '—';
  const factor=2**(-hours/HALF_LIFE_HOURS);
  const [a,b]=load.bounds;
  const number=(n:number)=>n<0.01?'<0.01':String(Math.floor(n*100)/100);
  if(a===b)return number(a*factor);
  if(b*factor<0.01)return '<0.01';
  return Math.floor(a*factor*100)/100+'–'+Math.ceil(b*factor*100)/100;
}
