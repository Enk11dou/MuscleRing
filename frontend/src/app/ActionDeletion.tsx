import {useEffect,useState} from 'react';
import type {WorkoutRecord} from '../domain/model.ts';
import type {WorkoutRepository,DeletedAction} from '../data/workout-repository.ts';
import {Modal,download} from './ui.tsx';
import {asNewForm,fromRecord} from './model.ts';

export interface ActionDeleteRequest {name:string;entries:{sessionId:string;exerciseId:string}[];records:readonly WorkoutRecord[]}
export function ActionDeletion({repo,request,close,changed,trash,setTrash}:{trash:boolean;setTrash:(open:boolean)=>void;repo:WorkoutRepository;request:ActionDeleteRequest|null;close:()=>void;changed:()=>Promise<void>}) {
 const [selected,setSelected]=useState<{sessionId:string;exerciseId:string}|null>(null);
 const [deleted,setDeleted]=useState<DeletedAction[]>([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const reload=async()=>setDeleted(await repo.listDeletedActions());
 const [latest,setLatest]=useState<DeletedAction|null>(null);
 useEffect(()=>{
   if(!latest)return;
   const timeout=setTimeout(()=>setLatest(null),6000);
   return ()=>clearTimeout(timeout);
 },[latest]);
 useEffect(()=>{if(trash){setError('');void reload().catch(e=>setError(String(e)));}},[repo,trash]);
 useEffect(()=>{setSelected(null);setError('');},[request]);
 const choices=(request?.entries??[]).flatMap(target=>{
  const record=request!.records.find(r=>r.session.id===target.sessionId),exercise=record?.exercises.find(e=>e.id===target.exerciseId);
  return record&&exercise?[{...target,record,exercise,sets:record.sets.filter(s=>s.exerciseEntryId===exercise.id)}]:[];
 }).sort((a,b)=>b.record.session.localDate.localeCompare(a.record.session.localDate));
 const choice=choices.find(c=>c.sessionId===selected?.sessionId&&c.exerciseId===selected?.exerciseId);
 async function remove(){
  if(!choice||busy)return;setBusy(true);setError('');
  try{setLatest(await repo.removeAction(choice.sessionId,choice.exerciseId,choice.record.session.revision));close();setSelected(null);await reload();await changed();}
  catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 async function restore(item:DeletedAction){
  if(busy)return;setBusy(true);setError('');
  try{await repo.restoreAction(item.key);setLatest(old=>old?.key===item.key?null:old);await reload();await changed();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }

 return <>
  {error&&!request&&!trash&&<p className="alert error" role="alert">{error}</p>}
  {latest&&<div className="delete-undo-banner" role="status"><span>已删除 · {latest.before.session.localDate} · {latest.name}</span><button type="button" disabled={busy} onClick={()=>void restore(latest)}>撤销</button></div>}
  {request&&<Modal title={choice?'确认删除这一次动作？':'选择要删除的日期'} close={()=>{if(!busy)close();}}>
   {error&&<p className="alert error" role="alert">{error}</p>}
   {choice?<><p><strong>{choice.record.session.localDate} · {choice.exercise.rawName}</strong><br/>仅删除这条动作的 {choice.sets.length} 组，其他日期和同次训练的其他动作保留。</p>{choice.record.exercises.length===1&&<p>这是该次训练唯一的动作，删除后空训练也会移入回收站。</p>}<p className="muted">可立即撤销，或在30天内从本机回收站恢复。</p><div className="actions"><button className="secondary" disabled={busy} onClick={()=>setSelected(null)}>重新选择</button><button className="action-delete" disabled={busy} onClick={()=>void remove()}>{busy?'正在删除…':'确认删除这次动作'}</button></div></>:<>
    <p>“{request.name}”在当前统计范围的记录。请选择一条，不会批量删除。</p>
    <div className="delete-date-options">{choices.map((item,index)=><button type="button" className="secondary" key={item.exerciseId} onClick={()=>setSelected({sessionId:item.sessionId,exerciseId:item.exerciseId})}><span>{item.record.session.localDate} · 星期{['日','一','二','三','四','五','六'][new Date(item.record.session.localDate+'T12:00:00Z').getUTCDay()]}<small>{item.exercise.rawName} · {item.sets.length}组 · 动作序号{item.exercise.position}{choices.filter(c=>c.record.session.localDate===item.record.session.localDate).length>1?` · 列表记录${index+1}`:''}</small><small>{item.sets.map(s=>`${s.load.value??'—'}${s.load.unit??''} × ${s.reps??'—'}`).join(' / ')}</small></span><span>›</span></button>)}</div>
   </>}
  </Modal>}
  {trash&&<Modal title="动作回收站" close={()=>{if(!busy)setTrash(false);}}>
   <p>保留30天，仅在本浏览器有效。恢复不会覆盖删除后新改动的训练。此前旧版本已永久删除的内容无法从这里找回。</p>
   {error&&<p className="alert error" role="alert">{error}</p>}
   {deleted.length?deleted.map(item=><section className="recycle-action" key={item.key}><strong>{item.before.session.localDate} · {item.name}</strong><small>删除于 {new Date(item.deletedAt).toLocaleString('zh-CN')} · 剩余{Math.max(1,Math.ceil((item.deletedAt+30*86400000-Date.now())/86400000))}天</small><div className="actions"><button className="secondary" disabled={busy} onClick={()=>void restore(item)}>恢复</button><button className="text-button" onClick={()=>download('MuscleRing-删除前快照.json',{format:'musclering-form',value:asNewForm(fromRecord(item.before))})}>下载删除前快照</button></div></section>):<p>没有待恢复的动作。</p>}
  </Modal>}
 </>;
}
