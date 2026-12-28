import {bandFor} from '../domain/fatigue.ts';
import type {FatigueMap} from '../domain/fatigue.ts';
import type {BodyPreferences} from '../domain/muscle-feedback.ts';
import type {RegionId} from '../domain/regions.ts';
import type {WorkoutRecord} from '../domain/model.ts';

export function weightedVolumes(records:readonly WorkoutRecord[]){
  const volumes=new Map<RegionId,number>();
  for(const {exercises,sets} of records){
    const counts=new Map<string,number>();
    for(const s of sets)if(s.status==='completed')counts.set(s.exerciseEntryId,(counts.get(s.exerciseEntryId)??0)+1);
    for(const e of exercises){
      const m=e.regionMapping,n=counts.get(e.id);
      if(!n||!m?.secondaryIds)continue;
      for(const id of m.regionIds)volumes.set(id,(volumes.get(id)??0)+n*(m.secondaryIds.includes(id) ? 0.5 : 1));
    }
  }
  return volumes;
}
export function priorities(loads:FatigueMap,volumes:Map<RegionId,number>,prefs:BodyPreferences){
  const tired:RegionId[]=[],high:RegionId[]=[],candidates:RegionId[]=[];
  for(const [id,load] of loads){
    if(prefs.feelings[id]==='仍然疲劳'){tired.push(id);continue;}
    if(!load.bounds||load.missingRoles||id==='shoulders')continue;
    const [low,upper]=load.bounds;
    if(bandFor(upper).min>=4){high.push(id);continue;}
    if(bandFor(low)!==bandFor(upper)||bandFor(upper).min!==0)continue;
    const goal=prefs.goals[id];
    if(goal===undefined||(volumes.get(id)??0)<goal)candidates.push(id);
  }
  // Explicit unmet goals first, then least recent volume. No new recovery score.
  const progress=(id:RegionId)=>(volumes.get(id)??0)/(prefs.goals[id]??1);
  candidates.sort((a,b)=>Number(!!prefs.goals[b])-Number(!!prefs.goals[a])||progress(a)-progress(b)
    ||loads.get(a)!.bounds![1]-loads.get(b)!.bounds![1]);
  high.sort((a,b)=>loads.get(b)!.bounds![1]-loads.get(a)!.bounds![1]);
  return {tired,high,candidates:candidates.slice(0,2)};
}
