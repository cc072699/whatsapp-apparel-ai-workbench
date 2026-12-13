export const DIGEST_SLOTS = ['morning', 'evening'] as const;
export type DigestSlot = (typeof DIGEST_SLOTS)[number];
export const isDigestSlot = (value: string): value is DigestSlot =>
  (DIGEST_SLOTS as readonly string[]).includes(value);
export const DIGEST_SLOT_LABELS: Record<DigestSlot, string> = {
  morning: '09:00',
  evening: '18:00',
};

export const DIGEST_STATUSES = ['sent', 'failed', 'skipped'] as const;
export type DigestStatus = (typeof DIGEST_STATUSES)[number];
export const DIGEST_STATUS_LABELS: Record<DigestStatus, string> = {
  sent: '已发送',
  failed: '发送失败',
  skipped: '无客户数据',
};

export interface DigestCustomerLine {
  customerName: string;
  company: string;
  country: string;
  stageLabel: string;
  priorityLabel: string;
  coreDemand: string;
  nextAction: string;
  lastSummary: string;
  missingPoints: string;
}

export interface DigestCard {
  title: string;
  content: string;
}

export interface DigestOwnerPayload {
  ownerId: string;
  slot: DigestSlot;
  bizDate: string;
  customerCount: number;
  quoteNeededCount: number;
  cards: DigestCard[];
}

export interface DigestRunSummary {
  slot: DigestSlot;
  bizDate: string;
  owners: number;
  sent: number;
  failed: number;
  skipped: number;
  cards: number;
}
