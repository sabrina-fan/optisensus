-- 只安排查账，不恢复签发权。进程退出后到期即可由另一实例接手。
ALTER TABLE business.ledger_entries ADD COLUMN video_check_after timestamp(3);
CREATE INDEX pending_video_checks ON business.ledger_entries
 ((COALESCE(video_check_after,created_at)),id)
 WHERE video_order IS NOT NULL AND video_order->>'state'<>'rejected';

CREATE FUNCTION business.claim_video_checks() RETURNS SETOF jsonb
LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 UPDATE business.ledger_entries SET video_check_after=(now() AT TIME ZONE 'UTC')+
    CASE WHEN video_order->>'state'='confirmed' THEN interval '6 hours'
         WHEN created_at < (now() AT TIME ZONE 'UTC')-interval '1 day' THEN interval '1 hour'
         ELSE interval '2 minutes' END
 WHERE id IN (
  SELECT id FROM business.ledger_entries
  WHERE video_order IS NOT NULL AND video_order->>'state'<>'rejected'
    AND COALESCE(video_check_after,created_at) < (now() AT TIME ZONE 'UTC') - interval '1 minute'
  ORDER BY COALESCE(video_check_after,created_at),id LIMIT 8 FOR UPDATE
 ) RETURNING video_order
$$;
CREATE FUNCTION business.project_video_history(ns text, project text, actor text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_agg(video_order) FROM (
  SELECT video_order FROM business.ledger_entries
  WHERE video_order IS NOT NULL AND owner_namespace=ns AND project_id=project AND user_id=actor
  ORDER BY created_at DESC,id DESC LIMIT 50
 ) orders
$$;
REVOKE ALL ON FUNCTION business.claim_video_checks() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.claim_video_checks() TO assets_app;
REVOKE ALL ON FUNCTION business.project_video_history(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.project_video_history(text,text,text) TO assets_app;
