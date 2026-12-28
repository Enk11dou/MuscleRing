import type { SetRecord } from '../domain/model.ts';

export function Weight({ set, unit }: { set: SetRecord; unit: 'kg' | 'lb' }) {
  const l = set.load;
  const number = l.value !== null && l.unit && l.unit !== unit ? l.value * (unit === 'kg' ? 0.45359237 : 1 / 0.45359237) : null;
  return <><strong>{l.value ?? '—'}</strong> {l.unit ?? '单位未知'}{l.basis === 'bodyweight' ? ' · 自重' : l.basis === 'assisted' ? ' · 辅助量' : ''}
    {number !== null && <small>≈ {number.toFixed(2)} {unit}（原值保留）</small>}</>;
}
