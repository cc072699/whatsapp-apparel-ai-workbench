import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
async function load(file, dependencies) {
  const code = ts.transpileModule(await readFile(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = { exports: {}, setTimeout, clearTimeout, require: key => dependencies[key] };
  runInNewContext(code, context); return context.exports;
}
const collector = await load('../client/src/utils/capability-stream.ts', {
  '@lark-apaas/client-toolkit/logger': { logger: { warn() {} } },
});
const { runParallelSalesStreams } = await load('../client/src/utils/sales-streams.ts', { './capability-stream': collector });
const stream = (field, value) => ({ async *[Symbol.asyncIterator]() { yield { [field]: value }; } });
test('分析阻塞时回复先产出，两路模型不串行等待', async () => {
  let unblock;
  const gate = new Promise(resolve => { unblock = resolve; });
  const starts = [];
  let sawReply = false;
  const job = runParallelSalesStreams({
    reply: () => { starts.push('reply'); return stream('content', '回复草稿'); },
    analysis: () => { starts.push('analysis'); return { async *[Symbol.asyncIterator]() { await gate; yield { summary: '分析' }; } }; },
  }, new AbortController().signal, '', progress => {
    if (progress.replyFinished && !progress.analysisFinished) { sawReply = true; unblock(); }
  });
  const result = await job;
  assert.deepEqual(starts, ['reply', 'analysis']);
  assert.ok(sawReply); assert.equal(result.reply, '回复草稿'); assert.equal(result.analysis, '分析');
  assert.equal(result.error, undefined);
});
test('一侧失败保留已完成回复；复用旧摘要不重复调用分析', async () => {
  const result = await runParallelSalesStreams({
    analysis: () => { throw new Error('分析不可用'); }, reply: () => stream('content', '已完成草稿'),
  }, new AbortController().signal, '', () => {});
  assert.equal(result.reply, '已完成草稿'); assert.equal(result.replyFinished, true);
  assert.match(result.error.message, /分析不可用/);
  const reused = await runParallelSalesStreams({
    analysis: () => { throw new Error('不应调用'); }, reply: () => stream('content', '新草稿'),
  }, new AbortController().signal, '已有摘要', () => {});
  assert.equal(reused.analysis, '已有摘要'); assert.equal(reused.error, undefined);
});
test('新消息取消旧流时保留部分文本且快速结束', async () => {
  const control = new AbortController();
  const stalled = { async *[Symbol.asyncIterator]() { yield { content: '部分草稿' }; await new Promise(() => {}); } };
  const job = runParallelSalesStreams({
    reply: () => stalled,
    analysis: () => ({ [Symbol.asyncIterator]() { return { next: () => new Promise(() => {}) }; } }),
  }, control.signal, '', progress => { if (progress.reply) control.abort('newer-version'); });
  const result = await job;
  assert.equal(result.reply, '部分草稿'); assert.equal(result.replyFinished, false); assert.ok(result.error);
});
