import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import {
  CapabilityService,
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@lark-apaas/fullstack-nestjs-core';
import {
  CUSTOMER_PRIORITY_LABELS,
  CUSTOMER_STAGE_LABELS,
  WORKSPACE_STATE_KEY,
  chatMessageSchema,
  workspaceStateSchema,
  type ChatMessage,
  type CustomerRecord,
  type CustomerPriority,
  type WorkspaceState,
} from '@shared/api.interface';
import {
  DIGEST_SLOT_LABELS,
  type DigestCard,
  type DigestCustomerLine,
  type DigestRunSummary,
  type DigestSlot,
} from '@shared/customer-digest.interface';
import { extractHeuristicCustomerProfile } from '@shared/sales-knowledge';
import { customerDigestLog, waCaptures } from '@server/database/schema';

const SHARED_KEY = '__system_shared_assets_v1__';
const NOTIFY_INSTANCE_ID = 'customer_digest_notify';
const CUSTOMERS_PER_CARD = 4;
const MAX_CARDS = 6;
const MAX_CONTENT_LENGTH = 4200;
const SUMMARY_CLIP = 120;

const PRIORITY_ORDER: Record<CustomerPriority, number> = { high: 0, medium: 1, low: 2 };

@Injectable()
export class CustomerDigestService {
  private readonly logger = new Logger(CustomerDigestService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    @Inject(CapabilityService) private readonly capabilityService: CapabilityService,
  ) {}

  async runSlot(slot: DigestSlot): Promise<DigestRunSummary> {
    const bizDate = this.bizDate();
    const ownerIds: string[] = await this.listOwners();
    const summary: DigestRunSummary = {
      slot, bizDate, owners: ownerIds.length, sent: 0, failed: 0, skipped: 0, cards: 0,
    };
    for (const ownerId of ownerIds) {
      const claimedId: string | null = await this.claim(ownerId, slot, bizDate);
      if (!claimedId) {
        summary.skipped += 1;
        continue;
      }
      try {
        const result = await this.pushOwner(ownerId, slot, bizDate);
        if (!result.sent) {
          summary.skipped += 1;
          await this.close(claimedId, 'skipped', 0, 0, '当日无客户跟进数据');
          continue;
        }
        summary.sent += 1;
        summary.cards += result.cardCount;
        await this.close(claimedId, 'sent', result.customerCount, result.cardCount, '');
      } catch (error: unknown) {
        summary.failed += 1;
        const message: string = error instanceof Error ? error.message : String(error);
        this.logger.error(`客户总结推送失败 owner=${ownerId} slot=${slot}`, error instanceof Error ? error.stack : message);
        await this.close(claimedId, 'failed', 0, 0, message.slice(0, 900));
      }
    }
    this.logger.log(
      `客户总结推送完成 slot=${slot} 业务日=${bizDate} 业务员=${summary.owners} 已发=${summary.sent} 失败=${summary.failed} 跳过=${summary.skipped} 卡片=${summary.cards}`,
    );
    return summary;
  }

  private bizDate(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
  }

  private async listOwners(): Promise<string[]> {
    const rows: { ownerId: string }[] = await this.db
      .selectDistinct({ ownerId: sql<string>`(${waCaptures.owner}).user_id` })
      .from(waCaptures)
      .where(and(ne(waCaptures.conversationKey, SHARED_KEY), ne(waCaptures.conversationKey, WORKSPACE_STATE_KEY)))
      .limit(500);
    return rows.map((row: { ownerId: string }) => row.ownerId).filter((id: string) => Boolean(id));
  }

  private async claim(ownerId: string, slot: DigestSlot, bizDate: string): Promise<string | null> {
    const inserted: { id: string }[] = await this.db
      .insert(customerDigestLog)
      .values({ owner: ownerId, slot, bizDate, status: 'skipped', errorMessage: '' })
      .onConflictDoNothing()
      .returning({ id: customerDigestLog.id });
    return inserted[0]?.id ?? null;
  }

  private async close(
    logId: string, status: 'sent' | 'failed' | 'skipped',
    customerCount: number, cardCount: number, errorMessage: string,
  ): Promise<void> {
    await this.db.update(customerDigestLog)
      .set({
        status, customerCount, cardCount, errorMessage,
        sentAt: status === 'sent' ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(customerDigestLog.id, logId));
  }

  private async pushOwner(
    ownerId: string, slot: DigestSlot, bizDate: string,
  ): Promise<{ sent: boolean; customerCount: number; cardCount: number }> {
    const customers: CustomerRecord[] = await this.loadCustomers(ownerId);
    if (customers.length === 0) return { sent: false, customerCount: 0, cardCount: 0 };
    const summaries: Map<string, string> = await this.loadLatestSummaries(
      ownerId, customers.map((item: CustomerRecord) => item.conversationKey || item.id),
    );
    const lines: DigestCustomerLine[] = this.sortCustomers(customers)
      .map((item: CustomerRecord) => this.toLine(item, summaries));
    const quoteNeededCount: number = customers.filter((item: CustomerRecord) => item.quoteNeeded).length;
    const cards: DigestCard[] = this.buildCards(slot, lines, customers.length, quoteNeededCount);
    for (const card of cards) {
      await this.sendCard(ownerId, card);
    }
    return { sent: true, customerCount: customers.length, cardCount: cards.length };
  }

  private async loadCustomers(ownerId: string): Promise<CustomerRecord[]> {
    const fromWorkspace: CustomerRecord[] = await this.loadWorkspaceCustomers(ownerId);
    if (fromWorkspace.length > 0) return fromWorkspace;
    return this.deriveCustomersFromCaptures(ownerId);
  }

  private async loadWorkspaceCustomers(ownerId: string): Promise<CustomerRecord[]> {
    const rows: { rawText: string }[] = await this.db
      .select({ rawText: waCaptures.rawText })
      .from(waCaptures)
      .where(and(eq(waCaptures.owner, ownerId), eq(waCaptures.conversationKey, WORKSPACE_STATE_KEY)))
      .orderBy(desc(waCaptures.updatedAt))
      .limit(1);
    const raw: string | undefined = rows[0]?.rawText;
    if (!raw) return [];
    const parsed: WorkspaceState | null = this.parseWorkspace(raw);
    if (!parsed) {
      this.logger.warn(`客户档案解析失败 owner=${ownerId}`);
      return [];
    }
    return parsed.customers.filter((item: CustomerRecord) => Boolean(item.customerName?.trim()));
  }

  private async deriveCustomersFromCaptures(ownerId: string): Promise<CustomerRecord[]> {
    const rows: { conversationKey: string; conversationName: string; messagesJson: string; rawText: string }[] =
      await this.db
        .select({
          conversationKey: waCaptures.conversationKey,
          conversationName: waCaptures.conversationName,
          messagesJson: waCaptures.messagesJson,
          rawText: waCaptures.rawText,
        })
        .from(waCaptures)
        .where(and(
          eq(waCaptures.owner, ownerId),
          ne(waCaptures.conversationKey, WORKSPACE_STATE_KEY),
          ne(waCaptures.conversationKey, SHARED_KEY),
        ))
        .orderBy(desc(waCaptures.revision), desc(waCaptures.updatedAt))
        .limit(120);
    const seen = new Set<string>();
    const customers: CustomerRecord[] = [];
    for (const row of rows) {
      if (seen.has(row.conversationKey)) continue;
      seen.add(row.conversationKey);
      customers.push(extractHeuristicCustomerProfile(
        row.conversationKey,
        row.conversationName,
        this.parseMessages(row.messagesJson, row.rawText, row.conversationName),
      ));
      if (customers.length >= 50) break;
    }
    return customers;
  }

  private parseMessages(messagesJson: string, rawText: string, conversationName: string): ChatMessage[] {
    try {
      return chatMessageSchema.array().parse(JSON.parse(messagesJson));
    } catch (error: unknown) {
      this.logger.warn('会话消息解析失败，回退原文', error instanceof Error ? error.message : String(error));
      return rawText.trim()
        ? [{ id: 'raw', metadata: conversationName, text: rawText.slice(-4000), direction: 'in' }]
        : [];
    }
  }

  private parseWorkspace(raw: string): WorkspaceState | null {
    try {
      const validated = workspaceStateSchema.safeParse(JSON.parse(raw));
      return validated.success ? validated.data : null;
    } catch (error: unknown) {
      this.logger.warn('客户档案 JSON 解析异常', error instanceof Error ? error.message : String(error));
      return null;
    }
  }

  private async loadLatestSummaries(ownerId: string, keys: string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    const wanted: string[] = keys.filter((key: string) => Boolean(key));
    if (wanted.length === 0) return result;
    const rows: { conversationKey: string; summary: string }[] = await this.db
      .select({ conversationKey: waCaptures.conversationKey, summary: waCaptures.summary })
      .from(waCaptures)
      .where(and(
        eq(waCaptures.owner, ownerId),
        inArray(waCaptures.conversationKey, wanted),
        eq(waCaptures.status, 'completed'),
      ))
      .orderBy(desc(waCaptures.revision), desc(waCaptures.updatedAt))
      .limit(300);
    for (const row of rows) {
      if (result.has(row.conversationKey)) continue;
      const text: string = row.summary.trim();
      if (text) result.set(row.conversationKey, text);
    }
    return result;
  }

  private toLine(customer: CustomerRecord, summaries: Map<string, string>): DigestCustomerLine {
    const summary: string = summaries.get(customer.conversationKey || customer.id) || customer.notes || '';
    return {
      customerName: customer.customerName,
      company: customer.company || '待确认',
      country: customer.country || '待确认',
      stageLabel: CUSTOMER_STAGE_LABELS[customer.stage] || customer.stage,
      priorityLabel: CUSTOMER_PRIORITY_LABELS[customer.priority] || customer.priority,
      coreDemand: customer.coreDemand || '暂未记录',
      nextAction: customer.nextAction || '待补充',
      lastSummary: summary ? this.clip(summary, SUMMARY_CLIP) : '暂无沟通结论',
      missingPoints: customer.missingPoints.trim(),
    };
  }

  private clip(text: string, limit: number): string {
    const flat: string = text.replace(/\s+/gu, ' ').trim();
    return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
  }

  private sortCustomers(customers: CustomerRecord[]): CustomerRecord[] {
    return [...customers].sort((left: CustomerRecord, right: CustomerRecord) => {
      const byPriority: number = PRIORITY_ORDER[left.priority] - PRIORITY_ORDER[right.priority];
      if (byPriority !== 0) return byPriority;
      return (right.updatedAt || '').localeCompare(left.updatedAt || '');
    });
  }

  private buildCards(
    slot: DigestSlot, lines: DigestCustomerLine[], totalCustomers: number, quoteNeededCount: number,
  ): DigestCard[] {
    const slotLabel: string = DIGEST_SLOT_LABELS[slot];
    const baseTitle = `客户跟进总结 · ${slotLabel}`;
    const blocks: string[] = lines.map((line: DigestCustomerLine, index: number) => this.renderBlock(line, index + 1));
    const grouped: string[][] = [];
    let buffer: string[] = [];
    let length = 0;
    for (const block of blocks) {
      if (buffer.length >= CUSTOMERS_PER_CARD || (length + block.length > MAX_CONTENT_LENGTH && buffer.length > 0)) {
        grouped.push(buffer);
        buffer = [];
        length = 0;
      }
      buffer.push(block);
      length += block.length + 2;
    }
    if (buffer.length > 0) grouped.push(buffer);

    const trimmed: string[][] = grouped.length > MAX_CARDS ? grouped.slice(0, MAX_CARDS) : grouped;
    const dropped: number = trimmed.reduce((sum: number, group: string[]) => sum + group.length, 0);
    const hidden: number = Math.max(totalCustomers - dropped, 0);
    const header = `**共 ${totalCustomers} 位客户，其中 ${quoteNeededCount} 位需报价**`;
    const trailer: string = hidden > 0 ? `\n\n> 另有 ${hidden} 位客户未在本次卡片展示，请打开应用查看客户台账。` : '';

    return trimmed.map((group: string[], index: number) => {
      const head: string = index === 0 ? `${header}\n\n` : '';
      const tail: string = index === trimmed.length - 1 ? trailer : '';
      return {
        title: trimmed.length > 1 ? `${baseTitle}（${index + 1}/${trimmed.length}）` : baseTitle,
        content: `${head}${group.join('\n\n')}${tail}`,
      };
    });
  }

  private renderBlock(line: DigestCustomerLine, index: number): string {
    const parts: string[] = [
      `**${index}. ${line.customerName}**（${line.company} · ${line.country}）`,
      `跟进阶段：${line.stageLabel}｜优先级：${line.priorityLabel}`,
      `核心诉求：${line.coreDemand}`,
      `下一步：${line.nextAction}`,
      `最近沟通：${line.lastSummary}`,
    ];
    if (line.missingPoints) parts.push(`待补信息：${this.clip(line.missingPoints, 80)}`);
    return parts.join('\n');
  }

  private async sendCard(ownerId: string, card: DigestCard): Promise<void> {
    const output: { success?: boolean } = await this.capabilityService
      .load(NOTIFY_INSTANCE_ID)
      .call('send_feishu_message', {
        receiverUserIds: [ownerId],
        cardTitle: card.title,
        cardContent: card.content,
      });
    if (output?.success === false) {
      throw new Error(`飞书卡片发送未成功：${card.title}`);
    }
  }
}
