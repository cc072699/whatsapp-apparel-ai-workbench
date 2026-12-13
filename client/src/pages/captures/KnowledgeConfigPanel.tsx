import React, { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, FilePlus2, Loader2, RefreshCw, Search, Trash2 } from 'lucide-react';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { WorkspaceState } from '@shared/api.interface';
import { toast } from 'sonner';

interface WikiDocItem {
  id: string;
  title: string;
  source: 'feishu_wiki' | 'manual';
  url: string;
  chunkCount: number;
  updatedAt: string;
  preview: string;
}

interface WikiStatus {
  spaceId: string;
  chunkSize: number;
  lastSyncedAt: string;
  lastSyncChannel: string;
  documentCount: number;
  chunkCount: number;
  feishuAppConfigured: boolean;
  documents: WikiDocItem[];
}

interface RagHit {
  chunkId: string;
  docId: string;
  docTitle: string;
  docUrl: string;
  heading: string;
  text: string;
  bm25Score: number;
  vectorScore: number;
  rrfScore: number;
}

interface Props {
  workspace: WorkspaceState;
  saving: boolean;
  onSaveWorkspace: (next: WorkspaceState) => Promise<WorkspaceState> | void;
}

export const KnowledgeConfigPanel: React.FC<Props> = () => {
  const [status, setStatus] = useState<WikiStatus | null>(null);
  const [spaces, setSpaces] = useState<Array<{ space_id: string; name: string; description: string }>>([]);
  const [spaceId, setSpaceId] = useState('');
  const [chunkSize, setChunkSize] = useState(480);
  const [syncing, setSyncing] = useState(false);

  // Manual SOP doc form
  const [showAdd, setShowAdd] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docContent, setDocContent] = useState('');
  const [adding, setAdding] = useState(false);

  // Hybrid RAG search debug
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<RagHit[]>([]);

  const loadStatus = async () => {
    try {
      const [stRes, spRes] = await Promise.all([
        axiosForBackend.get<WikiStatus>('/api/wiki-rag/status'),
        axiosForBackend.get<{ spaces: Array<{ space_id: string; name: string; description: string }> }>('/api/wiki-rag/spaces'),
      ]);
      setStatus(stRes.data);
      const list = spRes.data?.spaces || [];
      setSpaces(list);
      if (!spaceId) {
        const apparelSpace = list.find((s) => /服饰|服装|棉|轻棉语/i.test(`${s.name} ${s.description}`));
        setSpaceId(apparelSpace?.space_id || stRes.data.spaceId || list[0]?.space_id || '');
      }
      if (stRes.data.chunkSize) setChunkSize(stRes.data.chunkSize);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const handleSyncWiki = async () => {
    if (!spaceId.trim()) {
      toast.error('请填写飞书 Wiki 知识空间 ID（FEISHU_WIKI_SPACE_ID）');
      return;
    }
    setSyncing(true);
    try {
      const res = await axiosForBackend.post<{ syncedCount: number; channel: string; status: WikiStatus }>(
        '/api/wiki-rag/sync',
        { spaceId: spaceId.trim(), chunkSize: Number(chunkSize) || 480 },
      );
      setStatus(res.data.status);
      toast.success(`飞书 Wiki 同步完成：拉取 ${res.data.syncedCount} 篇文档（通道：${res.data.channel}）`);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || '飞书 Wiki 同步失败');
    } finally {
      setSyncing(false);
    }
  };

  const handleAddManual = async () => {
    if (!docTitle.trim() || docContent.trim().length < 10) {
      toast.error('请输入文档标题与正文（至少 10 字）');
      return;
    }
    setAdding(true);
    try {
      const res = await axiosForBackend.post<{ status: WikiStatus }>('/api/wiki-rag/documents', {
        title: docTitle.trim(),
        content: docContent.trim(),
        chunkSize: Number(chunkSize) || 480,
      });
      setStatus(res.data.status);
      setDocTitle('');
      setDocContent('');
      setShowAdd(false);
      toast.success('文档已切片并写入本地 Hybrid RAG 索引');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || '添加失败');
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await axiosForBackend.delete<WikiStatus>(`/api/wiki-rag/documents/${id}`);
    setStatus(res.data);
    toast.success('已从知识库索引移除');
  };

  const handleSearch = async () => {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await axiosForBackend.post<{ hits: RagHit[] }>('/api/wiki-rag/search', {
        query: query.trim(),
        topK: 6,
      });
      setHits(res.data.hits || []);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden bg-[#f4f6f9] p-3">
      {/* Top Sync Bar (Project 1 Feishu Wiki Primary Source Pattern) */}
      <div className="shrink-0 rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
              <BookOpen className="size-4 text-[#0a3a78]" />
              飞书 Wiki 主信源知识库 · Hybrid RAG（BM25 + 领域语义向量 + RRF）
            </div>
            <div className="mt-1 text-xs text-slate-500">
              当前索引：<strong>{status?.documentCount || 0}</strong> 篇文档 /{' '}
              <strong>{status?.chunkCount || 0}</strong> 个标题感知切片
              {status?.lastSyncedAt
                ? ` · 最近同步 ${new Date(status.lastSyncedAt).toLocaleString('zh-CN')} (${status.lastSyncChannel})`
                : ' · 尚未同步飞书 Wiki'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {spaces.length > 0 ? (
              <select
                value={spaceId}
                onChange={(e) => setSpaceId(e.target.value)}
                className="h-8 max-w-[260px] rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
              >
                {spaces.map((sp) => (
                  <option key={sp.space_id} value={sp.space_id}>
                    {sp.name} ({sp.space_id.slice(-6)})
                  </option>
                ))}
              </select>
            ) : (
              <Input
                value={spaceId}
                onChange={(e) => setSpaceId(e.target.value)}
                placeholder="飞书 Wiki Space ID"
                className="h-8 w-52 text-xs font-mono"
              />
            )}
            <div className="flex items-center gap-1 text-xs text-slate-600">
              <span>切片</span>
              <Input
                type="number"
                min={200}
                max={1200}
                value={chunkSize}
                onChange={(e) => setChunkSize(Number(e.target.value))}
                className="h-8 w-20 text-xs"
              />
            </div>
            <Button size="sm" disabled={syncing} onClick={() => void handleSyncWiki()}>
              {syncing ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 size-3.5" />}
              {syncing ? '同步飞书 Wiki 中…' : '同步飞书 Wiki'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setShowAdd((v) => !v)}>
              <FilePlus2 className="mr-1.5 size-3.5" /> 录入 SOP 文档
            </Button>
          </div>
        </div>

        {showAdd && (
          <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
            <Input
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder="文档标题（例如：2026 外贸服装打样与大货交期标准 SOP）"
              className="h-8 text-xs"
            />
            <textarea
              rows={4}
              value={docContent}
              onChange={(e) => setDocContent(e.target.value)}
              placeholder="粘贴 Markdown 格式的企业知识正文（支持 # / ## 标题感知切片）…"
              className="w-full rounded-md border border-slate-200 p-2.5 text-xs focus:border-blue-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setShowAdd(false)}>取消</Button>
              <Button size="sm" disabled={adding} onClick={() => void handleAddManual()}>
                {adding ? '写入中…' : '切片并入库'}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Main Split: Left Document List | Right Hybrid RAG Debug Console */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xs lg:col-span-5">
          <div className="border-b border-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-800">
            已入库知识文档（{status?.documents.length || 0}）
          </div>
          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
            {!status?.documents.length ? (
              <div className="p-6 text-center text-xs text-slate-400">
                暂无知识文档。点击上方「同步飞书 Wiki」拉取你的飞书知识空间，或手动录入企业 SOP 文档。
              </div>
            ) : (
              status.documents.map((doc) => (
                <div key={doc.id} className="p-3.5 text-xs hover:bg-slate-50/70">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            doc.source === 'feishu_wiki'
                              ? 'bg-blue-50 text-blue-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {doc.source === 'feishu_wiki' ? '飞书 Wiki' : '本地 SOP'}
                        </span>
                        <span className="truncate font-semibold text-slate-900">{doc.title}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        {doc.chunkCount} 个切片 · 更新于 {new Date(doc.updatedAt).toLocaleString('zh-CN')}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {doc.url && (
                        <a
                          href={doc.url}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-blue-600"
                          title="打开飞书原文"
                        >
                          <ExternalLink className="size-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDelete(doc.id)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="删除文档"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[11px] leading-5 text-slate-500">{doc.preview}</p>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xs lg:col-span-7">
          <div className="border-b border-slate-100 p-3">
            <div className="text-xs font-semibold text-slate-800">Hybrid RAG 混合检索调试台（BM25 + 语义向量 + RRF 融合）</div>
            <div className="mt-2 flex gap-2">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSearch();
                }}
                placeholder="输入中英文检索问题，例如：MOQ、样衣费退还规则、FOB 交期、刺绣工艺…"
                className="h-8 text-xs"
              />
              <Button size="sm" disabled={searching || !query.trim()} onClick={() => void handleSearch()}>
                <Search className="mr-1.5 size-3.5" /> {searching ? '检索中…' : '混合检索'}
              </Button>
            </div>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
            {hits.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                输入问题测试混合检索命中效果；销售工作台生成 AI 回复与分析时会自动注入 Top-4 命中切片。
              </div>
            ) : (
              hits.map((hit, idx) => (
                <div key={hit.chunkId} className="rounded-md border border-slate-200 bg-slate-50/50 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900">
                      #{idx + 1} {hit.docTitle} <span className="font-normal text-slate-500">/ {hit.heading}</span>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono text-[10px]">
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-700">RRF {hit.rrfScore}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">BM25 {hit.bm25Score}</span>
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">Vec {hit.vectorScore}</span>
                    </div>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-[12px] leading-5 text-slate-700">{hit.text}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
