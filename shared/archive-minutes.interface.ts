export const ARCHIVE_MINUTES_STATUSES = ['pending', 'running', 'ready', 'failed'] as const;
export type ArchiveMinutesStatus = (typeof ARCHIVE_MINUTES_STATUSES)[number];

export interface ArchiveMinutesItem {
  conversationId: string;
  displayName: string;
  /** 会话最后一条消息时间，ISO 字符串；无消息时为 null */
  lastMessageAt: string | null;
  /** 会话累计消息数 */
  messageCount: number;
  /** none 表示还没有生成过纪要 */
  status: ArchiveMinutesStatus | 'none';
  body: string;
  /** 纪要已覆盖到的消息时间 */
  coveredUntil: string | null;
  updatedAt: string | null;
  error: string;
  /** 会话在纪要之后是否又有新消息 */
  hasNewMessages: boolean;
}

export interface ArchiveMinutesBatchResult {
  queued: number;
  skipped: number;
}
