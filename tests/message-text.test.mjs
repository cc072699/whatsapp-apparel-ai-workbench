import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

function load(file, dependencies = {}) {
  const context = { exports: {}, require: key => {
    if (!(key in dependencies)) throw new Error(`Unexpected dependency ${key}`);
    return dependencies[key];
  }, URL, Error, Map, Set };
  runInNewContext(ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context);
  return context.exports;
}

const text = load('../shared/message-text.ts');
const merge = load('../shared/message-merge.ts', { './message-text': text });

// 约 750 字符的 base64 片段（含 + / =），模拟插件把图片媒体当成正文上报。
const base64Image = 'iVBORw0KGgoAAAANSUhEUgAAASwAAAEsCAYAAAB5fY51+/8='.repeat(16);

test('图片 base64 正文替换为图片占位符', () => {
  assert.ok(base64Image.length >= 512);
  assert.equal(text.sanitizeMessageBody(base64Image, 'image'), '[图片]');
});

test('data URL 按媒体类型替换，不依赖上报的消息类型', () => {
  const dataUrl = `data:image/jpeg;base64,${base64Image}`;
  assert.equal(text.sanitizeMessageBody(dataUrl, 'image'), '[图片]');
  assert.equal(text.sanitizeMessageBody(dataUrl, 'chat'), '[图片]');
  assert.equal(text.sanitizeMessageBody(`data:application/pdf;base64,${base64Image}`, 'chat'), '[文件]');
  assert.equal(text.sanitizeMessageBody('blob:https://web.whatsapp.com/6b5d1c1a-1111-2222', 'video'), '[视频]');
});

test('真实图注和普通长文本保持原文，不被误判成编码', () => {
  const caption = '这款面料请改成浅灰色，不要麻灰。';
  assert.equal(text.sanitizeMessageBody(caption, 'image'), caption);
  const paragraph = ('Please confirm the fabric weight and delivery time for this order. ').repeat(12).trim();
  assert.ok(paragraph.length > 512);
  assert.equal(text.sanitizeMessageBody(paragraph, 'chat'), paragraph);
  const chinese = '客户要求十月十五日前出货，先确认面辅料到厂时间，再安排产前样。'.repeat(20);
  assert.equal(text.sanitizeMessageBody(chinese, 'chat'), chinese);
});

test('媒体消息的长图注截断，空媒体给出占位符', () => {
  const longCaption = '改款要求：'.repeat(80);
  assert.equal(text.sanitizeMessageBody(longCaption, 'image').length, 200);
  assert.equal(text.sanitizeMessageBody('', 'document'), '[文件]');
  assert.equal(text.sanitizeMessageBody('   ', 'sticker'), '[贴纸]');
});

test('文本消息里混入的纯编码正文不透传', () => {
  const encoded = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.repeat(30);
  assert.equal(text.sanitizeMessageBody(encoded, 'chat'), '[非文本内容]');
  assert.equal(text.sanitizeMessageBody('下单 300 件，白色', 'chat'), '下单 300 件，白色');
});

test('入库合并时图片编码不会进入聊天记录和变更内容', () => {
  const incoming = [{
    id: 'wa-image-1', metadata: '客户 10:24', text: base64Image, direction: 'in', messageType: 'image',
  }];
  const result = merge.mergeMessages([], incoming);
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].text, '[图片]');
  assert.equal(result.changes[0].text, '[图片]');
  assert.equal(merge.mergeLatestWindow([], incoming).messages[0].text, '[图片]');
});
