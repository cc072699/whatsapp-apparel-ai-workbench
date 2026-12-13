import type { QuoteRule, TradeTerm } from './api.interface';

export function availableQuoteRules(rules: QuoteRule[], mode = 'enterprise'): QuoteRule[] {
  const enabled = rules.filter(rule => rule.enabled);
  const live = enabled.filter(rule => !rule.isDemo);
  if (live.length || mode !== 'demo') return live;
  return enabled.filter(rule => rule.isDemo);
}

export function quoteRuleProblems(rule: QuoteRule): string[] {
  const problems: string[] = [];
  if (!rule.name.trim() || !rule.unit.trim()) problems.push('请填写规则名称和计价单位');
  if (!rule.tiers.length || rule.tiers.some(tier => tier.unitPrice === null || !Number.isFinite(tier.unitPrice) || tier.unitPrice <= 0)) problems.push('请填写大于零的阶梯单价');
  if (new Set(rule.tiers.map(tier => tier.minQty)).size !== rule.tiers.length) problems.push('阶梯起始数量不能重复');
  if (new Set(rule.addons.map(addon => addon.id)).size !== rule.addons.length) problems.push('费用项目编号不能重复');
  if (rule.addons.some(addon => !addon.label.trim() || addon.priceDelta === null)) problems.push('请补齐费用名称和金额；确认免费可填 0');
  return problems;
}

export function matchQuoteRule(rules: QuoteRule[], text: string, categoryHint = ''): QuoteRule | undefined {
  const corpus = `${categoryHint}\n${text}`.toLowerCase();
  const ranked = rules.filter(rule => rule.enabled && !quoteRuleProblems(rule).length).map(rule => ({
    rule,
    score: (corpus.includes(rule.name.toLowerCase()) ? 4 : 0)
      + rule.keywords.reduce((sum, keyword) => sum + (keyword && corpus.includes(keyword.toLowerCase()) ? 2 : 0), 0),
  })).filter(item => item.score > 0).sort((a, b) => b.score - a.score);
  // Equal matches require the user to choose instead of silently quoting a different specification.
  return ranked.length && ranked[0].score !== ranked[1]?.score ? ranked[0].rule : undefined;
}

export function calculateQuickQuote(
  rule: QuoteRule, quantity: number, tradeTerm: TradeTerm, addonIds: string[], customerName = '客户',
) {
  const safeQty = Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 10000000 ? quantity : 0;
  const sortedTiers = [...rule.tiers].sort((a, b) => a.minQty - b.minQty);
  const tier = [...sortedTiers].reverse().find(item => safeQty >= item.minQty) || sortedTiers[0];
  const belowMoq = safeQty < rule.moq;
  const selectedAddons = rule.addons.filter(addon => addonIds.includes(addon.id));
  const addonDelta = selectedAddons.filter(addon => addon.pricingBasis !== 'perOrder')
    .reduce((sum, addon) => sum + (addon.priceDelta ?? 0), 0);
  const orderFee = selectedAddons.filter(addon => addon.pricingBasis === 'perOrder')
    .reduce((sum, addon) => sum + (addon.priceDelta ?? 0), 0);
  const tradeDelta = rule.tradeTermDeltas[tradeTerm] ?? 0;
  const surcharge = belowMoq && rule.belowMoqPolicy === 'surcharge' ? rule.belowMoqSurcharge : 0;
  const round = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;
  const unitPrice = round((tier?.unitPrice ?? 0) + addonDelta + tradeDelta + surcharge);
  const goodsAmount = round(unitPrice * safeQty);
  const totalAmount = round(goodsAmount + orderFee);
  const issues = quoteRuleProblems(rule);
  if (!safeQty) issues.push('请输入有效的报价数量');
  if (!rule.enabled) issues.push('此规则为草稿或已停用');
  if (!(rule.allowedTradeTerms || ['EXW', 'FOB', 'CIF', 'DDP']).includes(tradeTerm)) issues.push('此规则不支持所选贸易条款');
  if (belowMoq && rule.belowMoqPolicy !== 'surcharge') {
    issues.push(rule.belowMoqPolicy === 'block' ? '低于起订量，不能报价' : '低于起订量，需人工确认');
  } else if (safeQty < (sortedTiers[0]?.minQty ?? Infinity) && !belowMoq) issues.push('此数量没有适用的价格档位');
  if (!Number.isFinite(totalAmount) || unitPrice <= 0 || totalAmount < 0 || totalAmount > 1000000000) issues.push('费用调整后金额无效，请检查价格与折扣');
  const canQuote = issues.length === 0;
  const selectedAddonLabels = selectedAddons.map(addon => addon.label);
  const feeLines = selectedAddons.map(addon => `${addon.label}: ${rule.currency} ${addon.priceDelta ?? '待确认'} / ${addon.pricingBasis === 'perOrder' ? 'order（整单）' : rule.unit}${addon.note ? ` (${addon.note})` : ''}`);
  const sampleText = rule.sampleFee === null ? '待确认 / to be confirmed' : `${rule.currency} ${rule.sampleFee}`;
  const sampleDays = rule.sampleLeadDays === null ? '待确认 / TBD' : `${rule.sampleLeadDays}`;
  const bulkDays = tier?.leadTimeDays == null ? '待确认 / TBD' : `${tier.leadTimeDays}`;
  const pending = '待确认 / to be confirmed';
  const quoteTextZh = canQuote ? [
    `${customerName}您好，针对【${rule.name}】参考报价如下：`,
    `• 数量：${safeQty} ${rule.unit}；贸易条款：${tradeTerm}`,
    `• 单价：${rule.currency} ${unitPrice.toFixed(2)} / ${rule.unit}；货款：${rule.currency} ${goodsAmount.toFixed(2)}`,
    ...(feeLines.length ? [`• 所选费用明细：${feeLines.join('；')}`] : []),
    `• 整单费用：${rule.currency} ${orderFee.toFixed(2)}（已计入合计，不重复按件收取）`,
    `• 合计：${rule.currency} ${totalAmount.toFixed(2)}（样衣费另列）`,
    `• 样衣费：${sampleText}；样衣周期：${sampleDays} 天；${rule.samplePolicy || '样衣费用政策待确认'}`,
    `• 大货交期：${bulkDays} 天；${rule.leadTimeNote || '交期起算条件待确认'}`,
    `• 付款条件：${rule.paymentTerm || '待确认'}；有效期：${rule.validityDays} 天`,
    ...(belowMoq ? [`• 小单附加已计入单价：${rule.currency} ${surcharge.toFixed(2)} / ${rule.unit}`] : []),
    ...(rule.applicability ? [`• 适用条件：${rule.applicability}`] : []),
    ...(tier?.note ? [`• 档位说明：${tier.note}`] : []),
    ...(rule.notes ? [`• 报价说明：${rule.notes}`] : []),
  ].join('\n') : '';
  const quoteTextEn = canQuote ? [
    `Hi ${customerName}, here is a reference quotation for ${rule.name}:`,
    `• Quantity: ${safeQty} ${rule.unit}; trade term: ${tradeTerm}`,
    `• Unit price: ${rule.currency} ${unitPrice.toFixed(2)} / ${rule.unit}; goods: ${rule.currency} ${goodsAmount.toFixed(2)}`,
    ...(feeLines.length ? [`• Selected charges: ${feeLines.join('; ')}`] : []),
    `• Order charges: ${rule.currency} ${orderFee.toFixed(2)} (included once in total)`,
    `• Total: ${rule.currency} ${totalAmount.toFixed(2)} (sample fee separate)`,
    `• Sample fee: ${sampleText}; sample lead time: ${sampleDays} days; ${rule.samplePolicy || pending}`,
    `• Bulk lead time: ${bulkDays} days; ${rule.leadTimeNote || pending}`,
    `• Payment: ${rule.paymentTerm || pending}; validity: ${rule.validityDays} days`,
    ...(belowMoq ? [`• Small-order surcharge included per unit: ${rule.currency} ${surcharge.toFixed(2)}`] : []),
    ...(rule.applicability ? [`• Applies to: ${rule.applicability}`] : []),
    ...(tier?.note ? [`• Tier note: ${tier.note}`] : []),
    ...(rule.notes ? [`• Notes: ${rule.notes}`] : []),
  ].join('\n') : '';
  return { rule, quantity: safeQty, belowMoq, matchedTierMinQty: tier?.minQty ?? 0,
    baseTierPrice: tier?.unitPrice ?? 0, addonDelta: round(addonDelta), orderFee: round(orderFee),
    tradeDelta, surcharge, unitPrice, goodsAmount, totalAmount, leadTimeDays: tier?.leadTimeDays ?? null,
    selectedAddonLabels, quoteTextZh, quoteTextEn, canQuote, issues };
}

export type QuickQuoteCalculation = ReturnType<typeof calculateQuickQuote>;
