import {useState} from 'react';
import type {WorkoutRecord} from '../domain/model.ts';
import {emptyPersonalExercises,mergePersonal,undoPersonal,personalName} from '../domain/personal-exercises.ts';
import type {PersonalExercises} from '../domain/personal-exercises.ts';
import {Modal} from './ui.tsx';
import {uid} from './model.ts';
export function MergeExercises({records,value,save,close}:{records:readonly WorkoutRecord[];value:PersonalExercises|null;save:(next:PersonalExercises)=>Promise<void>;close:()=>void}) {
 const state=value??emptyPersonalExercises();const names=[...new Set(records.flatMap(r=>r.exercises.map(e=>personalName(e.rawName,state))))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
 const [from,setFrom]=useState('');const [to,setTo]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const count=(name:string)=>records.filter(r=>r.exercises.some(e=>personalName(e.rawName,state)===name)).length;
 async function apply(next:PersonalExercises){setBusy(true);setError('');try{await save(next);close();}catch(e){setError(e instanceof Error?e.message:'保存失败，原记录保留');}finally{setBusy(false);}}
 return <Modal title="合并动作" close={()=>{if(!busy)close();}}><p>不同名称默认分开。同名自动归档；合并后旧名称作为别名，原始记录名称和全部组保持原样。</p><fieldset disabled={busy}>
 {names.length>=2 ? <><label className="field">要合并的动作<select aria-label="要合并的动作" value={from} onChange={e=>setFrom(e.target.value)}><option value="" disabled>选择要合并的动作</option>{names.map(n=><option key={n}>{n}</option>)}</select></label><label className="field merge-target">保留的动作名称<select aria-label="保留的动作名称" value={to} onChange={e=>setTo(e.target.value)}><option value="" disabled>选择保留的动作名称</option>{names.map(n=><option key={n}>{n}</option>)}</select></label>{from&&to&&<p className="merge-preview">{from}（{count(from)} 次记录） → {to}（{count(to)} 次记录）</p>}<p className="muted">请只合并你认为是同一个动作的名称。不同器械、变式要分开追踪时，请保留不同名字。</p><button className="primary wide" disabled={busy||!from||!to||from===to} onClick={()=>{try{void apply(mergePersonal(state,from,to,uid()));}catch(e){setError((e as Error).message);}}}>{to?'确认合并，保留“'+to+'”':'选择两个动作后合并'}</button></> : <p>至少有两个不同动作时可以合并。</p>}
 {state.history.length>0 && <div className="merge-undo"><p>最近合并：{state.history.at(-1)!.from} → {state.history.at(-1)!.to}</p><button className="secondary wide" disabled={busy} onClick={()=>void apply(undoPersonal(state))}>撤销最近一次合并</button><small>按合并顺序逐次撤销；不会删除或改写训练记录。</small></div>}
 </fieldset>{error&&<p role="alert" className="alert error">{error}</p>}</Modal>;
}
