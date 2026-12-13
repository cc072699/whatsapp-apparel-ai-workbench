import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
const nativeRequire = createRequire(import.meta.url);
const engineContext = { exports: {}, URL };
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2022, experimentalDecorators: true } }).outputText;
runInNewContext(compile(await readFile(new URL('../shared/knowledge-engine.ts', import.meta.url), 'utf8')), engineContext);
const serviceCode = compile(await readFile(new URL('../server/modules/captures/knowledge-document.service.ts', import.meta.url), 'utf8'));
function harness(env) {
  const calls = [];
  const axiosRef = {
    async post(url, body) { calls.push({ url, body }); return { data: { code: 0, tenant_access_token: 'test-token', expire: 7200 } }; },
    async get(url) {
      calls.push({ url });
      if (url.includes('get_node')) return { data: { code: 0, data: { node: { obj_type: 'docx', obj_token: 'ResolvedDoc123' } } } };
      if (url.includes('raw_content')) return { data: { code: 0, data: { content: '真实接口返回形状的测试原文' } } };
      return { data: { code: 0, data: { document: { title: '测试政策文档', revision_id: 9 } } } };
    },
  };
  const context = { exports: {}, URL, Date, process: { env }, require: key => key === '@shared/knowledge-engine' ? engineContext.exports : nativeRequire(key) };
  runInNewContext(serviceCode, context);
  return { service: new context.exports.KnowledgeDocumentService({ axiosRef }), calls };
}
const env = { FEISHU_KNOWLEDGE_APP_ID: 'test-app', FEISHU_KNOWLEDGE_APP_SECRET: 'test-secret', FEISHU_KNOWLEDGE_SYNC_USERS: 'owner-a' };
test('未配置或未授权账号不能发起文档读取，不外发请求', async () => {
  const first = harness({}); assert.equal(first.service.status('owner-a').configured, false);
  await assert.rejects(first.service.read('owner-a', 'https://tenant.feishu.cn/docx/Doc123'), /尚未配置/);
  const second = harness(env);
  await assert.rejects(second.service.read('other-owner', 'https://tenant.feishu.cn/docx/Doc123'), /未被授权/);
  assert.equal(first.calls.length + second.calls.length, 0);
});
test('Wiki先解析节点，再读取Docx正文与版本；不抓取用户提供的网页地址', async () => {
  const h = harness(env);
  const snap = await h.service.read('owner-a', 'https://tenant.feishu.cn/wiki/WikiToken123');
  assert.equal(snap.title, '测试政策文档'); assert.equal(snap.version, '9');
  assert.ok(h.calls.some(call => call.url.includes('get_node')));
  assert.ok(h.calls.some(call => call.url.includes('ResolvedDoc123/raw_content')));
  assert.ok(h.calls.every(call => call.url.startsWith('https://open.feishu.cn/open-apis/')));
});
test('非法地址在认证前被拒绝', async () => {
  const h = harness(env);
  await assert.rejects(h.service.read('owner-a', 'http://127.0.0.1/secret'), /完整/);
  assert.equal(h.calls.length, 0);
});
