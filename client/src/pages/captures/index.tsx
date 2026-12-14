import { AccountMenu } from './AccountMenu';
import SamplePanel from '../samples/SamplePanel';
import { WebResearchPanel } from './knowledge/WebResearchPanel';
import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  RefreshCw,
  Search,
  Shirt,
  Sparkles,
  X,
} from 'lucide-react';
import { capabilityClient } from '@lark-apaas/client-toolkit';
import { logger } from '@lark-apaas/client-toolkit/logger';
import { captureHistory } from '@/api/captures';
import { listArchiveConversations, listArchiveMessages } from '@/api/archive';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCaptures } from '@/hooks/use-captures';
import { useCaptureBridge } from '@/hooks/use-capture-bridge';
import { apiErrorText, retryTransientQuery } from '@/utils/api-error';
import {
  CAPTURE_STATUS_LABELS,
  CUSTOMER_PRIORITY_LABELS,
  CUSTOMER_STAGE_LABELS,
  type ArchiveMessageItem,
  type CaptureInput,
  type CaptureItem,
  type CustomerRecord,
  type CustomerStage,
  type HistoricalQuote,
  type IngestResponse,
  type MessageChange,
  type ReplyLanguage,
  type ReplyStyle,
  type Scenario,
} from '@shared/api.interface';
import { CustomerLedgerPanel } from './CustomerLedgerPanel';
import { QuoteCenterPanel } from './QuoteCenterPanel';
import { KnowledgeConfigPanel } from './KnowledgeConfigPanel';
import { WorkbenchSideTools } from './WorkbenchSideTools';
import { ArchivePanel } from '../archive/ArchivePanel';
import { AppSidebar, getNavItem, type NavModule } from './AppSidebar';
import { DueDiligencePanel } from './DueDiligencePanel';
import { LocalSettingsPanel } from './LocalSettingsPanel';

type CenterTab = 'workspace' | 'websearch' | 'source';

function formatTime(value: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatMessageTime(value: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

const CapturesPage: React.FC = () => {
  const {
    query,
    workspace,
    ingest,
    retry,
    analyze,
    saveDraft,
    saveWorkspace,
    upsertCustomer,
    saveQuote,
    bitableStatus,
    testBitable,
    provisionBitable,
    syncBitableCustomers,
    syncBitableQuotes,
    saveSearch,
    extractCustomer,
    runWebSearch,
    searchStreamText,
    streaming,
    processingError,
    workspaceError,
  } = useCaptures();

  const [activeModule, setActiveModule] = useState<NavModule>('workbench');
  const [centerTab, setCenterTab] = useState<CenterTab>('workspace');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [queueFilter, setQueueFilter] = useState<string>('');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [selectedRevisionId, setSelectedRevisionId] = useState<string>('');
  const [notice, setNotice] = useState<string>('');
  const [pendingDdCustomer, setPendingDdCustomer] = useState<CustomerRecord | null>(null);
  const [pendingQuoteCustomer, setPendingQuoteCustomer] = useState<CustomerRecord | null>(null);
  const [replyDraftText, setReplyDraftText] = useState<string>('');
  const [replyCopied, setReplyCopied] = useState<boolean>(false);
  const [showSamplePicker, setShowSamplePicker] = useState<boolean>(false);
  const messageListRef = useRef<HTMLDivElement | null>(null);

  const sampleLibraryQuery = useQuery({
    queryKey: ['workbench-sample-picker'],
    queryFn: async () => {
      const res = await capabilityClient
        .load('sample_clothing_material_library_1')
        .call<{ records?: Array<{ id: string; record: Record<string, any> }> }>('searchRecords', {});
      return res?.records || [];
    },
    enabled: showSamplePicker,
    staleTime: 60_000,
  });

  const items: CaptureItem[] = query.data?.items || [];
  const filteredItems: CaptureItem[] = items.filter((item) => {
    const customer = workspace.customers.find((c) => c.conversationKey === item.conversationKey);
    if (stageFilter !== 'all') {
      if (stageFilter === 'quotation' && customer?.stage !== 'quotation' && item.status !== 'pending') return false;
      if (stageFilter === 'sampling' && customer?.stage !== 'sampling') return false;
      if (stageFilter === 'production' && customer?.stage !== 'production') return false;
    }
    if (!queueFilter.trim()) return true;
    const kw = queueFilter.toLowerCase();
    return (
      item.conversationName.toLowerCase().includes(kw) ||
      item.lastMessage.toLowerCase().includes(kw) ||
      item.customerCode.toLowerCase().includes(kw) ||
      (customer?.company || '').toLowerCase().includes(kw)
    );
  });

  const selected: CaptureItem | undefined =
    items.find((item: CaptureItem) => item.conversationKey === selectedKey) || filteredItems[0] || items[0];

  const received = (result: IngestResponse): void => {
    setSelectedKey(result.capture.conversationKey);
    setNotice(
      result.duplicate
        ? '无新增消息，已沿用当前结果'
        : `已同步：新增 ${result.newCount} 条，修改 ${result.editedCount} 条`,
    );
  };

  const handleDockAction = (action: string, payload: Record<string, unknown>): void => {
    const targetKey = typeof payload.conversationKey === 'string' ? payload.conversationKey : selected?.conversationKey;
    const targetItem = items.find((i) => i.conversationKey === targetKey) || selected;
    if (action === 'refresh') {
      void query.refetch();
    } else if (action === 'regenerate' && targetItem) {
      analyze.mutate({
        id: targetItem.id,
        preferences: {
          scenario: (payload.scenario as Scenario) || targetItem.scenario,
          industryProfile: targetItem.industryProfile,
          replyStyle: (payload.replyStyle as ReplyStyle) || targetItem.replyStyle,
          replyLanguage: (payload.replyLanguage as ReplyLanguage) || targetItem.replyLanguage,
        },
      });
    } else if (action === 'saveDraft' && targetItem && typeof payload.replyText === 'string') {
      saveDraft.mutate({
        id: targetItem.id,
        input: { replyText: payload.replyText, summary: targetItem.summary },
      });
    } else if (action === 'extractCustomer' && targetItem) {
      const existing = workspace.customers.find((c) => c.conversationKey === targetItem.conversationKey);
      extractCustomer.mutate({
        item: targetItem,
        existing,
        syncToBitable: Boolean(payload.syncToBitable),
      });
    } else if (action === 'upsertCustomer' && payload.customer) {
      upsertCustomer.mutate({
        customer: payload.customer as CustomerRecord,
        syncToBitable: Boolean(payload.syncToBitable),
      });
    } else if (action === 'saveQuote' && payload.quote) {
      saveQuote.mutate({
        quote: payload.quote as HistoricalQuote,
        syncToBitable: Boolean(payload.syncToBitable),
      });
    }
  };

  const bridge = useCaptureBridge(ingest.mutateAsync, received, handleDockAction);
  const currentStream = streaming?.id === selected?.id ? streaming : null;
  const analysisText: string = currentStream?.analysis || selected?.summary || '';
  const liveReplyText: string = currentStream?.reply || selected?.replyText || '';

  useEffect(() => {
    setReplyDraftText(liveReplyText);
  }, [selected?.id, liveReplyText]);

  const lastDockPush = useRef(0);
  useEffect(() => {
    const dockItem = (item: CaptureItem | undefined) => item ? ({
      id: item.id, conversationKey: item.conversationKey, conversationName: item.conversationName,
      status: item.status, revision: item.revision, messageCount: item.messageCount,
      summary: item.summary, replyText: item.replyText, replyLanguage: item.replyLanguage, lastMessage: item.lastMessage,
    }) : null;
    const push = (): void => {
      if (streaming && Date.now() - lastDockPush.current < 100) return;
      lastDockPush.current = Date.now();
      bridge.broadcastState({
        items: items.map(dockItem), selected: dockItem(selected), streaming,
        workspace: { customers: workspace.customers, quoteRules: workspace.quoteRules, knowledgeMode: workspace.knowledgeMode },
      });
    };
    push();
    const timer = window.setInterval(push, 15000);
    return () => window.clearInterval(timer);
  }, [items, selected, streaming, workspace]);

  useEffect(() => {
    if (!selected) return;
    setSelectedRevisionId(selected.id);
  }, [selected?.id, selected?.conversationKey, workspace.customers]);

  const historyQuery = useQuery({
    queryKey: ['capture-history', selected?.id],
    queryFn: () => captureHistory(selected!.id),
    enabled: Boolean(selected?.id && centerTab === 'source'),
    retry: retryTransientQuery,
  });

  const archiveConversationsQuery = useQuery({
    queryKey: ['workbench-archive-conversations'],
    queryFn: () => listArchiveConversations(),
    enabled: activeModule === 'workbench' && Boolean(selected?.conversationKey),
    staleTime: 60000,
    retry: retryTransientQuery,
  });
  const archiveItems = archiveConversationsQuery.data?.items || [];
  const archiveConversation =
    archiveItems.find(
      (conversation) => conversation.conversationKey === selected?.conversationKey,
    ) ||
    archiveItems.find(
      (conversation) =>
        conversation.displayName === selected?.conversationName &&
        conversation.messageCount > 0,
    );
  const recentMessagesQuery = useQuery({
    queryKey: ['workbench-recent-messages', archiveConversation?.id],
    queryFn: () =>
      listArchiveMessages({ conversationId: archiveConversation!.id, limit: 20 }),
    enabled:
      activeModule === 'workbench' &&
      centerTab === 'workspace' &&
      Boolean(archiveConversation?.id),
    retry: retryTransientQuery,
  });
  const recentMessages: ArchiveMessageItem[] = [
    ...(recentMessagesQuery.data?.items || []),
  ].reverse();

  useEffect(() => {
    const container = messageListRef.current;
    if (!container) return;
    const frame = requestAnimationFrame(() => {
      container.scrollTop = container.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [recentMessages.length, selected?.conversationKey, recentMessagesQuery.isSuccess]);

  const health = bridge.health;
  const stale: boolean = Boolean(
    health?.enabled && (!health.lastCheckedAt || Date.now() - Date.parse(health.lastCheckedAt) > 45000),
  );
  const isLiveConnected = Boolean(bridge.connected && health?.enabled && !health.lastError && !stale);
  const error: string =
    bridge.error ||
    (query.error ? apiErrorText(query.error) : '') ||
    (analyze.error ? apiErrorText(analyze.error) : '') ||
    (retry.error ? apiErrorText(retry.error) : '') ||
    processingError;

  const generate = (overrides?: { scenario?: Scenario; replyStyle?: ReplyStyle; replyLanguage?: ReplyLanguage }): void => {
    if (!selected) return;
    analyze.mutate({
      id: selected.id,
      preferences: {
        scenario: overrides?.scenario || selected.scenario,
        industryProfile: selected.industryProfile,
        replyStyle: overrides?.replyStyle || selected.replyStyle,
        replyLanguage: overrides?.replyLanguage || selected.replyLanguage,
      },
    });
    setNotice('已触发大模型结合飞书 Wiki 知识库重新拟定回复');
  };

  const handleJumpToDueDiligence = (cust: CustomerRecord): void => {
    setPendingDdCustomer({ ...cust });
    setActiveModule('due_diligence');
  };

  const handleJumpToQuote = (cust: CustomerRecord): void => {
    setPendingQuoteCustomer({ ...cust });
    setActiveModule('quotes');
  };

  const customerMap = new Map<string, CustomerRecord>(
    workspace.customers.map((c) => [c.conversationKey, c]),
  );
  const customer = selected ? customerMap.get(selected.conversationKey) || null : null;
  const stageOrderMap: Record<CustomerStage, number> = {
    discovery: 1,
    quotation: 2,
    sampling: 3,
    negotiation: 4,
    production: 4,
    aftersales: 4,
  };
  const currentStageOrder = stageOrderMap[customer?.stage || 'quotation'] || 2;

  const handleUpdateStage = (newStage: CustomerStage): void => {
    if (!customer) return;
    const updated: CustomerRecord = {
      ...customer,
      stage: newStage,
      updatedAt: new Date().toISOString(),
    };
    upsertCustomer.mutate({ customer: updated, syncToBitable: true });
    setNotice(`商机阶段已推进至：${CUSTOMER_STAGE_LABELS[newStage]}`);
  };

  const navItem = getNavItem(activeModule);
  const connectionLabel = isLiveConnected ? '实时监听' : bridge.connected ? '插件待命' : '插件未连接';
  const connectionDetail = isLiveConnected
    ? `已连接 · ${health?.boundTitle || '实时监听'}`
    : bridge.connected
      ? '浏览器插件已连接，等待启用监听'
      : '未检测到浏览器插件';

  return (
    <div className="flex h-screen overflow-hidden bg-[#f4f6f9] text-slate-900 font-sans">
      <AppSidebar
        activeModule={activeModule}
        onNavigate={setActiveModule}
        connectionLabel={connectionLabel}
        connectionDetail={connectionDetail}
        connected={bridge.connected}
        live={isLiveConnected}
        syncing={bridge.syncing}
        onSyncNow={bridge.syncNow}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-5 font-sans">
        <div className="min-w-0">
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-slate-900">
            {navItem.label}
          </h1>
          <p className="mt-0.5 truncate text-[13px] text-slate-600">{navItem.description}</p>
        </div>

        <div className="flex shrink-0 items-center gap-2 text-xs">
          {notice && (
            <span className="max-w-64 truncate rounded bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">
              {notice}
            </span>
          )}

          <a
            href="https://gcnmxnk67v98.feishu.cn/docx/NZD1dTdEtoVAIpxZARacYeXRnrg"
            target="_blank"
            rel="noopener noreferrer"
            title="在新窗口打开飞书云文档版《项目产品演示与使用说明》"
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-gradient-to-r from-[#0a3a78] to-[#1d4ed8] px-3 text-[12px] font-semibold text-white shadow-xs transition-all hover:brightness-110"
          >
            <BookOpen className="size-3.5 shrink-0" />
            <span>项目演示说明书</span>
            <ExternalLink className="size-3 shrink-0 opacity-85" />
          </a>

          <AccountMenu />
        </div>
      </header>

      {workspaceError && (
        <div role="alert" className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          团队配置读取失败：{apiErrorText(workspaceError)}。请刷新重试，当前空白不代表资料已删除。
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900"
        >
          <span className="min-w-0 break-words">{error}</span>
          <Button size="sm" variant="secondary" className="shrink-0" onClick={() => void query.refetch()}>
            重试
          </Button>
        </div>
      )}

      {/* 全屏固定主内容区 */}
      <main className="flex min-h-0 flex-1 overflow-hidden">
        {activeModule === 'archive' && <ArchivePanel />}
        {activeModule === 'samples' && <SamplePanel />}
        {activeModule === 'due_diligence' && (
          <DueDiligencePanel
            workspace={workspace}
            initialCustomer={pendingDdCustomer}
            onJumpToQuote={handleJumpToQuote}
            onSaveToLedger={(customerRec) =>
              upsertCustomer.mutate({ customer: customerRec, syncToBitable: false })
            }
          />
        )}
        {activeModule === 'settings' && <LocalSettingsPanel />}

        {activeModule === 'customers' && (
          <div className="flex-1 overflow-hidden">
            <CustomerLedgerPanel
              workspace={workspace}
              saving={saveWorkspace.isPending || upsertCustomer.isPending}
              onSaveWorkspace={(next) => saveWorkspace.mutate(next)}
              onUpsertCustomer={(customerRec, syncToBitable) =>
                upsertCustomer.mutate({ customer: customerRec, syncToBitable })
              }
              bitableStatus={bitableStatus.data}
              bitableSyncing={syncBitableCustomers.isPending}
              onTestBitable={() => testBitable.mutateAsync(undefined)}
              onProvisionBitable={async () => {
                await provisionBitable.mutateAsync(undefined);
              }}
              onSyncCustomers={(ids) => syncBitableCustomers.mutateAsync(ids)}
              onInvestigateCustomer={handleJumpToDueDiligence}
              onQuoteCustomer={handleJumpToQuote}
              onSelectConversation={(conversationKey) => {
                setSelectedKey(conversationKey);
                setActiveModule('workbench');
              }}
            />
          </div>
        )}

        {activeModule === 'quotes' && (
          <div className="flex-1 overflow-hidden">
            <QuoteCenterPanel
              workspace={workspace}
              saving={saveWorkspace.isPending || saveQuote.isPending}
              onSaveWorkspace={(next) => saveWorkspace.mutateAsync(next)}
              bitableStatus={bitableStatus.data}
              bitableSyncing={syncBitableQuotes.isPending}
              onSyncQuotes={(ids) => syncBitableQuotes.mutateAsync(ids)}
              onSaveQuoteRecord={(quote, syncToBitable) =>
                saveQuote.mutate({ quote, syncToBitable })
              }
              initialCustomer={pendingQuoteCustomer}
            />
          </div>
        )}

        {activeModule === 'knowledge' && (
          <div className="flex-1 overflow-hidden">
            <KnowledgeConfigPanel
              workspace={workspace}
              saving={saveWorkspace.isPending}
              onSaveWorkspace={(next) => saveWorkspace.mutateAsync(next)}
            />
          </div>
        )}

        {activeModule === 'workbench' && (
          <div className="flex flex-col min-h-0 flex-1 overflow-hidden bg-[#f4f6f9]">
            {/* Salesforce 客户 360° 抬头横幅 */}
            {selected && (
              <div className="bg-white border-b border-[#dddbda] px-4 py-2.5 flex items-center justify-between shrink-0 shadow-2xs font-sans">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded bg-[#7f8de1] text-white flex items-center justify-center font-bold text-sm shrink-0">
                    {selected.conversationName.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-[15px] font-semibold text-slate-900">
                        {selected.conversationName}
                      </h2>
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-[#0a3a78]">
                        {CUSTOMER_PRIORITY_LABELS[customer?.priority || 'medium']}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[12px] text-slate-500">
                      {[customer?.company, customer?.country, 'WhatsApp 直连']
                        .filter((value) => value && value !== '待确认')
                        .join(' · ')}
                    </div>
                  </div>
                </div>

                {/* 阶段推进状态 Chevron */}
                <div className="flex overflow-hidden rounded-md border border-slate-200 bg-slate-50 text-[12px]">
                  <button
                    type="button"
                    onClick={() => handleUpdateStage('discovery')}
                    className={`px-3 py-1 font-semibold transition-colors ${
                      currentStageOrder >= 1 ? 'bg-[#4bca81] text-white' : 'text-[#54698d] hover:bg-slate-200'
                    }`}
                  >
                    1. 初步接洽 {currentStageOrder >= 1 ? '✔' : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdateStage('quotation')}
                    className={`px-3 py-1 font-semibold transition-colors ${
                      currentStageOrder === 2
                        ? 'bg-[#0176d3] text-white'
                        : currentStageOrder > 2
                        ? 'bg-[#4bca81] text-white'
                        : 'text-[#54698d] hover:bg-slate-200'
                    }`}
                  >
                    2. 询价核算 {currentStageOrder === 2 ? '➔' : currentStageOrder > 2 ? '✔' : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdateStage('sampling')}
                    className={`px-3 py-1 font-semibold transition-colors ${
                      currentStageOrder === 3
                        ? 'bg-[#0176d3] text-white'
                        : currentStageOrder > 3
                        ? 'bg-[#4bca81] text-white'
                        : 'text-[#54698d] hover:bg-slate-200'
                    }`}
                  >
                    3. 寄样确认 {currentStageOrder === 3 ? '➔' : currentStageOrder > 3 ? '✔' : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (currentStageOrder < 4) handleUpdateStage('negotiation');
                    }}
                    className={`px-3 py-1 font-semibold transition-colors ${
                      currentStageOrder >= 4 ? 'bg-[#0176d3] text-white' : 'text-[#54698d] hover:bg-slate-200'
                    }`}
                  >
                    {customer?.stage === 'production'
                      ? '4. 生产履约'
                      : customer?.stage === 'aftersales'
                        ? '4. 售后跟进'
                        : '4. 商务签约'}{' '}
                    {currentStageOrder >= 4 ? '➔' : ''}
                  </button>
                </div>
              </div>
            )}

            {/* 工作台三栏主体 */}
            <div className="flex min-h-0 flex-1 p-2.5 gap-2.5 overflow-hidden">
              {/* 第一栏：客户会话队列 (240px) */}
              <aside className="flex w-[272px] shrink-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xs">
                <div className="flex h-10 shrink-0 items-center border-b border-[#dddbda] px-3 gap-2 bg-slate-50/50">
                  <div className="relative w-full">
                    <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-slate-400" />
                    <Input
                      value={queueFilter}
                      onChange={(e) => setQueueFilter(e.target.value)}
                      placeholder="搜索客户、单号、消息..."
                      className="h-8 border-slate-200 pl-8 text-[12px]"
                    />
                  </div>
                </div>

                {/* 业务状态快速分流 Chips */}
                <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50/70 px-3 py-1.5 text-[12px]">
                  {[
                    { key: 'all', label: `全部 (${items.length})` },
                    { key: 'quotation', label: '待核价' },
                    { key: 'sampling', label: '打样推进' },
                    { key: 'production', label: '生产中' },
                  ].map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => setStageFilter(chip.key)}
                      className={`shrink-0 rounded px-2 py-0.5 transition-colors font-medium ${
                        stageFilter === chip.key
                          ? 'bg-[#0176d3] text-white'
                          : 'text-slate-600 hover:bg-slate-200/60'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
                  {filteredItems.length === 0 ? (
                    <div className="p-4 text-center text-xs leading-5 text-slate-400">
                      暂无已同步会话
                      <div className="mt-1 text-[11px] text-slate-400">
                        打开 WhatsApp Web 点选客户聊天即可自动同步
                      </div>
                    </div>
                  ) : (
                    filteredItems.map((item: CaptureItem) => {
                      const itemCustomer = customerMap.get(item.conversationKey);
                      const isSelected = selected?.id === item.id;
                      return (
                        <button
                          key={item.conversationKey}
                          type="button"
                          onClick={() => {
                            setSelectedKey(item.conversationKey);
                            setNotice('');
                          }}
                          className={`block w-full px-3.5 py-3 text-left transition-colors hover:bg-slate-50 ${
                            isSelected
                              ? 'border-l-3 border-l-[#0176d3] bg-[#eef4ff] font-medium'
                              : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {item.customerCode && (
                              <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-600">
                                  {item.customerCode}
                                </span>
                              )}
                              <span className="truncate text-[13px] font-semibold text-slate-900">
                                {item.conversationName}
                              </span>
                            </div>
                            <span className="shrink-0 text-[11px] font-mono text-slate-400">
                              {formatTime(item.capturedAt)}
                            </span>
                          </div>
                          <div className="mt-1 truncate text-[12px] text-slate-500">
                            {item.lastMessage || '—'}
                          </div>
                          <div className="mt-2 flex items-center justify-between gap-1 text-[11px]">
                            <span className="truncate text-slate-400">
                              {itemCustomer?.company || itemCustomer?.category || '意向跟进中'}
                            </span>
                            <span className="shrink-0 rounded-sm bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                              {itemCustomer
                                ? CUSTOMER_STAGE_LABELS[itemCustomer.stage]
                                : CAPTURE_STATUS_LABELS[item.status]}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </aside>

              {/* 第二栏：对话处理主工作区 */}
              {!selected ? (
                <section className="flex flex-1 flex-col items-center justify-center p-8 text-center bg-white border border-[#dddbda] rounded shadow-2xs">
                  <p className="text-sm font-medium text-slate-700">等待选择或同步客户会话</p>
                  <p className="mt-1.5 text-xs text-slate-400">
                    在 WhatsApp Web 打开任意客户聊天窗口后，插件会自动将实时对话同步至此工作台
                  </p>
                </section>
              ) : (
                <section className="flex min-w-0 flex-1 flex-col gap-2.5 overflow-hidden">
                  {/* 视图选项卡 */}
                  <div className="flex h-8 shrink-0 items-center justify-between gap-2">
                    <div className="flex rounded-md border border-slate-200 bg-white p-0.5 text-[12px] shadow-2xs">
                      <button
                        type="button"
                        onClick={() => setCenterTab('workspace')}
                        className={`rounded px-2.5 py-0.5 font-semibold transition-colors ${
                          centerTab === 'workspace'
                            ? 'bg-[#0176d3] text-white'
                            : 'text-slate-600 hover:text-slate-800'
                        }`}
                      >
                        客户需求
                      </button>
                      <button
                        type="button"
                        onClick={() => setCenterTab('websearch')}
                        className={`flex items-center gap-1 rounded px-2.5 py-0.5 font-semibold transition-colors ${
                          centerTab === 'websearch'
                            ? 'bg-[#0176d3] text-white'
                            : 'text-slate-600 hover:text-slate-800'
                        }`}
                      >
                        <Globe className="size-3" />
                        联网企业核实
                      </button>
                      <button
                        type="button"
                        onClick={() => setCenterTab('source')}
                        className={`flex items-center gap-1 rounded px-2.5 py-0.5 font-semibold transition-colors ${
                          centerTab === 'source'
                            ? 'bg-[#0176d3] text-white'
                            : 'text-slate-600 hover:text-slate-800'
                        }`}
                      >
                        <FileText className="size-3" />
                        聊天原文 (V{selected.revision})
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 text-[12px] text-slate-400">
                      回复建议在 WhatsApp 侧边栏生成
                    </div>
                  </div>

                  {/* 商机意图与应答（Salesforce 方案 3 卡片布局） */}
                  {centerTab === 'workspace' && (
                    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
                      <div className="shrink-0 rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
                        <div className="mb-3 flex items-center justify-between">
                          <span className="text-[13px] font-semibold text-slate-900">客户需求摘要</span>
                          <button
                            type="button"
                            onClick={() => setActiveModule('knowledge')}
                            className="flex items-center gap-1 text-[12px] font-medium text-[#0a3a78] hover:underline"
                          >
                            <BookOpen className="size-3.5" />
                            知识库规则
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-[13px] md:grid-cols-4">
                          <div>
                            <div className="text-[12px] text-slate-500">品类</div>
                            <div className="mt-0.5 font-medium text-slate-900">
                              {customer?.category && customer.category !== '待确认'
                                ? customer.category
                                : '待补充'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[12px] text-slate-500">意向数量</div>
                            <div className="mt-0.5 font-mono font-medium text-slate-900">
                              {customer?.targetQty ? `${customer.targetQty.toLocaleString()} 件` : '待补充'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[12px] text-slate-500">目标价</div>
                            <div className="mt-0.5 font-medium text-slate-900">
                              {customer?.targetPrice && customer.targetPrice !== '待确认'
                                ? customer.targetPrice
                                : '待补充'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[12px] text-slate-500">贸易条款</div>
                            <div className="mt-0.5 font-medium text-slate-900">
                              {customer?.tradeTerm || '待补充'}
                            </div>
                          </div>
                        </div>

                        <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-[13px] leading-6">
                          <div>
                            <span className="text-slate-500">最近诉求：</span>
                            <span className="text-slate-800">
                              {customer?.coreDemand ||
                                (analysisText ? analysisText.slice(0, 160) : '待补充')}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500">待确认：</span>
                            <span className="text-slate-800">
                              {customer?.missingPoints || '待补充'}
                            </span>
                          </div>
                        </div>

                        {/* 飞书 Wiki Hybrid RAG 权威命中溯源条 */}
                        {selected.knowledgeEvidence && selected.knowledgeEvidence.length > 0 && (
                          <div className="mt-3 rounded border border-blue-100 bg-blue-50/50 px-3 py-2">
                            <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-[#0a3a78]">
                              <span>飞书 Wiki 知识库已命中依据（Hybrid RAG · Top-{selected.knowledgeEvidence.length}）</span>
                              <span className="font-mono text-[10px] text-slate-500">BM25 + Vector + RRF</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {selected.knowledgeEvidence.map((ev) => (
                                <a
                                  key={ev.id}
                                  href={ev.url || '#'}
                                  target="_blank"
                                  rel="noreferrer"
                                  title={ev.text}
                                  className="inline-flex items-center gap-1 rounded border border-blue-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-800 hover:border-[#0a3a78] hover:text-[#0a3a78]"
                                >
                                  <span className="max-w-56 truncate">{ev.title}</span>
                                  {ev.url && <ExternalLink className="size-2.5 shrink-0 text-slate-400" />}
                                </a>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* AI 研判与建议回复工作区（支持插入样衣库推荐、一键复制与重新生成） */}
                      <div className="shrink-0 rounded-lg border border-slate-200 bg-white p-3.5 shadow-2xs">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-900">
                            <Sparkles className="size-3.5 text-[#0a3a78]" />
                            <span>AI 销售回复草稿与样衣推荐</span>
                            {currentStream && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-normal text-blue-600">
                                <Loader2 className="size-3 animate-spin" /> 正在流式生成...
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setShowSamplePicker(true)}
                              className="h-7 gap-1 px-2 text-[11px]"
                            >
                              <Shirt className="size-3" /> 插入样衣推荐
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={analyze.isPending}
                              onClick={() => generate()}
                              className="h-7 gap-1 px-2 text-[11px]"
                            >
                              <RefreshCw className={`size-3 ${analyze.isPending ? 'animate-spin' : ''}`} /> 重新拟定
                            </Button>
                            <Button
                              size="sm"
                              disabled={!replyDraftText.trim()}
                              onClick={() => {
                                void navigator.clipboard.writeText(replyDraftText);
                                setReplyCopied(true);
                                setTimeout(() => setReplyCopied(false), 1500);
                                saveDraft.mutate({
                                  id: selected.id,
                                  input: { replyText: replyDraftText, summary: selected.summary },
                                });
                              }}
                              className="h-7 gap-1 bg-[#0a3a78] px-2.5 text-[11px] text-white hover:bg-[#082f63]"
                            >
                              {replyCopied ? <Check className="size-3" /> : <Copy className="size-3" />}
                              复制并保存草稿
                            </Button>
                          </div>
                        </div>
                        <textarea
                          rows={3}
                          value={replyDraftText}
                          onChange={(e) => setReplyDraftText(e.target.value)}
                          placeholder="点击「重新拟定」或从「插入样衣推荐」选择款式生成中英双语专业外贸回复..."
                          className="w-full resize-none rounded border border-slate-200 bg-slate-50/50 px-2.5 py-2 text-[12px] leading-5 text-slate-800 focus:border-[#0a3a78] focus:bg-white focus:outline-none"
                        />
                      </div>

                      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xs">
                        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 py-2.5">
                          <span className="text-[13px] font-semibold text-slate-900">最近消息</span>
                          <button
                            type="button"
                            onClick={() => setActiveModule('archive')}
                            className="text-[12px] font-medium text-[#0a3a78] hover:underline"
                          >
                            查看完整聊天档案
                          </button>
                        </div>

                        <div
                          ref={messageListRef}
                          className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-slate-50/40 px-3 py-3"
                        >
                          {recentMessagesQuery.isLoading && (
                            <div className="flex items-center justify-center gap-2 py-10 text-[12px] text-slate-500">
                              <Loader2 className="size-4 animate-spin" />
                              正在读取聊天记录
                            </div>
                          )}
                          {!recentMessagesQuery.isLoading && !recentMessages.length && selected.rawText && (
                            <pre className="whitespace-pre-wrap break-words rounded border border-slate-200 bg-white p-3 font-sans text-[12px] leading-6 text-slate-700">
                              {selected.rawText}
                            </pre>
                          )}
                          {!recentMessagesQuery.isLoading && !recentMessages.length && !selected.rawText && (
                            <div className="py-10 text-center text-[12px] leading-6 text-slate-500">
                              暂无归档消息
                            </div>
                          )}
                          {recentMessages.map((message) => (
                            <div
                              key={message.id}
                              className={`flex ${message.direction === 'out' ? 'justify-end' : 'justify-start'}`}
                            >
                              <div
                                className={`max-w-[72%] rounded-md border px-2.5 py-1.5 text-[13px] leading-5 shadow-2xs ${
                                  message.direction === 'out'
                                    ? 'border-blue-100 bg-blue-50 text-slate-800'
                                    : 'border-slate-200 bg-white text-slate-800'
                                }`}
                              >
                                <div className="mb-1 flex items-center gap-2 text-[11px] text-slate-400">
                                  <span>{message.direction === 'out' ? '我方' : selected.conversationName}</span>
                                  <span>{formatMessageTime(message.sentAt)}</span>
                                </div>
                                <div className="max-h-32 overflow-hidden whitespace-pre-wrap break-words">
                                  {message.body}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {centerTab === 'websearch' && (
                    <WebResearchPanel
                      key={selected.conversationKey}
                      workspace={workspace}
                      conversationKey={selected.conversationKey}
                      latestQuestion={selected.latestQuestion}
                      running={runWebSearch.isPending}
                      saving={saveSearch.isPending}
                      streamText={searchStreamText}
                      onRun={runWebSearch.mutateAsync}
                      onSave={saveSearch.mutateAsync}
                      onRegenerate={() => generate()}
                    />
                  )}

                  {centerTab === 'source' && (
                    <div className="flex-1 space-y-3 overflow-y-auto bg-white p-4 border border-[#dddbda] rounded">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-800">
                          会话原文（共 {selected.messageCount} 条，本轮新增 {selected.newCount} 条）
                        </span>
                        <div className="flex gap-1">
                          {(historyQuery.data?.items || [selected]).slice(0, 6).map((rev) => (
                            <button
                              key={rev.id}
                              type="button"
                              onClick={() => setSelectedRevisionId(rev.id)}
                              className={`rounded border px-2 py-0.5 text-[11px] ${
                                selectedRevisionId === rev.id
                                  ? 'border-[#0176d3] bg-[#0176d3] text-white'
                                  : 'border-[#dddbda] text-slate-600'
                              }`}
                            >
                              V{rev.revision}
                            </button>
                          ))}
                        </div>
                      </div>

                      {selected.changes.length > 0 && (
                        <div className="space-y-1.5">
                          {selected.changes.map((change: MessageChange) => (
                            <div
                              key={change.id}
                              className="rounded border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-xs"
                            >
                              <span className="font-medium text-emerald-800">
                                [{change.kind === 'added' ? '新增' : '修改'}]
                              </span>{' '}
                              {change.text}
                            </div>
                          ))}
                        </div>
                      )}

                      <pre className="whitespace-pre-wrap break-words rounded border border-[#dddbda] bg-slate-50 p-3 font-sans text-xs leading-6 text-slate-700">
                        {(
                          historyQuery.data?.items.find((e) => e.id === selectedRevisionId) ||
                          selected
                        ).rawText}
                      </pre>
                    </div>
                  )}
                </section>
              )}

              {/* 第三栏：Salesforce CRM 商机属性与多维表 (320px) */}
              {selected && (
                <div className="h-full w-[300px] shrink-0 overflow-hidden">
                  <WorkbenchSideTools
                    item={selected}
                    workspace={workspace}
                    extractingCustomer={extractCustomer.isPending}
                    savingCustomer={upsertCustomer.isPending}
                    onExtractCustomer={(targetItem, existing, syncToBitable) =>
                      extractCustomer.mutate({ item: targetItem, existing, syncToBitable })
                    }
                    onUpsertCustomer={(c, syncToBitable) =>
                      upsertCustomer.mutate({ customer: c, syncToBitable })
                    }
                    onOpenModule={(mod) => setActiveModule(mod)}
                    onInvestigateCustomer={handleJumpToDueDiligence}
                    onQuoteCustomer={handleJumpToQuote}
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </main>
      </div>

      {/* 插入样衣库推荐快捷选择弹窗 */}
      {showSamplePicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <div className="text-sm font-bold text-slate-900">选择样衣库款式插入回复草稿</div>
                <div className="text-xs text-slate-500">点击任意样衣自动将款号、面料、工艺参数追加至回复框</div>
              </div>
              <button
                type="button"
                onClick={() => setShowSamplePicker(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 overflow-y-auto p-4 md:grid-cols-3">
              {(sampleLibraryQuery.data || []).map((row) => {
                const rec = row.record || {};
                const code = String(rec['样衣编号'] || row.id);
                const cat = String(rec['品类'] || '');
                const color = String(rec['颜色'] || '');
                const fabric = String(rec['面料'] || '');
                const craft = String(rec['工艺细节'] || '');
                const imgUrl = Array.isArray(rec['样衣图片']) && rec['样衣图片'][0]?.url ? rec['样衣图片'][0].url : '';
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => {
                      const isZh = /[\u4e00-\u9fa5]/.test(replyDraftText);
                      const snippet = isZh
                        ? `\n【推荐样衣 ${code}】${color}${cat}｜面料：${fabric}｜工艺：${craft}`
                        : `\n[Recommended Sample ${code}] ${color} ${cat} | Fabric: ${fabric} | Craft: ${craft}`;
                      setReplyDraftText((prev) => `${prev.trim()}${snippet}`.trim());
                      setShowSamplePicker(false);
                    }}
                    className="flex flex-col overflow-hidden rounded border border-slate-200 bg-white text-left transition hover:border-[#0a3a78] hover:shadow-sm"
                  >
                    {imgUrl && (
                      <div className="flex h-36 w-full items-center justify-center bg-slate-50 p-2">
                        <img src={imgUrl} alt={code} className="max-h-full max-w-full object-contain" />
                      </div>
                    )}
                    <div className="p-2.5 text-xs">
                      <div className="font-mono font-bold text-slate-900">{code}</div>
                      <div className="mt-0.5 text-slate-600">
                        {cat} · {color}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">{fabric}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CapturesPage;
