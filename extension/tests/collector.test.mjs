import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { parseHTML } from 'linkedom';

const context = { TextEncoder };
runInNewContext(await readFile(new URL('../collector-core.js', import.meta.url), 'utf8'), context);
const { collect, fingerprint } = context.WaCollector;
const message = (id, text) => `<div role="row"><div data-id="${id}"><span aria-hidden="true">已读</span><div data-pre-plain-text="[09:00, 2026/10/27] 客户: "><span class="selectable-text">${text}</span></div><span>09:00</span></div></div>`;
function documentFor(contents) {
  return parseHTML(`<html><body><aside>${message('sidebar', '不应读取的侧边栏')}</aside><div id="main"><header>测试客户</header>${contents}<footer><div contenteditable="true">不应上传的输入草稿</div></footer></div></body></html>`).document;
}

test('只读取当前会话消息，排除侧边栏、状态和输入草稿', () => {
  const result = collect(documentFor(message('m1', '希望采购1000件T恤')));
  assert.equal(result.conversationName, '测试客户');
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].text, '希望采购1000件T恤');
  assert.match(result.messages[0].metadata, /客户/);
});
test('保留内嵌链接文本和表情，按消息ID去重', () => {
  const markup = message('m1', '订单<a>123</a><img alt="😊">');
  const result = collect(documentFor(markup + markup));
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].text, '订单123😊');
});
test('相同原文具有相同指纹，编辑后的文本触发新快照', () => {
  const first = collect(documentFor(message('m1', '数量1000')));
  const duplicate = collect(documentFor(message('m1', '数量1000')));
  const edited = collect(documentFor(message('m1', '数量2000')));
  assert.equal(fingerprint(first), fingerprint(duplicate));
  assert.notEqual(fingerprint(first), fingerprint(edited));
});
test('无聊天或无文本时明确拒绝，不上传整个网页', () => {
  assert.throws(() => collect(parseHTML('<body>登录页面</body>').document), /登录/);
  assert.throws(() => collect(documentFor('<img alt="图片消息">')), /没有可采集/);
});
test('已读/时间格式等元数据变化不触发新上传，同文不同ID可以区分', () => {
  const original = collect(documentFor(message('m1', '已确认')));
  const changedMetadata = JSON.parse(JSON.stringify(original));
  changedMetadata.messages[0].metadata = '发送人 · 昨天 · 已读';
  assert.equal(fingerprint(original), fingerprint(changedMetadata));
  changedMetadata.messages[0].id = 'm2';
  assert.notEqual(fingerprint(original), fingerprint(changedMetadata));
});
test('批量采集最多保留最近200条消息', () => {
  const result = collect(documentFor(Array.from({ length: 220 }, (_, index) => message(`m${index}`, `消息${index}`)).join('')));
  assert.equal(result.messages.length, 200);
  assert.equal(result.messages[0].id, 'm20');
  assert.equal(result.messages[199].id, 'm219');
});
test('头像字母和在线状态不会误当成客户名称', () => {
  const doc = documentFor(message('m1', 'T恤多少件起可以定制？'));
  doc.querySelector('#main header').innerHTML = '<div aria-label="个人主页详情">C</div>'
    + '<div data-testid="conversation-info-header"><div>cc2</div><div>最后上线时间：今天凌晨12:32</div></div>';
  assert.equal(collect(doc).conversationName, 'cc2');
});
test('最新长消息超限时明确提示，其他新消息仍然可采集', () => {
  const result = collect(documentFor(message('a','新信息') + message('b','很'.repeat(5001))));
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].text, '新信息');
  assert.match(result.warning, /长消息/);
});
test('发送方向不把我方信息当成客户来信', () => {
  const out = message('a','我们需要确认工厂起订量').replace('<span aria-hidden="true">已读</span>', '<span data-icon="tail-out"></span>');
  const incoming = message('b','想定制T恤').replace('客户:', '客户B:').replace('<span aria-hidden="true">已读</span>', '<span data-icon="tail-in"></span>');
  const result = collect(documentFor(out + incoming));
  assert.equal(result.messages[0].direction, 'out');
  assert.equal(result.messages[1].direction, 'in');
});
