import {useEffect,useRef,useState,useId} from 'react';
import {readRestAlerts,unlockRestAudio,alertRestFinished} from './RestAlerts.tsx';

const STORAGE_KEY='musclering-rest-timer-v1';
interface TimerState {duration:number;endsAt:number|null}
const initial:TimerState={duration:60,endsAt:null};
function readTimer():TimerState {
  try {
    const value:unknown=JSON.parse(localStorage.getItem(STORAGE_KEY)??'null');
    if(value&&typeof value==='object'&&'duration' in value&&'endsAt' in value&&
      typeof value.duration==='number'&&Number.isInteger(value.duration)&&value.duration>=5&&value.duration<=3600&&
      (value.endsAt===null||typeof value.endsAt==='number'&&Number.isSafeInteger(value.endsAt)&&value.endsAt>0))
      return {duration:Math.max(30,value.duration),endsAt:value.endsAt};
  } catch { /* A timer must remain usable when browser storage is unavailable. */ }
  return {...initial};
}
const clock=(seconds:number)=>`${Math.floor(seconds/60).toString().padStart(2,'0')}:${(seconds%60).toString().padStart(2,'0')}`;

export function RestTimer({showIdle=false,page}:{showIdle?:boolean;page:string}) {
  const [open,setOpen]=useState(false);
  const [panel,setPanel]=useState<'presets'|'actions'|'custom'>('presets');
  const [customSeconds,setCustomSeconds]=useState('60');
  const [customError,setCustomError]=useState('');
  const host=useRef<HTMLElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const controlsId=useId();
  useEffect(()=>setOpen(false),[page]);
  useEffect(()=>{
    if(!open)return;
    const outside=(event:PointerEvent)=>{if(!host.current?.contains(event.target as Node))setOpen(false);};
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){setOpen(false);trigger.current?.focus();}};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[open]);
  const [timer,setTimer]=useState(readTimer);
  const [now,setNow]=useState(Date.now);
  const [storageError,setStorageError]=useState(false);
  const notified=useRef<number|null>(timer.endsAt!==null&&timer.endsAt<=Date.now()?timer.endsAt:null);
  const active=timer.endsAt!==null;
  const expired=active&&now>=timer.endsAt!;
  const remaining=active?Math.max(0,Math.ceil((timer.endsAt!-now)/1000)):timer.duration;
  useEffect(()=>{
    const sync=()=>setNow(Date.now());
    const interval=active?window.setInterval(sync,250):undefined;
    window.addEventListener('focus',sync);document.addEventListener('visibilitychange',sync);
    return()=>{if(interval!==undefined)clearInterval(interval);window.removeEventListener('focus',sync);document.removeEventListener('visibilitychange',sync);};
  },[active]);
  useEffect(()=>{
    const sync=(event:StorageEvent)=>{if(event.key===STORAGE_KEY||event.key===null){const next=readTimer();setTimer(next);setNow(Date.now());}};
    window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync);
  },[]);
  useEffect(()=>{
    if(!expired||timer.endsAt===null||notified.current===timer.endsAt)return;
    notified.current=timer.endsAt;
    // Do not replay a stale alarm after a refresh, hidden tab, or suspended phone.
    if(document.visibilityState==='visible'&&Date.now()-timer.endsAt<5000)alertRestFinished();
  },[expired,timer.endsAt]);
  function update(next:TimerState) {
    setTimer(next);setNow(Date.now());
    try{localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setStorageError(false);}catch{setStorageError(true);}
  }
  function start(duration=timer.duration) {
    if(readRestAlerts().sound)void unlockRestAudio();
    update({duration,endsAt:Date.now()+duration*1000});
  }
  function addTime() {
    if(readRestAlerts().sound)void unlockRestAudio();
    const seconds=Math.min(30,3600-timer.duration);
    if(seconds<=0)return;
    update({duration:timer.duration+seconds,endsAt:timer.endsAt===null?null:Math.max(Date.now(),timer.endsAt)+seconds*1000});
  }
  const percent=active?Math.min(100,Math.max(0,(timer.endsAt!-now)/(timer.duration*1000)*100)):100;
  const level=percent>50?'green':percent>20?'yellow':'red';
  if(!showIdle&&!active)return null;
  const act=(fn:()=>void)=>{fn();setOpen(false);trigger.current?.focus();};
  return <section ref={host} className={"rest-island"+(expired?" rest-timer-expired":"")} aria-label="组间休息">
    <button ref={trigger} type="button" className="rest-island-trigger" data-level={expired?'done':level} aria-expanded={open} aria-controls={open?controlsId:undefined}
      aria-label={active?(expired?'休息已到时，打开计时控制':`剩余${remaining}秒，打开计时控制`):'选择休息时长'}
      onClick={()=>{if(!open){setPanel(active?'actions':'presets');setCustomError('');}setOpen(!open);}}>
      <strong>{expired?'✓ 到时':active?clock(remaining):'休息'}{storageError?' !':''}</strong>
    </button>
    {open&&<div className="rest-island-controls" id={controlsId} role="group" aria-label="休息计时控制">
      {panel==='presets'?<>
        {([30,60,120] as const).map(seconds=><button type="button" key={seconds} onClick={()=>act(()=>start(seconds))}>{seconds===30?'30秒':seconds===60?'1分钟':'2分钟'}</button>)}
        <button type="button" onClick={()=>{setCustomSeconds(String(timer.duration));setCustomError('');setPanel('custom');}}>自定义</button>
      </>:panel==='custom'?<form className="rest-custom" onSubmit={event=>{
        event.preventDefault();const seconds=Number(customSeconds);
        if(!/^\d+$/.test(customSeconds.trim())||!Number.isInteger(seconds)||seconds<30||seconds>3600){setCustomError('请输入30–3600秒的整数');return;}
        act(()=>start(seconds));
      }}>
        <div><label>秒<input autoFocus aria-label="自定义休息秒数" inputMode="numeric" value={customSeconds} onChange={event=>{setCustomSeconds(event.target.value);setCustomError('');}}/></label><button type="submit">开始</button><button type="button" onClick={()=>setPanel('presets')}>返回</button></div>
        {customError?<small role="alert">{customError}</small>:<small>30–3600秒{active?' · 开始后重新计时':''}</small>}
      </form>:<>
        {expired?<button type="button" onClick={()=>act(()=>start())}>再来 {clock(timer.duration)}</button>:<button type="button" aria-label="增加30秒" disabled={timer.duration>=3600} onClick={()=>act(addTime)}>＋30秒</button>}
        <button type="button" onClick={()=>setPanel('presets')}>换时长</button>
        <button type="button" onClick={()=>act(()=>update({...timer,endsAt:null}))}>结束</button>
      </>}
    </div>}
    <span className="sr-only" role="status">{expired?'休息时间到，可继续休息。':''}{storageError?'当前浏览器无法保存计时，刷新后可能丢失。':''}</span>
  </section>;
}
