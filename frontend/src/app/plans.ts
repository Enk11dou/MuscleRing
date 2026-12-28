import { blankForm, fromRecord, localDate } from './model.ts';
import type { Preferences, WorkoutForm, FormExercise } from './model.ts';
import type { WorkoutRecord } from '../domain/model.ts';
export const asPlanned = (exercises: readonly FormExercise[]): FormExercise[] => exercises.map(e=>({...e,sets:e.sets.map(s=>({...s,status:'planned'}))}));
export function newPlanForm(p:Preferences):WorkoutForm {
 const form=blankForm(p);return {...form,intent:'plan',localDate:form.localDate,exercises:asPlanned(form.exercises)};
}
export function hasFormContent(f:WorkoutForm):boolean {
 return f.expectedRevision!==null||!!(f.rawText.trim()||f.notes.trim())||f.exercises.some(e=>e.rawName.trim()||e.regionIds?.length||e.sets.some(s=>s.weight||s.reps||s.count||s.notes||s.sourceText));
}
export function executePlan(record:WorkoutRecord,p:Preferences):WorkoutForm {
 const f=fromRecord(record);return {...f,intent:'execute_plan',localDate:record.sets.some(s=>s.status==='completed')?f.localDate:localDate(new Date(),p.timeZone)};
}
export function completeExercise(e:FormExercise,completed:boolean):FormExercise {
 return {...e,sets:e.sets.map(s=>({...s,status:completed?'completed':'planned'}))};
}
export function pendingPlans(records:readonly WorkoutRecord[]):readonly WorkoutRecord[]{
 return records.filter(r=>r.sets.some(s=>s.status==='planned')).toSorted((a,b)=>a.session.localDate.localeCompare(b.session.localDate));
}
