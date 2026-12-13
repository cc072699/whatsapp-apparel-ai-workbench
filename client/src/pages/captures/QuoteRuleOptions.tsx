import React, { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { TRADE_TERMS, type QuoteRule, type TradeTerm } from '@shared/api.interface';
import { calculateQuickQuote } from '@shared/quote-calculator';

interface Props { rule: QuoteRule; onChange: (next: QuoteRule) => void }

export function QuoteRuleOptions({ rule, onChange }: Props) {
  const [quantity, setQuantity] = useState(100);
  const [term, setTerm] = useState<TradeTerm>('EXW');
  const [addonIds, setAddonIds] = useState<string[]>([]);
  const preview = calculateQuickQuote({ ...rule, enabled: true }, quantity, term, addonIds, '试算客户');
  return <div className="text-sm">
    <details className="rounded-lg border border-slate-200 p-3">
      <summary className="cursor-pointer font-medium">试算报价（可选）</summary>
      <div className="my-3 flex flex-wrap items-center gap-2">
        <label>数量<Input className="w-28" type="number" min={1} value={quantity}
          onChange={event => setQuantity(Number(event.target.value))} /></label>
        <label>贸易条款<select className="block h-9 rounded border px-2" value={term}
          onChange={event => setTerm(event.target.value as TradeTerm)}>
          {TRADE_TERMS.map(item => <option key={item}>{item}</option>)}
        </select></label>
        {rule.addons.map(addon => <Button key={addon.id} type="button" size="sm"
          variant={addonIds.includes(addon.id) ? 'default' : 'outline'}
          onClick={() => setAddonIds(current => current.includes(addon.id)
            ? current.filter(id => id !== addon.id) : [...current, addon.id])}>{addon.label || '未命名费用'}</Button>)}
      </div>
      {preview.canQuote ? <>
        <p className="mb-2 text-slate-600">阶梯价 {preview.baseTierPrice} ＋ 每单位费用 {preview.addonDelta} ＋ 条款差价 {preview.tradeDelta} ＋ 小单附加 {preview.surcharge} ＝ 单价 {preview.unitPrice}；货款 {preview.goodsAmount} ＋ 整单费用 {preview.orderFee} ＝ 合计 {preview.totalAmount} {rule.currency}。样衣费另列。</p>
        <pre className="whitespace-pre-wrap rounded bg-slate-50 p-3 font-sans leading-6">{preview.quoteTextZh}</pre>
      </> : <p className="text-amber-700">{preview.issues.join('；')}</p>}
    </details>
  </div>;
}
