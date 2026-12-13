/* eslint-disable */
/** auto generated, do not edit */
import { sql } from 'drizzle-orm';
import { boolean, date, index, integer, pgTable, text, uniqueIndex, uuid, varchar, customType } from "drizzle-orm/pg-core"

export const customTimestamptz = customType<{
  data: Date;
  driverData: string;
  config: { precision?: number };
}>({
  dataType(config) {
    const precision = typeof config?.precision !== 'undefined'
      ? ` (${config.precision})`
      : '';
    return `timestamptz${precision}`;
  },
  toDriver(value: Date | string | number) {
    if (value == null) return value as any;
    if (typeof value === 'number') return new Date(value).toISOString();
    if (typeof value === 'string') return value;
    if (value instanceof Date) return value.toISOString();
    throw new Error('Invalid timestamp value');
  },
  fromDriver(value: string | Date): Date {
    if (value instanceof Date) return value;
    return new Date(value);
  },
});

export const userProfile = customType<{
  data: string;
  driverData: string;
}>({
  dataType() {
    return 'user_profile';
  },
  toDriver(value: string) {
    return sql`ROW(${value})::user_profile`;
  },
  fromDriver(value: string) {
    const [userId] = value.slice(1, -1).split(',');
    return userId.trim();
  },
});

export type FileAttachment = {
  bucket_id: string;
  file_path: string;
};

export const fileAttachment = customType<{
  data: FileAttachment;
  driverData: string;
}>({
  dataType() {
    return 'file_attachment';
  },
  toDriver(value: FileAttachment) {
    return sql`ROW(${value.bucket_id},${value.file_path})::file_attachment`;
  },
  fromDriver(value: string): FileAttachment {
    const [bucketId, filePath] = value.slice(1, -1).split(',');
    return { bucket_id: bucketId.trim(), file_path: filePath.trim() };
  },
});

export function escapeLiteral(str: string): string {
  return "'" + str.replace(/'/g, "''") + "'";
}

export const userProfileArray = customType<{
  data: string[];
  driverData: string;
}>({
  dataType() {
    return 'user_profile[]';
  },
  toDriver(value: string[]) {
    if (!value || value.length === 0) {
      return sql`'{}'::user_profile[]`;
    }
    const elements = value.map(id => `ROW(${escapeLiteral(id)})::user_profile`).join(',');
    return sql.raw(`ARRAY[${elements}]::user_profile[]`);
  },
  fromDriver(value: string): string[] {
    if (!value || value === '{}') return [];
    const inner = value.slice(1, -1);
    const matches = inner.match(/\([^)]*\)/g) || [];
    return matches.map(m => m.slice(1, -1).split(',')[0].trim());
  },
});

export const fileAttachmentArray = customType<{
  data: FileAttachment[];
  driverData: string;
}>({
  dataType() {
    return 'file_attachment[]';
  },
  toDriver(value: FileAttachment[]) {
    if (!value || value.length === 0) {
      return sql`'{}'::file_attachment[]`;
    }
    const elements = value.map(f =>
      `ROW(${escapeLiteral(f.bucket_id)},${escapeLiteral(f.file_path)})::file_attachment`
    ).join(',');
    return sql.raw(`ARRAY[${elements}]::file_attachment[]`);
  },
  fromDriver(value: string): FileAttachment[] {
    if (!value || value === '{}') return [];
    const inner = value.slice(1, -1);
    const matches = inner.match(/\([^)]*\)/g) || [];
    return matches.map(m => {
      const [bucketId, filePath] = m.slice(1, -1).split(',');
      return { bucket_id: bucketId.trim(), file_path: filePath.trim() };
    });
  },
});

export const customerDigestLog = pgTable("customer_digest_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  owner: userProfile("owner").notNull(),
  slot: varchar("slot", { length: 10 }).notNull(),
  bizDate: date("biz_date").notNull(),
  customerCount: integer("customer_count").notNull().default(0),
  cardCount: integer("card_count").notNull().default(0),
  status: varchar("status", { length: 20 }).notNull().default('sent'),
  errorMessage: text("error_message").notNull(),
  sentAt: customTimestamptz("sent_at", { precision: 3 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  // Complex index: CREATE UNIQUE INDEX customer_digest_log_slot_unique ON customer_digest_log USING btree (((owner).user_id), slot, biz_date),
  index("customer_digest_log_recent").on(table.bizDate, table.sentAt),
]);

export const waMessage = pgTable("wa_message", {
  id: uuid("id").primaryKey().defaultRandom(),
  owner: userProfile("owner").notNull(),
  conversationId: uuid("conversation_id").notNull(),
  waMessageId: varchar("wa_message_id", { length: 300 }).notNull(),
  sentAt: customTimestamptz("sent_at", { precision: 3 }).notNull(),
  direction: varchar("direction", { length: 8 }).notNull().default('unknown'),
  messageType: varchar("message_type", { length: 32 }).notNull().default('chat'),
  body: text("body").notNull(),
  contentHash: varchar("content_hash", { length: 64 }).notNull(),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  uniqueIndex("wa_message_identity").on(table.conversationId, table.waMessageId),
  index("wa_message_timeline").on(table.conversationId, table.sentAt, table.id),
  // Complex index: CREATE INDEX wa_message_owner_created ON wa_message USING btree (((owner).user_id), _created_at DESC),
]);

export const waConversation = pgTable("wa_conversation", {
  id: uuid("id").primaryKey().defaultRandom(),
  owner: userProfile("owner").notNull(),
  accountLabel: varchar("account_label", { length: 100 }).notNull(),
  conversationKey: varchar("conversation_key", { length: 128 }).notNull(),
  remoteJid: varchar("remote_jid", { length: 200 }),
  displayName: varchar("display_name", { length: 200 }).notNull(),
  isGroup: boolean("is_group").notNull().default(false),
  firstMessageAt: customTimestamptz("first_message_at", { precision: 3 }).notNull(),
  lastMessageAt: customTimestamptz("last_message_at", { precision: 3 }).notNull(),
  messageCount: integer("message_count").notNull().default(0),
  lastSyncAt: customTimestamptz("last_sync_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  lastError: varchar("last_error", { length: 500 }).notNull(),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  // Complex index: CREATE UNIQUE INDEX wa_conversation_owner_key ON wa_conversation USING btree (((owner).user_id), conversation_key),
  // Complex index: CREATE INDEX wa_conversation_sync ON wa_conversation USING btree (((owner).user_id), last_sync_at DESC),
]);

export const waCaptures = pgTable("wa_captures", {
  id: uuid("id").primaryKey().defaultRandom(),
  owner: userProfile("owner").notNull(),
  conversationKey: varchar("conversation_key", { length: 128 }).notNull(),
  conversationName: varchar("conversation_name", { length: 200 }).notNull(),
  contentHash: varchar("content_hash", { length: 64 }).notNull(),
  capturedAt: customTimestamptz("captured_at", { precision: 6 }).notNull(),
  messagesJson: text("messages_json").notNull(),
  rawText: text("raw_text").notNull(),
  messageCount: integer("message_count").notNull(),
  summary: text("summary").notNull(),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  errorMessage: text("error_message").notNull(),
  processingStartedAt: customTimestamptz("processing_started_at", { precision: 6 }),
  canonicalKey: varchar("canonical_key", { length: 512 }),
  accountLabel: varchar("account_label", { length: 100 }),
  customerCode: varchar("customer_code", { length: 100 }),
  revision: integer("revision"),
  newCount: integer("new_count"),
  editedCount: integer("edited_count"),
  changesJson: text("changes_json"),
  scenario: varchar("scenario", { length: 40 }),
  ruleVersion: varchar("rule_version", { length: 64 }),
  replyText: text("reply_text"),
  industryProfile: varchar("industry_profile", { length: 20 }),
  replyStyle: varchar("reply_style", { length: 30 }),
  replyLanguage: varchar("reply_language", { length: 20 }),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 6 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, (table) => [
  // Complex index: CREATE UNIQUE INDEX wa_captures_dedupe ON wa_captures USING btree (((owner).user_id), conversation_key, content_hash),
  // Complex index: CREATE UNIQUE INDEX wa_captures_revision ON wa_captures USING btree (((owner).user_id), canonical_key, revision),
]);

export const waMinutes = pgTable("wa_minutes", {
  id: uuid("id").primaryKey().defaultRandom(),
  owner: userProfile("owner").notNull(),
  conversationId: uuid("conversation_id").notNull(),
  displayName: varchar("display_name", { length: 200 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default('pending'),
  body: text("body").notNull().default(''),
  messageCount: integer("message_count").notNull().default(0),
  lastMessageAt: customTimestamptz("last_message_at", { precision: 3 }),
  coveredUntil: customTimestamptz("covered_until", { precision: 3 }),
  error: varchar("error", { length: 500 }).notNull().default(''),
  // System field: Creation time (auto-filled, do not modify)
  createdAt: customTimestamptz("_created_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Creator (auto-filled, do not modify)
  createdBy: userProfile("_created_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
  // System field: Update time (auto-filled, do not modify)
  updatedAt: customTimestamptz("_updated_at", { precision: 3 }).notNull().default(sql`CURRENT_TIMESTAMP`),
  // System field: Updater (auto-filled, do not modify)
  updatedBy: userProfile("_updated_by").default(sql`CASE
    WHEN (current_setting('app.user_id'::text, true) = ''::text) THEN NULL`),
}, () => [
  // Complex index: CREATE UNIQUE INDEX wa_minutes_conversation ON wa_minutes USING btree (((owner).user_id), conversation_id),
  // Complex index: CREATE INDEX wa_minutes_owner_updated ON wa_minutes USING btree (((owner).user_id), _updated_at DESC),
]);

// table aliases
export const customerDigestLogTable = customerDigestLog;
export const waCapturesTable = waCaptures;
export const waConversationTable = waConversation;
export const waMessageTable = waMessage;
export const waMinutesTable = waMinutes;
