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
  _updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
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

CREATE UNIQUE INDEX IF NOT EXISTS wa_minutes_conversation
  ON wa_minutes (((owner).user_id), conversation_id);
CREATE INDEX IF NOT EXISTS wa_minutes_owner_updated
  ON wa_minutes (((owner).user_id), _updated_at DESC);

ALTER TABLE wa_minutes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_role_bypass_policy ON wa_minutes;
CREATE POLICY service_role_bypass_policy ON wa_minutes
  TO service_role USING (true);

DROP POLICY IF EXISTS "查看本人纪要" ON wa_minutes;
CREATE POLICY "查看本人纪要" ON wa_minutes
  FOR SELECT TO authenticated
  USING ((owner).user_id = current_setting('app.user_id', TRUE));

DROP POLICY IF EXISTS "修改本人纪要" ON wa_minutes;
CREATE POLICY "修改本人纪要" ON wa_minutes
  FOR ALL TO authenticated
  USING ((owner).user_id = current_setting('app.user_id', TRUE))
  WITH CHECK ((owner).user_id = current_setting('app.user_id', TRUE));
