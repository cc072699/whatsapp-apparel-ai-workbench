import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

test('采集转发卡住超时后释放busy状态，手动同步可恢复新信息', async () => {
  let listener;
  let uploads = 0;
  const errors = [];
  const chrome = { runtime: { id: 'test-extension', onMessage: { addListener(fn) { listener = fn; } },
    async sendMessage(message) {
      if (message.type === 'GET_STATUS') return { enabled: true, isBoundTab: true,
        boundTitle: '客户A', sessionKey: 'stable-key', accountLabel: '默认账号', customerCode: '' };
      if (message.type === 'COLLECT_ERROR') errors.push(message.error);
      if (message.type !== 'CAPTURE') return { ok: true };
      uploads += 1;
      if (uploads === 1) return new Promise(() => {});
      return { ok: true, newCount: 1 };
    } } };
  const context = { chrome, document: { body: {}, addEventListener() {} }, window: { addEventListener() {} },
    MutationObserver: class { observe() {} }, setInterval() {},
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 20)), clearTimeout,
    WaCollector: { collect: () => ({ conversationName: '客户A', messages: [{ id: 'm1', metadata: '客户', text: '新询价' }] }),
      fingerprint: () => 'new-message' } };
  runInNewContext(await readFile(new URL('../whatsapp-content.js', import.meta.url), 'utf8'), context);
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(uploads, 1);
  assert.match(errors[0], /超时/);
  const result = await new Promise(resolve => listener({ type: 'SYNC_NOW' }, { id: 'test-extension' }, resolve));
  assert.equal(result.ok, true);
  assert.equal(uploads, 2);
});
