import { z } from 'zod';
import { quoteRuleSchema, quoteTierSchema, quoteAddonSchema, type QuoteRule } from './api.interface';

export const QUOTE_REFERENCE_URL = '';
export const QUOTE_REFERENCES = [
  { id: 'washed-hoodie', label: '洗水卫衣', kind: '历史款式',
    text: '历史订单13413，168件男士洗水卫衣，洗水磨破、贴布白墨印、绣花。售价未知；168件是该单数量，不是企业通用起订量。' },
  { id: 'beaded-jacket', label: '格子钉珠夹克', kind: '历史款式',
    text: '历史订单13402，50件男士格子钉珠夹克。售价未知；50件是历史成交数量，不是当前起订政策。' },
  { id: 'golf-shirt', label: '高尔夫衫', kind: '历史款式',
    text: '历史订单13422/13423，Performance Blade Collar Golf Shirt，多色面料与印花要求。单价、当前起订量和交期未知。' },
  { id: 'fabric-6004', label: '6004#米兰大卫衣 · 39元/米', kind: '历史采购参考',
    text: '历史订单13413采购参考：中泰6004#米兰大卫衣420g，39元/米，39#深蓝及54#花灰。仅是指定物料的历史采购成本，不是成衣售价；当前价格、用量及损耗需核对。' },
  { id: 'fabric-133', label: '133-TH71面料 · 17.50元/米', kind: '历史采购参考',
    text: '历史销售开单XFS2611060004：驰田133-TH71，65%T35%C、147CM、440G，17.50元/米。仅是该物料历史采购成本，不能用于122-TH71或直接作为成衣报价。' },
  { id: 'mold', label: '拉链开模费 · 历史400元', kind: '历史采购参考',
    text: '历史大康拉链采购明细出现开模费400元，为该笔采购一次性成本，不能当作所有订单统一收费，也不等于客户应付报价。' },
] as const;

const fields = quoteRuleSchema.shape;
export const quoteImportSchema = z.object({
  name: fields.name.optional(), currency: fields.currency.removeDefault().optional(), unit: fields.unit.removeDefault().optional(),
  moq: fields.moq.removeDefault().optional(), keywords: fields.keywords.removeDefault().optional(),
  tiers: z.array(quoteTierSchema).min(1).max(10).optional(),
  addons: z.array(quoteAddonSchema).max(20).optional(),
  sampleFee: fields.sampleFee.removeDefault().optional(), sampleLeadDays: fields.sampleLeadDays.removeDefault().optional(),
  paymentTerm: fields.paymentTerm.removeDefault().optional(), validityDays: fields.validityDays.removeDefault().optional(),
  applicability: fields.applicability, samplePolicy: fields.samplePolicy,
  leadTimeNote: fields.leadTimeNote, notes: fields.notes.removeDefault().optional(),
  internalReference: fields.internalReference,
  allowedTradeTerms: fields.allowedTradeTerms, tradeTermDeltas: fields.tradeTermDeltas.optional(),
  belowMoqPolicy: fields.belowMoqPolicy, belowMoqSurcharge: fields.belowMoqSurcharge.removeDefault().optional(),
  warnings: z.array(z.string().max(300)).max(12).default([]),
});
export type QuoteImportResult = z.infer<typeof quoteImportSchema>;

export function createQuoteDraft(): QuoteRule {
  return { id: `rule-${crypto.randomUUID()}`, name: '', categoryCode: 'custom',
    keywords: [], currency: 'USD', unit: '件', moq: 1, belowMoqSurcharge: 0, belowMoqPolicy: 'review',
    sampleFee: null, sampleLeadDays: null, tiers: [{ minQty: 1, unitPrice: null, leadTimeDays: null, note: '' }],
    addons: [], tradeTermDeltas: { EXW: 0, FOB: 0, CIF: 0, DDP: 0 }, allowedTradeTerms: ['EXW'],
    validityDays: 15, paymentTerm: '', notes: '', enabled: false };
}

export function parseQuoteImport(raw: string, referenceOnly = false): QuoteImportResult {
  const json = raw.trim().replace(/^```(?:json)?\s*/iu, '').replace(/\s*```$/u, '');
  const result = quoteImportSchema.safeParse(JSON.parse(json));
  if (!result.success) throw new Error('AI提取的格式不完整，请补充资料后重试；原规则未修改');
  if (!result.data.name && !result.data.tiers && !result.data.addons && !result.data.internalReference
    && !result.data.paymentTerm && !result.data.applicability) throw new Error('没有识别到可用报价信息，请补充产品名称或报价条件');
  const value = result.data;
  if (referenceOnly) {
    for (const key of ['tiers', 'addons', 'moq', 'sampleFee', 'sampleLeadDays', 'paymentTerm',
      'validityDays', 'samplePolicy', 'leadTimeNote', 'notes', 'allowedTradeTerms', 'tradeTermDeltas',
      'belowMoqPolicy', 'belowMoqSurcharge', 'currency'] as const) delete value[key];
    value.warnings.unshift('当前仅选了历史参考，请补充当前对外价格及适用数量。');
  } else if (!value.currency && (value.tiers || value.addons || value.sampleFee != null)) {
    value.tiers?.forEach(item => { item.unitPrice = null; });
    value.addons?.forEach(item => { item.priceDelta = null; });
    delete value.sampleFee;
    value.warnings.unshift('资料未确认币种，金额暂不填入，请补充后重新整理。');
  }
  return value;
}

export function applyQuoteImport(current: QuoteRule | null, extracted: QuoteImportResult,
  sourceText: string, sourceName: string): QuoteRule {
  const { warnings: _warnings, ...values } = extracted;
  // AI cannot turn on rules, change their identity or replace an existing rule's price denomination.
  const differentProduct = current && extracted.name && extracted.name.trim() !== current.name.trim()
    && current.tiers.some(tier => tier.unitPrice !== null);
  const existing = current?.isDemo || differentProduct ? null : current;
  const next = { ...(existing || createQuoteDraft()), ...values, enabled: false, isDemo: false,
    sourceText, sourceName };
  if (!next.name.trim()) next.name = '待命名报价规则';
  if (existing) { next.id = existing.id; if (existing.currency !== next.currency) {
    throw new Error('资料币种与当前规则不同，请新建规则导入，避免混用金额');
  } }
  return quoteRuleSchema.parse(next);
}

export async function readQuoteTextFile(file: Pick<File, 'name' | 'size' | 'arrayBuffer'>): Promise<string> {
  if (!/\.(txt|md|csv)$/iu.test(file.name)) throw new Error('请上传TXT、Markdown或CSV文字文件；Word/PDF可先复制文字粘贴');
  if (file.size > 200000) throw new Error('文件过大，请上传200KB以内的文字资料');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { text = new TextDecoder('gb18030', { fatal: true }).decode(bytes); }
  if (text.includes('\0') || !text.trim()) throw new Error('文件不是有效文字资料，请检查内容');
  if (text.length > 24000) throw new Error('资料最多24000字，请按产品拆分后导入');
  return text.trim();
}
