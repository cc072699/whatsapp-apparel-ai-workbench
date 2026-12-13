import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../shared/quote-calculator.ts', import.meta.url), 'utf8');
const compile = text => ts.transpileModule(text, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText;
const context = { exports: {} };
runInNewContext(compile(source), context);
const engine = context.exports;
const schemaContext = { exports: {}, require };
runInNewContext(compile(readFileSync(new URL('../shared/api.interface.ts', import.meta.url), 'utf8')), schemaContext);
const { quoteRuleSchema } = schemaContext.exports;
const rule = extra => quoteRuleSchema.parse({ id: 'test-rule', name: '客户自定义产品', categoryCode: 'custom',
  keywords: ['custom-style'], currency: 'CNY', unit: '套', moq: 50, enabled: true,
  sampleFee: null, sampleLeadDays: null, paymentTerm: '', validityDays: 10,
  tiers: [{ minQty: 50, unitPrice: 10, leadTimeDays: null, note: '指定款号' },
    { minQty: 500, unitPrice: 8, leadTimeDays: 20, note: '' }],
  addons: [{ id: 'print', label: '印花', priceDelta: 2, pricingBasis: 'perUnit', note: '正面' },
    { id: 'setup', label: '版费', priceDelta: 400, pricingBasis: 'perOrder', note: '' }],
  tradeTermDeltas: { EXW: 0, FOB: 1, CIF: 0, DDP: 0 }, allowedTradeTerms: ['EXW', 'FOB'],
  ...extra });
const quote = (value, qty = 50, addons = [], term = 'EXW') => engine.calculateQuickQuote(value, qty, term, addons);

test('按单位加价与整单费用分别计算，不重复收取', () => {
  const result = quote(rule(), 50, ['print', 'setup']);
  assert.equal(result.unitPrice, 12);
  assert.equal(result.goodsAmount, 600);
  assert.equal(result.orderFee, 400);
  assert.equal(result.totalAmount, 1000);
  assert.equal(quote(rule(), 500, ['print', 'setup']).totalAmount, 5400);
});
test('修改阶梯、条款、数量和费用会实际改变结果', () => {
  assert.equal(quote(rule(), 500).unitPrice, 8);
  assert.equal(quote(rule(), 50, [], 'FOB').unitPrice, 11);
  const updated = rule(); updated.tiers[0].unitPrice = 15;
  assert.equal(quote(updated).totalAmount, 750);
});
test('低于MOQ默认待人工确认，只有明确允许加价才报价', () => {
  assert.equal(quote(rule(), 49).canQuote, false);
  assert.equal(quote(rule({ belowMoqPolicy: 'block' }), 49).canQuote, false);
  const result = quote(rule({ belowMoqPolicy: 'surcharge', belowMoqSurcharge: 3 }), 49);
  assert.equal(result.canQuote, true); assert.equal(result.unitPrice, 13);
});
test('空白单价能保存草稿，但不能启用或输出报价', () => {
  const draft = rule({ enabled: false, tiers: [{ minQty: 50, unitPrice: null, leadTimeDays: null }] });
  assert.equal(quote(draft).canQuote, false);
  assert.equal(quoteRuleSchema.safeParse({ ...draft, enabled: true }).success, false);
});
test('未知费用与已确认0元区分，0元不会被替换成示例价格', () => {
  const free = rule({ sampleFee: 0, addons: [{ id: 'free', label: '免费包装', priceDelta: 0 }] });
  assert.equal(quote(free, 50, ['free']).canQuote, true);
  assert.match(quote(free).quoteTextZh, /样衣费：CNY 0/u);
  const draft = rule({ enabled: false, addons: [{ id: 'unknown', label: '未核价', priceDelta: null }] });
  assert.equal(quote({ ...draft, enabled: true }, 50, ['unknown']).canQuote, false);
});
test('空白交易条件显示待确认，不擅自承诺付款比例或交期', () => {
  const result = quote(rule());
  assert.match(result.quoteTextZh, /付款条件：待确认/u);
  assert.match(result.quoteTextZh, /大货交期：待确认/u);
  assert.doesNotMatch(result.quoteTextZh, /30%|产前样确认/u);
});
test('自定义单位、有效期、说明与政策进入中英文输出', () => {
  const result = quote(rule({ applicability: '款号 ABC', samplePolicy: '不退样衣费',
    leadTimeNote: '确认后起算', notes: '不含运费' }));
  for (const text of [result.quoteTextZh, result.quoteTextEn]) {
    for (const value of ['套', 'ABC', '不退样衣费', '确认后起算', '不含运费', '10']) assert.ok(text.includes(value));
  }
});
test('停用、演示、无规则情况下不能回退到虚拟价格', () => {
  const live = rule(), demo = rule({ id: 'demo', isDemo: true }), disabled = rule({ id: 'off', enabled: false });
  assert.equal(engine.availableQuoteRules([demo, disabled, live], 'enterprise').length, 1);
  assert.equal(engine.availableQuoteRules([demo, disabled, live], 'demo')[0].id, 'test-rule');
  assert.equal(engine.availableQuoteRules([demo, disabled], 'demo')[0].id, 'demo');
  assert.equal(engine.availableQuoteRules([demo, disabled], 'enterprise').length, 0);
  assert.equal(engine.availableQuoteRules([], 'enterprise').length, 0);
  assert.equal(quote(disabled).quoteTextZh, '');
});
test('自定义关键词生效，未命中或匹配冲突时不随意选择规则', () => {
  assert.equal(engine.matchQuoteRule([rule()], 'custom-style price').id, 'test-rule');
  assert.equal(engine.matchQuoteRule([rule()], '其他产品价格'), undefined);
  assert.equal(engine.matchQuoteRule([rule(), rule({ id: 'second' })], 'custom-style'), undefined);
  assert.equal(engine.matchQuoteRule([rule({ enabled: false })], 'custom-style'), undefined);
});
test('不允许条款、无对应数量档位和负价均阻止报价', () => {
  assert.equal(quote(rule(), 50, [], 'DDP').canQuote, false);
  assert.equal(quote(rule({ moq: 1 }), 20).canQuote, false);
  const discount = rule({ addons: [{ id: 'discount', label: '折扣', priceDelta: -11 }] });
  assert.equal(quote(discount, 50, ['discount']).canQuote, false);
});
test('拒绝无效数量；折扣与小数按明确货款加整单费用汇总', () => {
  for (const qty of [0, -1, NaN, Infinity, 1.2]) assert.equal(quote(rule(), qty).canQuote, false);
  const decimal = rule({ addons: [{ id: 'discount', label: '整单优惠', priceDelta: -0.15, pricingBasis: 'perOrder' }] });
  assert.equal(quote(decimal, 50, ['discount']).totalAmount, 499.85);
});
test('重复档位拒绝启用，自定义设置经过接口序列化仍保持有效', () => {
  const value = rule({ applicability: '仅款号X', belowMoqPolicy: 'surcharge', belowMoqSurcharge: 2 });
  const restored = quoteRuleSchema.parse(JSON.parse(JSON.stringify(value)));
  assert.equal(quote(restored, 40, ['setup']).totalAmount, 880);
  assert.equal(restored.applicability, '仅款号X');
  assert.equal(quoteRuleSchema.safeParse({ ...value, tiers: [value.tiers[0], value.tiers[0]] }).success, false);
});
test('扩展产物与共享计算器完全一致，防止两份逻辑漂移', () => {
  const artifact = readFileSync(new URL('../extension/quote-engine.js', import.meta.url), 'utf8');
  assert.ok(artifact.includes(compile(source)));
  const extension = {};
  runInNewContext(artifact, extension);
  const input = rule();
  assert.equal(JSON.stringify(extension.WA_QUOTE_ENGINE.calculateQuickQuote(input, 50, 'FOB', ['setup'])),
    JSON.stringify(engine.calculateQuickQuote(input, 50, 'FOB', ['setup'])));
});
