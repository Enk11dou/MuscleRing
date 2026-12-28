import type {BodyPreferences} from '../domain/muscle-feedback.ts';
import {bandFor,loadLabel} from '../domain/fatigue.ts';
import type {FatigueMap} from '../domain/fatigue.ts';
import { useEffect, useRef } from 'react';
import { MuscleMap, MUSCLES } from 'js-rich-body-highlighter/react';

import {SHOULDER_MASKS} from './shoulder-masks.ts';

const registry: typeof MUSCLES = [...MUSCLES.filter(m=>!(m.gender==='male'&&m.group==='shoulders')), ...SHOULDER_MASKS.map(m=>({...m,offset:{...m.offset}}))];

export { REGION_LABELS as regionLabels } from '../domain/regions.ts';
import { REGION_LABELS as regionLabels } from '../domain/regions.ts';
import type { TargetProgress } from '../domain/volume.ts';
import type { RegionId, RegionActivity } from '../domain/regions.ts';

/** Vendor contours with locally authored illustrative shoulder subdivisions. */
export function BodyMap({ onSelect, activity = [], targets = [], fatigue, volumes, feelings }: { volumes?:Map<RegionId,number>; feelings?:BodyPreferences['feelings']|undefined; onSelect: (group: string) => void; fatigue?:FatigueMap|undefined; activity?: readonly RegionActivity[]; targets?: readonly TargetProgress[] }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const paths = host.current?.querySelectorAll<SVGPathElement>('path[data-muscle-id]');
    host.current?.querySelectorAll('.shoulder-outline').forEach(node=>node.remove());
    paths?.forEach(path => {
      const definition = registry.find(m => m.id === path.dataset.muscleId);
      if (!definition) return;
      path.setAttribute('role', 'button');
      path.setAttribute('aria-label', regionLabels[definition.group as RegionId] ?? definition.group);
      const count = activity.find(item => item.region === definition.group)?.completed ?? 0;
      const id=definition.group as RegionId;
      const load=fatigue?.get(id),feeling=feelings?.[id];
      path.dataset.tired=String(!!fatigue&&feeling==='仍然疲劳');
      path.setAttribute('aria-description',load?'疲劳估计 '+loadLabel(load)+(feeling?' · 自评'+feeling:''):
        '近7天关联已完成'+count+'组'+(volumes?' · 加权'+(volumes.get(id)??'—')+'组':''));
      path.setAttribute('data-completed-sets', String(count));
      const target = targets.find(t => t.regionId === definition.group);
      // Color shows recorded group count independently from optional personal targets.
      path.style.mixBlendMode = 'multiply';
      path.setAttribute('data-target-state', target?.reached ? 'reached' : target?.goal ? 'pending' : 'not_set');
      // A single keyboard target per group; pointer can still hit either side.
      const first = [...(paths ?? [])].find(p => registry.find(m => m.id === p.dataset.muscleId)?.group === definition.group);
      path.setAttribute('tabindex', first === path ? '0' : '-1');
      const tired=path.dataset.tired==='true';
      if(tired||definition.group.startsWith('shoulder_')) {
        const outline=path.cloneNode(false) as SVGPathElement;
        for(const attr of ['data-muscle-id','role','tabindex','aria-label','aria-description','data-completed-sets','data-target-state'])outline.removeAttribute(attr);
        outline.setAttribute('class','shoulder-outline');outline.setAttribute('aria-hidden','true');
        outline.setAttribute('fill','none');outline.setAttribute('stroke',tired?'#ff8ec4':'#b6b6bd');outline.setAttribute('stroke-width',tired?'1.6':'0.35');
        outline.style.cssText='pointer-events:none;opacity:.5;fill:none;mix-blend-mode:normal';
        if(tired)outline.style.opacity='1';
        path.parentNode?.appendChild(outline);
      }
    });
  }, [activity, targets, fatigue, volumes, feelings]);
  const highlights= fatigue
    ? Array.from(fatigue).flatMap(([group,r])=>!r.bounds||r.missingRoles?[]:[{group,intensity:100,color:bandFor(r.bounds[1]).color}])
    : volumes?Array.from(volumes,([group,n])=>({group,intensity:Math.min(100,20+10*n),color:'#BEFF28'}))
    : activity.filter(item=>item.completed>0).map(item=>({group:item.region,intensity:item.intensity,color:'#BEFF28'}));
  return <div className="body-map" ref={host} data-supported-regions={16} onKeyDown={event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target as SVGPathElement;
    const muscle = registry.find(m => m.id === target.dataset.muscleId);
    if (muscle) { event.preventDefault(); onSelect(muscle.group); }
  }}>
    {(['front', 'back'] as const).map(view => <div className="body-view" key={view}>
      <MuscleMap registry={registry} gender="male" view={view} theme="dark" width="100%" height="100%" color="#BEFF28" hoverHighlight={false} highlights={highlights}
        onMuscleClick={muscle => onSelect(muscle.group)}/>
      <span className="body-caption">{view === 'front' ? '正面' : '背面'}</span>
    </div>)}
  </div>;
}
