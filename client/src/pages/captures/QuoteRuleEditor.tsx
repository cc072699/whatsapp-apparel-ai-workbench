import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { QUOTE_CURRENCIES, TRADE_TERMS, type QuoteRule, type QuoteTier, type QuoteAddon } from '@shared/api.interface';
import { QuoteRuleOptions } from './QuoteRuleOptions';

interface Props { rule: QuoteRule; onChange: (rule: QuoteRule) => void; onDelete: () => void; saving: boolean }
const numberOrNull = (value: string): number | null => value === '' ? null : Number(value);

export function QuoteRuleEditor({ rule, onChange, onDelete, saving }: Props) {
  const tier = (index: number, patch: Partial<QuoteTier>): void => onChange({ ...rule,
    tiers: rule.tiers.map((item, i) => i === index ? { ...item, ...patch } : item) });
  const addon = (index: number, patch: Partial<QuoteAddon>): void => onChange({ ...rule,
    addons: rule.addons.map((item, i) => i === index ? { ...item, ...patch } : item) });
  return <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
    <div className="flex items-center justify-between gap-3">
      <div><h3 className="font-semibold text-slate-900">确认报价规则</h3>
        <p className="mt-1 text-sm text-slate-500">先核对产品和价格，其他条件可按需补充。</p></div>
      <label className="flex items-center gap-2 text-sm text-slate-600">
        <select aria-label="规则状态" value={rule.enabled ? 'enabled' : 'draft'}
          onChange={event => onChange({ ...rule, enabled: event.target.value === 'enabled' })}
          className="h-9 rounded-md border border-slate-200 bg-white px-2">
          <option value="draft">暂存草稿</option><option value="enabled">确认启用</option>
        </select>
      </label>
    </div>
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_110px_100px]">
      <label className="space-y-1.5 text-sm text-slate-600">产品 / 规则名称
        <Input value={rule.name} placeholder="例如：某款洗水卫衣" onChange={event => onChange({ ...rule, name: event.target.value })} />
      </label>
      <label className="space-y-1.5 text-sm text-slate-600">报价币种
        <select className="block h-10 w-full rounded-md border border-slate-200 px-2" value={rule.currency}
          onChange={event => onChange({ ...rule, currency: event.target.value as QuoteRule['currency'] })}>
          {QUOTE_CURRENCIES.map(item => <option key={item}>{item}</option>)}
        </select>
      </label>
      <label className="space-y-1.5 text-sm text-slate-600">单位
        <Input value={rule.unit} onChange={event => onChange({ ...rule, unit: event.target.value })} />
      </label>
    </div>
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-[490px] text-left text-sm">
        <thead className="bg-slate-50 text-slate-500"><tr>
          <th className="px-3 py-2.5 font-medium">数量起点（{rule.unit}）</th>
          <th className="px-3 py-2.5 font-medium">单价（{rule.currency}）</th>
          <th className="px-3 py-2.5 font-medium">大货交期（天）</th><th className="w-12" />
        </tr></thead>
        <tbody>{rule.tiers.map((item, index) => <tr key={index} className="border-t border-slate-100">
          <td className="p-2"><Input aria-label={`档位${index + 1}数量`} type="number" min={1} value={item.minQty}
            onChange={event => tier(index, { minQty: Number(event.target.value) })} /></td>
          <td className="p-2"><Input aria-label={`档位${index + 1}单价`} type="number" step="0.01" placeholder="待核价" value={item.unitPrice ?? ''}
            onChange={event => tier(index, { unitPrice: numberOrNull(event.target.value) })} /></td>
          <td className="p-2"><Input aria-label={`档位${index + 1}交期`} type="number" placeholder="可稍后补充" value={item.leadTimeDays ?? ''}
            onChange={event => tier(index, { leadTimeDays: numberOrNull(event.target.value) })} /></td>
          <td className="pr-2"><Button type="button" variant="ghost" size="sm" disabled={rule.tiers.length === 1}
            aria-label={`删除档位${index + 1}`} onClick={() => onChange({ ...rule, tiers: rule.tiers.filter((_, i) => i !== index) })}>
            <Trash2 className="size-4" /></Button></td>
        </tr>)}</tbody>
      </table>
    </div>
    <Button type="button" size="sm" variant="ghost" disabled={rule.tiers.length >= 10}
      onClick={() => onChange({ ...rule, tiers: [...rule.tiers, { minQty: Math.max(...rule.tiers.map(item => item.minQty)) + 1,
        unitPrice: null, leadTimeDays: null, note: '' }] })}><Plus className="size-4" />添加数量档位</Button>
    <details className="border-t border-slate-100 pt-4">
      <summary className="cursor-pointer text-sm font-medium text-slate-700">工艺与额外费用{rule.addons.length ? `（${rule.addons.length}项）` : '（可选）'}</summary>
      <div className="mt-3 space-y-2">
        {rule.addons.map((item, index) => <div key={item.id} className="grid grid-cols-[minmax(0,1fr)_100px_120px_36px] gap-2">
          <Input aria-label={`费用${index + 1}名称`} value={item.label} placeholder="费用名称" onChange={event => addon(index, { label: event.target.value })} />
          <Input aria-label={`费用${index + 1}金额`} type="number" step="0.01" value={item.priceDelta ?? ''} placeholder="金额"
            onChange={event => addon(index, { priceDelta: numberOrNull(event.target.value) })} />
          <select aria-label={`费用${index + 1}计价方式`} className="rounded-md border border-slate-200 px-2 text-sm" value={item.pricingBasis || 'perUnit'}
            onChange={event => addon(index, { pricingBasis: event.target.value as QuoteAddon['pricingBasis'] })}>
            <option value="perUnit">按{rule.unit}计费</option><option value="perOrder">整单计费</option>
          </select>
          <Button type="button" variant="ghost" size="sm" aria-label={`删除费用${index + 1}`}
            onClick={() => onChange({ ...rule, addons: rule.addons.filter((_, i) => i !== index) })}><Trash2 className="size-4" /></Button>
          <Input className="col-span-4 text-sm" placeholder="费用说明（可选）" value={item.note} onChange={event => addon(index, { note: event.target.value })} />
        </div>)}
        <Button type="button" size="sm" variant="outline" disabled={rule.addons.length >= 20} onClick={() => onChange({ ...rule,
          addons: [...rule.addons, { id: `fee-${crypto.randomUUID()}`, label: '', priceDelta: null, pricingBasis: 'perUnit', note: '' }] })}>
          <Plus className="size-4" />添加费用</Button>
        <p className="text-xs text-slate-500">整单费用只收一次；负数为折扣。金额按当前币种填写。</p>
      </div>
    </details>
    <details className="border-t border-slate-100 pt-4">
      <summary className="cursor-pointer text-sm font-medium text-slate-700">交易条件与适用范围（按需补充）</summary>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm">起订量<Input type="number" min={1} value={rule.moq} onChange={event => onChange({ ...rule, moq: Number(event.target.value) })} /></label>
        <label className="space-y-1 text-sm">低于起订量<select className="block h-10 w-full rounded-md border px-2" value={rule.belowMoqPolicy || 'review'}
          onChange={event => onChange({ ...rule, belowMoqPolicy: event.target.value as QuoteRule['belowMoqPolicy'] })}>
          <option value="review">人工确认</option><option value="block">不接受</option><option value="surcharge">加收单件费用</option></select></label>
        {rule.belowMoqPolicy === 'surcharge' && <label className="space-y-1 text-sm">每单位小单附加费<Input type="number" step="0.01" value={rule.belowMoqSurcharge}
          onChange={event => onChange({ ...rule, belowMoqSurcharge: Number(event.target.value) })} /></label>}
        <label className="space-y-1 text-sm">样衣费<Input type="number" placeholder="待确认" value={rule.sampleFee ?? ''} onChange={event => onChange({ ...rule, sampleFee: numberOrNull(event.target.value) })} /></label>
        <label className="space-y-1 text-sm">样衣周期（天）<Input type="number" placeholder="待确认" value={rule.sampleLeadDays ?? ''} onChange={event => onChange({ ...rule, sampleLeadDays: numberOrNull(event.target.value) })} /></label>
        <label className="space-y-1 text-sm">有效期（天）<Input type="number" min={1} value={rule.validityDays} onChange={event => onChange({ ...rule, validityDays: Number(event.target.value) })} /></label>
        <label className="space-y-1 text-sm">匹配关键词<Input placeholder="逗号分隔，可稍后补充" value={rule.keywords.join(', ')} onChange={event => onChange({ ...rule,
          keywords: event.target.value.split(/[,，]/u).map(item => item.trim()).filter(Boolean) })} /></label>
        {([
          ['paymentTerm', '付款条件'], ['applicability', '适用款号 / 面料 / 客户'],
          ['samplePolicy', '样衣费用政策'], ['leadTimeNote', '交期起算条件'], ['notes', '对外报价说明'],
        ] as const).map(([key, label]) => <label key={key} className="space-y-1 text-sm">{label}<Textarea rows={2} value={rule[key] || ''}
          placeholder="未确定可留空" onChange={event => onChange({ ...rule, [key]: event.target.value })} /></label>)}
        <div className="space-y-2 text-sm"><p>允许的贸易条款与单件差价</p>
          {TRADE_TERMS.map(term => <div key={term} className="flex items-center gap-2">
            <Button type="button" size="sm" variant={(rule.allowedTradeTerms || TRADE_TERMS).includes(term) ? 'default' : 'outline'}
              onClick={() => { const current = rule.allowedTradeTerms || [...TRADE_TERMS];
                const next = current.includes(term) ? current.filter(item => item !== term) : [...current, term];
                if (next.length) onChange({ ...rule, allowedTradeTerms: next }); }}>{term}</Button>
            <Input aria-label={`${term}单件差价`} type="number" step="0.01" value={rule.tradeTermDeltas[term]}
              onChange={event => onChange({ ...rule, tradeTermDeltas: { ...rule.tradeTermDeltas, [term]: Number(event.target.value) } })} />
          </div>)}
        </div>
        {rule.tiers.map((item, index) => <label key={index} className="space-y-1 text-sm">数量档位 {item.minQty} 的说明
          <Input value={item.note} onChange={event => tier(index, { note: event.target.value })} /></label>)}
      </div>
    </details>
    {(rule.internalReference || rule.sourceText) && <details className="border-t border-slate-100 pt-4">
      <summary className="cursor-pointer text-sm font-medium text-slate-700">内部参考与原始资料</summary>
      <p className="my-2 text-xs text-slate-500">仅供内部核对，不放入发给客户的报价。</p>
      <Textarea aria-label="内部参考" value={rule.internalReference || ''} onChange={event => onChange({ ...rule, internalReference: event.target.value })} />
      {rule.sourceText && <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap text-sm text-slate-500">{rule.sourceText}</pre>}
    </details>}
    <QuoteRuleOptions key={rule.id} rule={rule} onChange={onChange} />
    <div className="flex justify-end border-t border-slate-100 pt-3"><Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onDelete}
      className="text-slate-400 hover:text-red-600">删除此规则</Button></div>
  </section>;
}
