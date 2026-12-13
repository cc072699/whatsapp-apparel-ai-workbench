ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS reply_text text;
ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS industry_profile varchar(20);
ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS reply_style varchar(30);
ALTER TABLE wa_captures ADD COLUMN IF NOT EXISTS reply_language varchar(20);
