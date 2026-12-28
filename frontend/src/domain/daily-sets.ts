import type { WorkoutRecord } from './model.ts';
/** Aggregate saved localDate exactly as recorded; never reinterpret old timezone or planned sets. */
export function dailyCompletedSets(records:readonly WorkoutRecord[],days:readonly string[]):{date:string;sets:number}[] {
 const counts=new Map(days.map(d=>[d,0]));
 for(const r of records)if(counts.has(r.session.localDate))counts.set(r.session.localDate,counts.get(r.session.localDate)!+r.sets.filter(s=>s.status==='completed').length);
 return days.map(date=>({date,sets:counts.get(date)!}));
}
