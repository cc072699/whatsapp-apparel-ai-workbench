import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../../server/database/schema';
import { PRODUCTION_APPAREL_QUOTE_RULES } from '../../shared/erp-quote-rules';
import { createDefaultWorkspaceState } from '../../shared/sales-knowledge';
import { createHash } from 'node:crypto';

export type LocalDrizzleDb = ReturnType<typeof drizzle<typeof schema>>;

let cachedDb: LocalDrizzleDb | null = null;
let cachedClient: PGlite | null = null;

export async function initLocalPostgresDb(): Promise<LocalDrizzleDb> {
  if (cachedDb) return cachedDb;

  const dataDir = path.resolve(process.cwd(), process.env.LOCAL_PGDATA_DIR || 'data/pgdata');
  fs.mkdirSync(dataDir, { recursive: true });

  const client = new PGlite(dataDir);
  await client.waitReady;
  cachedClient = client;

  await client.exec(`
    DO $$ BEGIN
      CREATE TYPE user_profile AS (user_id text);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;

    DO $$ BEGIN
      CREATE TYPE file_attachment AS (bucket_id text, file_path text);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;

    CREATE TABLE IF NOT EXISTS customer_digest_log (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner user_profile NOT NULL,
      slot varchar(10) NOT NULL,
      biz_date date NOT NULL,
      customer_count integer NOT NULL DEFAULT 0,
      card_count integer NOT NULL DEFAULT 0,
      status varchar(20) NOT NULL DEFAULT 'sent',
      error_message text NOT NULL DEFAULT '',
      sent_at timestamptz(3),
      _created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      _created_by user_profile,
      _updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      _updated_by user_profile
    );
    CREATE UNIQUE INDEX IF NOT EXISTS customer_digest_log_slot_unique
      ON customer_digest_log USING btree (((owner).user_id), slot, biz_date);
    CREATE INDEX IF NOT EXISTS customer_digest_log_recent
      ON customer_digest_log (biz_date, sent_at);

    CREATE TABLE IF NOT EXISTS wa_conversation (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner user_profile NOT NULL,
      account_label varchar(100) NOT NULL,
      conversation_key varchar(128) NOT NULL,
      remote_jid varchar(200),
      display_name varchar(200) NOT NULL,
      is_group boolean NOT NULL DEFAULT false,
      first_message_at timestamptz(3) NOT NULL,
      last_message_at timestamptz(3) NOT NULL,
      message_count integer NOT NULL DEFAULT 0,
      last_sync_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_error varchar(500) NOT NULL DEFAULT '',
      _created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      _created_by user_profile,
      _updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      _updated_by user_profile
    );
    CREATE UNIQUE INDEX IF NOT EXISTS wa_conversation_owner_key
      ON wa_conversation USING btree (((owner).user_id), conversation_key);
    CREATE INDEX IF NOT EXISTS wa_conversation_sync
      ON wa_conversation USING btree (((owner).user_id), last_sync_at DESC);

    CREATE TABLE IF NOT EXISTS wa_message (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner user_profile NOT NULL,
      conversation_id uuid NOT NULL,
      wa_message_id varchar(300) NOT NULL,
      sent_at timestamptz(3) NOT NULL,
      direction varchar(8) NOT NULL DEFAULT 'unknown',
      message_type varchar(32) NOT NULL DEFAULT 'chat',
      body text NOT NULL,
      content_hash varchar(64) NOT NULL,
      _created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      _created_by user_profile,
      _updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      _updated_by user_profile
    );
    CREATE UNIQUE INDEX IF NOT EXISTS wa_message_identity
      ON wa_message (conversation_id, wa_message_id);
    CREATE INDEX IF NOT EXISTS wa_message_timeline
      ON wa_message (conversation_id, sent_at, id);
    CREATE INDEX IF NOT EXISTS wa_message_owner_created
      ON wa_message USING btree (((owner).user_id), _created_at DESC);

    CREATE TABLE IF NOT EXISTS wa_captures (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner user_profile NOT NULL,
      conversation_key varchar(128) NOT NULL,
      conversation_name varchar(200) NOT NULL,
      content_hash varchar(64) NOT NULL,
      captured_at timestamptz(6) NOT NULL,
      messages_json text NOT NULL,
      raw_text text NOT NULL,
      message_count integer NOT NULL,
      summary text NOT NULL DEFAULT '',
      status varchar(20) NOT NULL DEFAULT 'pending',
      error_message text NOT NULL DEFAULT '',
      processing_started_at timestamptz(6),
      canonical_key varchar(512),
      account_label varchar(100),
      customer_code varchar(100),
      revision integer,
      new_count integer,
      edited_count integer,
      changes_json text,
      scenario varchar(40),
      rule_version varchar(64),
      reply_text text,
      industry_profile varchar(20),
      reply_style varchar(30),
      reply_language varchar(20),
      _created_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      _created_by user_profile,
      _updated_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      _updated_by user_profile
    );
    CREATE UNIQUE INDEX IF NOT EXISTS wa_captures_dedupe
      ON wa_captures USING btree (((owner).user_id), conversation_key, content_hash);
    CREATE UNIQUE INDEX IF NOT EXISTS wa_captures_revision
      ON wa_captures USING btree (((owner).user_id), canonical_key, revision);

    CREATE TABLE IF NOT EXISTS wa_minutes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner user_profile NOT NULL,
      conversation_id uuid NOT NULL,
      display_name varchar(200) NOT NULL,
      status varchar(20) NOT NULL DEFAULT 'pending',
      body text NOT NULL DEFAULT '',
      message_count integer NOT NULL DEFAULT 0,
      last_message_at timestamptz(3),
      covered_until timestamptz(3),
      error varchar(500) NOT NULL DEFAULT '',
      _created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      _created_by user_profile,
      _updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      _updated_by user_profile
    );
    CREATE UNIQUE INDEX IF NOT EXISTS wa_minutes_conversation
      ON wa_minutes USING btree (((owner).user_id), conversation_id);
    CREATE INDEX IF NOT EXISTS wa_minutes_owner_updated
      ON wa_minutes USING btree (((owner).user_id), _updated_at DESC);
  `);

  // 确保共享配置行存在且自动升级为 16 套生产级服装 ERP 主数据，彻底清理旧版 Demo 假规则与假报价
  const sharedRows = await client.query<{ id: string; raw_text: string }>(
    `SELECT id, raw_text FROM wa_captures WHERE conversation_key = '__system_shared_assets_v1__'`,
  );
  if (sharedRows.rows.length === 0) {
    const cleanWorkspace = {
      ...createDefaultWorkspaceState(),
      knowledgeMode: 'enterprise',
      customers: [],
      historicalQuotes: [],
    };
    const raw = JSON.stringify(cleanWorkspace);
    const hash = createHash('sha256').update(raw).digest('hex');
    await client.query(
      `INSERT INTO wa_captures (
        owner, conversation_key, conversation_name, content_hash, captured_at,
        messages_json, raw_text, message_count, summary, status, error_message
      ) VALUES (
        ROW('local-owner')::user_profile,
        '__system_shared_assets_v1__',
        '团队共享配置',
        $1,
        CURRENT_TIMESTAMP,
        '[]',
        $2,
        0,
        '',
        'completed',
        ''
      )`,
      [hash, raw],
    );
  } else {
    for (const row of sharedRows.rows) {
      try {
        const parsed = JSON.parse(row.raw_text || '{}');
        const rules = Array.isArray(parsed.quoteRules) ? parsed.quoteRules : [];
        const liveCustom = rules.filter((r: any) => r && !r.isDemo);
        let changed = false;
        if (parsed.knowledgeMode === 'demo') {
          parsed.knowledgeMode = 'enterprise';
          changed = true;
        }
        if (liveCustom.length < PRODUCTION_APPAREL_QUOTE_RULES.length) {
          const existingIds = new Set(liveCustom.map((r: any) => r.id));
          parsed.quoteRules = [
            ...liveCustom,
            ...PRODUCTION_APPAREL_QUOTE_RULES.filter((r) => !existingIds.has(r.id)),
          ];
          changed = true;
        } else if (rules.some((r: any) => r?.isDemo)) {
          parsed.quoteRules = liveCustom;
          changed = true;
        }
        if (changed) {
          const nextRaw = JSON.stringify(parsed);
          const nextHash = createHash('sha256').update(nextRaw).digest('hex');
          await client.query(
            `UPDATE wa_captures SET raw_text = $1, content_hash = $2, _updated_at = CURRENT_TIMESTAMP WHERE id = $3`,
            [nextRaw, nextHash, row.id],
          );
        }
      } catch {
        // ignore malformed legacy row
      }
    }
  }

  // 自动清理私有工作台中的历史假演示报价 (hq-001 / hq-002) 与假客户 (cust-sample-*)
  const privateWsRows = await client.query<{ id: string; raw_text: string }>(
    `SELECT id, raw_text FROM wa_captures WHERE conversation_key LIKE '__workspace_state%'`,
  );
  for (const row of privateWsRows.rows) {
    try {
      const parsed = JSON.parse(row.raw_text || '{}');
      const beforeQ = Array.isArray(parsed.historicalQuotes) ? parsed.historicalQuotes.length : 0;
      const beforeC = Array.isArray(parsed.customers) ? parsed.customers.length : 0;
      if (Array.isArray(parsed.historicalQuotes)) {
        parsed.historicalQuotes = parsed.historicalQuotes.filter(
          (q: any) => q && q.id !== 'hq-001' && q.id !== 'hq-002' && !String(q.conversationKey || '').startsWith('demo-'),
        );
      }
      if (Array.isArray(parsed.customers)) {
        parsed.customers = parsed.customers.filter((c: any) => c && !String(c.id || '').startsWith('cust-sample-'));
      }
      if (
        (Array.isArray(parsed.historicalQuotes) && parsed.historicalQuotes.length !== beforeQ) ||
        (Array.isArray(parsed.customers) && parsed.customers.length !== beforeC)
      ) {
        const nextRaw = JSON.stringify(parsed);
        const nextHash = createHash('sha256').update(nextRaw).digest('hex');
        await client.query(
          `UPDATE wa_captures SET raw_text = $1, content_hash = $2, _updated_at = CURRENT_TIMESTAMP WHERE id = $3`,
          [nextRaw, nextHash, row.id],
        );
      }
    } catch {
      // ignore
    }
  }

  cachedDb = drizzle(client, { schema });
  return cachedDb;
}

export async function closeLocalPostgresDb(): Promise<void> {
  if (cachedClient) {
    await cachedClient.close();
    cachedClient = null;
    cachedDb = null;
  }
}
