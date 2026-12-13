ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS canonical_key varchar(512);
ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS account_label varchar(100);
ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS customer_code varchar(100);
ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS revision integer;
ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS new_count integer;
ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS edited_count integer;
ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS changes_json text;
ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS scenario varchar(40);
ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS rule_version varchar(64);
CREATE UNIQUE INDEX IF NOT EXISTS wa_captures_revision
  ON wa_captures (((owner).user_id), canonical_key, revision);
