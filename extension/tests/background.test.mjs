import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

const source = await readFile(new URL('../background.js', import.meta.url), 'utf8');
const waSender = { id: 'test-extension', tab: { id: 7, url: 'https://web.whatsapp.com/' } };
const popupSender = { id: 'test-extension' };
function harness(saved = {}) {
  const storage = { ...saved };
  let listener;
  let uploads = 0;
  let failNext = false;
  let hangNext = false;
  const tabCalls = [];
  const chrome = {
    storage: { local: {
      async get(keys) {
        if (keys === null) return { ...storage };
        const list = typeof keys === 'string' ? [keys] : keys;
        return Object.fromEntries(list.filter(key => key in storage).map(key => [key, storage[key]]));
      },
      async set(value) { Object.assign(storage, value); },
      async remove(keys) { for (const key of keys) delete storage[key]; },
    } },
    action: { async setBadgeText() {}, async setBadgeBackgroundColor() {} },
    tabs: {
      async query(query) { return query.active || query.url === 'https://web.whatsapp.com/*' ? [{ id: 7, url: waSender.tab.url }]
        : [{ id: 8, url: 'https://next-cloud.feishu.link/app/app_test' }]; },
      async sendMessage(id, message) {
        tabCalls.push({ id, message });
        if (message.type === 'GET_CURRENT') return { ok: true, snapshot: { conversationName: '客户A' } };
        if (message.type === 'CHECK_COLLECT') return { ok: true, enabled: true };
        if (message.type !== 'APP_INGEST') return { ok: true };
        uploads += 1;
        if (hangNext) { hangNext = false; return new Promise(() => {}); }
        if (failNext) { failNext = false; return { ok: false, error: '测试上传失败' }; }
        return { ok: true, duplicate: uploads > 1, newCount: 1, editedCount: 0, messageCount: 1, revision: 1 };
      },
      async create() {},
      async update() {},
    },
    runtime: { id: 'test-extension', getManifest: () => ({ version: '0.3.0' }), onMessage: { addListener(fn) { listener = fn; } } },
  };
  runInNewContext(source, { chrome, crypto: webcrypto, TextEncoder, URL,
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 50)), clearTimeout,
    WA_FEISHU_CONFIG: { appUrl: 'https://next-cloud.feishu.link/app/app_test' }, importScripts() {} });
  return {
    storage, tabCalls, send: (message, sender = popupSender) => new Promise(resolve => listener(message, sender, resolve)),
    uploads: () => uploads, failNext: () => { failNext = true; }, hangNext: () => { hangNext = true; },
  };
}
async function capture(h, text = '采购1000件', verify = false) {
  return h.send({ type: 'CAPTURE', verify, payload: {
    conversationKey: h.storage.sessionKey, conversationName: '客户A',
    messages: [{ id: 'm1', text, metadata: '客户 09:00' }],
  } }, waSender);
}

test('重复开始使用同一客户标识，扩展重启后自动检查也跳过已确认的消息', async () => {
  const h = harness();
  assert.equal((await h.send({ type: 'START' })).ok, true);
  const key = h.storage.sessionKey;
  assert.equal((await capture(h)).ok, true);
  assert.equal((await capture(h)).duplicate, true);
  assert.equal(h.uploads(), 1);
  await h.send({ type: 'START' });
  assert.equal(h.storage.sessionKey, key);
  const restarted = harness(h.storage);
  assert.equal((await capture(restarted)).duplicate, true);
  assert.equal(restarted.uploads(), 0);
  // Explicit sync checks the server again (e.g. recipient login changed), without forcing AI.
  await capture(restarted, '采购1000件', true);
  assert.equal(restarted.uploads(), 1);
});
test('弹窗侧栏按钮打开 WhatsApp 页内抽屉', async () => {
  const h = harness();
  assert.equal((await h.send({ type: 'OPEN_DOCK' })).ok, true);
  assert.ok(h.tabCalls.some(call => call.id === 7 && call.message.type === 'OPEN_DOCK'));
});
test('暂停与恢复自动同步立即通知采集页面，保存地址不改变模式', async () => {
  const h = harness({ enabled: true, autoFollow: true });
  await h.send({ type: 'SET_AUTO_FOLLOW', autoFollow: false });
  assert.equal(h.storage.enabled, false);
  assert.equal(h.tabCalls.at(-1).message.type, 'SET_CAPTURE_MODE');
  assert.equal(h.tabCalls.at(-1).message.autoFollow, false);
  await h.send({ type: 'SET_AUTO_FOLLOW', autoFollow: true });
  assert.equal(h.tabCalls.at(-1).message.autoFollow, true);
  const before = h.tabCalls.length;
  await h.send({ type: 'SET_AUTO_FOLLOW', autoFollow: true, customAppUrl: 'https://next-cloud.feishu.link/app/customer' });
  assert.equal(h.tabCalls.length, before);
  assert.equal(h.storage.customAppUrl, 'https://next-cloud.feishu.link/app/customer');
});
test('修改内容重新上传，失败的上传不能写入去重缓存', async () => {
  const h = harness();
  await h.send({ type: 'START' });
  await capture(h);
  h.failNext();
  assert.equal((await capture(h, '采购1200件')).ok, false);
  assert.equal((await capture(h, '采购1200件')).ok, true);
  assert.equal(h.uploads(), 3);
  await capture(h, '采购1200件');
  assert.equal(h.uploads(), 3);
});
test('其他标签页不能上传；客户编号区分同名会话', async () => {
  const h = harness();
  await h.send({ type: 'START', customerCode: '001' });
  const first = h.storage.sessionKey;
  const rejected = await h.send({ type: 'CAPTURE', payload: {} }, {
    id: 'test-extension', tab: { id: 9, url: waSender.tab.url },
  });
  assert.equal(rejected.ok, false);
  await h.send({ type: 'START', customerCode: '002' });
  assert.notEqual(h.storage.sessionKey, first);
});
test('沟通台永不响应时释放上传队列，下一次新消息能继续同步', async () => {
  const h = harness();
  await h.send({ type: 'START' });
  h.hangNext();
  const timedOut = await capture(h);
  assert.equal(timedOut.ok, false);
  assert.match(timedOut.error, /超时/);
  assert.equal((await capture(h, '采购1200件')).ok, true);
  assert.equal(h.uploads(), 2);
});

test('扩展后台休眠重启后仍返回最近一次后台报价规则', async () => {
  const h = harness();
  const state = { workspace: { knowledgeMode: 'enterprise',
    quoteRules: [{ id: 'team-rule', name: '团队规则', enabled: true }] } };
  await h.send({ type: 'APP_STATE_UPDATE', state },
    { id: 'test-extension', tab: { id: 8, url: 'https://next-cloud.feishu.link/app/app_test' } });
  assert.deepEqual(h.storage.latestAppState, state);
  const restarted = harness(h.storage);
  const dock = await restarted.send({ type: 'GET_DOCK_STATE' });
  assert.deepEqual(dock.state, state);
});

test('只有配套应用能读取带版本和实际采集状态的健康信息', async () => {
  const h = harness();
  await h.send({ type: 'START' });
  const result = await h.send({ type: 'GET_HEALTH' }, {
    id: 'test-extension', tab: { id: 8, url: 'https://next-cloud.feishu.link/app/app_test' },
  });
  assert.equal(result.health.version, '0.3.0');
  assert.equal(result.health.enabled, true);
  assert.equal((await h.send({ type: 'GET_HEALTH' })).ok, false);
});
test('WAWebCollections内存引擎自动跟随：无需手动点击开始即可按JID自动切换并同步会话', async () => {
  const h = harness();
  const first = await h.send({
    type: 'AUTO_CAPTURE',
    snapshot: {
      engine: 'WAWebCollections',
      chatId: '139561405538529@lid',
      conversationName: 'Liam Carter',
      messages: [{ id: 'wamid-1', text: 'Need 300 hoodies FOB price', metadata: 'Liam 10:00', direction: 'in' }],
    },
  }, waSender);
  assert.equal(first.ok, true);
  const firstKey = h.storage.sessionKey;
  assert.equal(h.storage.boundTitle, 'Liam Carter');

  // Switch to another customer with the same display name but different WhatsApp LID
  const second = await h.send({
    type: 'AUTO_CAPTURE',
    snapshot: {
      engine: 'WAWebCollections',
      chatId: '998877665544332@lid',
      conversationName: 'Liam Carter',
      messages: [{ id: 'wamid-2', text: 'Another Liam inquiry', metadata: 'Liam 10:05', direction: 'in' }],
    },
  }, waSender);
  assert.equal(second.ok, true);
  assert.notEqual(h.storage.sessionKey, firstKey);
  assert.equal(h.uploads(), 2);
});
