import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const fields = [
  ['归档标识', 1], ['联系人', 1], ['账号', 1], ['归属用户', 1],
  ['会话类型', 1], ['消息数', 2], ['首条消息时间', 5],
  ['最近消息时间', 5], ['最近归档时间', 5], ['同步时间', 5], ['聊天文档', 1],
].map(([field_name, type]) => ({ field_name, type }));

async function fixture(options = {}) {
  const crypto = await import('node:crypto');
  const context = {
    exports: {}, Date, URL, Map, Promise,
    process: { env: { FEISHU_ARCHIVE_FOLDER_TOKEN: 'customer-folder' } },
    require: (name) => name === 'node:crypto' ? crypto : name === '@nestjs/common'
      ? { Injectable: () => (value) => value } : {},
  };
  const source = readFileSync(new URL('../server/modules/archive/archive-collaboration.service.ts', import.meta.url), 'utf8');
  runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true },
  }).outputText, context);
  const calls = [];
  const rows = new Map();
  const conversation = {
    displayName: '客户甲', accountLabel: '销售甲', isGroup: false, messageCount: 2,
    firstMessageAt: new Date('2026-11-01T01:00:00Z'),
    lastMessageAt: new Date('2026-11-02T01:00:00Z'),
    lastSyncAt: new Date('2026-11-03T01:00:00Z'),
  };
  const archive = {
    conversation: async (userId) => {
      if (userId === 'other') throw new Error('无权访问');
      return conversation;
    },
    exportLines: async function* () {
      for (let index = 0; index < (options.messageCount || 2); index++) {
        yield JSON.stringify({ sentAt: '2026-11-02T01:00:00Z', direction: index % 2 ? 'unknown' : 'out', messageType: 'chat', body: '原始消息正文' });
      }
    },
  };
  const bitable = {
    resolveConfig: () => ({ appToken: 'existing-base' }),
    status: () => ({ configured: true, baseUrl: 'https://customer.feishu.cn/base/existing-base' }),
    request: async (_workspace, path, init) => {
      calls.push({ path, ...init, body: init.body && JSON.parse(init.body) });
      if (path.includes('/fields?')) return { items: options.badSchema ? [] : fields };
      if (path.includes('/tables?')) return { items: options.missingTable ? [] : [{ name: '聊天目录', table_id: 'tbl-directory' }] };
      if (path.endsWith('/tables')) return { table_id: 'tbl-created-in-existing-base' };
      if (path.endsWith('/documents')) return { document: { document_id: 'doc-created' } };
      if (path.endsWith('/children')) {
        if (options.failWrite) throw new Error('写入中断');
        return {};
      }
      throw new Error(`Unexpected request: ${path}`);
    },
    syncDirectoryRecord: async (_workspace, tableId, id, data) => {
      if (options.failDirectory) throw new Error('同步失败');
      rows.set(id, { tableId, ...data });
      return 'rec-directory';
    },
  };
  const service = new context.exports.ArchiveCollaborationService(archive, { getWorkspace: async () => ({}) }, bitable);
  return { service, calls, rows, context };
}

test('重复同步仅更新同一目录行，不上传消息正文、不改客户表或报价表', async () => {
  const { service, calls, rows } = await fixture();
  await service.sync('owner', 'conversation');
  await service.sync('owner', 'conversation');
  assert.equal(rows.size, 1);
  const row = [...rows.values()][0];
  assert.equal(row['消息数'], 2);
  assert.equal(row['联系人'], '客户甲');
  assert.equal(JSON.stringify(row).includes('原始消息正文'), false);
  assert.equal(calls.some((call) => call.method !== 'GET'), false);
});

test('无权访问联系人时，不访问 Base 或创建文档', async () => {
  const { service, calls } = await fixture();
  await assert.rejects(service.sync('other', 'conversation'), /无权访问/);
  await assert.rejects(service.createDocument('other', 'conversation'), /无权访问/);
  assert.equal(calls.length, 0);
});

test('缺少目录时只在现有 Base 内建子表，后续复用同一子表', async () => {
  const { service, calls } = await fixture({ missingTable: true });
  await service.sync('owner', 'conversation');
  await service.sync('owner', 'conversation');
  const writes = calls.filter((call) => call.method === 'POST');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, '/open-apis/bitable/v1/apps/existing-base/tables');
  assert.equal(writes[0].body.table.name, '聊天目录');
});

test('同名子表字段不匹配时明确失败，不新增第二张目录表', async () => {
  const { service, calls, rows } = await fixture({ badSchema: true });
  await assert.rejects(service.sync('owner', 'conversation'), /字段不匹配/);
  assert.equal(rows.size, 0);
  assert.equal(calls.some((call) => call.method === 'POST'), false);
});

test('文档分批最多50块并保留未知方向，链接写入同一目录', async () => {
  const { service, calls, rows } = await fixture({ messageCount: 30 });
  const result = await service.createDocument('owner', 'conversation');
  assert.equal(result.complete, true);
  assert.equal(result.directorySynced, true);
  const batches = calls.filter((call) => call.path.endsWith('/children'));
  assert.equal(batches.length, 2);
  assert.ok(batches.every((call) => call.body.children.length <= 50));
  assert.ok(JSON.stringify(batches).includes('方向未知'));
  assert.equal([...rows.values()][0]['聊天文档'], result.url);
  assert.equal(calls.find((call) => call.path.endsWith('/documents')).body.folder_token, 'customer-folder');
});

test('文档写入中断不报成功，不把不完整文档链接写入目录', async () => {
  const { service, rows } = await fixture({ failWrite: true });
  const result = await service.createDocument('owner', 'conversation');
  assert.equal(result.complete, false);
  assert.equal(result.directorySynced, false);
  assert.equal(rows.size, 0);
  assert.ok(result.url.includes('/docx/'));
});

test('文档完成但目录失败时返回可访问链接及真实的部分成功状态', async () => {
  const { service } = await fixture({ failDirectory: true });
  const result = await service.createDocument('owner', 'conversation');
  assert.equal(result.complete, true);
  assert.equal(result.directorySynced, false);
});

test('未配置客户文件夹或内容超过上限时，不创建云端文档', async () => {
  const first = await fixture();
  first.context.process.env.FEISHU_ARCHIVE_FOLDER_TOKEN = '';
  await assert.rejects(first.service.createDocument('owner', 'conversation'), /文件夹/);
  assert.equal(first.calls.length, 0);
  const second = await fixture({ messageCount: 1000 });
  await assert.rejects(second.service.createDocument('owner', 'conversation'), /导出上限/);
  assert.equal(second.calls.length, 0);
});
