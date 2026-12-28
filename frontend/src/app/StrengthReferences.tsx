import { strengthReferences, STRENGTH_REASONS } from '../domain/strength.ts';
import { POUNDS_TO_KG } from '../domain/normalization.ts';
import type { ExerciseHistoryEntry } from '../domain/performance.ts';

export function StrengthReferences({ entry, unit }: { entry: Pick<ExerciseHistoryEntry, 'record' | 'exercise' | 'sets'>; unit: 'kg' | 'lb' }) {
  const references = strengthReferences(entry);
  const format = (kg: number) => new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(kg / (unit === 'lb' ? POUNDS_TO_KG : 1));
  return <details className="strength-panel"><summary>e1RM参考 <span>未校准 · 实验性</span></summary>
    <p>按训练组重量与次数外推，不是测得的最大力量。未验证是否接近极限，不据此自动加重。</p>
    <div className="strength-rows">{references.map(ref => <div key={ref.inputRef.setId} data-reference-kind={ref.status} data-set-position={ref.position}>
      <span>第{ref.position}组</span><div>{ref.status === 'reference' ? <><strong>约 {format(ref.valueKg!)} {unit}{ref.loadBasis === 'per_implement' ? ' / 只' : ' · 总外部负重口径'}</strong><small>公式参考 · 未校准</small></>
        : ref.status === 'recorded_single' ? <><strong>已完成单次负重 {format(ref.observedSingleKg!)} {unit}{ref.loadBasis === 'per_implement' ? ' / 只' : ''}</strong><small>这是实际记录，不等于测得1RM</small></>
        : <span className="muted">{ref.reasons.map(reason => STRENGTH_REASONS[reason]).join('；')}</span>}</div>
    </div>)}</div>
    <details className="strength-method"><summary>公式与限制</summary><p>Epley：重量 ×（1＋次数 ÷ 30）。每只计重按每只计算，不乘器械数量；未知计重不推测。</p><p>首版只为2–10次提供参考，这是产品展示范围，不是所有动作均已验证的适用范围。1次只显示完成记录，全部已完成组按同一规则估算，所有原始组仍保留。</p><p>个人误差未知；没有建立真实极限或能力基线，不计算相对负荷、恢复或刺激程度。</p></details>
  </details>;
}
