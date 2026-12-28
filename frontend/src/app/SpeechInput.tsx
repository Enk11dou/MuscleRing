import {useEffect,useRef,useState} from 'react';
import {Icon} from './ui.tsx';

interface SpeechResult {isFinal:boolean;0:{transcript:string}}
interface SpeechEvent {resultIndex:number;results:ArrayLike<SpeechResult>}
interface Recognition {
 lang:string;continuous:boolean;interimResults:boolean;
 onresult:((event:SpeechEvent)=>void)|null;onerror:((event:{error:string})=>void)|null;
 onend:(()=>void)|null;start:()=>void;stop:()=>void;abort:()=>void;
}
type SpeechWindow=Window & {SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};
const errorMessages:Record<string,string>={
 'not-allowed':'麦克风或语音权限未开放，请在浏览器设置中允许，或使用输入法麦克风。',
 'service-not-allowed':'浏览器语音服务不可用，可使用输入法麦克风。',
 'audio-capture':'没有找到可用麦克风，请检查设备。',
 'network':'语音服务连接失败，可重试或使用输入法麦克风。',
 'no-speech':'没有听清，请重试或直接输入文字。',
 'language-not-supported':'当前语音服务不支持中文，可使用输入法麦克风。',
};

export function SpeechInput({disabled,maxAppendLength,onAppend,onActiveChange}:{disabled:boolean;maxAppendLength:number;onAppend:(text:string)=>void;onActiveChange:(active:boolean)=>void}){
 const [phase,setPhase]=useState<'idle'|'listening'|'finishing'>('idle');
 const [message,setMessage]=useState('');
 const [interim,setInterim]=useState('');
 const current=useRef<Recognition|null>(null);
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const callbacks=useRef({onAppend,onActiveChange,maxAppendLength});callbacks.current={onAppend,onActiveChange,maxAppendLength};
 const clearTimer=()=>{if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}};
 function cancel(){
  clearTimer();const r=current.current;current.current=null;
  if(r){r.onresult=null;r.onerror=null;r.onend=null;r.abort();}
  setPhase('idle');setInterim('');callbacks.current.onActiveChange(false);
 }
 useEffect(()=>()=>{
  if(timer.current!==null)clearTimeout(timer.current);
  const r=current.current;current.current=null;
  if(r){r.onresult=null;r.onerror=null;r.onend=null;r.abort();}
  callbacks.current.onActiveChange(false);
 },[]);
 useEffect(()=>{if(disabled&&current.current)cancel();},[disabled]);
 function toggle(){
  if(current.current){
   setPhase('finishing');setMessage('正在完成转写…');
   timer.current=setTimeout(()=>{cancel();setMessage('转写已结束，已收到的文字保留。未显示的内容请重新输入。');},8000);
   try{current.current.stop();}catch{cancel();setMessage('语音已结束，已收到的文字保留。');}
   return;
  }
  if(!window.isSecureContext){setMessage('语音需要HTTPS或电脑本机地址。手机局域网HTTP请使用输入法麦克风。');return;}
  const Constructor=(window as SpeechWindow).SpeechRecognition??(window as SpeechWindow).webkitSpeechRecognition;
  if(!Constructor){setMessage('当前浏览器不支持语音转写，可点输入框使用输入法麦克风。');return;}
  let r:Recognition;
  try{r=new Constructor();}catch{setMessage('无法开启浏览器语音服务，可使用输入法麦克风。');return;}
  r.lang='zh-CN';r.continuous=true;r.interimResults=true;
  const committed=new Set<number>();let received=false;let failed=false;
  r.onresult=event=>{
   if(current.current!==r)return;
   const final:string[]=[],partial:string[]=[];
   for(let i=event.resultIndex;i<event.results.length;i++){
    const row=event.results[i];if(!row)continue;
    const text=row[0].transcript.trim();
    if(row.isFinal&&!committed.has(i)){committed.add(i);if(text)final.push(text);}
    else if(!row.isFinal&&text)partial.push(text);
   }
   if(final.length){
    const text=final.join(' ');
    if(text.length>callbacks.current.maxAppendLength){cancel();setMessage('输入框空间不足，未追加这段转写：'+text);return;}
    received=true;callbacks.current.onAppend(text);
   }
   setInterim(partial.join(' '));
  };
  r.onerror=event=>{
   if(current.current!==r)return;
   failed=true;setMessage(errorMessages[event.error]??'语音未能完成，可重试或直接输入文字。');
   cancel();
  };
  r.onend=()=>{
   if(current.current!==r)return;
   clearTimer();current.current=null;setPhase('idle');setInterim('');callbacks.current.onActiveChange(false);
   if(!failed)setMessage(received?'已转成文字，请核对后再整理。':'没有收到确定的转写文字，请重试或直接输入。');
  };
  current.current=r;setPhase('listening');setInterim('');setMessage('正在听…由浏览器语音服务转写，音频可能发送至其服务。');callbacks.current.onActiveChange(true);
  try{r.start();}catch{cancel();setMessage('语音启动失败，请重试或使用输入法麦克风。');}
 }
 return <div className="speech-input">
  <button type="button" className={'speech-button'+(phase!=='idle'?' is-listening':'')} disabled={disabled||phase==='finishing'} aria-pressed={phase!=='idle'} onClick={toggle}><Icon name="record" size={17}/>{phase==='listening'?'结束说话':phase==='finishing'?'正在转写…':'语音输入'}</button>
  <span className="speech-status" role="status">{interim?'听到：'+interim:message}</span>
 </div>;
}
