import {useLayoutEffect, useRef, useState} from 'react';
import type {FormExercise} from './model.ts';
import {Icon, Modal} from './ui.tsx';

type Props = {
  items: FormExercise[];
  active: FormExercise | undefined;
  select: (id:string) => void;
  add: () => void;
  readOnly: boolean;
};
export function ExerciseTabs({items, active, select, add, readOnly}:Props) {
  const [open, setOpen] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = strip.current;
    const tab = bar?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!bar || !tab) return;
    const left = tab.offsetLeft, right = left + tab.offsetWidth;
    if (left < bar.scrollLeft) bar.scrollLeft = left;
    if (right > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = right - bar.clientWidth;
  }, [active?.id,active?.rawName]);
  return <div className="exercise-switcher" role="group" aria-label="切换动作">
    <button type="button" className="exercise-all" aria-label="全部动作" onClick={()=>setOpen(true)}>
      <svg width="18" height="18" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M2 4h1m3 0h10M2 9h1m3 0h10M2 14h1m3 0h10"/></svg>
      {items.length}
    </button>
    <div className="exercise-tabs" ref={strip}>{items.map((item,i)=>
      <button key={item.id} type="button" aria-pressed={active?.id===item.id}
        aria-label={`第${i+1}个动作 ${item.rawName.trim()||'未命名'}`} onClick={()=>select(item.id)}>
        {item.rawName.trim()||`动作 ${i+1}`}
      </button>)}
    </div>
    {!readOnly&&<button type="button" className="exercise-new" aria-label="添加动作" onClick={add}><Icon name="plus" size={22}/></button>}
    {open&&<Modal title="全部动作" close={()=>setOpen(false)}>
      <div className="exercise-directory">{items.map((e,i)=>
        <button key={e.id} type="button" aria-pressed={e.id===active?.id} onClick={()=>{select(e.id);setOpen(false)}}>
          <span>{i+1}</span><strong>{e.rawName.trim()||'未命名动作'}</strong><span>{e.sets.length} 组</span>
        </button>)}</div>
    </Modal>}
  </div>;
}
