import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const compiled = ts.transpileModule(await readFile(new URL('../../client/src/utils/capability-stream.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const context = { exports: {}, setTimeout, clearTimeout, require: () => ({ logger: { warn() {} } }) };
runInNewContext(compiled, context);
const { collectCapabilityText } = context.exports;

test('AI永久无新chunk时超时退出，随后一轮能正常完成', async () => {
  const stalled = { [Symbol.asyncIterator]() { return { next: () => new Promise(() => {}) }; } };
  await assert.rejects(collectCapabilityText(stalled, 'summary', new AbortController().signal, () => {}, 100, 1000, 10), /超时/);
  const stream = { output: { async *[Symbol.asyncIterator]() { yield { summary: '客户在询价' }; yield { summary: '，起订量待确认' }; } } };
  assert.equal(await collectCapabilityText(stream, 'summary', new AbortController().signal, () => {}, 100, 1000), '客户在询价，起订量待确认');
});
test('收到更新可中止旧分析，不再等旧chunk阻塞最新消息', async () => {
  const control = new AbortController();
  const stream = { [Symbol.asyncIterator]() { return { next: () => new Promise(() => {}) }; } };
  const job = collectCapabilityText(stream, 'content', control.signal, () => {}, 10000, 1000);
  setTimeout(() => control.abort(), 5);
  await assert.rejects(job, /停止旧版本/);
});
test('回复按真实content字段读取，超长输出明确失败', async () => {
  const stream = { async *[Symbol.asyncIterator]() { yield { content: '您好，起订量需要结合款式核实。' }; } };
  await assert.rejects(collectCapabilityText(stream, 'content', new AbortController().signal, () => {}, 100, 3), /过长/);
});

test('联网插件以content字段返回时也能正常读取摘要', async () => {
  const stream = { async *[Symbol.asyncIterator]() { yield { content: '标准来源与适用范围' }; } };
  assert.equal(await collectCapabilityText(stream, 'summary', new AbortController().signal, () => {}, 100, 1000), '标准来源与适用范围');
});
