import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type {
  ArchiveConversationListResponse,
  ArchiveExportFormat,
  ArchiveIngestInput,
  ArchiveIngestResponse,
  ArchiveMessagePage,
  ArchiveSummary,
  ArchiveCollaborationStatus,
  ArchiveDocumentResult,
} from '@shared/api.interface';
import type { ArchiveMinutesBatchResult, ArchiveMinutesItem } from '@shared/archive-minutes.interface';

export async function getArchiveMinutes(): Promise<ArchiveMinutesItem[]> {
  return (await axiosForBackend.get<ArchiveMinutesItem[]>('/api/archive/minutes', { timeout: 15000 })).data;
}

export async function generateArchiveMinutes(id: string, force = false): Promise<ArchiveMinutesItem> {
  return (await axiosForBackend.post<ArchiveMinutesItem>(
    `/api/archive/minutes/${id}/generate`, { force }, { timeout: 20000 },
  )).data;
}

export async function generateAllArchiveMinutes(): Promise<ArchiveMinutesBatchResult> {
  return (await axiosForBackend.post<ArchiveMinutesBatchResult>(
    '/api/archive/minutes/generate-all', undefined, { timeout: 30000 },
  )).data;
}

export async function getArchiveCollaborationStatus(): Promise<ArchiveCollaborationStatus> {
  return (await axiosForBackend.get<ArchiveCollaborationStatus>('/api/archive/collaboration/status', { timeout: 15000 })).data;
}

export async function syncArchiveDirectory(id: string): Promise<{ recordId: string; tableId: string }> {
  return (await axiosForBackend.post<{ recordId: string; tableId: string }>(
    `/api/archive/conversations/${id}/sync-directory`, undefined, { timeout: 120000 },
  )).data;
}

export async function createArchiveDocument(id: string): Promise<ArchiveDocumentResult> {
  return (await axiosForBackend.post<ArchiveDocumentResult>(
    `/api/archive/conversations/${id}/document`, undefined, { timeout: 120000 },
  )).data;
}

function queryString(values: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  const serialized = query.toString();
  return serialized ? `?${serialized}` : '';
}

export async function ingestArchive(
  input: ArchiveIngestInput,
): Promise<ArchiveIngestResponse> {
  return (
    await axiosForBackend.post<ArchiveIngestResponse>('/api/archive/ingest', input, {
      timeout: 20000,
    })
  ).data;
}

export async function getArchiveSummary(): Promise<ArchiveSummary> {
  return (
    await axiosForBackend.get<ArchiveSummary>('/api/archive/summary', {
      timeout: 15000,
    })
  ).data;
}

export async function listArchiveConversations(
  query = '',
): Promise<ArchiveConversationListResponse> {
  return (
    await axiosForBackend.get<ArchiveConversationListResponse>(
      `/api/archive/conversations${queryString({ q: query })}`,
      { timeout: 15000 },
    )
  ).data;
}

export async function listArchiveMessages(params: {
  conversationId: string;
  query?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}): Promise<ArchiveMessagePage> {
  return (
    await axiosForBackend.get<ArchiveMessagePage>(
      `/api/archive/conversations/${params.conversationId}/messages${queryString({
        q: params.query,
        from: params.from,
        to: params.to,
        cursor: params.cursor,
        limit: params.limit || 50,
      })}`,
      { timeout: 20000 },
    )
  ).data;
}

export async function downloadArchive(
  conversationId: string,
  format: ArchiveExportFormat,
): Promise<Blob> {
  return (
    await axiosForBackend.get<Blob>(
      `/api/archive/conversations/${conversationId}/export?format=${format}`,
      { responseType: 'blob', timeout: 120000 },
    )
  ).data;
}
