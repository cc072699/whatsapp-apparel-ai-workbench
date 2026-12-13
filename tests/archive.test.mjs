import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);

function load(file) {
  const context = { exports: {}, require, Date, URL, TextEncoder };
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  runInNewContext(output, context);
  return context.exports;
}

const schema = load('../shared/api.interface.ts');
const archiveExport = load('../server/modules/archive/archive-export.ts');

function message(index) {
  return {
    id: `true_${index}@c.us_ABC`,
    metadata: `客户 ${index}`,
    text: `第 ${index} 条消息`,
    direction: index % 2 ? 'in' : 'out',
    sentAt: new Date(Date.UTC(2026, 10, 5, 8, index % 60)).toISOString(),
    messageType: index % 5 === 0 ? 'image' : 'chat',
  };
}

test('聊天归档保留真实发送时间和消息类型', () => {
  const parsed = schema.archiveIngestInputSchema.parse({
    schemaVersion: 1,
    source: 'whatsapp-web',
    conversationKey: 'wa-conversation-1',
    conversationName: '客户甲',
    accountLabel: '销售账号',
    remoteJid: '8613800000000@c.us',
    isGroup: false,
    capturedAt: '2026-11-05T08:00:00.000Z',
    messages: [message(1)],
  });
  assert.equal(parsed.messages[0].sentAt, message(1).sentAt);
  assert.equal(parsed.messages[0].messageType, 'chat');
  assert.equal(parsed.remoteJid, '8613800000000@c.us');
});

test('单批归档限制300条且保留去重所需的WhatsApp消息ID', () => {
  const parsed = schema.archiveIngestInputSchema.parse({
    schemaVersion: 1,
    source: 'whatsapp-web',
    conversationKey: 'wa-conversation-2',
    conversationName: '客户乙',
    accountLabel: '销售账号',
    capturedAt: '2026-11-05T08:00:00.000Z',
    messages: Array.from({ length: 300 }, (_, index) => message(index)),
  });
  assert.equal(parsed.messages.length, 300);
  assert.equal(new Set(parsed.messages.map((item) => item.id)).size, 300);
  assert.throws(() => schema.archiveIngestInputSchema.parse({
    schemaVersion: 1,
    source: 'whatsapp-web',
    conversationKey: 'wa-conversation-3',
    conversationName: '客户丙',
    accountLabel: '销售账号',
    capturedAt: '2026-11-05T08:00:00.000Z',
    messages: Array.from({ length: 301 }, (_, index) => message(index)),
  }));
});

test('聊天归档拒绝空消息和超出单批文本上限', () => {
  const base = {
    schemaVersion: 1,
    source: 'whatsapp-web',
    conversationKey: 'wa-conversation-4',
    conversationName: '客户丁',
    accountLabel: '销售账号',
    capturedAt: '2026-11-05T08:00:00.000Z',
  };
  assert.throws(() => schema.archiveIngestInputSchema.parse({
    ...base,
    messages: [],
  }));
  assert.throws(() => schema.archiveIngestInputSchema.parse({
    ...base,
    messages: Array.from({ length: 19 }, (_, index) => ({
      ...message(index),
      text: '长'.repeat(5000),
    })),
  }));
});

test('CSV导出防止聊天正文被表格软件当作公式', () => {
  for (const value of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\t=1', '\r=1']) {
    assert.equal(
      archiveExport.archiveCsvCell(value),
      `"'${value.replace(/"/g, '""')}"`,
    );
  }
  assert.equal(archiveExport.archiveCsvCell('普通"消息'), '"普通""消息"');
});
