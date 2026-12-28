import {useEffect,useRef,useState} from 'react';
import {HttpAgent} from '@ag-ui/client';
import type {Message} from '@ag-ui/client';
import './agent-lab.css';

type TrainingSet={id:string;weight:number|null;unit:'kg'|'lb'|null;reps:number|null;rpe:number|null;notes:string};
type Sheet={title:string;mode:'plan'|'record';exercises:{id:string;name:string;sets:TrainingSet[]}[]};
type LabState={sheet:Sheet;undo:Sheet[];revision:number;summary:string};
const initial=():LabState=>({sheet:{title:'训练单',mode:'plan',exercises:[]},undo:[],revision:0,summary:''});
const labels:Record<string,string>={read_sheet:'读取当前训练单',exercise_library:'查阅常用动作',create_sheet:'生成训练单',add_exercise:'添加动作',append_sets:'追加训练组',update_sets:'修改指定字段',rename_exercise:'替换动作',delete_sets:'调整组数',delete_exercise:'移除动作',undo_last_turn:'撤销上次修改'};
type Trace={id:string;label:string;status:string};

export function AgentLab(){
 const [client]=useState(()=>new HttpAgent({url:'/api/v1/agent-lab',headers:{'X-MuscleRing-AI':'1'},initialState:initial(),threadId:crypto.randomUUID()}));
 const [state,setState]=useState<LabState>(initial),[messages,setMessages]=useState<Message[]>([]),[input,setInput]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[available,setAvailable]=useState<boolean|null>(null),[traces,setTraces]=useState<Trace[]>([]);
 const inFlight=useRef(false),mounted=useRef(true),conversation=useRef<HTMLElement>(null);
 useEffect(()=>{if(conversation.current)conversation.current.scrollTop=conversation.current.scrollHeight;},[messages]);
 useEffect(()=>{mounted.current=true;void fetch('/api/v1/agent-lab').then(r=>setAvailable(r.ok)).catch(()=>setAvailable(false));return()=>{mounted.current=false;client.abortRun();};},[client]);
 useEffect(()=>{const guard=(e:BeforeUnloadEvent)=>{if(state.sheet.exercises.length||input.trim()||busy){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard);},[state,input,busy]);
 async function send(text=input){
  if(!text.trim()||inFlight.current||!available)return;
  inFlight.current=true;setBusy(true);setError('');setTraces([]);
  const before=structuredClone(client.state) as LabState,previous=structuredClone(client.messages);
  client.addMessage({id:crypto.randomUUID(),role:'user',content:text.trim()});
  let finished=false,failed='';
  const timer=setTimeout(()=>client.abortRun(),125000);
  try{
   await client.runAgent({}, {
    onStateChanged:({state})=>{if(mounted.current)setState(structuredClone(state) as LabState);},
    onMessagesChanged:({messages})=>{if(mounted.current)setMessages(structuredClone(messages) as Message[]);},
    onToolCallStartEvent:({event})=>setTraces(t=>[...t,{id:event.toolCallId,label:labels[event.toolCallName]??event.toolCallName,status:'执行中'}]),
    onToolCallResultEvent:({event})=>setTraces(t=>t.map(x=>x.id===event.toolCallId?{...x,status:'已返回'}:x)),
    onRunErrorEvent:({event})=>{failed=event.message;},
    onRunFinishedEvent:({outcome,...rest})=>{finished=outcome==='success'&&('pendingToolCallIds' in rest?rest.pendingToolCallIds.length===0:true);},
   });
   if(failed||!finished)throw new Error(failed||'本次处理未完成，已恢复原训练单。');
   if(mounted.current)setInput('');
  }catch(e){
   client.setState(before);client.setMessages(previous);
   if(mounted.current){setState(before);setMessages(previous);setError(e instanceof Error?e.message:'本次失败，训练单已恢复');setTraces(t=>t.map(x=>({...x,status:'本轮未提交'})));}
  }finally{clearTimeout(timer);inFlight.current=false;if(mounted.current)setBusy(false);}
 }
 function reset(){if(busy||!window.confirm('清空这个验证页的临时训练单和对话？不会影响正式训练记录。'))return;client.setState(initial());client.setMessages([]);setState(initial());setMessages([]);setInput('');setError('');setTraces([]);}
 const visible=messages.filter(m=>(m.role==='user'||m.role==='assistant')&&typeof m.content==='string'&&m.content.trim());
 return <div className="app-shell agent-lab"><header className="topbar"><a href="/">‹ 返回 MuscleRing</a><small>本地验证</small></header><main>
  <h1>训练助手</h1><p className="lab-intro">说出安排，接着说哪里要改。</p>
  <p className="lab-boundary">临时训练单 · 未读取历史 · 不写入正式记录 · 刷新后清空</p>
  {available===false&&<p role="alert">验证服务未启动。请在电脑运行 npm run start:agent-lab。</p>}
  {!!visible.length&&<section ref={conversation} className="lab-conversation" aria-label="连续对话">{visible.slice(-6).map(m=><p className={m.role==='user'?'lab-user':'lab-assistant'} key={m.id}><small>{m.role==='user'?'你':'助手'}</small>{typeof m.content==='string'?m.content:''}</p>)}</section>}
  {state.sheet.exercises.length>0?<section aria-label="当前训练单"><div className="lab-sheet-heading"><h2>{state.sheet.title}</h2><small>{state.sheet.mode==='plan'?'计划建议':'训练记录草稿'}{busy?' · 处理中':''}</small></div>
   {state.sheet.exercises.map(e=><article className="card lab-exercise" key={e.id}><h3>{e.name}</h3><table><thead><tr><th>组</th><th>重量</th><th>次数</th></tr></thead><tbody>{e.sets.map((s,i)=><tr key={s.id} data-set-id={s.id}><td>{i+1}</td><td>{s.weight===null?'—':s.weight}{s.weight!==null&&s.unit?' '+s.unit:''}</td><td>{s.reps??'—'}{(s.rpe!==null||s.notes)&&<details><summary>补充</summary><p>{s.rpe!==null?'RPE '+s.rpe+' ':''}{s.notes}</p></details>}</td></tr>)}</tbody></table></article>)}
  </section>:<section className="card lab-empty"><h2>从一句话开始</h2><p>例如：安排明天胸背训练，各一个动作，每个4组10次，重量先留空。</p></section>}
  {state.summary&&<div className="lab-summary" role="status"><span>{busy?'预览：':''}{state.summary}</span><button className="text-button" disabled={busy||!state.undo.length} onClick={()=>void send('撤销上次修改')}>撤销</button></div>}
  {traces.length>0&&<details className="lab-trace" open={busy}><summary>{busy?'正在执行':'本次操作'} · {traces.length} 步</summary><ol>{traces.map(t=><li key={t.id}><span>{t.label}</span><small>{t.status}</small></li>)}</ol></details>}
  {error&&<p role="alert" className="lab-error">{error}</p>}
  <form className="card lab-composer" onSubmit={e=>{e.preventDefault();void send();}}><label htmlFor="lab-input" className="sr-only">告诉训练助手</label><textarea id="lab-input" placeholder={state.sheet.exercises.length?'继续说，例如：第一组改成20kg':'安排下次训练，或者记下今天练的内容…'} value={input} maxLength={8000} disabled={busy} onChange={e=>setInput(e.target.value)}/><div><small>{busy?'正在处理；失败或取消会恢复原表':'Pydantic AI · DeepSeek'}</small>{busy?<button type="button" className="secondary" onClick={()=>client.abortRun()}>停止</button>:<button className="primary" disabled={!input.trim()||!available}>发送</button>}</div></form>
  <button className="text-button lab-reset" disabled={busy} onClick={reset}>重新开始验证</button>
 </main></div>;
}
