import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../wa-main-hook.js', import.meta.url), 'utf8');

function message(index, text) {
  return {
    id: { _serialized: `true_${index}@c.us_ABC`, fromMe: false },
    t: 1_790_000_000 + index,
    type: 'chat',
    body: text,
    serialize() { return this; },
  };
}

function harness(messages) {
  const posted = [];
  let messageListener;
  const chat = {
    id: { _serialized: '8613800000000@c.us' },
    name: '长消息客户',
    t: Date.now(),
    msgs: { getModelsArray: () => messages },
  };
  const collections = {
    Chat: { getModelsArray: () => [chat] },
    Msg: {},
  };
  const window = {
    location: { origin: 'https://web.whatsapp.com' },
    require: (name) => name === 'WAWebCollections' ? collections : null,
    addEventListener: (type, listener) => {
      if (type === 'message') messageListener = listener;
    },
    postMessage: (payload) => posted.push(payload),
  };
  runInNewContext(source, {
    window,
    document: { addEventListener() {} },
    setInterval() {},
    setTimeout: (callback) => setTimeout(callback, 0),
    clearTimeout,
    Intl,
    Date,
    String,
    Number,
    Array,
    Boolean,
    TextEncoder,
  });
  return {
    posted,
    start() {
      messageListener({
        source: window,
        origin: window.location.origin,
        data: {
          channel: 'wa-feishu-main-store-v1',
          type: 'WA_ARCHIVE_SCAN_REQUEST',
          includeGroups: false,
        },
      });
    },
  };
}

async function waitForFinished(posted) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (posted.some((item) => item.type === 'WA_ARCHIVE_SCAN_FINISHED')) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('归档扫描未结束');
}

test('归档同时按300条和90000字切批，避免服务端拒绝长文本', async () => {
  const h = harness(Array.from(
    { length: 40 },
    (_, index) => message(index, `消息${index}：${'详'.repeat(3990)}`),
  ));
  h.start();
  await waitForFinished(h.posted);
  const batches = h.posted
    .filter((item) => item.type === 'WA_ARCHIVE_SNAPSHOT')
    .map((item) => item.snapshot.messages);
  assert.equal(batches.length, 2);
  assert.ok(batches.every((batch) => batch.length <= 300));
  assert.ok(batches.every((batch) =>
    batch.reduce((total, item) => total + item.text.length, 0) <= 90000));
  assert.equal(batches.flat().length, 40);
});

test('归档扫描按联系人报告完成进度', async () => {
  const h = harness(Array.from(
    { length: 3 },
    (_, index) => message(index, `消息${index}`),
  ));
  h.start();
  await waitForFinished(h.posted);
  const finished = h.posted.find((item) => item.type === 'WA_ARCHIVE_SCAN_FINISHED');
  assert.equal(finished.stopped, false);
  assert.equal(finished.processed, 1);
  assert.equal(finished.total, 1);
});
