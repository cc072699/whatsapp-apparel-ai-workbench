BEGIN;

CREATE TABLE IF NOT EXISTS wa_captures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner user_profile NOT NULL,
  conversation_key varchar(128) NOT NULL,
  conversation_name varchar(200) NOT NULL,
  content_hash varchar(64) NOT NULL,
  captured_at timestamptz NOT NULL,
  messages_json text NOT NULL,
  raw_text text NOT NULL,
  message_count integer NOT NULL,
  summary text NOT NULL DEFAULT '',
  status varchar(20) NOT NULL DEFAULT 'pending',
  error_message text NOT NULL DEFAULT '',
  processing_started_at timestamptz,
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
  _created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by user_profile DEFAULT (
    CASE
      WHEN current_setting('app.user_id', TRUE) = '' THEN NULL
      ELSE concat('(', current_setting('app.user_id', TRUE), ')')::user_profile
    END
  ),
  _updated_by user_profile DEFAULT (
    CASE
      WHEN current_setting('app.user_id', TRUE) = '' THEN NULL
      ELSE concat('(', current_setting('app.user_id', TRUE), ')')::user_profile
    END
  )
);

ALTER TABLE wa_captures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_role_bypass_policy ON wa_captures;
CREATE POLICY service_role_bypass_policy ON wa_captures
  TO service_role USING (true);

DROP POLICY IF EXISTS "修改全部数据" ON wa_captures;
CREATE POLICY "修改全部数据" ON wa_captures
  FOR ALL TO authenticated
  USING (
    (owner).user_id = current_setting('app.user_id', TRUE)
    OR (
      conversation_key = '__system_shared_assets_v1__'
      AND coalesce(current_setting('app.user_id', TRUE), '') <> ''
    )
  )
  WITH CHECK (
    (owner).user_id = current_setting('app.user_id', TRUE)
    OR (
      conversation_key = '__system_shared_assets_v1__'
      AND coalesce(current_setting('app.user_id', TRUE), '') <> ''
    )
  );

DROP POLICY IF EXISTS "查看全部数据" ON wa_captures;
CREATE POLICY "查看全部数据" ON wa_captures
  FOR SELECT TO authenticated, anon
  USING (
    (owner).user_id = current_setting('app.user_id', TRUE)
    OR (
      conversation_key = '__system_shared_assets_v1__'
      AND coalesce(current_setting('app.user_id', TRUE), '') <> ''
    )
  );

DROP POLICY IF EXISTS "修改本人数据" ON wa_captures;
CREATE POLICY "修改本人数据" ON wa_captures
  FOR ALL TO authenticated
  USING ((_created_by).user_id = current_setting('app.user_id', TRUE))
  WITH CHECK ((owner).user_id = current_setting('app.user_id', TRUE));

CREATE UNIQUE INDEX IF NOT EXISTS wa_captures_dedupe
  ON wa_captures (((owner).user_id), conversation_key, content_hash);

CREATE UNIQUE INDEX IF NOT EXISTS wa_captures_revision
  ON wa_captures (((owner).user_id), canonical_key, revision);

COMMENT ON TABLE wa_captures IS
  'WhatsApp当前会话采集快照及飞书妙搭AI摘要，每个登录用户仅访问本人数据';

COMMIT;
