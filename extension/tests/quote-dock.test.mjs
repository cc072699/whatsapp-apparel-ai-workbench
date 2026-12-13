import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parseHTML } from 'linkedom';

test('侧边栏接收后台更新即重新核价，规则停用后不保留可填入的旧报价', async () => {
  const { window } = parseHTML('<html><body></body></html>');
  let listener;
  const runtime = { id: 'test', onMessage: { addListener(value) { listener = value; } },
    async sendMessage() { return { enabled: false, autoFollow: false }; } };
  const context = { document: window.document, window, chrome: { runtime },
    MutationObserver: class { observe() {} }, setInterval() {}, setTimeout, clearTimeout,
    WaCollector: { collect() { throw new Error('无聊天'); } } };
  runInNewContext(readFileSync(new URL('../quote-engine.js', import.meta.url), 'utf8'), context);
  runInNewContext(readFileSync(new URL('../whatsapp-content.js', import.meta.url), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  const rule = { id: 'own', name: '自有规则', enabled: true, keywords: [], unit: '件', moq: 1, currency: 'CNY',
    sampleFee: null, sampleLeadDays: null, paymentTerm: '', validityDays: 10,
    tiers: [{ minQty: 1, unitPrice: 10, leadTimeDays: 5 }], addons: [],
    allowedTradeTerms: ['EXW'], tradeTermDeltas: { EXW: 0 } };
  const update = rules => listener({ type: 'DOCK_STATE_UPDATE', state: {
    workspace: { quoteRules: rules, knowledgeMode: 'enterprise' },
  } }, { id: 'test' }, () => {});
  update([rule]);
  window.document.querySelector('[data-tab="quote"]').click();
  const qty = window.document.querySelector('input[type="number"]');
  qty.value = '50'; qty.dispatchEvent(new window.Event('change'));
  assert.match(window.document.body.textContent, /合计 500.00/u);
  update([{ ...rule, tiers: [{ minQty: 1, unitPrice: 20, leadTimeDays: 5 }] }]);
  assert.match(window.document.body.textContent, /合计 1000.00/u);
  assert.match(window.document.querySelector('textarea').value, /1000.00/u);
  update([{ ...rule, enabled: false }]);
  assert.match(window.document.body.textContent, /暂无可用报价规则/u);
  assert.equal([...window.document.querySelectorAll('button')].some(button => button.textContent === '填入当前报价到 WhatsApp'), false);
  update([{ ...rule, isDemo: true }]);
  assert.match(window.document.body.textContent, /暂无可用报价规则/u);
});
