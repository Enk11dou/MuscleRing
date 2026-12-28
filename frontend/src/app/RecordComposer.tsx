import {useLayoutEffect} from 'react';
import type {ReactNode} from 'react';

// The page, rows and composer share a single visible viewport. Account for iOS
// panning the visual viewport without shrinking the layout viewport.
export function useRecordViewport(enabled:boolean) {
  useLayoutEffect(()=>{
    if (!enabled) return;
    const shell = document.querySelector<HTMLElement>('.record-shell');
    if (!shell) return;
    const viewport = window.visualViewport;
    let frame = 0;
    const update = () => {
      if (viewport && viewport.scale !== 1) return;
      const height = viewport?.height ?? window.innerHeight;
      shell.style.setProperty('--record-height',height+'px');
      shell.style.setProperty('--record-top',(viewport?.offsetTop ?? 0)+'px');
      shell.dataset.compact = String(height < 500);
      shell.dataset.tiny = String(height < 350);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(()=>{
        const field = document.activeElement;
        if (field instanceof HTMLElement && field.closest('.record-shell .set-list, .record-shell .record-composer')) {
          field.scrollIntoView({block:'nearest',inline:'nearest'});
        }
      });
    };
    update();
    window.addEventListener('resize',update);
    viewport?.addEventListener('resize',update);
    viewport?.addEventListener('scroll',update);
    shell.addEventListener('focusin',update);
    return ()=>{
      cancelAnimationFrame(frame);
      window.removeEventListener('resize',update);
      viewport?.removeEventListener('resize',update);
      viewport?.removeEventListener('scroll',update);
      shell.removeEventListener('focusin',update);
      shell.style.removeProperty('--record-height');
      shell.style.removeProperty('--record-top');
      delete shell.dataset.compact;
      delete shell.dataset.tiny;
    };
  },[enabled]);
}

export function RecordComposer({children}:{children:ReactNode}) {
  return <div className="record-composer" role="region" aria-label="训练助手输入栏">{children}</div>;
}
