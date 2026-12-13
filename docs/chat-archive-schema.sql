CREATE TABLE IF NOT EXISTS wa_conversation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner user_profile NOT NULL,
  account_label varchar(100) NOT NULL,
  conversation_key varchar(128) NOT NULL,
  remote_jid varchar(200),
  display_name varchar(200) NOT NULL,
  is_group boolean NOT NULL DEFAULT false,
  first_message_at timestamp(3) WITH TIME ZONE NOT NULL,
  last_message_at timestamp(3) WITH TIME ZONE NOT NULL,
  message_count integer NOT NULL DEFAULT 0,
  last_sync_at timestamp(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_error varchar(500) NOT NULL DEFAULT '',
  _created_at timestamp(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by user_profile DEFAULT (
    CASE
      WHEN current_setting('app.user_id', TRUE) = '' THEN NULL
      ELSE concat('(', current_setting('app.user_id', TRUE), ')')::user_profile
    END
  ),
  _updated_at timestamp(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by user_profile DEFAULT (
    CASE
      WHEN current_setting('app.user_id', TRUE) = '' THEN NULL
      ELSE concat('(', current_setting('app.user_id', TRUE), ')')::user_profile
    END
  )
);

ALTER TABLE wa_conversation ENABLE ROW LEVEL SECURITY;

CREATE POLICY service_role_bypass_policy ON wa_conversation
  TO service_role USING (true);
CREATE POLICY "查看本人数据" ON wa_conversation
  AS PERMISSIVE FOR SELECT TO authenticated, anon
  USING (((owner).user_id)::text = current_setting('app.user_id'::text, true));
CREATE POLICY "新增本人数据" ON wa_conversation
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((owner).user_id)::text = current_setting('app.user_id'::text, true));
CREATE POLICY "修改本人数据" ON wa_conversation
  AS PERMISSIVE FOR ALL TO authenticated
  USING (((owner).user_id)::text = current_setting('app.user_id'::text, true))
  WITH CHECK (((owner).user_id)::text = current_setting('app.user_id'::text, true));

CREATE UNIQUE INDEX IF NOT EXISTS wa_conversation_owner_key
  ON wa_conversation (((owner).user_id), conversation_key);
CREATE INDEX IF NOT EXISTS wa_conversation_sync
  ON wa_conversation (((owner).user_id), last_sync_at DESC);

COMMENT ON TABLE wa_conversation IS
  'WhatsApp 联系人归档目录，每个登录用户仅访问本人数据';

CREATE TABLE IF NOT EXISTS wa_message (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner user_profile NOT NULL,
  conversation_id uuid NOT NULL,
  wa_message_id varchar(300) NOT NULL,
  sent_at timestamp(3) WITH TIME ZONE NOT NULL,
  direction varchar(8) NOT NULL DEFAULT 'unknown',
  message_type varchar(32) NOT NULL DEFAULT 'chat',
  body text NOT NULL DEFAULT '',
  content_hash varchar(64) NOT NULL,
  _created_at timestamp(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _created_by user_profile DEFAULT (
    CASE
      WHEN current_setting('app.user_id', TRUE) = '' THEN NULL
      ELSE concat('(', current_setting('app.user_id', TRUE), ')')::user_profile
    END
  ),
  _updated_at timestamp(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  _updated_by user_profile DEFAULT (
    CASE
      WHEN current_setting('app.user_id', TRUE) = '' THEN NULL
      ELSE concat('(', current_setting('app.user_id', TRUE), ')')::user_profile
    END
  )
);

ALTER TABLE wa_message ENABLE ROW LEVEL SECURITY;

CREATE POLICY service_role_bypass_policy ON wa_message
  TO service_role USING (true);
CREATE POLICY "查看本人数据" ON wa_message
  AS PERMISSIVE FOR SELECT TO authenticated, anon
  USING (((owner).user_id)::text = current_setting('app.user_id'::text, true));
CREATE POLICY "新增本人数据" ON wa_message
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((owner).user_id)::text = current_setting('app.user_id'::text, true));
CREATE POLICY "修改本人数据" ON wa_message
  AS PERMISSIVE FOR ALL TO authenticated
  USING (((owner).user_id)::text = current_setting('app.user_id'::text, true))
  WITH CHECK (((owner).user_id)::text = current_setting('app.user_id'::text, true));

CREATE UNIQUE INDEX IF NOT EXISTS wa_message_identity
  ON wa_message (conversation_id, wa_message_id);
CREATE INDEX IF NOT EXISTS wa_message_timeline
  ON wa_message (conversation_id, sent_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS wa_message_owner_created
  ON wa_message (((owner).user_id), _created_at DESC);

COMMENT ON TABLE wa_message IS
  'WhatsApp 逐条消息归档，同一联系人按 WhatsApp 消息 ID 幂等去重';
