import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import { parseHTML } from 'linkedom';
import ts from 'typescript';
import React, { act } from 'react';

const require = createRequire(import.meta.url);
const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
globalThis.window = window;
globalThis.document = window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import('react-dom/client');
function load(file, deps = {}) {
  const context = { exports: {}, require: key => deps[key] || require(key), Date, Error, crypto, AbortController, TextDecoder, Uint8Array, setTimeout, clearTimeout };
  runInNewContext(ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, context);
  return context.exports;
}
const schema = load('../shared/api.interface.ts');
const calculator = load('../shared/quote-calculator.ts');
const importer = load('../shared/quote-import.ts', { './api.interface': schema });
let aiOutput = '{}'; let aiRequest;
const ai = { capabilityClient: { load(id) { return { callStream(action, params) {
  aiRequest = { id, action, params };
  return (async function* () { yield { content: aiOutput }; })();
} }; } } };
const stream = load('../client/src/utils/capability-stream.ts', {
  '@lark-apaas/client-toolkit/logger': { logger: { warn() {} } },
});
const ui = {
  '@/components/ui/button': { Button: ({ children, variant: _variant, size: _size, ...props }) => React.createElement('button', props, children) },
  '@/components/ui/input': { Input: props => React.createElement('input', props) },
  '@/components/ui/textarea': { Textarea: props => React.createElement('textarea', props) },
  '@shared/quote-import': importer, '@lark-apaas/client-toolkit': ai, '@/utils/capability-stream': stream,
  '@shared/api.interface': schema, '@shared/quote-calculator': calculator,
};
const options = load('../client/src/pages/captures/QuoteRuleOptions.tsx', ui);
const editor = load('../client/src/pages/captures/QuoteRuleEditor.tsx', { ...ui, './QuoteRuleOptions': options });
const assistant = load('../client/src/pages/captures/QuoteSourceAssistant.tsx', ui);
const { QuoteCenterPanel } = load('../client/src/pages/captures/QuoteCenterPanel.tsx', { ...ui, './QuoteRuleEditor': editor, './QuoteSourceAssistant': assistant });
const value = schema.quoteRuleSchema.parse({ id: 'customer', name: '自有规则', categoryCode: 'custom', enabled: false,
  tiers: [{ minQty: 1, unitPrice: null, leadTimeDays: null }], tradeTermDeltas: {} });
const workspace = { quoteRules: [value], historicalQuotes: [], updatedAt: '' };
const button = text => [...document.querySelectorAll('button')].find(item => item.textContent.includes(text));

test('保存等待服务端结果，失败显示原因并保留草稿', async () => {
  let rejectSave;
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(QuoteCenterPanel, {
    workspace, saving: false, onSaveWorkspace: () => new Promise((_, reject) => { rejectSave = reject; }),
  })));
  await act(async () => button('保存草稿').click());
  assert.doesNotMatch(document.body.textContent, /报价规则已保存/u);
  await act(async () => rejectSave(new Error('共享配置已被其他同事修改，请刷新后再保存')));
  assert.match(document.body.textContent, /共享配置已被其他同事修改/u);
  assert.equal(document.querySelector('input:not([type="file"])').value, '自有规则');
  await act(async () => root.unmount());
});
test('手动新建只产生空白草稿，未确认保存前不写数据库', async () => {
  let saved;
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(QuoteCenterPanel, {
    workspace, saving: false, onSaveWorkspace: async next => { saved = next; return next; },
  })));
  await act(async () => button('手动新建').click());
  assert.equal(saved, undefined);
  assert.equal(document.querySelector('[aria-label="档位1单价"]').value, '');
  assert.equal(document.querySelector('[aria-label="规则状态"]').value, 'draft');
  assert.ok(button('保存草稿'));
  await act(async () => root.unmount());
});
test('用户在界面切换整单计价，保存的配置会实际改变核价结果', async () => {
  let saved;
  const configured = schema.quoteRuleSchema.parse({ ...value, enabled: true,
    tiers: [{ minQty: 1, unitPrice: 10, leadTimeDays: 10 }],
    addons: [{ id: 'setup', label: '版费', priceDelta: 400, pricingBasis: 'perUnit' }] });
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(QuoteCenterPanel, {
    workspace: { ...workspace, quoteRules: [configured] }, saving: false,
    onSaveWorkspace: async next => { saved = next; return next; },
  })));
  const basis = [...document.querySelectorAll('select')].find(item => item.textContent.includes('整单计费'));
  await act(async () => {
    for (const option of basis.options) option.selected = option.value === 'perOrder';
    basis.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await act(async () => button('保存并启用').click());
  assert.equal(saved.quoteRules[0].addons[0].pricingBasis, 'perOrder');
  assert.equal(calculator.calculateQuickQuote(saved.quoteRules[0], 50, 'EXW', ['setup']).totalAmount, 900);
  assert.match(document.body.textContent, /报价规则已保存/u);
  await act(async () => root.unmount());
});

test('默认页面收起演示与高级设置，可选历史参考并由AI填入草稿', async () => {
  let saved;
  aiOutput = JSON.stringify({ name: '洗水卫衣', internalReference: '历史订单参考，不含当前售价',
    tiers: [{ minQty: 168, unitPrice: 39, leadTimeDays: 10 }] });
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(QuoteCenterPanel, {
    workspace: { ...workspace, quoteRules: [{ ...value, isDemo: true }] }, saving: false,
    onSaveWorkspace: async next => { saved = next; return next; },
  })));
  assert.equal(document.querySelector('[aria-label="档位1单价"]'), null);
  assert.ok([...document.querySelectorAll('details')].every(item => !item.open));
  const select = document.querySelector('[aria-label="选择历史参考"]');
  await act(async () => {
    for (const option of select.querySelectorAll('option')) option.selected = false;
    select.querySelector('option[value="washed-hoodie"]').selected = true;
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.ok(document.querySelector('[aria-label="移除参考洗水卫衣"]'), document.body.textContent);
  await act(async () => button('AI生成报价草稿').click());
  assert.equal(aiRequest.id, 'quote-rule-import'); assert.equal(aiRequest.action, 'textGenerate');
  assert.ok(aiRequest.params.sourceText.includes('历史订单13413'));
  assert.equal(document.querySelector('[aria-label="档位1单价"]').value, '');
  assert.equal(saved, undefined);
  assert.match(document.body.textContent, /已填入草稿/u);
  await act(async () => button('保存草稿').click());
  assert.equal(saved.quoteRules[0].enabled, false);
  assert.equal(saved.quoteRules[0].isDemo, false);
  assert.equal(saved.quoteRules[0].tiers[0].unitPrice, null);
  assert.ok(saved.quoteRules[0].sourceText.includes('GBhmdfTATodyIuxcgo4cEE6EnPc'));
  await act(async () => root.unmount());
});

test('上传文字资料后AI实际填写价格表，未保存前不改服务端规则', async () => {
  let saved;
  aiOutput = JSON.stringify({ name: '客户确认上衣', currency: 'CNY', moq: 50,
    tiers: [{ minQty: 50, unitPrice: 80, leadTimeDays: 20 }],
    addons: [{ id: 'setup', label: '开版费', priceDelta: 400, pricingBasis: 'perOrder' }] });
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(QuoteCenterPanel, {
    workspace: { ...workspace, quoteRules: [] }, saving: false,
    onSaveWorkspace: async next => { saved = next; return next; },
  })));
  const bytes = new TextEncoder().encode('客户确认上衣，CNY报价，50件每件80元，大货20天，开版整单400元。');
  const fileInput = document.querySelector('[aria-label="上传报价文字资料"]');
  Object.defineProperty(fileInput, 'files', { configurable: true, value: [{
    name: '客户报价.txt', size: bytes.length, arrayBuffer: async () => bytes.buffer,
  }] });
  await act(async () => fileInput.dispatchEvent(new window.Event('change', { bubbles: true })));
  await act(async () => button('AI生成报价草稿').click());
  assert.equal(document.querySelector('[aria-label="档位1单价"]').value, '80');
  assert.equal(document.querySelector('[aria-label="规则状态"]').value, 'draft');
  assert.equal(saved, undefined);
  await act(async () => button('保存草稿').click());
  assert.equal(saved.quoteRules[0].sourceName, '客户报价.txt');
  assert.equal(saved.quoteRules[0].tiers[0].unitPrice, 80);
  assert.equal(saved.quoteRules[0].addons[0].pricingBasis, 'perOrder');
  await act(async () => root.unmount());
});
