import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { isAxiosError } from 'axios';
import { retryTransientQuery } from '@/utils/api-error';
import {
  BadgeInfo,
  BookOpen,
  CircleCheckBig,
  Download,
  ExternalLink,
  FileText,
  FolderSync,
  Inbox,
  Loader2,
  MessageSquareText,
  PanelLeft,
  PanelLeftClose,
  Quote,
  RefreshCw,
  Scale,
  Search,
  Sparkles,
  Square,
  TableProperties,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import * as archiveApi from '@/api/archive';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Markdown } from '@/components/ui/markdown';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useArchiveBridge } from '@/hooks/use-archive-bridge';
import type {
  ArchiveConversationItem,
  ArchiveExportFormat,
  ArchiveMessageItem,
} from '@shared/api.interface';
import type { ArchiveMinutesItem } from '@shared/archive-minutes.interface';
import { UniversalLink } from '@lark-apaas/client-toolkit/components/UniversalLink';

const messageTypeLabels: Record<string, string> = {
  chat: '文本',
  image: '图片',
  video: '视频',
  document: '文件',
  ptt: '语音',
  audio: '音频',
  sticker: '贴纸',
};

const MINUTES_BODY_CLASS = [
  'text-[14px] leading-7 text-slate-700',
  '[&_p]:my-1.5 [&_p]:text-[14px] [&_p]:leading-7',
  '[&_h2]:mt-4 [&_h2]:mb-1.5 [&_h2]:text-[15px] [&_h2]:font-semibold [&_h2]:text-slate-900',
  '[&_h3]:mt-3 [&_h3]:mb-1 [&_h3]:text-[14px] [&_h3]:font-semibold [&_h3]:text-slate-900',
  '[&_ul]:my-1.5 [&_ul]:space-y-1.5 [&_ul]:pl-5 [&_ol]:my-1.5 [&_ol]:pl-5',
  '[&_li]:text-[14px] [&_li]:leading-7',
  '[&_ul.contains-task-list]:space-y-2 [&_ul.contains-task-list]:pl-1',
  '[&_.task-list-item]:list-none [&_li.task-list-item]:pl-0',
  '[&_input]:mr-2 [&_input]:size-4 [&_input]:align-[-3px] [&_input]:accent-emerald-600',
  '[&_blockquote]:my-2 [&_blockquote]:rounded-r-lg [&_blockquote]:border-l-[3px] [&_blockquote]:border-amber-300 [&_blockquote]:bg-amber-50/60 [&_blockquote]:px-3.5 [&_blockquote]:py-2 [&_blockquote]:text-[15px] [&_blockquote]:font-medium [&_blockquote]:leading-7 [&_blockquote]:text-slate-800',
  '[&_blockquote_p]:my-0 [&_blockquote_p]:text-[15px] [&_blockquote_p]:leading-7',
  '[&_table]:my-1 [&_table]:w-full [&_table]:border-collapse [&_table]:overflow-hidden [&_table]:rounded-lg [&_table]:border [&_table]:border-slate-200 [&_table]:text-[13px]',
  '[&_th]:border-b [&_th]:border-slate-200 [&_th]:bg-slate-50 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_th]:text-slate-600',
  '[&_td]:border-b [&_td]:border-slate-100 [&_td]:px-3 [&_td]:py-2 [&_td]:align-top',
  '[&_tbody_tr:last-child_td]:border-b-0 [&_tbody_tr:nth-child(even)]:bg-slate-50/60',
  '[&_hr]:my-4 [&_a]:text-blue-600 [&_strong]:font-semibold [&_strong]:text-slate-900',
].join(' ');

interface MinutesSection {
  title: string;
  body: string;
}

interface MinutesDocument {
  title: string;
  meta: string[];
  intro: string;
  sections: MinutesSection[];
}

/** 把模型输出的 Markdown 按二级标题拆成模块，抬头信息和各模块分开渲染 */
function splitMinutes(body: string): MinutesDocument {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const meta: string[] = [];
  const introLines: string[] = [];
  const sections: MinutesSection[] = [];
  let title = '';
  let current: MinutesSection | null = null;
  for (const line of lines) {
    if (line.startsWith('# ') && !line.startsWith('## ')) {
      title = line.slice(2).trim();
      continue;
    }
    if (line.startsWith('## ')) {
      current = { title: line.slice(3).trim(), body: '' };
      sections.push(current);
      continue;
    }
    if (current) {
      current.body += `${line}\n`;
    } else if (line.trim().startsWith('>')) {
      meta.push(line.replace(/^>\s?/, '').trim());
    } else {
      introLines.push(line);
    }
  }
  return {
    title,
    meta: meta.filter(Boolean),
    intro: introLines.join('\n').trim(),
    sections: sections
      .map((section) => ({ title: section.title, body: section.body.trim() }))
      .filter((section) => section.title),
  };
}

const SECTION_TONES = {
  blue: 'bg-blue-50 text-blue-600',
  emerald: 'bg-emerald-50 text-emerald-600',
  amber: 'bg-amber-50 text-amber-600',
  rose: 'bg-rose-50 text-rose-600',
  indigo: 'bg-indigo-50 text-indigo-600',
  violet: 'bg-violet-50 text-violet-600',
  slate: 'bg-slate-100 text-slate-600',
} as const;

type SectionTone = keyof typeof SECTION_TONES;

function sectionStyle(title: string): {
  icon: React.ComponentType<{ className?: string }>;
  tone: SectionTone;
  full: boolean;
} {
  if (/关键信息|信息表/.test(title)) return { icon: TableProperties, tone: 'emerald', full: true };
  if (/待办/.test(title)) return { icon: CircleCheckBig, tone: 'amber', full: false };
  if (/待确认|风险/.test(title)) return { icon: TriangleAlert, tone: 'rose', full: false };
  if (/章节/.test(title)) return { icon: BookOpen, tone: 'indigo', full: true };
  if (/决策/.test(title)) return { icon: Scale, tone: 'violet', full: true };
  if (/金句/.test(title)) return { icon: Quote, tone: 'amber', full: true };
  if (/总结/.test(title)) return { icon: Sparkles, tone: 'blue', full: true };
  return { icon: BadgeInfo, tone: 'slate', full: false };
}

const MinutesCard: React.FC<{ section: MinutesSection }> = ({ section }) => {
  const style = sectionStyle(section.title);
  const Icon = style.icon;
  return (
    <section
      className={`flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)] ${
        style.full ? 'md:col-span-2' : ''
      }`}
    >
      <header className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-2.5">
        <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${SECTION_TONES[style.tone]}`}>
          <Icon className="size-4" />
        </span>
        <h3 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-slate-900">
          {section.title}
        </h3>
      </header>
      <div className="px-4 py-2.5">
        <Markdown className={MINUTES_BODY_CLASS}>{section.body}</Markdown>
      </div>
    </section>
  );
};

function formatDateTime(value: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatMonthDay(value: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

function dayKey(value: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

function startOfDay(value: string): string | undefined {
  if (!value) return undefined;
  return new Date(`${value}T00:00:00+08:00`).toISOString();
}

function endOfDay(value: string): string | undefined {
  if (!value) return undefined;
  return new Date(`${value}T23:59:59.999+08:00`).toISOString();
}

function safeFileName(value: string): string {
  return value.replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 80)
    || 'whatsapp-archive';
}

function minutesStatusLabel(item: ArchiveMinutesItem | undefined): string {
  if (!item || item.status === 'none') return '未生成';
  if (item.status === 'pending' || item.status === 'running') return '生成中…';
  if (item.status === 'failed') return '生成失败';
  return item.hasNewMessages ? '有新消息待更新' : '已生成';
}

export const ArchivePanel: React.FC = () => {
  const queryClient = useQueryClient();
  const [conversationSearch, setConversationSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [includeGroups, setIncludeGroups] = useState(false);
  const [downloading, setDownloading] = useState<ArchiveExportFormat | null>(null);
  const [notice, setNotice] = useState('');
  const [collaborating, setCollaborating] = useState(false);
  const [documentLink, setDocumentLink] = useState<{ conversationId: string; url: string } | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeView, setActiveView] = useState<'chat' | 'minutes'>('chat');
  const deferredConversationSearch = useDeferredValue(conversationSearch);
  const deferredMessageSearch = useDeferredValue(messageSearch);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const refreshArchive = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['archive-summary'] });
    void queryClient.invalidateQueries({ queryKey: ['archive-conversations'] });
    void queryClient.invalidateQueries({ queryKey: ['archive-messages'] });
  };

  const summary = useQuery({
    queryKey: ['archive-summary'],
    queryFn: archiveApi.getArchiveSummary,
    refetchInterval: 30000,
    refetchOnWindowFocus: 'always',
    retry: retryTransientQuery,
  });
  const collaboration = useQuery({
    queryKey: ['archive-collaboration'],
    queryFn: archiveApi.getArchiveCollaborationStatus,
    retry: retryTransientQuery,
  });
  const conversations = useQuery({
    queryKey: ['archive-conversations', deferredConversationSearch],
    queryFn: () => archiveApi.listArchiveConversations(
      deferredConversationSearch,
    ),
    retry: retryTransientQuery,
  });
  const selected: ArchiveConversationItem | undefined = useMemo(
    () => conversations.data?.items.find(
      (item: ArchiveConversationItem) => item.id === selectedId,
    ) || conversations.data?.items[0],
    [conversations.data, selectedId],
  );

  useEffect(() => {
    if (!selectedId && conversations.data?.items[0]) {
      setSelectedId(conversations.data.items[0].id);
    }
  }, [conversations.data, selectedId]);

  const bridge = useArchiveBridge(refreshArchive);
  const messages = useInfiniteQuery({
    queryKey: [
      'archive-messages',
      selected?.id,
      deferredMessageSearch,
      dateFrom,
      dateTo,
    ],
    queryFn: ({ pageParam }) => archiveApi.listArchiveMessages({
      conversationId: selected!.id,
      query: deferredMessageSearch,
      from: startOfDay(dateFrom),
      to: endOfDay(dateTo),
      cursor: pageParam || undefined,
      limit: 50,
    }),
    initialPageParam: '',
    getNextPageParam: (lastPage) => lastPage.nextCursor || undefined,
    enabled: Boolean(selected?.id),
    retry: retryTransientQuery,
  });
  const minutes = useQuery({
    queryKey: ['archive-minutes'],
    queryFn: archiveApi.getArchiveMinutes,
    refetchInterval: (query) => {
      const items = query.state.data as ArchiveMinutesItem[] | undefined;
      return items?.some((item) => item.status === 'pending' || item.status === 'running') ? 3000 : false;
    },
    retry: retryTransientQuery,
  });
  const minutesByConversation: Map<string, ArchiveMinutesItem> = useMemo(
    () => new Map((minutes.data || []).map((item) => [item.conversationId, item])),
    [minutes.data],
  );
  const selectedMinutes = selected ? minutesByConversation.get(selected.id) : undefined;
  const minutesDoc = useMemo(
    () => (selectedMinutes?.body ? splitMinutes(selectedMinutes.body) : null),
    [selectedMinutes?.body],
  );
  const minutesMetaChips = useMemo(
    () => (minutesDoc?.meta || [])
      .filter((line) => !line.includes('可能不准确') && !line.startsWith('沟通对象'))
      .flatMap((line) => line.split(/[，,]/).map((part) => part.trim()).filter(Boolean)),
    [minutesDoc?.meta],
  );
  const minutesDisclaimer = minutesDoc?.meta.find((line) => line.includes('可能不准确'));
  const generateMinutes = useMutation({
    mutationFn: () => archiveApi.generateArchiveMinutes(selected!.id, true),
    onSuccess: () => {
      setNotice(`已开始为 ${selected?.displayName} 生成智能纪要`);
      void minutes.refetch();
    },
    onError: (error: Error) => setNotice(error.message),
  });
  const generateAllMinutes = useMutation({
    mutationFn: archiveApi.generateAllArchiveMinutes,
    onSuccess: (result) => {
      setNotice(`已排队 ${result.queued} 个会话，跳过 ${result.skipped} 个`);
      void minutes.refetch();
    },
    onError: (error: Error) => setNotice(error.message),
  });
  const messageItems: ArchiveMessageItem[] = useMemo(
    () => (messages.data?.pages || [])
      .flatMap((page) => page.items)
      .filter(Boolean),
    [messages.data],
  );
  const progress = bridge.progress;
  const staleRunning = Boolean(
    progress?.running
    && progress.updatedAt
    && Date.now() - Date.parse(progress.updatedAt) > 120000,
  );
  const running = Boolean(progress?.running && !staleRunning);
  const archiveError = progress?.error
    || summary.error?.message
    || collaboration.error?.message
    || conversations.error?.message
    || messages.error?.message;
  const minutesBusy = selectedMinutes?.status === 'pending' || selectedMinutes?.status === 'running';
  const filtered = Boolean(messageSearch || dateFrom || dateTo);

  const handleExport = async (format: ArchiveExportFormat): Promise<void> => {
    if (!selected) return;
    setDownloading(format);
    setNotice('');
    try {
      const blob = await archiveApi.downloadArchive(selected.id, format);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const date = new Date().toISOString().slice(0, 10);
      anchor.href = url;
      anchor.download = `${safeFileName(selected.displayName)}-${date}.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setNotice(`已导出 ${selected.displayName} 的全部已归档消息`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '导出失败，请重试');
    } finally {
      setDownloading(null);
    }
  };

  const handleCollaboration = async (document: boolean): Promise<void> => {
    if (!selected || collaborating) return;
    const conversationId = selected.id;
    setCollaborating(true);
    setNotice('');
    try {
      if (document) {
        const result = await archiveApi.createArchiveDocument(conversationId);
        setDocumentLink({ conversationId, url: result.url });
        setNotice(result.message);
      } else {
        await archiveApi.syncArchiveDirectory(conversationId);
        setNotice(`已将 ${selected.displayName} 的聊天目录同步到现有台账，未上传消息正文`);
      }
    } catch (error) {
      const message: unknown = isAxiosError(error) ? error.response?.data?.message : undefined;
      setNotice(typeof message === 'string' ? message : error instanceof Error ? error.message : '协同操作失败，请重试');
    } finally {
      setCollaborating(false);
    }
  };

  const tabClass = (active: boolean): string => (
    `inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors ${
      active
        ? 'bg-slate-900 text-white'
        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
    }`
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-50">
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8 shrink-0 text-slate-500"
          onClick={() => setSidebarOpen((value) => !value)}
          title={sidebarOpen ? '收起联系人列表' : '展开联系人列表'}
        >
          {sidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeft className="size-4" />}
        </Button>
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap text-[12px] text-slate-500">
          <span className="shrink-0 text-[13px] font-semibold text-slate-900">聊天档案</span>
          <span className="text-slate-300">·</span>
          <span className="shrink-0">
            联系人 <b className="font-semibold text-slate-900">{summary.data?.conversationCount || 0}</b>
          </span>
          <span className="shrink-0">
            消息 <b className="font-semibold text-slate-900">{summary.data?.messageCount || 0}</b>
          </span>
          <span className="shrink-0">
            今日 <b className="font-semibold text-slate-900">+{summary.data?.todayCount || 0}</b>
          </span>
          <span className="hidden truncate xl:inline">
            最近归档 {summary.data?.lastSyncAt ? formatDateTime(summary.data.lastSyncAt) : '尚未归档'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <label className="flex items-center gap-1.5 text-[12px] text-slate-600">
            <input
              type="checkbox"
              checked={includeGroups}
              onChange={(event) => setIncludeGroups(event.target.checked)}
              disabled={running}
            />
            群聊
          </label>
          {running ? (
            <Button
              size="sm"
              variant="outline"
              onClick={bridge.stop}
              className="h-8 text-[12px]"
            >
              <Square className="size-3.5" />
              停止归档
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => bridge.start(includeGroups)}
              disabled={bridge.requesting}
              className="h-8 text-[12px]"
            >
              {bridge.requesting
                ? <Loader2 className="size-3.5 animate-spin" />
                : <RefreshCw className="size-3.5" />}
              归档已有聊天
            </Button>
          )}
        </div>
      </div>

      {(running || Boolean(progress?.processed && staleRunning)) && (
        <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-3 py-1.5 text-[11px] text-slate-600">
          <span className="shrink-0">
            {running
              ? `正在处理 ${progress?.processed || 0} / ${progress?.total || 0} 位联系人`
              : `本次新增 ${progress?.newCount || 0} 条，完成 ${progress?.processed || 0} 位联系人`}
          </span>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-blue-600 transition-[width]"
              style={{
                width: `${progress?.total
                  ? Math.min(100, (progress.processed / progress.total) * 100)
                  : 3}%`,
              }}
            />
          </div>
          {staleRunning && <span className="shrink-0 text-amber-700">上次任务可能已中断</span>}
        </div>
      )}
      {archiveError && !notice && (
        <div className="shrink-0 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900">
          {archiveError}
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {sidebarOpen && (
          <aside className="flex w-56 shrink-0 flex-col border-r border-slate-200 bg-white">
            <div className="p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-slate-400" />
                <Input
                  value={conversationSearch}
                  onChange={(event) => setConversationSearch(event.target.value)}
                  placeholder="搜索联系人..."
                  className="h-8 pl-8 text-[12px]"
                />
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pb-2">
              {conversations.isLoading && (
                <div className="flex items-center gap-2 px-3 py-4 text-xs text-slate-500">
                  <Loader2 className="size-3.5 animate-spin" />
                  正在读取档案
                </div>
              )}
              {!conversations.isLoading && !conversations.data?.items.length && (
                <div className="px-3 py-5 text-center text-xs leading-6 text-slate-500">
                  还没有聊天档案。
                  <br />
                  点击右上角“归档已有聊天”开始。
                </div>
              )}
              {(conversations.data?.items || []).map(
                (conversation: ArchiveConversationItem) => {
                  const itemMinutes = minutesByConversation.get(conversation.id);
                  const active = selected?.id === conversation.id;
                  return (
                    <button
                      key={conversation.id}
                      type="button"
                      onClick={() => setSelectedId(conversation.id)}
                      className={`block w-full px-3 py-2 text-left transition-colors ${
                        active
                          ? 'border-l-2 border-l-blue-600 bg-blue-50/60'
                          : 'border-l-2 border-l-transparent hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-900">
                          {conversation.displayName}
                        </span>
                        {itemMinutes?.body && (
                          <Sparkles
                            className={`size-3 shrink-0 ${
                              itemMinutes.hasNewMessages ? 'text-amber-500' : 'text-blue-500'
                            }`}
                          />
                        )}
                        <span className="shrink-0 text-[11px] text-slate-400">
                          {conversation.messageCount}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {formatMonthDay(conversation.lastMessageAt)}
                        {conversation.lastError && (
                          <span className="ml-1 text-amber-700">· {conversation.lastError}</span>
                        )}
                      </div>
                    </button>
                  );
                },
              )}
            </div>
          </aside>
        )}

        <section className="flex min-w-0 flex-1 flex-col bg-white">
          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-[13px] text-slate-400">
              <Inbox className="size-8 text-slate-300" />
              {conversations.isLoading
                ? '正在读取档案…'
                : conversations.data?.items.length
                  ? '请选择联系人查看完整聊天'
                  : '暂无归档联系人，可点击右上角「归档已有聊天」'}
            </div>
          ) : (
            <>
              <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-slate-100 px-3 py-1.5">
                <div className="flex min-w-0 flex-1 items-baseline gap-2">
                  <h2 className="truncate text-[14px] font-semibold text-slate-900">
                    {selected.displayName}
                  </h2>
                  <span className="truncate text-[11px] text-slate-400">
                    {selected.messageCount} 条 · {formatDateTime(selected.firstMessageAt)} 至 {formatDateTime(selected.lastMessageAt)}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveView('chat')}
                    className={tabClass(activeView === 'chat')}
                    aria-pressed={activeView === 'chat'}
                  >
                    <MessageSquareText className="size-3.5" />
                    聊天记录
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView('minutes')}
                    className={tabClass(activeView === 'minutes')}
                    aria-pressed={activeView === 'minutes'}
                  >
                    <Sparkles className="size-3.5" />
                    智能纪要
                    <span className={`text-[11px] font-normal ${
                      minutesBusy ? 'text-blue-300' : activeView === 'minutes' ? 'text-slate-300' : 'text-slate-400'
                    }`}>
                      {minutesStatusLabel(selectedMinutes)}
                    </span>
                  </button>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-8 text-slate-500"
                    disabled={collaborating || !collaboration.data?.directoryReady}
                    onClick={() => void handleCollaboration(false)}
                    title="将当前联系人目录同步到客户台账所在的多维表格，不含聊天正文"
                  >
                    {collaborating ? <Loader2 className="size-4 animate-spin" /> : <FolderSync className="size-4" />}
                  </Button>
                  {collaboration.data?.directoryReady && (
                    <UniversalLink
                      to={collaboration.data.directoryUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex size-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      title="打开聊天目录"
                    >
                      <ExternalLink className="size-4" />
                    </UniversalLink>
                  )}
                  {collaboration.data?.documentReady && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8 text-slate-500"
                      disabled={collaborating}
                      onClick={() => void handleCollaboration(true)}
                      title="在客户配置的文件夹中生成完整聊天快照，权限继承该文件夹"
                    >
                      <FileText className="size-4" />
                    </Button>
                  )}
                  {documentLink?.conversationId === selected.id && (
                    <UniversalLink
                      to={documentLink.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[11px] text-blue-600 hover:bg-blue-50"
                    >
                      聊天文档
                      <ExternalLink className="size-3" />
                    </UniversalLink>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-8 text-slate-500"
                        disabled={downloading !== null}
                        title="导出聊天记录"
                      >
                        {downloading
                          ? <Loader2 className="size-4 animate-spin" />
                          : <Download className="size-4" />}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => void handleExport('csv')}>
                        导出 Excel / CSV
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void handleExport('jsonl')}>
                        导出 JSONL 备份
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              {activeView === 'chat' ? (
                <>
                  <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 bg-slate-50/60 px-3 py-1.5">
                    <div className="relative min-w-0 flex-1">
                      <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-slate-400" />
                      <Input
                        value={messageSearch}
                        onChange={(event) => setMessageSearch(event.target.value)}
                        placeholder="搜索聊天内容..."
                        className="h-8 bg-white pl-8 text-xs"
                      />
                    </div>
                    <Input
                      type="date"
                      value={dateFrom}
                      onChange={(event) => setDateFrom(event.target.value)}
                      className="h-8 w-[132px] bg-white text-xs"
                      aria-label="开始日期"
                    />
                    <span className="text-[11px] text-slate-400">至</span>
                    <Input
                      type="date"
                      value={dateTo}
                      onChange={(event) => setDateTo(event.target.value)}
                      className="h-8 w-[132px] bg-white text-xs"
                      aria-label="结束日期"
                    />
                    {filtered && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-[11px] text-slate-500"
                        onClick={() => {
                          setMessageSearch('');
                          setDateFrom('');
                          setDateTo('');
                        }}
                      >
                        <X className="size-3.5" />
                        清除
                      </Button>
                    )}
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/40 px-4 py-3">
                    {messages.isLoading && (
                      <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
                        <Loader2 className="size-4 animate-spin" />
                        正在读取聊天
                      </div>
                    )}
                    {!messages.isLoading && !messageItems.length && (
                      <div className="py-12 text-center text-xs text-slate-500">
                        {filtered ? '当前条件下没有已归档消息' : '当前联系人还没有已归档消息'}
                      </div>
                    )}
                    <div className="space-y-1.5">
                      {messageItems.map((message: ArchiveMessageItem, index: number) => {
                        const previousDay = index > 0 ? dayKey(messageItems[index - 1].sentAt) : '';
                        const currentDay = dayKey(message.sentAt);
                        const showDay = Boolean(currentDay) && currentDay !== previousDay;
                        return (
                          <React.Fragment key={message.id}>
                            {showDay && (
                              <div className="flex items-center gap-3 py-2">
                                <span className="h-px flex-1 bg-slate-200" />
                                <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] text-slate-400 ring-1 ring-slate-200">
                                  {currentDay}
                                </span>
                                <span className="h-px flex-1 bg-slate-200" />
                              </div>
                            )}
                            <div className={`flex ${message.direction === 'out' ? 'justify-end' : 'justify-start'}`}>
                              <div
                                className={`max-w-[72%] rounded-lg border px-3 py-1.5 text-[13px] leading-5 shadow-2xs ${
                                  message.direction === 'out'
                                    ? 'border-blue-200 bg-blue-50 text-slate-800'
                                    : 'border-slate-200 bg-white text-slate-800'
                                }`}
                              >
                                <div className="mb-0.5 flex items-center justify-between gap-3 text-[10px] text-slate-400">
                                  <span>
                                    {message.direction === 'out' ? '我方' : selected.displayName}
                                  </span>
                                  <span>{formatDateTime(message.sentAt)}</span>
                                </div>
                                <div className="whitespace-pre-wrap break-words">
                                  {message.body}
                                </div>
                                {message.messageType !== 'chat' && (
                                  <div className="mt-0.5 text-right text-[10px] text-slate-400">
                                    {messageTypeLabels[message.messageType] || message.messageType}
                                  </div>
                                )}
                              </div>
                            </div>
                          </React.Fragment>
                        );
                      })}
                    </div>
                    {messages.hasNextPage && (
                      <div className="mt-4 text-center">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void messages.fetchNextPage()}
                          disabled={messages.isFetchingNextPage}
                          className="h-8 text-xs"
                        >
                          {messages.isFetchingNextPage
                            ? <Loader2 className="size-3.5 animate-spin" />
                            : <MessageSquareText className="size-3.5" />}
                          加载更早消息
                        </Button>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/70">
                    <div className="mx-auto w-full max-w-6xl space-y-3 p-3 md:p-4">
                      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950 px-5 py-4 text-white shadow-sm">
                        <div className="pointer-events-none absolute -top-20 -right-16 size-56 rounded-full bg-blue-500/25 blur-3xl" />
                        <div className="relative flex flex-wrap items-start gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 text-[11px] font-medium tracking-wider text-blue-200">
                              <Sparkles className="size-3.5" />
                              AI 智能纪要
                            </div>
                            <h2 className="mt-1 truncate text-[20px] font-semibold tracking-tight">
                              {minutesDoc?.title || `${selected.displayName} 沟通纪要`}
                            </h2>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                              {minutesMetaChips.map((chip) => (
                                <span
                                  key={chip}
                                  className="rounded-full bg-white/10 px-2.5 py-1 text-slate-200 ring-1 ring-white/15"
                                >
                                  {chip}
                                </span>
                              ))}
                              {!minutesDoc && (
                                <span className="rounded-full bg-white/10 px-2.5 py-1 text-slate-200 ring-1 ring-white/15">
                                  {selected.messageCount} 条已归档消息
                                </span>
                              )}
                              <span className="rounded-full bg-white/10 px-2.5 py-1 text-slate-200 ring-1 ring-white/15">
                                {selectedMinutes?.coveredUntil
                                  ? `覆盖至 ${formatDateTime(selectedMinutes.coveredUntil)}`
                                  : '尚未生成'}
                              </span>
                              {selectedMinutes?.hasNewMessages && selectedMinutes.body && (
                                <span className="rounded-full bg-amber-400/15 px-2.5 py-1 text-amber-200 ring-1 ring-amber-300/30">
                                  之后还有新消息
                                </span>
                              )}
                            </div>
                            <p className="mt-2 max-w-2xl text-[11px] leading-5 text-slate-400">
                              {minutesDisclaimer
                                || '本纪要由 AI 根据已归档的 WhatsApp 聊天记录生成，可能不准确，请核对后使用。'}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 border border-white/20 bg-white/5 text-[12px] text-white hover:bg-white/15"
                              disabled={generateAllMinutes.isPending}
                              title="为没有纪要或已有新消息的联系人批量生成"
                              onClick={() => {
                                setNotice('');
                                generateAllMinutes.mutate();
                              }}
                            >
                              {generateAllMinutes.isPending && <Loader2 className="size-3.5 animate-spin" />}
                              全部生成
                            </Button>
                            <Button
                              size="sm"
                              className="h-8 bg-white text-[12px] text-slate-900 hover:bg-slate-100"
                              disabled={!selected || generateMinutes.isPending || minutesBusy}
                              onClick={() => {
                                setNotice('');
                                generateMinutes.mutate();
                              }}
                            >
                              {(generateMinutes.isPending || minutesBusy) && <Loader2 className="size-3.5 animate-spin" />}
                              {selectedMinutes?.body ? '重新生成' : '生成纪要'}
                            </Button>
                          </div>
                        </div>
                      </div>

                      {minutes.isLoading ? (
                        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-8 text-[13px] text-slate-500">
                          <Loader2 className="size-4 animate-spin" />
                          正在读取纪要
                        </div>
                      ) : minutesBusy ? (
                        <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-14 text-center">
                          <Loader2 className="size-6 animate-spin text-blue-600" />
                          <p className="text-[13px] text-slate-500">正在按完整聊天记录整理纪要，通常需要半分钟到一分钟。</p>
                        </div>
                      ) : minutesDoc?.sections.length ? (
                        <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
                          {minutesDoc.intro && (
                            <section className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-[0_1px_3px_rgba(15,23,42,0.06)] md:col-span-2">
                              <Markdown className={MINUTES_BODY_CLASS}>{minutesDoc.intro}</Markdown>
                            </section>
                          )}
                          {minutesDoc.sections.map((section) => (
                            <MinutesCard key={section.title} section={section} />
                          ))}
                        </div>
                      ) : selectedMinutes?.error ? (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">
                          {selectedMinutes.error}
                        </div>
                      ) : (
                        <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
                          <Sparkles className="size-7 text-slate-300" />
                          <p className="max-w-md text-[13px] leading-6 text-slate-500">
                            还没有纪要。点击「生成纪要」会按该联系人的完整聊天记录，整理成总结、关键信息、待办、
                            智能章节、关键决策、待确认风险和金句时刻。
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </section>
      </div>

      {notice && (
        <div
          role="status"
          className="absolute right-4 bottom-4 z-50 flex max-w-sm items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 shadow-lg"
        >
          <span className="min-w-0 break-words">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="shrink-0 text-slate-400 hover:text-slate-700"
            aria-label="关闭提示"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
