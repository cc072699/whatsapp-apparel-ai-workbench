import { runParallelSalesStreams } from '@/utils/sales-streams';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { capabilityClient } from '@lark-apaas/client-toolkit';
import { logger } from '@lark-apaas/client-toolkit/logger';
import * as api from '@/api/captures';
import { collectCapabilityText } from '@/utils/capability-stream';
import { retryTransientQuery } from '@/utils/api-error';
import {
  SALES_RULE_VERSION,
  isCustomerStage,
  type AnalysisRequest,
  type BitableConnectionStatus,
  type BitableSyncResult,
  type CaptureInput,
  type CaptureItem,
  type CustomerRecord,
  type CustomerStage,
  type HistoricalQuote,
  type SaveReplyDraftInput,
  type SearchRecord,
  type WorkspaceState,
} from '@shared/api.interface';
import { createDefaultWorkspaceState, extractHeuristicCustomerProfile } from '@shared/sales-knowledge';
import type { CustomerProfileExtractOutput } from '@shared/plugin-types';

interface StreamingResult { id: string; analysis: string; reply: string; phase: 'analysis' | 'reply' }
interface RunningTask { item: CaptureItem; controller: AbortController }
type ExtractedCustomerJson = Partial<CustomerProfileExtractOutput>;

function mapStageText(raw: string | undefined, fallback: CustomerStage): CustomerStage {
  if (!raw) return fallback;
  if (isCustomerStage(raw)) return raw;
  if (/售后|质量|退换/u.test(raw)) return 'aftersales';
  if (/大货|生产|出货/u.test(raw)) return 'production';
  if (/打样|样衣|开发/u.test(raw)) return 'sampling';
  if (/异议|议价|谈判/u.test(raw)) return 'negotiation';
  if (/询价|报价|询盘/u.test(raw)) return 'quotation';
  return fallback;
}

export function useCaptures() {
  const queryClient = useQueryClient();
  const running = useRef<RunningTask | null>(null);
  const cooldown = useRef(new Map<string, number>());
  const [tick, setTick] = useState(0);
  const [streaming, setStreaming] = useState<StreamingResult | null>(null);
  const [searchStreamText, setSearchStreamText] = useState('');
  const [processingError, setProcessingError] = useState('');
  const query = useQuery({ queryKey: ['captures'], queryFn: api.listCaptures,
    refetchInterval: (current) => current.state.data?.items.some((item: CaptureItem) =>
      item.ruleVersion === SALES_RULE_VERSION && (item.status === 'pending' || item.status === 'processing'))
      ? 3000 : 8000, refetchOnWindowFocus: 'always', refetchIntervalInBackground: true, staleTime: 0, retry: retryTransientQuery });
  const workspaceQuery = useQuery({
    queryKey: ['workspace'],
    queryFn: api.getWorkspace,
    refetchInterval: 10000, refetchOnWindowFocus: 'always',
    retry: retryTransientQuery,
  });
  const bitableStatusQuery = useQuery<BitableConnectionStatus>({
    queryKey: ['bitable-status'],
    queryFn: api.getBitableStatus,
    refetchInterval: 30000,
    refetchOnWindowFocus: 'always',
    retry: retryTransientQuery,
  });
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['captures'] });
    void queryClient.invalidateQueries({ queryKey: ['workspace'] });
  };
  const ingest = useMutation({ mutationFn: (input: CaptureInput) => api.ingestCapture(input), retry: false, onSuccess: invalidate });
  const retry = useMutation({ mutationFn: api.retryCapture, retry: false, onSuccess: invalidate });
  const analyze = useMutation({
    mutationFn: ({ id, preferences }: { id: string; preferences: AnalysisRequest }) => api.analyzeCapture(id, preferences),
    retry: false, onSuccess: invalidate,
  });
  const saveDraft = useMutation({
    mutationFn: ({ id, input }: { id: string; input: SaveReplyDraftInput }) => api.saveReplyDraft(id, input),
    retry: false,
    onSuccess: invalidate,
  });
  const saveWorkspace = useMutation({
    mutationFn: (state: WorkspaceState) => api.saveWorkspace(state),
    retry: false,
    onSuccess: (saved: WorkspaceState) => {
      queryClient.setQueryData(['workspace'], saved);
      void queryClient.invalidateQueries({ queryKey: ['captures'] });
    },
  });
  const upsertCustomer = useMutation({
    mutationFn: ({ customer, syncToBitable }: { customer: CustomerRecord; syncToBitable?: boolean }) =>
      api.upsertCustomer(customer, syncToBitable),
    retry: false,
    onSuccess: invalidate,
  });
  const saveQuote = useMutation({
    mutationFn: ({ quote, syncToBitable }: { quote: HistoricalQuote; syncToBitable?: boolean }) =>
      api.saveQuoteRecord(quote, syncToBitable),
    retry: false,
    onSuccess: invalidate,
  });
  const saveSearch = useMutation({
    mutationFn: (record: SearchRecord) => api.saveSearchRecord(record),
    retry: false,
    onSuccess: invalidate,
  });
  const testBitable = useMutation({ mutationFn: api.testBitable, retry: false });
  const syncBitableCustomers = useMutation<BitableSyncResult, Error, string[] | undefined>({
    mutationFn: (ids) => api.syncBitableCustomers(ids),
    retry: false,
    onSettled: invalidate,
  });
  const syncBitableQuotes = useMutation<BitableSyncResult, Error, string[] | undefined>({
    mutationFn: (ids) => api.syncBitableQuotes(ids),
    retry: false,
    onSettled: invalidate,
  });
  const extractCustomer = useMutation({
    retry: false,
    mutationFn: async ({
      item,
      existing,
      syncToBitable,
    }: {
      item: CaptureItem;
      existing?: CustomerRecord;
      syncToBitable?: boolean;
    }): Promise<CustomerRecord> => {
      const fallback: CustomerRecord = extractHeuristicCustomerProfile(
        item.conversationKey,
        item.conversationName,
        [{ id: 'raw', metadata: item.conversationName, text: item.rawText, direction: 'in' }],
        existing,
      );
      try {
        const output: ExtractedCustomerJson = await capabilityClient
          .load('customer-profile-extract')
          .call<ExtractedCustomerJson>('textToJson', {
            chatText: `会话名称：${item.conversationName}\n账号标识：${item.accountLabel}\n聊天记录：\n${item.rawText.slice(-12000)}`,
          });
        const merged: CustomerRecord = {
          ...fallback,
          customerName: output?.customerName?.trim() || fallback.customerName,
          company: output?.company?.trim() || fallback.company,
          country: output?.country?.trim() || fallback.country,
          contactHandle: output?.contactHandle?.trim() || fallback.contactHandle,
          category: output?.category?.trim() || fallback.category,
          specSummary: output?.specSummary?.trim() || fallback.specSummary,
          targetQty:
            typeof output?.targetQty === 'number' && output.targetQty > 0
              ? Math.round(output.targetQty)
              : fallback.targetQty,
          targetPrice: output?.targetPrice?.trim() || fallback.targetPrice,
          tradeTerm: output?.tradeTerm?.trim() || fallback.tradeTerm,
          stage: mapStageText(output?.stage, fallback.stage),
          coreDemand: output?.coreDemand?.trim() || fallback.coreDemand,
          missingPoints: output?.missingPoints?.trim() || fallback.missingPoints,
          quoteNeeded: typeof output?.quoteNeeded === 'boolean' ? output.quoteNeeded : fallback.quoteNeeded,
          nextAction: output?.nextAction?.trim() || fallback.nextAction,
          updatedAt: new Date().toISOString(),
        };
        await api.upsertCustomer(merged, syncToBitable);
        return merged;
      } catch (error: unknown) {
        logger.warn('AI客户档案提取回退至规则提取', {
          pluginInstanceId: 'customer-profile-extract',
          actionKey: 'textToJson',
          outputMode: 'unary',
          inputKeys: ['chatText'],
          error: error instanceof Error ? error.message : String(error),
        });
        await api.upsertCustomer(fallback, syncToBitable);
        return fallback;
      }
    },
    onSettled: invalidate,
  });
  const runWebSearch = useMutation({
    retry: false,
    mutationFn: async ({
      conversationKey,
      queryText,
      instruction,
      profileId,
      freshnessHours,
    }: {
      conversationKey: string;
      queryText: string;
      instruction: string;
      profileId?: string;
      freshnessHours?: number;
    }): Promise<SearchRecord> => {
      setSearchStreamText('');
      const controller = new AbortController();
      try {
        const stream: unknown = capabilityClient
          .load('sales-web-search')
          .callStream('searchSummary', { query: queryText, instruction });
        const summaryText: string = await collectCapabilityText(
          stream,
          'summary',
          controller.signal,
          (partial: string) => {
            setSearchStreamText(partial);
          },
          45000,
          6000,
        );
        const record: SearchRecord = {
          id: `srch-${Date.now()}`,
          conversationKey,
          query: queryText,
          instruction,
          resultSummary: summaryText,
          attachedToReply: false,
          reviewStatus: 'draft',
          profileId,
          expiresAt: new Date(Date.now() + (freshnessHours || 24) * 3600000).toISOString(),
          searchedAt: new Date().toISOString(),
        };
        await api.saveSearchRecord(record);
        return record;
      } catch (error: unknown) {
        logger.error('联网核实检索失败', {
          pluginInstanceId: 'sales-web-search',
          actionKey: 'searchSummary',
          outputMode: 'stream',
          inputKeys: ['query', 'instruction'],
          error: error instanceof Error ? error.message : String(error),
        });
        throw error;
      } finally {
        setSearchStreamText('');
      }
    },
    onSettled: invalidate,
  });
  const process = useMutation({
    retry: false,
    mutationFn: async ({ item, controller }: RunningTask): Promise<void> => {
      const claim = await api.claimCapture(item.id);
      if (!claim.claimed || !claim.lease) return;
      const lease: string = claim.lease;
      let analysis: string = claim.capture.summary || '';
      let analysisFinished: boolean = Boolean(analysis.trim());
      let reply = '';
      try {
        if (controller.signal.aborted) throw new Error('已收到更新，停止旧版本处理');
        setProcessingError('');
        setStreaming({ id: item.id, analysis, reply, phase: 'analysis' });
        const result = await runParallelSalesStreams({
          analysis: () => capabilityClient.load('whatsapp-chat-summary')
            .callStream('textSummary', { chatText: claim.capture.analysisText }),
          reply: () => capabilityClient.load('sales-reply-draft')
            .callStream('textGenerate', { context: claim.capture.analysisText }),
        }, controller.signal, analysis, partial => {
          analysis = partial.analysis; reply = partial.reply; analysisFinished = partial.analysisFinished;
          setStreaming({ id: item.id, analysis, reply, phase: reply ? 'reply' : 'analysis' });
        });
        analysis = result.analysis; reply = result.reply; analysisFinished = result.analysisFinished;
        if (result.error) throw result.error;
        if (controller.signal.aborted) throw new Error('已收到更新，停止旧版本处理');
        await api.updateCapture(item.id, { lease, status: 'completed', summary: analysis, replyText: reply, errorMessage: '' });
      } catch (error: unknown) {
        const superseded: boolean = controller.signal.aborted && controller.signal.reason === 'newer-version';
        const message: string = error instanceof Error ? error.message : '处理失败，请重试';
        if (!superseded) logger.error('销售沟通处理失败', error);
        await api.updateCapture(item.id, { lease, status: superseded ? 'superseded' : 'failed',
          summary: analysisFinished ? analysis : '', replyText: reply,
          errorMessage: superseded ? '' : `${analysisFinished ? '回复生成未完成' : '沟通分析未完成'}：${message}`.slice(0, 1000) });
      } finally { setStreaming(null); }
    },
    onError: (error: Error, task: RunningTask) => {
      logger.error('销售处理状态保存失败', error);
      cooldown.current.set(task.item.id, Date.now() + 15000);
      setProcessingError('同步或结果保存暂时失败，正在恢复连接。' + error.message);
    },
    onSettled: invalidate,
  });
  const processAsync = process.mutateAsync;
  useEffect(() => {
    const active: RunningTask | null = running.current;
    if (active) {
      if (query.data?.items.some((item: CaptureItem) => item.conversationKey === active.item.conversationKey
        && item.revision > active.item.revision)) active.controller.abort('newer-version');
      return;
    }
    const task: CaptureItem | undefined = query.data?.items.find((item: CaptureItem) =>
      item.ruleVersion === SALES_RULE_VERSION && (cooldown.current.get(item.id) || 0) < Date.now()
      && (item.status === 'pending' || (item.status === 'processing' && item.processingStartedAt
        && Date.now() - Date.parse(item.processingStartedAt) > 180000)));
    if (!task) return;
    const next: RunningTask = { item: task, controller: new AbortController() };
    running.current = next;
    void processAsync(next).catch((error: unknown) => logger.warn('本轮处理未完成，已保留状态', error)).finally(() => {
      running.current = null; setTick((value: number) => value + 1);
    });
  }, [query.data, processAsync, tick]);
  useEffect(() => () => { running.current?.controller.abort('page-unload'); }, []);
  const workspace: WorkspaceState = workspaceQuery.data || createDefaultWorkspaceState();
  return {
    query,
    workspace,
    workspaceLoading: workspaceQuery.isLoading,
    workspaceError: workspaceQuery.error,
    ingest,
    retry,
    analyze,
    saveDraft,
    saveWorkspace,
    upsertCustomer,
    saveQuote,
    saveSearch,
    bitableStatus: bitableStatusQuery,
    testBitable,
    provisionBitable: useMutation({
      mutationFn: (baseName?: string) => api.provisionBitable(baseName),
      onSettled: invalidate,
    }),
    syncBitableCustomers,
    syncBitableQuotes,
    extractCustomer,
    runWebSearch,
    searchStreamText,
    streaming,
    processingError,
  };
}
