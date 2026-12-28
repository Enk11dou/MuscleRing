import type {WorkoutRecord} from './model.ts';
export interface PersonalGroup {name:string;aliases:string[]}
export interface PersonalExercises {revision:number;groups:PersonalGroup[];history:{id:string;from:string;to:string;before:PersonalGroup[]}[]}
export const emptyPersonalExercises=():PersonalExercises=>({revision:0,groups:[],history:[]});
export const normalizeName=(name:string)=>name.trim();
export function personalName(name:string,state:PersonalExercises):string {const key=normalizeName(name);return state.groups.find(g=>g.aliases.includes(key))?.name??key;}
export function personalRecords(records:readonly WorkoutRecord[],state:PersonalExercises):WorkoutRecord[]{return records.map(r=>({...r,exercises:r.exercises.map(e=>({...e,exerciseId:'personal:'+personalName(e.rawName,state)}))}));}
export function mergePersonal(state:PersonalExercises,from:string,to:string,id:string):PersonalExercises {
 from=personalName(from,state);to=personalName(to,state);if(!from||!to||from===to)throw new TypeError('请选择两个不同动作');
 const aliases=(name:string)=>state.groups.find(g=>g.name===name)?.aliases??[name];
 return parsePersonal({...state,revision:state.revision+1,groups:[...state.groups.filter(g=>g.name!==from&&g.name!==to),{name:to,aliases:[...new Set([...aliases(to),...aliases(from)])]}],history:[...state.history,{id,from,to,before:structuredClone(state.groups)}]});
}
export function undoPersonal(state:PersonalExercises):PersonalExercises {const last=state.history.at(-1);if(!last)throw new TypeError('没有可撤销的合并');return parsePersonal({revision:state.revision+1,groups:last.before,history:state.history.slice(0,-1)});}
export function parsePersonal(value:unknown):PersonalExercises {
 const s=structuredClone(value) as PersonalExercises;
 const exact=(v:object,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
 const name=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v===v.trim()&&v.length<=500;
 const groups=(v:unknown):v is PersonalGroup[]=>{if(!Array.isArray(v)||v.length>1000)return false;const seen=new Set<string>();return v.every(g=>g&&exact(g,['name','aliases'])&&name(g.name)&&Array.isArray(g.aliases)&&g.aliases.length>0&&g.aliases.length<=1000&&g.aliases.includes(g.name)&&g.aliases.every((a:unknown)=>{if(!name(a)||seen.has(a))return false;seen.add(a);return true;}));};
 if(!s||!exact(s,['revision','groups','history'])||!Number.isSafeInteger(s.revision)||s.revision<0||!groups(s.groups)||!Array.isArray(s.history)||s.history.length>100||!s.history.every(h=>h&&exact(h,['id','from','to','before'])&&name(h.id)&&name(h.from)&&name(h.to)&&h.from!==h.to&&groups(h.before)))throw new TypeError('个人动作归档格式无效或超过容量限制');
 return s;
}
