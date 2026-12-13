import React, { useRef, useState } from 'react';
import { Download, FlaskConical, Plus, Search, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { apiErrorText } from '@/utils/api-error';
import {
  DOC_CATEGORIES,
  DOC_CATEGORY_LABELS,
  knowledgeItemSchema,
  type DocCategory,
  type KnowledgeItem,
} from '@shared/api.interface';
import { createQaTemplates } from '@shared/knowledge-templates';
import { documentReady, retrieveKnowledge } from '@shared/knowledge-engine';
import type { KnowledgePanelProps } from '../KnowledgeConfigPanel';

function QaStatus({ item }: { item: KnowledgeItem }) {
  const active = item.enabled && item.reviewStatus === 'approved';
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-medium ${
        active
          ? 'bg-emerald-50 text-emerald-700'
          : item.isTemplate
            ? 'bg-amber-50 text-amber-700'
            : 'bg-slate-100 text-slate-600'
      }`}
    >
      {active ? '已启用' : item.isTemplate ? '参考模板' : '草稿'}
    </span>
  );
}

export function QaKnowledgePanel({
  workspace,
  onSaveWorkspace,
  saving,
}: KnowledgePanelProps) {
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState('');
  const [category, setCategory] = useState('all');
  const [notice, setNotice] = useState('');
  const [testQuery, setTestQuery] = useState('');
  const [testVisible, setTestVisible] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const active =
    workspace.knowledgeItems.find((item) => item.id === selected) ||
    workspace.knowledgeItems[0];
  const visible = workspace.knowledgeItems.filter(
    (item) =>
      (category === 'all' || item.category === category) &&
      `${item.title}\n${item.question || ''}\n${item.triggerKeywords}`
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  const activeCount = workspace.knowledgeItems.filter(
    (item) => item.enabled && item.reviewStatus === 'approved',
  ).length;

  async function run(task: () => Promise<void>) {
    setNotice('');
    try {
      await task();
    } catch (error) {
      setNotice(apiErrorText(error));
    }
  }

  async function add() {
    const item: KnowledgeItem = {
      id: `qa-${crypto.randomUUID()}`,
      title: '新建标准问答',
      category: 'script',
      question: '',
      similarQuestions: '',
      triggerKeywords: '',
      ruleContent: '',
      standardReplyZh: '',
      standardReplyEn: '',
      sourceDocTitle: '',
      enabled: false,
      reviewStatus: 'draft',
      updatedAt: new Date().toISOString(),
    };
    await onSaveWorkspace({
      ...workspace,
      knowledgeItems: [item, ...workspace.knowledgeItems],
    });
    setSelected(item.id);
  }

  function exportQa() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(workspace.knowledgeItems, null, 2)], {
        type: 'application/json',
      }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = '销售标准问答.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importQa(file: File) {
    if (file.size > 2000000)
      throw new Error('导入文件请控制在 2MB 以内，单次最多 1000 条');
    const parsed: unknown = JSON.parse(await file.text());
    if (!Array.isArray(parsed) || parsed.length > 1000)
      throw new Error('JSON 必须为问答数组，最多 1000 条');
    const entries = parsed.map((value: unknown, index: number) => {
      if (typeof value !== 'object' || !value)
        throw new Error(`第 ${index + 1} 条不是有效对象`);
      const result = knowledgeItemSchema.safeParse({
        ...value,
        id: `qa-${crypto.randomUUID()}`,
        enabled: false,
        reviewStatus: 'draft',
        isTemplate: false,
        updatedAt: new Date().toISOString(),
      });
      if (!result.success)
        throw new Error(
          `第 ${index + 1} 条格式有误：${result.error.issues[0].message}`,
        );
      return result.data;
    });
    if (workspace.knowledgeItems.length + entries.length > 1000)
      throw new Error('问答总量超过 1000 条，请分库整理');
    await onSaveWorkspace({
      ...workspace,
      knowledgeItems: [...entries, ...workspace.knowledgeItems],
    });
    if (entries[0]) setSelected(entries[0].id);
    setNotice(`已导入 ${entries.length} 条，均设为待确认。`);
  }

  const matches = testVisible ? retrieveKnowledge(workspace, testQuery) : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div>
          <h3 className="text-[14px] font-semibold text-slate-900">标准问答</h3>
          <p className="mt-0.5 text-[12px] text-slate-600">
            共 {workspace.knowledgeItems.length} 条 · {activeCount} 条参与回复
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={() =>
              void run(async () => {
                const existingIds = new Set(
                  workspace.knowledgeItems.map((item) => item.id),
                );
                const items = createQaTemplates().filter(
                  (item) => !existingIds.has(item.id),
                );
                if (workspace.knowledgeItems.length + items.length > 1000)
                  throw new Error('问答总量超过 1000 条');
                await onSaveWorkspace({
                  ...workspace,
                  knowledgeItems: [...workspace.knowledgeItems, ...items],
                });
                setNotice(
                  `已补充 ${items.length} 条参考模板，默认停用，请修改后启用。`,
                );
              })
            }
          >
            补充参考模板
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={() => fileInput.current?.click()}
          >
            <Upload />
            导入
          </Button>
          <Button size="sm" variant="outline" onClick={exportQa}>
            <Download />
            导出
          </Button>
          <Button
            size="sm"
            disabled={saving || workspace.knowledgeItems.length >= 1000}
            onClick={() => void run(add)}
          >
            <Plus />
            新增问答
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void run(() => importQa(file));
              event.target.value = '';
            }}
          />
        </div>
      </div>

      {notice && (
        <p
          role="status"
          className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-[12px] text-amber-800"
        >
          {notice}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
        <div className="relative min-w-52 flex-1 md:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
          <Input
            className="h-9 bg-white pl-9 text-[13px]"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="搜索问题、问法或关键词"
          />
        </div>
        <select
          aria-label="问答分类"
          className="h-9 rounded-md border border-slate-300 bg-white px-3 text-[13px] text-slate-700 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          <option value="all">
            全部分类（{workspace.knowledgeItems.length}）
          </option>
          {DOC_CATEGORIES.map((value) => (
            <option key={value} value={value}>
              {DOC_CATEGORY_LABELS[value]}
            </option>
          ))}
        </select>
        <div className="ml-auto flex min-w-0 items-center gap-2">
          <Input
            className="h-9 w-56 bg-white text-[13px]"
            value={testQuery}
            onChange={(event) => {
              setTestQuery(event.target.value);
              setTestVisible(false);
            }}
            placeholder="输入客户问题测试检索"
          />
          <Button
            size="sm"
            variant="outline"
            disabled={!testQuery.trim()}
            onClick={() => setTestVisible(true)}
          >
            <FlaskConical />
            测试
          </Button>
        </div>
      </div>

      {testVisible && (
        <div className="max-h-44 overflow-y-auto border-b border-slate-200 bg-white px-4 py-3">
          {!matches.length && (
            <p className="text-[12px] text-slate-600">
              未命中已确认资料。草稿、停用问答和未启用文档不参与检索。
            </p>
          )}
          {matches.map((item) => (
            <div
              key={item.id}
              className="mb-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 last:mb-0"
            >
              <div className="text-[12px] font-medium text-slate-800">
                {item.title} ·{' '}
                <span className="font-normal text-slate-600">
                  {item.type === 'qa' ? '标准问答' : '文档片段'}
                </span>
              </div>
              <p className="mt-1 line-clamp-2 text-[12px] leading-5 text-slate-600">
                {item.text}
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="flex max-h-60 w-full shrink-0 flex-col border-b border-slate-200 bg-slate-50/70 md:max-h-none md:w-[286px] md:border-b-0 md:border-r">
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {visible.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={active?.id === item.id}
                onClick={() => setSelected(item.id)}
                className={`mb-1 block w-full rounded-md border px-3 py-2.5 text-left transition ${
                  active?.id === item.id
                    ? 'border-blue-200 bg-white shadow-sm'
                    : 'border-transparent hover:border-slate-200 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="truncate text-[13px] font-medium text-slate-800">
                    {item.title}
                  </div>
                  <QaStatus item={item} />
                </div>
                <p className="mt-1 truncate text-[12px] text-slate-600">
                  {DOC_CATEGORY_LABELS[item.category]} ·{' '}
                  {item.question || '未填写标准问题'}
                </p>
              </button>
            ))}
            {!visible.length && (
              <div className="px-3 py-8 text-center text-[12px] leading-6 text-slate-600">
                {workspace.knowledgeItems.length
                  ? '没有符合筛选条件的问答。'
                  : '暂无问答。点击右上角“新增问答”开始配置。'}
              </div>
            )}
          </div>
        </aside>

        <div className="min-w-0 flex-1 overflow-y-auto bg-white">
          {active ? (
            <QaEditor
              key={active.id}
              item={active}
              workspace={workspace}
              saving={saving}
              onSaveWorkspace={onSaveWorkspace}
            />
          ) : (
            <div className="px-5 py-12 text-center">
              <p className="text-[13px] font-medium text-slate-700">
                尚未创建标准问答
              </p>
              <p className="mt-1 text-[12px] text-slate-600">
                新增问答，或先补充参考模板再按企业政策修改。
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function QaEditor({
  item,
  workspace,
  saving,
  onSaveWorkspace,
}: KnowledgePanelProps & { item: KnowledgeItem }) {
  const [draft, setDraft] = useState(item);
  const [notice, setNotice] = useState('');

  function update(patch: Partial<KnowledgeItem>) {
    setDraft((prev) => ({
      ...prev,
      ...patch,
      enabled: false,
      reviewStatus: 'draft',
    }));
  }

  async function save(approve: boolean) {
    setNotice('');
    try {
      if (
        approve &&
        (!draft.question?.trim() ||
          !draft.ruleContent.trim() ||
          !(draft.standardReplyZh.trim() || draft.standardReplyEn.trim()))
      ) {
        throw new Error(
          '启用前请填写标准问题、适用规则，以及至少一种语言的答案',
        );
      }
      if (
        approve &&
        draft.sourceDocId &&
        !workspace.docBindings.some(
          (doc) =>
            doc.id === draft.sourceDocId &&
            documentReady(doc, workspace.knowledgeMode),
        )
      ) {
        throw new Error('引用的来源文档尚未确认启用，请先核对来源');
      }
      const next: KnowledgeItem = {
        ...draft,
        isDemo: draft.isDemo ?? workspace.knowledgeMode === 'demo',
        enabled: approve,
        reviewStatus: approve ? 'approved' : 'draft',
        isTemplate: approve ? false : draft.isTemplate,
        updatedAt: new Date().toISOString(),
      };
      const parsed = knowledgeItemSchema.safeParse(next);
      if (!parsed.success) throw new Error(parsed.error.issues[0].message);
      await onSaveWorkspace({
        ...workspace,
        knowledgeItems: workspace.knowledgeItems.map((qa) =>
          qa.id === next.id ? parsed.data : qa,
        ),
      });
      setDraft(parsed.data);
      setNotice(
        approve
          ? '已确认启用，下次生成时按客户问题检索。'
          : '已保存草稿，不参与回复。',
      );
    } catch (error) {
      setNotice(apiErrorText(error));
    }
  }

  return (
    <div className="mx-auto max-w-5xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[16px] font-semibold text-slate-900">
              {draft.title || '新建标准问答'}
            </h3>
            <QaStatus item={draft} />
          </div>
          <p className="mt-1 text-[12px] text-slate-600">
            {DOC_CATEGORY_LABELS[draft.category]} ·{' '}
            {draft.updatedAt
              ? `最近修改 ${new Date(draft.updatedAt).toLocaleString()}`
              : '尚未保存'}
          </p>
        </div>
      </div>

      {draft.isTemplate && (
        <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          当前为参考模板，请按企业真实政策修改后再启用。
        </p>
      )}

      <div className="mt-4 space-y-4">
        <section className="rounded-lg border border-slate-200 p-4">
          <h4 className="text-[13px] font-semibold text-slate-900">基础信息</h4>
          <div className="mt-3 grid gap-4 md:grid-cols-[1fr_260px]">
            <label className="text-[12px] font-medium text-slate-600">
              问答标题
              <Input
                className="mt-1.5 h-10 text-[13px]"
                maxLength={200}
                value={draft.title}
                onChange={(event) => update({ title: event.target.value })}
              />
            </label>
            <label className="text-[12px] font-medium text-slate-600">
              业务分类
              <select
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-[13px] text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                value={draft.category}
                onChange={(event) =>
                  update({ category: event.target.value as DocCategory })
                }
              >
                {DOC_CATEGORIES.map((value) => (
                  <option key={value} value={value}>
                    {DOC_CATEGORY_LABELS[value]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 p-4">
          <h4 className="text-[13px] font-semibold text-slate-900">检索匹配</h4>
          <div className="mt-3 space-y-4">
            <label className="block text-[12px] font-medium text-slate-600">
              标准问题
              <Input
                className="mt-1.5 h-10 text-[13px]"
                maxLength={500}
                value={draft.question || ''}
                onChange={(event) => update({ question: event.target.value })}
                placeholder="客户通常怎么问"
              />
            </label>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block text-[12px] font-medium text-slate-600">
                相似问法
                <Textarea
                  maxLength={2000}
                  rows={4}
                  className="mt-1.5 min-h-24 text-[13px] leading-6"
                  value={draft.similarQuestions || ''}
                  onChange={(event) =>
                    update({ similarQuestions: event.target.value })
                  }
                  placeholder="中英文均可，每行一条"
                />
              </label>
              <label className="block text-[12px] font-medium text-slate-600">
                触发关键词
                <Input
                  className="mt-1.5 h-10 text-[13px]"
                  maxLength={1000}
                  value={draft.triggerKeywords}
                  onChange={(event) =>
                    update({ triggerKeywords: event.target.value })
                  }
                  placeholder="多个关键词用逗号分隔"
                />
              </label>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 p-4">
          <h4 className="text-[13px] font-semibold text-slate-900">适用规则</h4>
          <label className="mt-3 block text-[12px] font-medium text-slate-600">
            适用条件与不可承诺事项
            <Textarea
              maxLength={3000}
              rows={5}
              className="mt-1.5 min-h-28 text-[13px] leading-6"
              value={draft.ruleContent}
              onChange={(event) =>
                update({ ruleContent: event.target.value })
              }
              placeholder="写明适用条件、例外情况和不可承诺内容"
            />
          </label>
        </section>

        <section className="rounded-lg border border-slate-200 p-4">
          <h4 className="text-[13px] font-semibold text-slate-900">标准答案</h4>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <label className="text-[12px] font-medium text-slate-600">
              中文答案
              <Textarea
                maxLength={2000}
                rows={6}
                className="mt-1.5 min-h-32 text-[13px] leading-6"
                value={draft.standardReplyZh}
                onChange={(event) =>
                  update({ standardReplyZh: event.target.value })
                }
              />
            </label>
            <label className="text-[12px] font-medium text-slate-600">
              英文答案
              <Textarea
                maxLength={2000}
                rows={6}
                className="mt-1.5 min-h-32 text-[13px] leading-6"
                value={draft.standardReplyEn}
                onChange={(event) =>
                  update({ standardReplyEn: event.target.value })
                }
              />
            </label>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 p-4">
          <h4 className="text-[13px] font-semibold text-slate-900">来源</h4>
          <label className="mt-3 block text-[12px] font-medium text-slate-600">
            关联来源文档
            <select
              className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-[13px] text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              value={draft.sourceDocId || ''}
              onChange={(event) =>
                update({ sourceDocId: event.target.value })
              }
            >
              <option value="">独立人工维护问答</option>
              {workspace.docBindings.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.title}
                  {documentReady(doc, workspace.knowledgeMode)
                    ? ''
                    : '（未启用）'}
                </option>
              ))}
            </select>
          </label>
        </section>
      </div>

      {notice && (
        <p
          role="status"
          className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-800"
        >
          {notice}
        </p>
      )}

      <div className="sticky bottom-0 mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white/95 py-3 backdrop-blur">
        <Button
          size="sm"
          disabled={saving}
          onClick={() => void save(true)}
        >
          核对无误，确认启用
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={saving}
          onClick={() => void save(false)}
        >
          保存草稿
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto text-red-600 hover:bg-red-50 hover:text-red-700"
          disabled={saving}
          onClick={() =>
            void onSaveWorkspace({
              ...workspace,
              knowledgeItems: workspace.knowledgeItems.filter(
                (qa) => qa.id !== draft.id,
              ),
            }).catch((error) => setNotice(apiErrorText(error)))
          }
        >
          移除问答
        </Button>
      </div>
    </div>
  );
}
