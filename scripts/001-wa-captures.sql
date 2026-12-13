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
  _created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by user_profile DEFAULT (CASE WHEN current_setting('app.user_id', TRUE) = '' THEN NULL ELSE concat('(', current_setting('app.user_id', TRUE), ')')::user_profile END),
  _updated_by user_profile DEFAULT (CASE WHEN current_setting('app.user_id', TRUE) = '' THEN NULL ELSE concat('(', current_setting('app.user_id', TRUE), ')')::user_profile END)
);
ALTER TABLE wa_captures ENABLE ROW LEVEL SECURITY;
CREATE POLICY service_role_bypass_policy ON wa_captures TO service_role USING (true);
CREATE POLICY "修改全部数据" ON wa_captures FOR ALL TO authenticated
  USING ((owner).user_id = current_setting('app.user_id', TRUE))
  WITH CHECK ((owner).user_id = current_setting('app.user_id', TRUE));
CREATE POLICY "查看全部数据" ON wa_captures FOR SELECT TO authenticated, anon
  USING ((owner).user_id = current_setting('app.user_id', TRUE));
CREATE POLICY "修改本人数据" ON wa_captures FOR ALL TO authenticated
  USING ((_created_by).user_id = current_setting('app.user_id', TRUE))
  WITH CHECK ((owner).user_id = current_setting('app.user_id', TRUE));
CREATE UNIQUE INDEX wa_captures_dedupe ON wa_captures (((owner).user_id), conversation_key, content_hash);
COMMENT ON TABLE wa_captures IS 'WhatsApp当前会话采集快照及飞书妙搭AI摘要，每个登录用户仅访问本人数据';
