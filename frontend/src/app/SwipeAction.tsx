import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
export function SwipeAction({name,children,remove,kind='action',enabled=true}:{name:string;children:ReactNode;remove:()=>void;kind?:'action'|'set';enabled?:boolean}) {
 const [open,setOpen]=useState(false);
 const [dragging,setDragging]=useState(false);
 const [instant,setInstant]=useState(false);
 const surface=useRef<HTMLDivElement>(null);
 const frame=useRef<number|null>(null);
 const start=useRef<{id:number;x:number;y:number;base:number;horizontal:boolean;time:number}|null>(null);
 const suppress=useRef(false);
 const distance=kind==='set'?64:92;
 const cancelFrame=()=>{if(frame.current!==null){cancelAnimationFrame(frame.current);frame.current=null;}};
 useEffect(()=>()=>{if(frame.current!==null)cancelAnimationFrame(frame.current);},[]);
 useLayoutEffect(()=>{
  if(!enabled){start.current=null;suppress.current=false;setOpen(false);setDragging(false);}
  if(!enabled||!dragging){cancelFrame();if(surface.current){surface.current.style.transition=!enabled||instant?'none':'';surface.current.style.transform='';}}
 },[enabled,open,dragging,instant]);
 const cancelGesture=()=>{start.current=null;cancelFrame();setInstant(true);setDragging(false);suppress.current=false;};
 return <div className={'swipe-action'+(kind==='set'?' set-swipe':'')+(enabled&&open?' is-open':'')}>
  <button className="swipe-delete" disabled={!enabled} style={{visibility:enabled&&(open||dragging)?'visible':'hidden'}} aria-label={kind==='set'?'删除'+name:'删除动作'+name} onClick={()=>{if(enabled)remove();}}>{kind==='set'?'删除组':'删除动作'}</button>
  <div ref={surface} className="swipe-surface" style={{willChange:dragging?'transform':undefined,transition:!enabled||instant?'none':undefined}} onPointerDown={e=>{
   if(!enabled||e.button!==0||(e.target as HTMLElement).closest('.set-drag-handle,select,input,textarea')||(kind==='set'&&!(e.target as HTMLElement).closest('.set-swipe-handle')))return;
   setInstant(false);start.current={id:e.pointerId,x:e.clientX,y:e.clientY,base:open?-distance:0,horizontal:false,time:performance.now()};suppress.current=false;
  }} onPointerMove={e=>{
   const p=start.current;if(!enabled||!p||p.id!==e.pointerId)return;
   const dx=e.clientX-p.x,dy=e.clientY-p.y;
   if(!p.horizontal){
    if(Math.abs(dy)>8&&Math.abs(dy)>Math.abs(dx)){start.current=null;return;}
    if(Math.abs(dx)<8||Math.abs(dx)<=Math.abs(dy))return;
    p.horizontal=true;e.currentTarget.setPointerCapture(e.pointerId);setDragging(true);suppress.current=true;
   }
   // Once horizontal, don't reclassify diagonal jitter. Paint once per frame,
   // without re-rendering the action's expanded content on every pointer event.
   const offset=Math.max(-distance,Math.min(0,p.base+dx));cancelFrame();
   frame.current=requestAnimationFrame(()=>{frame.current=null;if(surface.current){surface.current.style.transition='none';surface.current.style.transform=`translate3d(${offset}px,0,0)`;}});
  }} onPointerUp={e=>{
   const p=start.current;if(!p||p.id!==e.pointerId)return;
   start.current=null;cancelFrame();setDragging(false);
   if(p.horizontal){
    const dx=e.clientX-p.x,offset=Math.max(-distance,Math.min(0,p.base+dx));
    const flick=Math.abs(dx)>18&&Math.abs(dx)/Math.max(1,performance.now()-p.time)>.35;
    setOpen(flick?dx<0:offset<=-distance*.35);suppress.current=true;
   }
  }} onPointerCancel={cancelGesture} onLostPointerCapture={e=>{if(e.target===e.currentTarget&&start.current)cancelGesture();}}
   onClickCapture={e=>{if(suppress.current){e.preventDefault();e.stopPropagation();suppress.current=false;}else if(enabled&&kind==='set'&&(e.target as HTMLElement).closest('.set-swipe-handle'))setOpen(!open);}}
   onKeyDown={e=>{if(!enabled||(e.target!==e.currentTarget&&!(e.target as HTMLElement).closest('.set-swipe-handle')))return;if(e.key==='ArrowLeft'){setOpen(true);e.preventDefault();}if(e.key==='ArrowRight'||e.key==='Escape'){setOpen(false);e.preventDefault();}}}
   tabIndex={enabled?0:-1} aria-label={name+(enabled?(kind==='set'?'，左滑显示删除组':'，左滑显示删除动作'):'，已展开')}>{children}</div>
 </div>;
}
