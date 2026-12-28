import {useRef,useState} from 'react';
import {exerciseCompletions,recalledSetText} from './exercise-recall.ts';
import type {RecalledExercise,ExerciseCompletion} from './exercise-recall.ts';

const recallDate = (date:string) => `${date} · 星期${['日','一','二','三','四','五','六'][new Date(date+'T12:00:00Z').getUTCDay()]}`;

export function ExerciseRecall({item,onChoose}: {item: RecalledExercise | undefined;onChoose:(set:RecalledExercise['sessions'][number]['sets'][number])=>void}) {
  if (!item) return <p className="exercise-recall-empty">暂无更早的同名记录</p>;
  return <details className="exercise-recall" key={item.name+item.date}>
    <summary><span title={recallDate(item.date)}>上次 · {item.date.slice(5).replace('-','/')} · {item.sessions.reduce((n,r)=>n+r.sets.length,0)}组{item.sessions.length>1?` · 同日${item.sessions.length}次`:item.sessions[0]?.sets[0]?' · 首组 '+recalledSetText(item.sessions[0].sets[0]):''}</span><strong>全部上次组</strong></summary>
    {item.sessions.map((session,i) => <div key={session.id}>
      {item.sessions.length>1 && <small>记录 {i+1}（同日先后未记录）</small>}
      <div className="exercise-recall-sets">{session.sets.map((set,index) => <button type="button" key={set.id} aria-label={`带入第${index+1}组：${recalledSetText(set)}`} onClick={()=>onChoose(set)}><small>{index+1}</small>{recalledSetText(set)}{set.kind==='warmup' ? ' · 热身' : set.kind==='drop' ? ' · 递减' : ''}</button>)}</div>
    </div>)}
  </details>;
}

export function HistoryNameInput({value,onChange,history,disabled}: {
  value:string;onChange:(value:string)=>void;history:readonly RecalledExercise[];disabled:boolean;
}) {
  const input=useRef<HTMLTextAreaElement>(null);
  const [selection,setSelection]=useState({text:value,start:value.length,end:value.length});
  const [composing,setComposing]=useState(false);
  const [dismissed,setDismissed]=useState<string|null>(null);
  const [insertError,setInsertError]=useState('');
  const cursor=selection.text===value ? selection : {start:value.length,end:value.length};
  const choices=!disabled&&!composing&&dismissed!==value&&cursor.start===cursor.end
    ? exerciseCompletions(value,cursor.start,history) : [];
  function choose(choice:ExerciseCompletion,session?:RecalledExercise['sessions'][number]) {
    const groups=session?.sets.map((set,index)=>`第${index+1}组 ${recalledSetText(set)}${set.load.implementCount!==null?` · ${set.load.implementCount}件器械`:''}${set.kind==='warmup'?' · 热身':set.kind==='drop'?' · 递减':''}`).join('；');
    const replacement=choice.item.name+(session?`（沿用上次${session.sets.length}组：${groups}；本次另外指定的数值优先）`:'');
    const suffix=value.slice(choice.end);
    const lineBreak=session?'\n':'';
    const next=value.slice(0,choice.start)+replacement+(suffix.startsWith('\n')?'':lineBreak)+suffix;
    if(next.length>8000){setInsertError('带入后超过输入长度限制，请先发送或精简当前文字。');return;}
    setInsertError('');
    const caret=choice.start+replacement.length+lineBreak.length;
    setDismissed(next);setSelection({text:next,start:caret,end:caret});onChange(next);
    requestAnimationFrame(()=>{
      const field=input.current;
      if(!field || field.value!==next)return;
      field.focus({preventScroll:true});
      field.setSelectionRange(caret,caret);
      if(caret===next.length)field.scrollTop=field.scrollHeight;
    });
  }
  return <>
    {choices.length>0&&<div className="history-name-suggestions" role="group" aria-label="你练过的动作">
      <div className="history-name-heading"><small>你练过的动作</small><button type="button" aria-label="收起动作建议" onClick={()=>setDismissed(value)}>收起</button></div>
      {choices.map(choice=><div key={choice.item.name} className="history-recall-choice">
        <button type="button" className="history-name-option" onPointerDown={event=>event.preventDefault()} onClick={()=>choose(choice)}>
          <strong>{choice.item.name}</strong><small>{recallDate(choice.item.date)} · 仅补全名称</small>
        </button>
        {choice.item.sessions.map((session,index)=><button type="button" key={session.id} className="history-values-option" onPointerDown={event=>event.preventDefault()} onClick={()=>choose(choice,session)}>
          <span>{choice.item.sessions.length>1?`记录${index+1} · `:''}{session.sets.length}组 · {session.sets.map(set=>recalledSetText(set)).join(' / ')}</span>
          <strong>带入数值</strong>
        </button>)}
        {choice.item.sessions.length>1&&<small>同日先后未记录，请选择其中一次</small>}
      </div>)}
    </div>}
    {insertError&&<small role="alert">{insertError}</small>}
    <label className="field"><span className="sr-only">训练描述</span><textarea ref={input} aria-label="训练描述" rows={value.includes('\n')?2:1} wrap="soft" disabled={disabled} placeholder="补充训练，或说哪里要改…" value={value} maxLength={8000}
      onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)}
      onSelect={event=>{const el=event.currentTarget;setSelection({text:el.value,start:el.selectionStart,end:el.selectionEnd});}}
      onChange={event=>{const el=event.currentTarget;setInsertError('');setDismissed(null);setSelection({text:el.value,start:el.selectionStart,end:el.selectionEnd});onChange(el.value);}}
      onKeyDown={event=>{if(event.key==='Escape')setDismissed(value);}}/>
    </label>
  </>;
}
