import type { SetRecord } from './model.ts';
import { POUNDS_TO_KG } from './normalization.ts';
/** Logged numerical load × reps; never infer implement counts or physiological load. */
export function recordedTonnage(sets: readonly SetRecord[]) {
 let kgReps=0, included=0, omitted=0;
 for(const set of sets){
  if(set.status!=='completed')continue;
  const {value,unit,basis}=set.load;
  if(basis==='bodyweight'||basis==='assisted'||value===null||unit===null||set.reps===null||!Number.isFinite(value)||value<0||!Number.isInteger(set.reps)||set.reps<1){omitted++;continue;}
  const amount=value*(unit==='lb'?POUNDS_TO_KG:1)*set.reps;
  if(!Number.isFinite(amount)||!Number.isFinite(kgReps+amount)){omitted++;continue;}
  kgReps+=amount;included++;
 }
 return {kgReps:included?kgReps:null,included,omitted};
}
