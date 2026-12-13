import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  AnalysisRequest,
  BitableConnectionStatus,
  BitableSyncResult,
  CaptureInput,
  CaptureItem,
  CaptureListResponse,
  ClaimResponse,
  CustomerRecord,
  HistoricalQuote,
  IngestResponse,
  SaveReplyDraftInput,
  SearchRecord,
  SummaryUpdate,
  WorkspaceState,
} from '@shared/api.interface';

export async function listCaptures(): Promise<CaptureListResponse> {
  const response = await axiosForBackend.get<CaptureListResponse>('/api/captures', { timeout: 15000 });
  if (!response.data || !Array.isArray(response.data.items)) throw new Error('请登录飞书后刷新沟通台');
  return response.data;
}
export async function ingestCapture(input: CaptureInput): Promise<IngestResponse> {
  return (await axiosForBackend.post<IngestResponse>('/api/captures', input, { timeout: 15000 })).data;
}
export async function claimCapture(id: string): Promise<ClaimResponse> {
  return (await axiosForBackend.post<ClaimResponse>(`/api/captures/${id}/claim`, undefined, { timeout: 15000 })).data;
}
export async function updateCapture(id: string, input: SummaryUpdate): Promise<CaptureItem> {
  return (await axiosForBackend.patch<CaptureItem>(`/api/captures/${id}`, input, { timeout: 15000 })).data;
}
export async function retryCapture(id: string): Promise<CaptureItem> {
  return (await axiosForBackend.post<CaptureItem>(`/api/captures/${id}/retry`, undefined, { timeout: 15000 })).data;
}
export async function captureHistory(id: string): Promise<CaptureListResponse> {
  return (await axiosForBackend.get<CaptureListResponse>(`/api/captures/${id}/history`, { timeout: 15000 })).data;
}
export async function analyzeCapture(id: string, input: AnalysisRequest): Promise<IngestResponse> {
  return (await axiosForBackend.post<IngestResponse>(`/api/captures/${id}/analyze`, input, { timeout: 15000 })).data;
}
export async function saveReplyDraft(id: string, input: SaveReplyDraftInput): Promise<CaptureItem> {
  return (await axiosForBackend.patch<CaptureItem>(`/api/captures/${id}/draft`, input, { timeout: 15000 })).data;
}
export async function getWorkspace(): Promise<WorkspaceState> {
  return (await axiosForBackend.get<WorkspaceState>('/api/captures/workspace', { timeout: 15000 })).data;
}
export async function saveWorkspace(state: WorkspaceState): Promise<WorkspaceState> {
  if (new TextEncoder().encode(JSON.stringify(state)).length > 850000) {
    throw new Error('当前工作区配置超过850KB。请缩短原文快照或分库整理；本版使用轻量工作区存储，不适合全量企业文档仓库。');
  }
  return (await axiosForBackend.put<WorkspaceState>('/api/captures/workspace', state, { timeout: 15000 })).data;
}
export async function upsertCustomer(customer: CustomerRecord, syncToBitable = false): Promise<WorkspaceState> {
  const query = syncToBitable ? '?sync=1' : '';
  return (
    await axiosForBackend.post<WorkspaceState>(`/api/captures/workspace/customers${query}`, customer, {
      timeout: 15000,
    })
  ).data;
}
export async function saveQuoteRecord(quote: HistoricalQuote, syncToBitable = false): Promise<WorkspaceState> {
  const query = syncToBitable ? '?sync=1' : '';
  return (
    await axiosForBackend.post<WorkspaceState>(`/api/captures/workspace/quotes${query}`, quote, { timeout: 20000 })
  ).data;
}
export async function getBitableStatus(): Promise<BitableConnectionStatus> {
  return (await axiosForBackend.get<BitableConnectionStatus>('/api/captures/bitable/status', { timeout: 15000 })).data;
}
export async function testBitable(): Promise<{ ok: boolean; message: string }> {
  return (await axiosForBackend.post<{ ok: boolean; message: string }>('/api/captures/bitable/test', undefined, {
    timeout: 20000,
  })).data;
}
export async function provisionBitable(baseName?: string): Promise<{
  appToken: string;
  baseUrl: string;
  baseName: string;
  customerTableId: string;
  quoteTableId: string;
  workspace: WorkspaceState;
  status: BitableConnectionStatus;
}> {
  return (
    await axiosForBackend.post('/api/captures/bitable/provision', { baseName }, { timeout: 60000 })
  ).data;
}
export async function exportWorkspaceBackup(): Promise<Record<string, unknown>> {
  return (await axiosForBackend.get('/api/captures/backup/export', { timeout: 30000 })).data;
}
export async function syncBitableCustomers(ids?: string[]): Promise<BitableSyncResult> {
  return (
    await axiosForBackend.post<BitableSyncResult>('/api/captures/bitable/sync/customers', { ids }, { timeout: 120000 })
  ).data;
}
export async function syncBitableQuotes(ids?: string[]): Promise<BitableSyncResult> {
  return (
    await axiosForBackend.post<BitableSyncResult>('/api/captures/bitable/sync/quotes', { ids }, { timeout: 120000 })
  ).data;
}
export async function saveSearchRecord(record: SearchRecord): Promise<WorkspaceState> {
  return (
    await axiosForBackend.post<WorkspaceState>('/api/captures/workspace/searches', record, { timeout: 15000 })
  ).data;
}

export async function getKnowledgeConnection(): Promise<import('@shared/api.interface').KnowledgeConnectionStatus> {
  return (await axiosForBackend({ url: '/api/captures/workspace/document-connection', method: 'GET' })).data;
}
export async function readKnowledgeDocument(url: string): Promise<import('@shared/api.interface').DocumentSnapshot> {
  return (await axiosForBackend({ url: '/api/captures/workspace/document-snapshot', method: 'POST',
    data: { url }, timeout: 30000 })).data;
}
