import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const msgTextSource = await readFile(new URL('../../shared/message-text.ts', import.meta.url), 'utf8');
const msgTextCompiled = ts.transpileModule(msgTextSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const msgTextContext = { exports: {} };
runInNewContext(msgTextCompiled, msgTextContext);

const source = await readFile(new URL('../../shared/message-merge.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const context = {
  exports: {},
  require: (id) => {
    if (String(id).includes('message-text')) return msgTextContext.exports;
    throw new Error(`Unsupported require in test VM: ${id}`);
  },
};
runInNewContext(compiled, context);
const { mergeMessages, mergeLatestWindow, conversationIdentity } = context.exports;
const msg = (id, text = id, metadata = '客户 09:00') => ({ id, text, metadata });
const ids = messages => Array.from(messages, message => message.id);

test('重复开始采集的窗口、局部窗口、元数据变化均不产生新版本', () => {
  const original = [msg('a'), msg('b'), msg('c')];
  for (const incoming of [original, [msg('b')], [msg('b', 'b', '客户 已读 09:00')]]) {
    const result = mergeMessages(original, incoming);
    assert.equal(result.changes.length, 0);
    assert.deepEqual(ids(result.messages), ['a', 'b', 'c']);
  }
});
test('重叠窗口只新增未收录消息；向前翻历史不会丢失已有消息', () => {
  const forward = mergeMessages([msg('b'), msg('c')], [msg('c'), msg('d')]);
  const backward = mergeMessages(forward.messages, [msg('a'), msg('b')]);
  assert.deepEqual(ids(backward.messages), ['a', 'b', 'c', 'd']);
  assert.equal(backward.changes.length, 1);
  assert.equal(mergeMessages(backward.messages, [msg('a'), msg('b')]).changes.length, 0);
});
test('根据两侧或单侧锚点保留局部窗口的消息顺序', () => {
  assert.deepEqual(ids(mergeMessages([msg('a'), msg('d')], [msg('a'), msg('b'), msg('c')]).messages), ['a','b','c','d']);
  assert.deepEqual(ids(mergeMessages([msg('c'), msg('d')], [msg('a'), msg('b'), msg('c')]).messages), ['a','b','c','d']);
});
test('同ID内容修改记录前后差异，相同文字不同ID仍是两条真实消息', () => {
  const original = [msg('a', '数量1000件')];
  const result = mergeMessages(original, [msg('a', '数量1200件'), msg('b', '数量1200件')]);
  assert.equal(result.changes[0].kind, 'edited');
  assert.equal(result.changes[0].previousText, '数量1000件');
  assert.equal(result.changes[1].kind, 'added');
  assert.equal(original[0].text, '数量1000件');
  assert.equal(mergeMessages(result.messages, [msg('a', '数量1200件')]).changes.length, 0);
});
test('重复消息ID只合并一次，持久化后重新读取仍然去重', () => {
  const first = mergeMessages([], [msg('a'), msg('a'), msg('b')]);
  const restored = JSON.parse(JSON.stringify(first.messages));
  assert.equal(first.messages.length, 2);
  assert.equal(mergeMessages(restored, [msg('a'), msg('b')]).changes.length, 0);
});
test('稳定客户身份忽略大小写/多余空格；不同账号和客户编号独立', () => {
  assert.equal(conversationIdentity(' Alice  Smith '), conversationIdentity('alice smith'));
  assert.notEqual(conversationIdentity('Alice', '销售A'), conversationIdentity('Alice', '销售B'));
  assert.notEqual(conversationIdentity('Alice', '销售A', '001'), conversationIdentity('Alice', '销售A', '002'));
  assert.equal(conversationIdentity('改名客户', '销售A', '001'), conversationIdentity('原名客户', '销售A', '001'));
});
test('实时窗口始终排在末尾：旧DOM锚点不会把新消息插到历史中间', () => {
  const stored = [msg('text-a', '你好'), msg('true_1', '旧回复'), msg('text-b', '什么价格'), msg('true_2', '1')];
  const live = [msg('true_1', '旧回复'), msg('true_2', '1'), msg('true_3', '5000件卫衣能做吗'), msg('true_4', '工期多久')];
  const result = mergeLatestWindow(stored, live);
  assert.deepEqual(ids(result.messages).slice(-4), ['true_1', 'true_2', 'true_3', 'true_4']);
  assert.deepEqual(Array.from(result.changes, item => item.id), ['true_3', 'true_4']);
  assert.equal(mergeLatestWindow(result.messages, live).changes.length, 0);
});
test('旧text-快照与实时true_消息同文时不重复计为新消息', () => {
  const result = mergeLatestWindow([msg('text-x', '在吗')], [msg('true_9', '在吗')]);
  assert.deepEqual(ids(result.messages), ['true_9']);
  assert.equal(result.changes.length, 0);
});