import type {WorkoutRecord} from './model.ts';
export const ADVICE_HISTORY_MAX_BYTES=240_000;
/** Read all saved entries, including planned/skipped sets; never silently truncate. */
export function fullAdviceHistory(records:readonly WorkoutRecord[]){
 const sorted=records.toSorted((a,b)=>a.session.localDate.localeCompare(b.session.localDate)||a.session.id.localeCompare(b.session.id));
 const items=sorted.flatMap(r=>r.exercises.map(e=>({ref:'',date:r.session.localDate,timeZone:r.session.timeZone,name:e.rawName,exerciseId:e.exerciseId,
  sessionRef:r.session.id,entryRef:e.id,sessionNotes:r.session.notes??'',rawText:r.session.rawText??'',regionIds:[...(e.regionMapping?.regionIds??[])],
  sets:r.sets.filter(s=>s.exerciseEntryId===e.id).map(s=>({position:s.position,kind:s.kind,status:s.status,load:{...s.load},reps:s.reps,notes:s.notes??'',sourceText:s.sourceText??'',rpe:s.rpe??null}))
 }))).map((e,i)=>({...e,ref:'r'+i}));
 const setCount=items.reduce((n,e)=>n+e.sets.length,0);
 const tooLarge=items.some(e=>e.sets.length>2000||e.rawText.length>20000||e.sessionNotes.length>20000||e.sets.some(s=>s.notes.length>20000||s.sourceText.length>20000))||items.length>2000||setCount>20000||new TextEncoder().encode(JSON.stringify(items)).length>ADVICE_HISTORY_MAX_BYTES;
 return {items,setCount,sessionCount:records.length,start:sorted[0]?.session.localDate??'',end:sorted.at(-1)?.session.localDate??'',tooLarge};
}
