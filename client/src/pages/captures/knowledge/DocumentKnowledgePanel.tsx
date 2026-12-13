import { withMockKnowledge } from '@shared/mock-knowledge';
import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { capabilityClient } from '@lark-apaas/client-toolkit';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { getKnowledgeConnection, readKnowledgeDocument } from '@/api/captures';
import { apiErrorText, retryTransientQuery } from '@/utils/api-error';
import { collectCapabilityText } from '@/utils/capability-stream';
import {
  DOC_CATEGORIES,
  DOC_CATEGORY_LABELS,
  type DocBinding,
  type DocCategory,
} from '@shared/api.interface';
import {
  documentReady,
  textHash,
  validFeishuDocumentUrl,
} from '@shared/knowledge-engine';
import type { KnowledgePanelProps } from '../KnowledgeConfigPanel';
import { UniversalLink } from '@lark-apaas/client-toolkit/components/UniversalLink';

function sourceLabel(doc: DocBinding): string {
  if (doc.sourceKind === 'manual') return '人工维护';
  if (doc.sourceKind === 'prepared-snapshot') return '预取快照';
  if (doc.sourceKind === 'feishu-sync') return '飞书原文';
  if (doc.sourceKind === 'text-import') return '粘贴原文';
  return '待同步';
}

function DocumentStatus({ ready, demo }: { ready: boolean; demo: boolean }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-medium ${
      ready
        ? demo
          ? 'bg-amber-50 text-amber-700'
          : 'bg-emerald-50 text-emerald-700'
        : 'bg-slate-100 text-slate-600'
    }`}>
      {ready ? '参与检索' : '未启用'}
    </span>
  );
}

export function DocumentKnowledgePanel({
  workspace,
  onSaveWorkspace,
  saving,
}: KnowledgePanelProps) {
  const [selected, setSelected] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('');
  const connection = useQuery({
    queryKey: ['knowledge-connection'],
    queryFn: getKnowledgeConnection,
    retry: retryTransientQuery,
  });
  const active =
    workspace.docBindings.find((doc) => doc.id === selected) ||
    workspace.docBindings[0];
  const readyCount = workspace.docBindings.filter((doc) => documentReady(doc, workspace.knowledgeMode)).length;
  async function add() {
    const doc: DocBinding = {
      id: `doc-${crypto.randomUUID()}`,
      title: '新建知识文档',
      docType: 'feishu-docx',
      category: 'product',
      url: '',
      summaryRules: '',
      enabled: false,
      reviewStatus: 'draft',
      sourceKind: 'legacy',
      isDemo: workspace.knowledgeMode === 'demo',
      updatedAt: new Date().toISOString(),
    };
    try {
      await onSaveWorkspace({
        ...workspace,
        docBindings: [doc, ...workspace.docBindings],
      });
      setSelected(doc.id);
    } catch (error) {
      setNotice(apiErrorText(error));
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div>
          <h3 className="text-[14px] font-semibold text-slate-900">文档知识</h3>
          <p className="mt-0.5 text-[12px] text-slate-600">
            共 {workspace.docBindings.length} 篇 · {readyCount} 篇参与检索
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={saving} onClick={() => {
            void onSaveWorkspace(withMockKnowledge(workspace)).then(() => setNotice('已载入演示资料，并切换到 MOCK 演示模式。'))
              .catch(error => setNotice(apiErrorText(error)));
          }}>载入演示资料</Button>
          <Button
            size="sm"
            disabled={saving || workspace.docBindings.length >= 200}
            onClick={() => void add()}
          >
            新增文档
          </Button>
        </div>
      </div>
      {notice && (
        <p role="status" className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-[12px] text-amber-800">
          {notice}
        </p>
      )}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="flex max-h-56 w-full shrink-0 flex-col border-b border-slate-200 bg-slate-50/70 md:max-h-none md:w-[286px] md:border-b-0 md:border-r">
          <div className="border-b border-slate-200 p-3">
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="搜索文档标题"
              className="h-9 bg-white text-[13px]"
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {workspace.docBindings
              .filter((doc) => doc.title.includes(filter))
              .map((doc) => {
                const ready = documentReady(doc, workspace.knowledgeMode);
                return (
                  <button
                    key={doc.id}
                    type="button"
                    aria-pressed={doc.id === active?.id}
                    onClick={() => setSelected(doc.id)}
                    className={`mb-1 block w-full rounded-md border px-3 py-2.5 text-left transition ${
                      doc.id === active?.id
                        ? 'border-blue-200 bg-white shadow-sm'
                        : 'border-transparent hover:border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="truncate text-[13px] font-medium text-slate-800">{doc.title}</div>
                      <DocumentStatus ready={ready} demo={doc.isDemo} />
                    </div>
                    <div className="mt-1 text-[12px] text-slate-500">
                      {sourceLabel(doc)} · {DOC_CATEGORY_LABELS[doc.category]}
                    </div>
                  </button>
                );
              })}
            {!workspace.docBindings.length && (
              <div className="px-3 py-8 text-center text-[12px] leading-6 text-slate-500">
                暂无文档。点击右上角“新增文档”开始配置。
              </div>
            )}
          </div>
        </aside>
        <div className="min-w-0 flex-1 overflow-y-auto bg-white">
          {active && (
            <DocumentEditor
              key={active.id}
              doc={active}
              workspace={workspace}
              onSaveWorkspace={onSaveWorkspace}
              saving={saving}
              canSync={connection.data?.canSync === true}
              connectionMessage={
                connection.data?.message ||
                (connection.error
                  ? apiErrorText(connection.error)
                  : '正在检查文档连接…')
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
function DocumentEditor({
  doc,
  workspace,
  onSaveWorkspace,
  saving,
  canSync,
  connectionMessage,
}: KnowledgePanelProps & {
  doc: DocBinding;
  canSync: boolean;
  connectionMessage: string;
}) {
  const [draft, setDraft] = useState<DocBinding>(doc);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [paste, setPaste] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const update = (patch: Partial<DocBinding>) =>
    setDraft((prev) => ({
      ...prev,
      ...patch,
      enabled: false,
      reviewStatus: 'draft',
      approvedAt: '',
      isDemo: prev.isDemo,
    }));
  async function persist(next: DocBinding) {
    const saved = await onSaveWorkspace({
      ...workspace,
      docBindings: workspace.docBindings.map((item) =>
        item.id === next.id ? next : item,
      ),
    });
    setDraft(saved.docBindings.find(item => item.id === next.id) || next);
  }
  async function run(label: string, callback: () => Promise<void>) {
    setBusy(label);
    setNotice('');
    try {
      await callback();
    } catch (error) {
      setNotice(apiErrorText(error));
    } finally {
      setBusy('');
    }
  }
  async function approve() {
    if (!draft.title.trim() || !draft.summaryRules.trim())
      throw new Error('请先填写标题与规则提要');
    const next: DocBinding = {
      ...draft,
      isDemo: draft.isDemo ?? workspace.knowledgeMode === 'demo',
      enabled: true,
      reviewStatus: 'approved',
      approvedAt: new Date().toISOString(),
    };
    if (!documentReady(next, workspace.knowledgeMode))
      throw new Error(
        '请先导入或同步该链接的原文，并提取提要；人工规则请切换为“人工维护规则”。',
      );
    await persist({ ...next, updatedAt: new Date().toISOString() });
    setNotice(
      '已确认启用。下次生成回复时按问题检索，当前已有草稿不会自动改写。',
    );
  }
  return (
    <div className="mx-auto max-w-5xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[16px] font-semibold text-slate-900">
              {draft.title || '新建知识文档'}
            </h3>
            <DocumentStatus ready={documentReady(draft, workspace.knowledgeMode)} demo={Boolean(draft.isDemo)} />
          </div>
          <p className="mt-1 text-[12px] text-slate-600">{sourceLabel(draft)} · {connectionMessage}</p>
        </div>
        <div className="text-right text-[12px] leading-5 text-slate-500">
          <div>原文版本：{draft.sourceVersion || '未记录'}</div>
          <div>最近导入：{draft.syncedAt ? new Date(draft.syncedAt).toLocaleString() : '尚未导入'}</div>
        </div>
      </div>

      <div className="mt-4 space-y-4">
        <section className="rounded-lg border border-slate-200 p-4">
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-[13px] font-semibold text-slate-900">基础信息</h4>
            <span className="text-[12px] text-slate-500">保存后进入团队知识库</span>
          </div>
          <div className="mt-3 grid gap-4 md:grid-cols-3">
            <label className="text-[12px] font-medium text-slate-600">
              文档标题
              <Input
                className="mt-1.5 h-10 text-[13px]"
                value={draft.title}
                maxLength={200}
                onChange={(e) => update({ title: e.target.value })}
              />
            </label>
            <label className="text-[12px] font-medium text-slate-600">
              业务分类
              <select
                value={draft.category}
                onChange={(e) =>
                  update({ category: e.target.value as DocCategory })
                }
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-[13px] text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              >
                {DOC_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {DOC_CATEGORY_LABELS[category]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[12px] font-medium text-slate-600">
              维护方式
              <select
                value={draft.sourceKind === 'manual' ? 'manual' : 'document'}
                onChange={(e) =>
                  update({
                    sourceKind: e.target.value === 'manual' ? 'manual' : 'legacy',
                    summarySourceHash: '',
                  })
                }
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-[13px] text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              >
                <option value="document">飞书文档原文＋提要</option>
                <option value="manual">人工维护规则</option>
              </select>
            </label>
          </div>
        </section>

        {draft.sourceKind !== 'manual' && (
          <section className="rounded-lg border border-slate-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-[13px] font-semibold text-slate-900">资料来源</h4>
                <p className="mt-0.5 text-[12px] text-slate-500">支持飞书 Docx / Wiki；同步后提取提要并确认。</p>
              </div>
              <span className="text-[12px] text-slate-500">
                {draft.chunks?.length || 0} 个切片 · 原文 {draft.sourceText?.length || 0} 字
              </span>
            </div>
            <div className="mt-3 flex flex-col gap-2 md:flex-row">
              <Input
                className="h-10 min-w-52 flex-1 text-[13px]"
                value={draft.url}
                maxLength={500}
                placeholder="https://企业.feishu.cn/wiki/... 或 /docx/..."
                onChange={(e) =>
                  update({
                    url: e.target.value.trim(),
                    sourceKind: 'legacy',
                    sourceText: '',
                    sourceHash: '',
                    summarySourceHash: '',
                    sourceUrl: '',
                    syncedAt: '',
                    sourceVersion: '',
                  })
                }
              />
              {validFeishuDocumentUrl(draft.url) && (
                <UniversalLink
                  className="inline-flex h-10 items-center px-1 text-[13px] font-medium text-blue-700 hover:text-blue-800"
                  to={draft.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  打开原文
                </UniversalLink>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={
                  Boolean(busy) ||
                  !canSync ||
                  !validFeishuDocumentUrl(draft.url)
                }
                onClick={() =>
                  void run('读取中…', async () => {
                    const snap = await readKnowledgeDocument(draft.url);
                    await persist({
                      ...draft,
                      title: snap.title,
                      sourceKind: 'feishu-sync',
                      sourceText: snap.content,
                      sourceUrl: snap.url,
                      sourceVersion: snap.version,
                      syncedAt: snap.syncedAt,
                      sourceHash: textHash(snap.content),
                      summarySourceHash: '',
                      enabled: false,
                      reviewStatus: 'draft',
                      isDemo: draft.isDemo ?? workspace.knowledgeMode === 'demo',
                    });
                    setNotice('已读取并保存原文快照，请继续提取提要并核对。');
                  })
                }
              >
                从飞书同步原文
              </Button>
            </div>
            <p className="mt-2 text-[12px] text-slate-500">
              索引时间：{draft.indexedAt ? new Date(draft.indexedAt).toLocaleString() : '保存后准备'}
            </p>
            <details className="mt-3 rounded-md border border-slate-200 bg-slate-50/60 p-3">
              <summary className="cursor-pointer text-[12px] font-medium text-slate-600">
                粘贴原文导入
              </summary>
              <Textarea
                className="mt-3 min-h-28 text-[13px] leading-6"
                rows={6}
                maxLength={60000}
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                placeholder="从你有权访问的飞书文档复制正文。"
              />
              <Button
                size="sm"
                variant="outline"
                className="mt-2"
                disabled={Boolean(busy) || !paste.trim()}
                onClick={() =>
                  void run('保存中…', async () => {
                    if (!validFeishuDocumentUrl(draft.url))
                      throw new Error('请先填写真实完整的飞书原文链接');
                    await persist({
                      ...draft,
                      sourceText: paste,
                      sourceUrl: draft.url,
                      sourceKind: 'text-import',
                      sourceVersion: '人工导入快照',
                      sourceHash: textHash(paste),
                      summarySourceHash: '',
                      syncedAt: new Date().toISOString(),
                      isDemo: draft.isDemo ?? workspace.knowledgeMode === 'demo',
                      enabled: false,
                      reviewStatus: 'draft',
                    });
                    setPaste('');
                    setNotice('已保存人工导入快照，请继续提取提要。');
                  })
                }
              >
                导入并保存
              </Button>
            </details>
            {draft.sourceText && (
              <details className="mt-3 rounded-md border border-slate-200 px-3 py-2">
                <summary className="cursor-pointer text-[12px] font-medium text-slate-600">
                  查看缓存原文（{draft.sourceText.length} 字）
                </summary>
                <pre className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap text-[13px] leading-6 text-slate-700">
                  {draft.sourceText}
                </pre>
              </details>
            )}
          </section>
        )}

        <section className="rounded-lg border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-[13px] font-semibold text-slate-900">
                {draft.sourceKind === 'manual' ? '人工维护规则' : '规则提要'}
              </h4>
              <p className="mt-0.5 text-[12px] text-slate-500">AI 生成的提要仅作草稿，人工核对后启用。</p>
            </div>
            {draft.sourceKind !== 'manual' && (
              <Button
                size="sm"
                variant="outline"
                disabled={Boolean(busy) || !draft.sourceText}
                onClick={() =>
                  void run('正在提取提要…', async () => {
                    const control = new AbortController();
                    controller.current = control;
                    const stream = capabilityClient
                      .load('knowledge-rule-extract')
                      .callStream('textSummary', {
                        sourceText: draft.sourceText,
                      });
                    const summaryRules = await collectCapabilityText(
                      stream,
                      'summary',
                      control.signal,
                      (text) =>
                        setDraft((prev) => ({
                          ...prev,
                          summaryRules: text,
                          enabled: false,
                          reviewStatus: 'draft',
                          summarySourceHash: '',
                        })),
                      65000,
                      6000,
                    );
                    await persist({
                      ...draft,
                      summaryRules,
                      summarySourceHash: draft.sourceHash,
                      enabled: false,
                      reviewStatus: 'draft',
                    });
                    setNotice('提要已生成并保存，请核对后启用。');
                  })
                }
              >
                从原文提取
              </Button>
            )}
          </div>
          <Textarea
            id="doc-summary"
            rows={8}
            maxLength={6000}
            value={draft.summaryRules}
            onChange={(e) =>
              update({
                summaryRules: e.target.value,
                summarySourceHash:
                  draft.sourceKind === 'manual' ? '' : draft.sourceHash,
              })
            }
            placeholder="填写这项资料可以支撑哪些业务结论、适用条件和不可承诺事项。"
            className="mt-3 min-h-40 text-[13px] leading-6"
          />
        </section>
      </div>

      {notice && (
        <p role="status" className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          {notice}
        </p>
      )}
      {busy && (
        <p role="status" className="mt-4 text-[12px] text-blue-700">
          {busy}
        </p>
      )}
      <div className="sticky bottom-0 mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white/95 py-3 backdrop-blur">
        <Button
          size="sm"
          disabled={saving || Boolean(busy)}
          onClick={() => void run('保存中…', approve)}
        >
          核对无误，确认启用
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={saving || Boolean(busy)}
          onClick={() =>
            void run('保存中…', async () => {
              await persist({
                ...draft,
                enabled: false,
                reviewStatus: 'draft',
              });
              setNotice('已保存为草稿，不参与回复。');
            })
          }
        >
          保存草稿
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto text-red-600 hover:bg-red-50 hover:text-red-700"
          disabled={saving || Boolean(busy)}
          onClick={() =>
            void run('移除中…', async () => {
              await onSaveWorkspace({
                ...workspace,
                docBindings: workspace.docBindings.filter(
                  (item) => item.id !== draft.id,
                ),
              });
            })
          }
        >
          移除绑定
        </Button>
      </div>
    </div>
  );
}
