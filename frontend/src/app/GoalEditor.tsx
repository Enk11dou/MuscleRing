import { useState } from 'react';
import { REGION_LABELS } from '../domain/regions.ts';
import type { RegionId } from '../domain/regions.ts';
import { emptyPlanning } from '../domain/planning.ts';
import type { Planning } from '../domain/planning.ts';
import type { SetKind } from '../domain/model.ts';
import { Modal } from './ui.tsx';
export function GoalEditor({ value, region, start, end, save, close }: { value: Planning | null; region: RegionId; start: string; end: string; save: (p: Planning, revision: number | null) => Promise<void>; close: () => void }) {
  const old = value?.regionGoals.find(g => g.regionId === region && g.start === start && g.end === end);
  const [count,setCount] = useState(old ? String(old.targetSets) : '');
  const kinds:SetKind[]=['working','drop','warmup','unknown'];
  const [busy,setBusy] = useState(false); const [error,setError] = useState('');
  async function submit() {
    setBusy(true); setError('');
    try {
      if (count && !/^\d+$/.test(count)) throw new Error('目标组数须为正整数');
      const p = value ?? emptyPlanning();
      await save({ ...p, regionGoals: [...p.regionGoals.filter(g => !(g.regionId === region && g.start === start && g.end === end)), ...(count ? [{ regionId: region, start, end, targetSets: Number(count), includedKinds: kinds }] : [])] }, value?.revision ?? null);
      close();
    } catch (e) { setError(e instanceof Error ? e.message : '未保存，请重试'); } finally { setBusy(false); }
  }
  return <Modal title={REGION_LABELS[region] + ' · 本周目标'} close={() => { if (!busy) close(); }}>
    <p>{start} — {end}。这是你选择的记录目标，不是有效刺激或恢复标准。</p>
    <label className="field">目标组数<input inputMode="numeric" value={count} placeholder="不设目标可留空" onChange={e => setCount(e.target.value)}/></label>
    <p>全部已完成组计入目标；计划或跳过的组不计入。人体颜色按记录组数显示，不代表刺激或恢复。留空并确认可取消本周目标。</p>
    {error && <p role="alert">{error}</p>}<button className="primary wide" disabled={busy} onClick={() => void submit()}>{busy ? '正在保存…' : '确认本周目标'}</button>
  </Modal>;
}
