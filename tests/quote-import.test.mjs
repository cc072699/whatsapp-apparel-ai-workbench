import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require = createRequire(import.meta.url);
function load(file, dependencies = {}) {
  const context = { exports: {}, require: key => dependencies[key] || require(key), crypto,
    TextDecoder, Uint8Array, Error };
  runInNewContext(ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context); return context.exports;
}
const schema = load('../shared/api.interface.ts');
const importer = load('../shared/quote-import.ts', { './api.interface': schema });
const engine = load('../shared/quote-calculator.ts');
const source = '定制上衣，人民币报价，50件起每件80元，500件起每件70元，开版费整单400元。';
const output = { name: '定制上衣', currency: 'CNY', moq: 50, tiers: [
  { minQty: 50, unitPrice: 80, leadTimeDays: null }, { minQty: 500, unitPrice: 70, leadTimeDays: null }],
  addons: [{ id: 'setup', label: '开版费', priceDelta: 400, pricingBasis: 'perOrder' }], warnings: ['交期待确认'] };

test('AI整理结果填入草稿，保存重读后使用原核价引擎真实计算', () => {
  const parsed = importer.parseQuoteImport(JSON.stringify(output));
  const draft = importer.applyQuoteImport(null, parsed, source, '公司报价.txt');
  assert.equal(draft.enabled, false); assert.equal(draft.isDemo, false);
  assert.equal(draft.sourceText, source);
  assert.equal(draft.sourceName, '公司报价.txt');
  const saved = schema.quoteRuleSchema.parse(JSON.parse(JSON.stringify({ ...draft, enabled: true })));
  assert.equal(engine.calculateQuickQuote(saved, 50, 'EXW', ['setup']).totalAmount, 4400);
  assert.equal(engine.calculateQuickQuote(saved, 500, 'EXW', ['setup']).totalAmount, 35400);
});
test('未提及字段不注入默认值，也不清除使用者原有配置', () => {
  const parsed = importer.parseQuoteImport('{"name":"补充产品名称"}');
  assert.equal('currency' in parsed, false); assert.equal('sampleFee' in parsed, false);
  assert.equal('paymentTerm' in parsed, false);
  const current = { ...importer.createQuoteDraft(), name: '旧名称', currency: 'CNY', sampleFee: 123,
    paymentTerm: '由负责人填写的条件', enabled: true };
  const next = importer.applyQuoteImport(current, parsed, '产品名称补充', '手动输入');
  assert.equal(next.currency, 'CNY'); assert.equal(next.sampleFee, 123);
  assert.equal(next.paymentTerm, current.paymentTerm); assert.equal(next.enabled, false);
});
test('仅有历史参考时不把采购价、订单数量变成售价和起订政策', () => {
  const parsed = importer.parseQuoteImport(JSON.stringify({ ...output, internalReference: '历史采购39元/米' }), true);
  assert.equal(parsed.tiers, undefined); assert.equal(parsed.moq, undefined); assert.equal(parsed.addons, undefined);
  const next = importer.applyQuoteImport(null, parsed, '历史参考', '历史资料');
  assert.equal(next.tiers[0].unitPrice, null); assert.equal(next.addons.length, 0);
  assert.match(next.internalReference, /39元/u);
});
test('没有币种的金额不自动套成美元，切换已有规则币种也不会混用金额', () => {
  const { currency: _currency, ...without } = output;
  const result = importer.parseQuoteImport(JSON.stringify(without));
  assert.equal(result.tiers[0].unitPrice, null);
  assert.equal(result.addons[0].priceDelta, null);
  assert.throws(() => importer.applyQuoteImport({ ...importer.createQuoteDraft(), name: '美元规则' },
    importer.parseQuoteImport(JSON.stringify(output)), source, '资料'), /币种/u);
});
test('AI结果不能启用规则、修改身份或把旧演示价格带入自有规则', () => {
  const parsed = importer.parseQuoteImport('{"name":"自有产品","enabled":true,"isDemo":false,"id":"伪造ID"}');
  const mock = { ...importer.createQuoteDraft(), name: '演示', isDemo: true,
    tiers: [{ minQty: 1, unitPrice: 9.9, leadTimeDays: 10, note: '' }] };
  const next = importer.applyQuoteImport(mock, parsed, '自有产品', '资料');
  assert.notEqual(next.id, mock.id); assert.equal(next.enabled, false); assert.equal(next.tiers[0].unitPrice, null);
});
test('识别到不同产品会另起草稿，不沿用上一款的价格或费用', () => {
  const current = { ...importer.createQuoteDraft(), name: '原产品',
    tiers: [{ minQty: 100, unitPrice: 10, leadTimeDays: 20, note: '' }],
    addons: [{ id: 'old', label: '上一款费用', priceDelta: 200, note: '' }] };
  const result = importer.parseQuoteImport('{"name":"另一款产品"}');
  const next = importer.applyQuoteImport(current, result, '另一款产品', '资料');
  assert.notEqual(next.id, current.id); assert.equal(next.tiers[0].unitPrice, null); assert.equal(next.addons.length, 0);
});
test('错误JSON、无效金额、空结果及超量输出都不会填入', () => {
  for (const raw of ['not json', '{}', '{"tiers":[{"minQty":1,"unitPrice":-5,"leadTimeDays":null}]}']) {
    assert.throws(() => importer.parseQuoteImport(raw));
  }
  const result = importer.parseQuoteImport('```json\n{"name":"卫衣"}\n```');
  assert.equal(result.name, '卫衣');
});
test('文字文件正确读取UTF8，拒绝伪装文件及超限内容', async () => {
  const bytes = new TextEncoder().encode(source);
  const file = { name: '报价.txt', size: bytes.length, arrayBuffer: async () => bytes.buffer };
  assert.equal(await importer.readQuoteTextFile(file), source);
  await assert.rejects(importer.readQuoteTextFile({ ...file, name: '报价.pdf' }), /TXT/u);
  await assert.rejects(importer.readQuoteTextFile({ ...file, size: 200001 }), /200KB/u);
  await assert.rejects(importer.readQuoteTextFile({ ...file, arrayBuffer: async () => new TextEncoder().encode('a'.repeat(24001)).buffer }), /24000/u);
});
test('历史参考都有来源，保留料号差异和单据范围而非建立统一价目表', () => {
  assert.equal(importer.QUOTE_REFERENCES.length, 6);
  assert.ok(importer.QUOTE_REFERENCE_URL.includes('GBhmdfTATodyIuxcgo4cEE6EnPc'));
  assert.match(importer.QUOTE_REFERENCES.find(item => item.id === 'fabric-133').text, /不能用于122-TH71/u);
});
