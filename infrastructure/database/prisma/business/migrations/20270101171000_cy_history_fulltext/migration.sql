ALTER TABLE business.project_history_versions
  ADD COLUMN subtitle_srt text,
  ADD COLUMN subtitle_length integer,
  ADD COLUMN subtitle_sha256 text,
  ADD CHECK (subtitle_srt IS NULL OR char_length(subtitle_srt) = subtitle_length);

-- 仅可在新建历史的同一事务内写一次，缺失的旧稿不能事后推断。
CREATE FUNCTION business.archive_history_subtitle(history_id text, subtitle text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER AS $$
  UPDATE business.project_history_versions
     SET subtitle_srt = CASE WHEN char_length(subtitle) <= 120000 THEN subtitle END,
         subtitle_length = char_length(subtitle),
         subtitle_sha256 = encode(sha256(convert_to(subtitle, 'UTF8')), 'hex')
   WHERE id = history_id AND subtitle_length IS NULL AND xmin = pg_current_xact_id()::xid
   RETURNING true
$$;
REVOKE ALL ON FUNCTION business.archive_history_subtitle(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.archive_history_subtitle(text, text) TO project_app;
