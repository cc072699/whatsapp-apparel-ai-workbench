import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  CapabilityService,
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import { and, desc, eq } from 'drizzle-orm';
import { waConversation, waMessage, waMinutes } from '@server/database/schema';
import type {
  ArchiveMinutesBatchResult,
  ArchiveMinutesItem,
  ArchiveMinutesStatus,
} from '@shared/archive-minutes.interface';
import { sanitizeMessageBody } from '@shared/message-text';

const CAPABILITY_ID = 'chat-archive-minutes';
/** 单次送进模型的聊天原文上限，超出就只取最近的部分 */
const MAX_TRANSCRIPT_CHARS = 40000;
const MAX_MESSAGES = 2000;
const LIST_LIMIT = 300;

type ConversationRow = typeof waConversation.$inferSelect;
type MessageRow = typeof waMessage.$inferSelect;
type MinutesRow = typeof waMinutes.$inferSelect;

interface QueueJob {
  userId: string;
  conversationId: string;
}

@Injectable()
export class ArchiveMinutesService {
  private readonly logger = new Logger(ArchiveMinutesService.name);
  private readonly queue: QueueJob[] = [];
  private readonly queuedKeys: Set<string> = new Set();
  private draining = false;

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    @Inject(CapabilityService) private readonly capabilityService: CapabilityService,
  ) {}

  async list(userId: string): Promise<ArchiveMinutesItem[]> {
    const rows = await this.db
      .select({
        conversationId: waConversation.id,
        displayName: waConversation.displayName,
        lastMessageAt: waConversation.lastMessageAt,
        messageCount: waConversation.messageCount,
        status: waMinutes.status,
        body: waMinutes.body,
        coveredUntil: waMinutes.coveredUntil,
        updatedAt: waMinutes.updatedAt,
        error: waMinutes.error,
      })
      .from(waConversation)
      .leftJoin(waMinutes, and(
        eq(waMinutes.conversationId, waConversation.id),
        eq(waMinutes.owner, userId),
      ))
      .where(eq(waConversation.owner, userId))
      .orderBy(desc(waConversation.lastMessageAt))
      .limit(LIST_LIMIT);
    return rows.map((row: {
      conversationId: string;
      displayName: string;
      lastMessageAt: Date;
      messageCount: number;
      status: string | null;
      body: string | null;
      coveredUntil: Date | null;
      updatedAt: Date | null;
      error: string | null;
    }) => this.toItem(row));
  }

  async get(userId: string, conversationId: string): Promise<ArchiveMinutesItem> {
    const conversation = await this.conversation(userId, conversationId);
    const minutes = await this.findMinutes(userId, conversationId);
    return this.toItem({
      conversationId: conversation.id,
      displayName: conversation.displayName,
      lastMessageAt: conversation.lastMessageAt,
      messageCount: conversation.messageCount,
      status: minutes?.status ?? null,
      body: minutes?.body ?? null,
      coveredUntil: minutes?.coveredUntil ?? null,
      updatedAt: minutes?.updatedAt ?? null,
      error: minutes?.error ?? null,
    });
  }

  /** 单个会话：有新消息或强制刷新时进入队列，重复点击不会重复排队 */
  async generate(userId: string, conversationId: string, force = false): Promise<ArchiveMinutesItem> {
    const conversation = await this.conversation(userId, conversationId);
    const minutes = await this.findMinutes(userId, conversationId);
    const covered: Date | null = minutes?.coveredUntil ?? null;
    const hasNew = !covered || conversation.lastMessageAt > covered;
    if (!force && minutes?.status === 'ready' && !hasNew) {
      return this.toItem(this.mergeRow(conversation, minutes));
    }
    await this.markStatus(userId, conversation, minutes, 'pending', '');
    this.enqueue({ userId, conversationId });
    return this.get(userId, conversationId);
  }

  /** 批量：只挑没有纪要或已产生新消息的会话 */
  async generateAll(userId: string, force = false): Promise<ArchiveMinutesBatchResult> {
    const conversations: ConversationRow[] = await this.db
      .select()
      .from(waConversation)
      .where(eq(waConversation.owner, userId))
      .orderBy(desc(waConversation.lastMessageAt))
      .limit(LIST_LIMIT);
    const minuteRows: MinutesRow[] = await this.db
      .select()
      .from(waMinutes)
      .where(eq(waMinutes.owner, userId));
    const byConversation: Map<string, MinutesRow> = new Map(
      minuteRows.map((row: MinutesRow) => [row.conversationId, row]),
    );
    let queued = 0;
    let skipped = 0;
    for (const conversation of conversations) {
      const minutes: MinutesRow | undefined = byConversation.get(conversation.id);
      const covered: Date | null = minutes?.coveredUntil ?? null;
      const hasNew = !covered || conversation.lastMessageAt > covered;
      if (!force && minutes?.status === 'ready' && !hasNew) {
        skipped += 1;
        continue;
      }
      if (minutes?.status === 'running' || minutes?.status === 'pending') {
        skipped += 1;
        continue;
      }
      await this.markStatus(userId, conversation, minutes, 'pending', '');
      this.enqueue({ userId, conversationId: conversation.id });
      queued += 1;
    }
    return { queued, skipped };
  }

  /** 定时任务用：需要生成纪要的所有登录人 */
  async listOwners(): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ owner: waConversation.owner })
      .from(waConversation);
    return rows
      .map((row: { owner: string }) => String(row.owner || '').trim())
      .filter((value: string) => Boolean(value));
  }

  private toItem(row: {
    conversationId: string;
    displayName: string;
    lastMessageAt: Date | null;
    messageCount: number;
    status: string | null;
    body: string | null;
    coveredUntil: Date | null;
    updatedAt: Date | null;
    error: string | null;
  }): ArchiveMinutesItem {
    const status: ArchiveMinutesStatus | 'none' = row.status
      ? (row.status as ArchiveMinutesStatus)
      : 'none';
    return {
      conversationId: row.conversationId,
      displayName: row.displayName,
      lastMessageAt: row.lastMessageAt ? row.lastMessageAt.toISOString() : null,
      messageCount: row.messageCount,
      status,
      body: row.body || '',
      coveredUntil: row.coveredUntil ? row.coveredUntil.toISOString() : null,
      updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
      error: row.error || '',
      hasNewMessages: !row.coveredUntil
        || Boolean(row.lastMessageAt && row.lastMessageAt > row.coveredUntil),
    };
  }

  private mergeRow(conversation: ConversationRow, minutes: MinutesRow): {
    conversationId: string;
    displayName: string;
    lastMessageAt: Date | null;
    messageCount: number;
    status: string | null;
    body: string | null;
    coveredUntil: Date | null;
    updatedAt: Date | null;
    error: string | null;
  } {
    return {
      conversationId: conversation.id,
      displayName: conversation.displayName,
      lastMessageAt: conversation.lastMessageAt,
      messageCount: conversation.messageCount,
      status: minutes.status,
      body: minutes.body,
      coveredUntil: minutes.coveredUntil,
      updatedAt: minutes.updatedAt,
      error: minutes.error,
    };
  }

  private async conversation(userId: string, conversationId: string): Promise<ConversationRow> {
    const rows: ConversationRow[] = await this.db
      .select()
      .from(waConversation)
      .where(and(
        eq(waConversation.owner, userId),
        eq(waConversation.id, conversationId),
      ))
      .limit(1);
    const row: ConversationRow | undefined = rows[0];
    if (!row) throw new NotFoundException('联系人不存在或无权访问');
    return row;
  }

  private async findMinutes(userId: string, conversationId: string): Promise<MinutesRow | undefined> {
    const rows: MinutesRow[] = await this.db
      .select()
      .from(waMinutes)
      .where(and(
        eq(waMinutes.owner, userId),
        eq(waMinutes.conversationId, conversationId),
      ))
      .limit(1);
    return rows[0];
  }

  private async markStatus(
    userId: string,
    conversation: ConversationRow,
    existing: MinutesRow | undefined,
    status: ArchiveMinutesStatus,
    error: string,
  ): Promise<void> {
    if (existing) {
      await this.db
        .update(waMinutes)
        .set({ status, error, updatedAt: new Date(), updatedBy: userId })
        .where(eq(waMinutes.id, existing.id));
      return;
    }
    await this.db.insert(waMinutes).values({
      owner: userId,
      conversationId: conversation.id,
      displayName: conversation.displayName,
      status,
      error,
      createdBy: userId,
      updatedBy: userId,
    });
  }

  private enqueue(job: QueueJob): void {
    const key = `${job.userId}|${job.conversationId}`;
    if (this.queuedKeys.has(key)) return;
    this.queuedKeys.add(key);
    this.queue.push(job);
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length) {
        const job: QueueJob | undefined = this.queue.shift();
        if (!job) break;
        this.queuedKeys.delete(`${job.userId}|${job.conversationId}`);
        try {
          await this.run(job.userId, job.conversationId);
        } catch (error: unknown) {
          this.logger.error(`聊天纪要生成失败：${error instanceof Error ? error.message : String(error)}`);
        }
      }
    } finally {
      this.draining = false;
    }
  }

  private async run(userId: string, conversationId: string): Promise<void> {
    const conversation: ConversationRow = await this.conversation(userId, conversationId);
    const minutes: MinutesRow | undefined = await this.findMinutes(userId, conversationId);
    // 每次都用完整历史重算：重新生成时要能改写整篇纪要，而不是只看到增量消息。
    const recent: MessageRow[] = await this.db
      .select()
      .from(waMessage)
      .where(and(
        eq(waMessage.owner, userId),
        eq(waMessage.conversationId, conversationId),
      ))
      .orderBy(desc(waMessage.sentAt))
      .limit(MAX_MESSAGES);
    const rows: MessageRow[] = recent.reverse();
    if (!rows.length) {
      if (minutes?.body) return;
      await this.finish(userId, conversation, minutes, 'failed', '', '该联系人还没有归档的聊天记录');
      return;
    }
    const { text: transcript, rows: sentRows } = this.transcript(rows, conversation.displayName);
    const period: string = sentRows.length > 1
      ? `${this.day(sentRows[0].sentAt)} 至 ${this.day(sentRows[sentRows.length - 1].sentAt)}`
      : this.day(sentRows[0].sentAt);
    let content = '';
    try {
      const result: unknown = await this.capabilityService
        .load(CAPABILITY_ID)
        .call('textGenerate', {
          customerName: conversation.displayName,
          period,
          messageCount: String(sentRows.length),
          transcript,
        });
      content = await this.collectText(result);
      if (!content) throw new Error('纪要模型没有返回内容');
    } catch (error: unknown) {
      const message: string = error instanceof Error ? error.message : String(error);
      this.logger.warn(`聊天纪要生成失败（${conversation.displayName}）：${message}`);
      await this.finish(userId, conversation, minutes, 'failed', minutes?.body || '', message.slice(0, 480));
      return;
    }
    const lastSentAt: Date = rows[rows.length - 1].sentAt;
    await this.finish(userId, conversation, minutes, 'ready', content, '', sentRows.length, lastSentAt);
  }

  private async finish(
    userId: string,
    conversation: ConversationRow,
    existing: MinutesRow | undefined,
    status: ArchiveMinutesStatus,
    body: string,
    error = '',
    messageCount?: number,
    coveredUntil?: Date,
  ): Promise<void> {
    if (existing) {
      await this.db
        .update(waMinutes)
        .set({
          status,
          body,
          error,
          displayName: conversation.displayName,
          messageCount: messageCount ?? existing.messageCount,
          coveredUntil: coveredUntil ?? existing.coveredUntil,
          updatedAt: new Date(),
          updatedBy: userId,
        })
        .where(eq(waMinutes.id, existing.id));
      return;
    }
    await this.db.insert(waMinutes).values({
      owner: userId,
      conversationId: conversation.id,
      displayName: conversation.displayName,
      status,
      body,
      error,
      messageCount: messageCount ?? 0,
      coveredUntil,
      createdBy: userId,
      updatedBy: userId,
    });
  }

  /**
   * 生成送进模型的记录：日期 + 方向 + 类型 + 正文。
   * 超出上限时保留最近的部分，并把实际保留下来的行一起返回，
   * 让纪要抬头的区间和条数与真正送进模型的记录一致。
   */
  private transcript(rows: MessageRow[], displayName: string): { text: string; rows: MessageRow[] } {
    const entries = rows.map((row: MessageRow) => {
      const who: string = row.direction === 'out' ? '我方' : row.direction === 'in' ? displayName : '未知';
      const type: string = row.messageType && row.messageType !== 'chat' ? ` [${row.messageType}]` : '';
      // 历史脏数据里图片正文是 base64，送进模型前统一换成占位符，避免撑爆长度。
      const body: string = sanitizeMessageBody(row.body, row.messageType);
      return { row, line: `${this.day(row.sentAt)} ${who}${type}：${body}` };
    });
    const kept: typeof entries = [];
    let size = 0;
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index];
      if (size + entry.line.length > MAX_TRANSCRIPT_CHARS) break;
      kept.unshift(entry);
      size += entry.line.length + 1;
    }
    // 单条消息就超过上限时也至少保留最后一条，避免生成空纪要。
    if (!kept.length && entries.length) kept.push(entries[entries.length - 1]);
    return {
      text: kept.map((entry) => entry.line).join('\n'),
      rows: kept.map((entry) => entry.row),
    };
  }

  private day(value: Date): string {
    const beijing = new Date(value.getTime() + 8 * 60 * 60 * 1000);
    return beijing.toISOString().slice(0, 10);
  }

  private async collectText(result: unknown): Promise<string> {
    if (
      result &&
      typeof result === 'object' &&
      Symbol.asyncIterator in result &&
      typeof (result as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function'
    ) {
      let acc = '';
      for await (const chunk of result as AsyncIterable<unknown>) {
        if (typeof chunk === 'string') {
          acc += chunk;
        } else if (chunk && typeof chunk === 'object') {
          const obj = chunk as Record<string, unknown>;
          const piece =
            typeof obj.content === 'string'
              ? obj.content
              : typeof obj.summary === 'string'
                ? obj.summary
                : typeof obj.text === 'string'
                  ? obj.text
                  : '';
          acc += piece;
        }
      }
      return acc.trim();
    }
    return this.extractText(result);
  }

  private extractText(result: unknown): string {
    if (typeof result === 'string') return result.trim();
    if (result && typeof result === 'object') {
      const data = (result as { data?: unknown }).data;
      if (data && typeof data === 'object') {
        const content = (data as { content?: unknown }).content;
        if (typeof content === 'string') return content.trim();
      }
      const content = (result as { content?: unknown }).content;
      if (typeof content === 'string') return content.trim();
    }
    return '';
  }
}
