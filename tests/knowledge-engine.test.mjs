import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
const nativeRequire = createRequire(import.meta.url);
async function load(path, dependencies = {}) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022, experimentalDecorators: true } }).outputText;
  const context = { exports: {}, URL, TextEncoder, Date, require: key => dependencies[key] || nativeRequire(key) };
  runInNewContext(code, context); return context.exports;
}
const engine = await load('../shared/knowledge-engine.ts');
const sales = await load('../shared/sales-knowledge.ts', { './knowledge-engine': engine, './quote-calculator': await load('../shared/quote-calculator.ts') });
const templates = await load('../shared/knowledge-templates.ts');
const schema = await load('../shared/api.interface.ts');
function workspace() { return engine.normalizeKnowledgeState(sales.createDefaultWorkspaceState()); }
function doc(extra = {}) {
  const sourceText = '卫衣颜色确认：客户须确认实物色样后再安排大货，不能用屏幕色承诺零色差。';
  const sourceHash = engine.textHash(sourceText);
  return { id: 'real-doc', title: '客户企业颜色确认政策', docType: 'feishu-docx', url: 'https://example.feishu.cn/docx/RealDocument123',
    category: 'quality', summaryRules: sourceText, enabled: true, updatedAt: new Date().toISOString(),
    sourceKind: 'feishu-sync', sourceText, sourceUrl: 'https://example.feishu.cn/docx/RealDocument123',
    sourceHash, summarySourceHash: sourceHash, reviewStatus: 'approved', ...extra };
}
function qa(extra = {}) {
  return { id: 'approved-qa', title: '颜色确认', question: '可以完全没有色差吗？', similarQuestions: 'Can you guarantee no color difference?',
    category: 'quality', triggerKeywords: '颜色, 色差, color', ruleContent: '按已确认实物色样验收。',
    standardReplyZh: '颜色需要通过实物色样确认。', standardReplyEn: 'Please confirm a physical color swatch.',
    enabled: true, reviewStatus: 'approved', updatedAt: new Date().toISOString(), ...extra };
}
test('旧来源及演示默认不生效，不丢失旧记录', () => {
  const state = workspace(); state.docBindings = [doc({ sourceKind: undefined, reviewStatus: undefined })];
  state.knowledgeItems = [qa({ reviewStatus: undefined })];
  const result = engine.normalizeKnowledgeState(state);
  assert.equal(result.docBindings.length, 1);
  assert.equal(engine.retrieveKnowledge(result, '色差').length, 0);
  assert.equal(state.docBindings[0].reviewStatus, undefined);
});
test('飞书链接必须完整并且不能指向外部主机或脚本', () => {
  for (const url of ['https://example.feishu.cn/wiki/', 'javascript:alert(1)', 'https://feishu.cn.bad.example/docx/abc']) {
    assert.equal(engine.validFeishuDocumentUrl(url), false);
  }
  assert.equal(engine.validFeishuDocumentUrl('https://example.feishu.cn/wiki/abc123'), true);
});
test('原文、来源地址或提要快照变动后必须重新确认', () => {
  assert.equal(engine.documentReady(doc()), true);
  for (const patch of [{ enabled: false }, { isDemo: true }, { sourceText: '被改动原文' },
    { url: 'https://example.feishu.cn/docx/OtherDoc' }, { summarySourceHash: '' }, { reviewStatus: 'draft' }]) {
    assert.equal(engine.documentReady(doc(patch)), false);
  }
});
test('按客户问题检索问答和原文片段，不注入无关文档', () => {
  const state = workspace(); state.docBindings = [doc()]; state.knowledgeItems = [qa()];
  const matches = engine.retrieveKnowledge(state, '可以保证完全没有色差吗？');
  assert.ok(matches.some(match => match.type === 'qa'));
  assert.ok(matches.some(match => match.type === 'document' && match.url.includes('RealDocument')));
  assert.equal(engine.retrieveKnowledge(state, '木质办公桌是否现货？').length, 0);
});
test('关联文档停用后问答也不参与检索；模板不作企业政策', () => {
  const state = workspace(); state.docBindings = [doc({ enabled: false })];
  state.knowledgeItems = [qa({ sourceDocId: 'real-doc' }), qa({ id: 'template', isTemplate: true })];
  assert.equal(engine.retrieveKnowledge(state, '颜色').length, 0);
});
test('最新客户问题优先，历史已回复话题不混入检索词', () => {
  const query = engine.knowledgeQuery([{ text: '5000件价格', direction: 'in' }, { text: '价格稍后确认', direction: 'out' },
    { text: '地址在哪里，可以看厂吗？', direction: 'in' }]);
  assert.equal(query, '地址在哪里，可以看厂吗？');
});
test('联网结果需确认、有来源且未到期，旧记录不会默认被引用', () => {
  const now = Date.now();
  const record = { attachedToReply: true, resultSummary: '标准说明 https://www.iso.org/standard.html', reviewStatus: 'approved', expiresAt: new Date(now + 10000).toISOString() };
  assert.equal(engine.searchRecordReady(record, now), true);
  assert.equal(engine.searchRecordReady({ ...record, reviewStatus: 'draft' }, now), false);
  assert.equal(engine.searchRecordReady({ ...record, resultSummary: '无来源结论' }, now), false);
  assert.equal(engine.searchRecordReady(record, now + 20000), false);
  assert.equal(engine.searchRecordReady({ ...record, expiresAt: undefined }, now), false);
});
test('参考模板24条，默认停用且不伪造企业价格与产能', () => {
  const items = templates.createQaTemplates();
  assert.equal(items.length, 24); assert.equal(new Set(items.map(item => item.id)).size, 24);
  assert.ok(items.every(item => !item.enabled && item.reviewStatus === 'draft' && item.isTemplate));
});
test('1000条短问答可以检索，结果条数和上下文长度有上限', () => {
  const state = workspace(); state.knowledgeItems = Array.from({ length: 1000 }, (_, i) => qa({ id: `qa-${i}`, title: `色差问答${i}` }));
  assert.equal(schema.workspaceStateSchema.safeParse(state).success, true);
  const matches = engine.retrieveKnowledge(state, '色差');
  assert.ok(matches.length <= 8 && matches.reduce((n, item) => n + item.text.length, 0) <= 8500);
});
test('超大工作区明确报错，不静默重置数据', () => {
  const state = workspace(); state.docBindings = Array.from({ length: 12 }, (_, index) => doc({ id: `d-${index}`, sourceText: '中'.repeat(60000) }));
  assert.equal(engine.workspaceWithinLimit(state), false);
  assert.equal(schema.workspaceStateSchema.safeParse(state).success, true);
});
test('演示报价不注入企业政策，无相关知识时明确待核实', () => {
  const prompt = sales.buildDynamicKnowledgePrompt('apparel', workspace(), 'real-customer', [{ id: 'm1', text: '5000件卫衣什么价格', direction: 'in' }]);
  assert.ok(!prompt.includes('阶梯底价'));
  assert.ok(prompt.includes('没有命中已确认'));
});

test('最新问题只在本地推荐检索场景，不把客户对话拼入联网指令', () => {
  const state = workspace();
  const suggested = engine.suggestSearchProfiles(state.webSearchConfig, '这个订单需要GOTS认证证书');
  assert.ok(suggested.some(profile => profile.id === 'certification'));
  state.webSearchConfig.enabled = false;
  assert.equal(engine.suggestSearchProfiles(state.webSearchConfig, '关税多少').length, 0);
});

const mockData = await load('../shared/mock-knowledge-data.ts');
const mockKnowledge = await load('../shared/mock-knowledge.ts', {
  './knowledge-engine': engine, './mock-knowledge-data': mockData,
});
test('预切片可复用，原文或提要改变才重建；片段长度受限', () => {
  const prepared = engine.prepareDocumentIndex(doc({ sourceText: '# 测试\n' + '质量说明'.repeat(500) }));
  assert.ok(prepared.chunks.length > 2);
  assert.ok(prepared.chunks.every(chunk => chunk.text.length <= 750));
  assert.equal(engine.prepareDocumentIndex(prepared), prepared);
  assert.notEqual(engine.prepareDocumentIndex({ ...prepared, sourceText: '新原文' }).indexHash, prepared.indexHash);
  assert.notEqual(engine.prepareDocumentIndex({ ...prepared, summaryRules: '新提要' }).indexHash, prepared.indexHash);
});
test('MOCK资料预索引且幂等载入，正式模式不使用模拟内容', () => {
  const original = workspace(); original.docBindings = [doc()];
  const state = mockKnowledge.withMockKnowledge(original);
  assert.equal(state.knowledgeMode, 'demo');
  assert.ok(state.quoteRules.filter(rule => rule.isDemo).every(rule => !rule.enabled));
  assert.equal(state.docBindings.length, 7);
  assert.ok(schema.workspaceStateSchema.safeParse(state).success);
  assert.ok(engine.workspaceWithinLimit(state));
  const mockDocs = state.docBindings.filter(item => item.isDemo);
  assert.equal(mockDocs.length, 6);
  assert.ok(mockDocs.every(item => item.chunks.length && engine.documentReady(item, 'demo')));
  assert.equal(mockKnowledge.withMockKnowledge(state).docBindings.length, 7);
  assert.equal(engine.retrieveKnowledge({ ...state, knowledgeMode: 'production' }, 'MT240 FOB 500').length, 0);
  assert.ok(engine.retrieveKnowledge(state, 'MT240 FOB 500').length > 0);
  assert.ok(state.docBindings.some(item => item.id === 'real-doc'));
  assert.ok(!engine.retrieveKnowledge(state, '色差').some(item => item.url.includes('RealDocument')));
});
test('中英文问题自动命中已准备资料，关键限制与算例可查', () => {
  const state = mockKnowledge.withMockKnowledge(workspace());
  for (const [question, slug] of [
    ['500件MT240加刺绣包装FOB多少钱', 'pricing'],
    ['Can I get a sample and what is the sampling lead time?', 'sampling'],
    ['Do you have GOTS certification?', 'quality'],
    ['CIF DDP运费怎么计算', 'delivery'],
  ]) {
    const matches = engine.retrieveKnowledge(state, question);
    assert.ok(matches.some(item => item.id.includes(slug)), question);
  }
  const evidence = engine.retrieveKnowledge(state, '500件MT240刺绣包装FOB价格', 12).map(item => item.text).join('\n');
  assert.ok(evidence.includes('5.50'));
  assert.equal(engine.retrieveKnowledge(state, '木质办公桌能安装吗').length, 0);
});
