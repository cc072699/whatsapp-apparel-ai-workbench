import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  sql,
} from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { waConversation, waMessage } from '@server/database/schema';
import type {
  ArchiveConversationItem,
  ArchiveConversationListResponse,
  ArchiveIngestInput,
  ArchiveIngestResponse,
  ArchiveMessageItem,
  ArchiveMessagePage,
  ArchiveSummary,
  ChatMessage,
} from '@shared/api.interface';
import { sanitizeMessageBody } from '@shared/message-text';
import { archiveCsvCell } from './archive-export';

type ConversationRow = typeof waConversation.$inferSelect;
type MessageRow = typeof waMessage.$inferSelect;
type NormalizedMessage = typeof waMessage.$inferInsert;
type Direction = ArchiveMessageItem['direction'];

interface MessageCursor {
  sentAt: string;
  id: string;
}

@Injectable()
export class ArchiveService {
  private readonly logger = new Logger(ArchiveService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  private messageType(value: string | undefined): string {
    return (value || 'chat').trim().toLowerCase().slice(0, 32) || 'chat';
  }

  private direction(value: string | undefined): Direction {
    if (value === 'in' || value === 'out') return value;
    return 'unknown';
  }

  private messageTime(message: ChatMessage, capturedAt: Date): Date {
    if (message.sentAt) {
      const parsed = new Date(message.sentAt);
      if (Number.isFinite(parsed.getTime())) return parsed;
    }
    return capturedAt;
  }

  private normalizeMessages(
    userId: string,
    conversationId: string,
    capturedAt: Date,
    messages: ChatMessage[],
  ): NormalizedMessage[] {
    const unique = new Map<string, ChatMessage>();
    for (const message of messages) {
      unique.set(message.id, message);
    }
    return Array.from(unique.values()).map((message: ChatMessage) => {
      const messageType = this.messageType(message.messageType);
      const body = sanitizeMessageBody(message.text, messageType);
      const direction = this.direction(message.direction);
      return {
        owner: userId,
        conversationId,
        waMessageId: message.id,
        sentAt: this.messageTime(message, capturedAt),
        direction,
        messageType,
        body,
        contentHash: this.hash(`${direction}\n${messageType}\n${body}`),
        createdBy: userId,
        updatedBy: userId,
      };
    });
  }

  private async findConversation(
    userId: string,
    conversationKey: string,
  ): Promise<ConversationRow | undefined> {
    const rows: ConversationRow[] = await this.db
      .select()
      .from(waConversation)
      .where(and(
        eq(waConversation.owner, userId),
        eq(waConversation.conversationKey, conversationKey),
      ))
      .limit(1);
    return rows[0];
  }

  private async ensureConversation(
    userId: string,
    input: ArchiveIngestInput,
    messages: NormalizedMessage[],
  ): Promise<ConversationRow> {
    const current = await this.findConversation(userId, input.conversationKey);
    const now = new Date();
    if (current) {
      const updated: ConversationRow[] = await this.db
        .update(waConversation)
        .set({
          accountLabel: input.accountLabel,
          displayName: input.conversationName,
          remoteJid: input.remoteJid || current.remoteJid || null,
          isGroup: input.isGroup ?? current.isGroup,
          updatedAt: now,
          updatedBy: userId,
        })
        .where(and(
          eq(waConversation.id, current.id),
          eq(waConversation.owner, userId),
        ))
        .returning();
      return updated[0] || current;
    }

    const sentTimes = messages
      .map((message: NormalizedMessage) => message.sentAt)
      .filter((value: Date | undefined): value is Date => Boolean(value));
    const firstMessageAt = sentTimes[0] || now;
    const lastMessageAt = sentTimes.at(-1) || now;
    const inserted: ConversationRow[] = await this.db
      .insert(waConversation)
      .values({
        owner: userId,
        accountLabel: input.accountLabel,
        conversationKey: input.conversationKey,
        remoteJid: input.remoteJid || null,
        displayName: input.conversationName,
        isGroup: input.isGroup || false,
        firstMessageAt,
        lastMessageAt,
        messageCount: 0,
        lastSyncAt: now,
        lastError: '',
        createdBy: userId,
        updatedBy: userId,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted[0]) return inserted[0];

    const raced = await this.findConversation(userId, input.conversationKey);
    if (!raced) throw new Error('创建联系人归档失败，请重试');
    return raced;
  }

  private async saveFailure(
    userId: string,
    conversationId: string,
    error: unknown,
  ): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    try {
      await this.db.update(waConversation)
        .set({
          lastError: message.slice(0, 500),
          updatedAt: new Date(),
          updatedBy: userId,
        })
        .where(and(
          eq(waConversation.id, conversationId),
          eq(waConversation.owner, userId),
        ));
    } catch (saveError) {
      this.logger.error('归档失败状态保存失败', saveError);
    }
  }

  async append(
    userId: string,
    input: ArchiveIngestInput,
  ): Promise<ArchiveIngestResponse> {
    const capturedAt = new Date(input.capturedAt);
    const draftMessages = this.normalizeMessages(
      userId,
      '00000000-0000-0000-0000-000000000000',
      capturedAt,
      input.messages,
    );
    const conversation = await this.ensureConversation(
      userId,
      input,
      draftMessages,
    );
    const messages = draftMessages.map((message: NormalizedMessage) => ({
      ...message,
      conversationId: conversation.id,
    }));

    try {
      const ids = messages.map((message: NormalizedMessage) => message.waMessageId);
      const existing: Pick<MessageRow, 'waMessageId' | 'contentHash'>[] = await this.db
        .select({
          waMessageId: waMessage.waMessageId,
          contentHash: waMessage.contentHash,
        })
        .from(waMessage)
        .where(and(
          eq(waMessage.owner, userId),
          eq(waMessage.conversationId, conversation.id),
          inArray(waMessage.waMessageId, ids),
        ))
        .limit(300);
      const known = new Map<string, string>(
        existing.map((message) => [message.waMessageId, message.contentHash]),
      );
      const newCount = messages.filter(
        (message: NormalizedMessage) => !known.has(message.waMessageId),
      ).length;
      const editedCount = messages.filter((message: NormalizedMessage) => {
        const previous = known.get(message.waMessageId);
        return previous !== undefined && previous !== message.contentHash;
      }).length;

      await this.db.insert(waMessage)
        .values(messages)
        .onConflictDoUpdate({
          target: [waMessage.conversationId, waMessage.waMessageId],
          set: {
            sentAt: sql`excluded.sent_at`,
            direction: sql`excluded.direction`,
            messageType: sql`excluded.message_type`,
            body: sql`excluded.body`,
            contentHash: sql`excluded.content_hash`,
            updatedAt: new Date(),
            updatedBy: userId,
          },
        });

      const stats: {
        total: number;
        first: string | null;
        last: string | null;
      }[] = await this.db
        .select({
          total: count(),
          first: sql<string | null>`min(${waMessage.sentAt})`,
          last: sql<string | null>`max(${waMessage.sentAt})`,
        })
        .from(waMessage)
        .where(and(
          eq(waMessage.owner, userId),
          eq(waMessage.conversationId, conversation.id),
        ));
      const aggregate = stats[0];
      const now = new Date();
      await this.db.update(waConversation)
        .set({
          firstMessageAt: aggregate.first
            ? new Date(aggregate.first)
            : conversation.firstMessageAt,
          lastMessageAt: aggregate.last
            ? new Date(aggregate.last)
            : conversation.lastMessageAt,
          messageCount: aggregate.total,
          lastSyncAt: now,
          lastError: '',
          updatedAt: now,
          updatedBy: userId,
        })
        .where(and(
          eq(waConversation.id, conversation.id),
          eq(waConversation.owner, userId),
        ));
      return {
        conversationId: conversation.id,
        conversationKey: conversation.conversationKey,
        messageCount: aggregate.total,
        newCount,
        editedCount,
        duplicate: newCount === 0 && editedCount === 0,
      };
    } catch (error) {
      await this.saveFailure(userId, conversation.id, error);
      throw error;
    }
  }

  private serializeConversation(
    row: ConversationRow,
  ): ArchiveConversationItem {
    return {
      id: row.id,
      conversationKey: row.conversationKey,
      displayName: row.displayName,
      accountLabel: row.accountLabel,
      remoteJid: row.remoteJid || '',
      isGroup: row.isGroup,
      messageCount: row.messageCount,
      firstMessageAt: row.firstMessageAt.toISOString(),
      lastMessageAt: row.lastMessageAt.toISOString(),
      lastSyncAt: row.lastSyncAt.toISOString(),
      lastError: row.lastError,
    };
  }

  async summary(userId: string): Promise<ArchiveSummary> {
    const shanghaiNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
    const dayStart = new Date(Date.UTC(
      shanghaiNow.getUTCFullYear(),
      shanghaiNow.getUTCMonth(),
      shanghaiNow.getUTCDate(),
    ) - 8 * 60 * 60 * 1000);
    const [conversationStats, messageStats, todayStats] = await Promise.all([
      this.db
        .select({ total: count() })
        .from(waConversation)
        .where(eq(waConversation.owner, userId)),
      this.db
        .select({
          total: sql<number>`coalesce(sum(${waConversation.messageCount}), 0)::int`,
          lastSyncAt: sql<string | null>`max(${waConversation.lastSyncAt})`,
        })
        .from(waConversation)
        .where(eq(waConversation.owner, userId)),
      this.db
        .select({ total: count() })
        .from(waMessage)
        .where(and(
          eq(waMessage.owner, userId),
          gte(waMessage.createdAt, dayStart),
        )),
    ]);
    return {
      conversationCount: conversationStats[0]?.total || 0,
      messageCount: messageStats[0]?.total || 0,
      todayCount: todayStats[0]?.total || 0,
      lastSyncAt: messageStats[0]?.lastSyncAt
        ? new Date(messageStats[0].lastSyncAt).toISOString()
        : null,
    };
  }

  async conversations(
    userId: string,
    query = '',
  ): Promise<ArchiveConversationListResponse> {
    const rows: ConversationRow[] = await this.db
      .select()
      .from(waConversation)
      .where(and(
        eq(waConversation.owner, userId),
        query ? ilike(waConversation.displayName, `%${query}%`) : undefined,
      ))
      .orderBy(desc(waConversation.lastSyncAt))
      .limit(200);
    return {
      items: rows.map((row: ConversationRow) => this.serializeConversation(row)),
    };
  }

  async conversation(
    userId: string,
    conversationId: string,
  ): Promise<ConversationRow> {
    const rows: ConversationRow[] = await this.db
      .select()
      .from(waConversation)
      .where(and(
        eq(waConversation.id, conversationId),
        eq(waConversation.owner, userId),
      ))
      .limit(1);
    if (!rows[0]) throw new NotFoundException('聊天归档不存在或无权访问');
    return rows[0];
  }

  private encodeCursor(message: ArchiveMessageItem): string {
    return Buffer.from(JSON.stringify({
      sentAt: message.sentAt,
      id: message.id,
    } satisfies MessageCursor)).toString('base64url');
  }

  private decodeCursor(value: string | undefined): MessageCursor | null {
    if (!value) return null;
    try {
      const parsed: unknown = JSON.parse(
        Buffer.from(value, 'base64url').toString('utf8'),
      );
      if (!parsed || typeof parsed !== 'object') return null;
      const candidate = parsed as Partial<MessageCursor>;
      if (typeof candidate.sentAt !== 'string'
        || typeof candidate.id !== 'string') return null;
      if (!Number.isFinite(new Date(candidate.sentAt).getTime())) return null;
      return { sentAt: candidate.sentAt, id: candidate.id };
    } catch {
      return null;
    }
  }

  private serializeMessage(row: MessageRow): ArchiveMessageItem {
    return {
      id: row.id,
      waMessageId: row.waMessageId,
      sentAt: row.sentAt.toISOString(),
      direction: this.direction(row.direction),
      messageType: row.messageType,
      // 历史版本可能已把图片媒体的 base64 当成正文写入，读取时统一还原为占位符。
      body: sanitizeMessageBody(row.body, row.messageType),
    };
  }

  async messages(
    userId: string,
    conversationId: string,
    query: {
      body?: string;
      from?: string;
      to?: string;
      cursor?: string;
      limit: number;
    },
  ): Promise<ArchiveMessagePage> {
    await this.conversation(userId, conversationId);
    const cursor = this.decodeCursor(query.cursor);
    const conditions = [
      eq(waMessage.owner, userId),
      eq(waMessage.conversationId, conversationId),
      query.body ? ilike(waMessage.body, `%${query.body}%`) : undefined,
      query.from ? gte(waMessage.sentAt, new Date(query.from)) : undefined,
      query.to ? lte(waMessage.sentAt, new Date(query.to)) : undefined,
      cursor
        ? sql`(${waMessage.sentAt}, ${waMessage.id}) < (
            ${new Date(cursor.sentAt)}, ${cursor.id}::uuid
          )`
        : undefined,
    ];
    const rows: MessageRow[] = await this.db
      .select()
      .from(waMessage)
      .where(and(...conditions))
      .orderBy(desc(waMessage.sentAt), desc(waMessage.id))
      .limit(query.limit + 1);
    const hasMore = rows.length > query.limit;
    const items = rows
      .slice(0, query.limit)
      .map((row: MessageRow) => this.serializeMessage(row));
    return {
      items,
      nextCursor: hasMore && items.length
        ? this.encodeCursor(items[items.length - 1])
        : null,
    };
  }

  async *exportLines(
    userId: string,
    conversationId: string,
    format: 'csv' | 'jsonl',
  ): AsyncGenerator<string> {
    await this.conversation(userId, conversationId);
    const columns = [
      'messageId',
      'sentAt',
      'direction',
      'messageType',
      'body',
    ];
    if (format === 'csv') {
      yield `\uFEFF${columns.join(',')}\n`;
    }
    let cursor: MessageCursor | null = null;
    while (true) {
      const rows: MessageRow[] = await this.db
        .select()
        .from(waMessage)
        .where(and(
          eq(waMessage.owner, userId),
          eq(waMessage.conversationId, conversationId),
          cursor
            ? sql`(${waMessage.sentAt}, ${waMessage.id}) > (
                ${new Date(cursor.sentAt)}, ${cursor.id}::uuid
              )`
            : undefined,
        ))
        .orderBy(asc(waMessage.sentAt), asc(waMessage.id))
        .limit(1000);
      if (!rows.length) break;
      for (const row of rows) {
        const item = this.serializeMessage(row);
        if (format === 'jsonl') {
          yield `${JSON.stringify({
            messageId: item.waMessageId,
            sentAt: item.sentAt,
            direction: item.direction,
            messageType: item.messageType,
            body: item.body,
          })}\n`;
        } else {
          yield [
            archiveCsvCell(item.waMessageId),
            archiveCsvCell(item.sentAt),
            archiveCsvCell(item.direction),
            archiveCsvCell(item.messageType),
            archiveCsvCell(item.body),
          ].join(',') + '\n';
        }
      }
      const last = this.serializeMessage(rows[rows.length - 1]);
      cursor = { sentAt: last.sentAt, id: last.id };
      if (rows.length < 1000) break;
    }
  }
}
