import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

function load(file, dependencies = {}, extra = {}) {
  const context = { exports: {}, require: key => {
    if (!(key in dependencies)) throw new Error(`Unexpected dependency ${key}`);
    return dependencies[key];
  }, URL, Error, Map, Set, ...extra };
  runInNewContext(ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context);
  return context.exports;
}
const base = '../client/src/pages/samples/';
const search = load(base + 'lib/search.ts');
const prompt = load(base + 'lib/redesign-prompt.ts');
const receiptModule = () => load(base + 'lib/save-receipt.ts', {}, {
  sessionStorage: { getItem: () => null, setItem() {} }, window: { location: { pathname: '/' } },
});

test('样衣筛选按真实标签排序，不编造不存在的样衣', () => {
  const records = [
    { id: 'white', category: 'T恤', color: '白色', collar: '', sleeve: '', fabric: '', craft: '', description: '', createdAt: 2 },
    { id: 'navy', category: 'Polo衫', color: '藏蓝色', collar: '', sleeve: '', fabric: '', craft: '', description: '', createdAt: 1 },
  ];
  const result = search.matchSamples(records, { category: ['Polo衫'], color: ['藏蓝色'], collar: [], sleeve: [], fabric: [], craft: [], keywords: [] });
  assert.equal(result.length, 1);
  assert.equal(result[0].sample.id, 'navy');
});

test('仅换色保留版型，参考图只承担选定用途', () => {
  const value = prompt.buildRedesignPrompt({ requirement: '改藏蓝色', kind: 'color', hasReference: true, referenceRole: 'color' });
  assert.match(value, /仅修改指定区域的面料颜色/);
  assert.match(value, /图2仅提供目标颜色/);
  assert.doesNotMatch(prompt.buildRedesignPrompt({ requirement: '改短袖', kind: 'structure' }), /图2/);
});

test('保存响应丢失时按原编号读回，不重复新增', async () => {
  const receipt = receiptModule();
  let writes = 0;
  let saved = false;
  const id = await receipt.runTrackedSave('sample', 'TEST-1', {
    lookup: async () => saved ? 'record-1' : undefined,
    prepare: async () => ({}),
    write: async () => { writes++; saved = true; throw new Error('connection lost'); },
  });
  assert.equal(id, 'record-1');
  assert.equal(writes, 1);
  assert.equal(receipt.getSaveReceipt().status, 'saved');
});

test('保存结果不明时重试不会产生第二次写入', async () => {
  const receipt = receiptModule();
  let writes = 0;
  const options = { lookup: async () => undefined, prepare: async () => ({}),
    write: async () => { writes++; throw new Error('timeout'); } };
  await assert.rejects(receipt.runTrackedSave('sample', 'TEST-2', options));
  await assert.rejects(receipt.runTrackedSave('sample', 'TEST-2', options));
  assert.equal(writes, 1);
});

function dataService(call) {
  return load(base + 'services/bitable.ts', {
    '@lark-apaas/client-toolkit': { capabilityClient: { load: () => ({ call }) }, logger: { warn() {} } },
    '@/pages/samples/lib/helpers': { joinCraftTags: values => values.join('，') },
    '@/pages/samples/lib/save-receipt': {},
  });
}

test('超过旧1000件上限仍读取所有分页', async () => {
  let page = 0;
  const service = dataService(async () => {
    page++;
    return { records: Array.from({ length: 200 }, (_, index) => ({ id: `${page}-${index}`, record: {} })), hasMore: page < 6, pageToken: String(page) };
  });
  assert.equal((await service.fetchSamples()).length, 1200);
});

test('权限错误或分页重复不能伪装为空样衣库', async () => {
  await assert.rejects(dataService(async () => ({})).fetchSamples(), /未返回记录列表/);
  await assert.rejects(dataService(async () => ({ records: [], hasMore: true, pageToken: 'same' })).fetchSamples(), /分页异常/);
});

test('改款历史精确关联样衣并读取后续页', async () => {
  let calls = 0;
  const service = dataService(async (_action, input) => {
    assert.equal(input.filter.conditions[0].operator, 'is');
    calls++;
    return { records: [{ id: String(calls), record: {} }], hasMore: calls < 2, pageToken: 'next' };
  });
  assert.equal((await service.fetchRedesignsBySample('SY-1')).length, 2);
});
