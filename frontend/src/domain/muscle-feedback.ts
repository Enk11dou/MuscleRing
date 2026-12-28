import {REGION_LABELS} from './regions.ts';
import type {RegionId} from './regions.ts';

export const FEELINGS=['状态良好','一般','仍然疲劳'] as const;
export type Feeling=typeof FEELINGS[number];
export const feedbackPrefix='muscleFeedback:';
export function feedbackKey(date:string,id:RegionId){
  return feedbackPrefix+date+':'+id;
}
export function parseFeedback(key:string,value:unknown):Feeling{
  const [prefix,date,id,...rest]=key.split(':');
  if(prefix+':'!==feedbackPrefix||!date||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))
    ||new Date(date).toISOString().slice(0,10)!==date||!id||!Object.hasOwn(REGION_LABELS,id)||rest.length
    ||!FEELINGS.some(s=>s===value))throw new TypeError('肌群反馈无效');
  return value as Feeling;
}

export const goalPrefix='rollingGoal:';
export type BodyPreferences={
  feelings:Partial<Record<RegionId,Feeling>>;
  goals:Partial<Record<RegionId,number>>;
};
export function parseGoal(key:string,value:unknown):number{
  if(!key.startsWith(goalPrefix)||!Object.hasOwn(REGION_LABELS,key.slice(goalPrefix.length))
    ||typeof value!=='number'||value<=0||!Number.isSafeInteger(value*2))
    throw new TypeError('目标请输入正数，最小间隔 0.5 组');
  return value;
}
