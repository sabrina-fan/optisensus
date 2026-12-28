BEGIN;
-- Covers deletes and disabling as well as the role service. Use a separate lock
-- because the service already holds its advisory lock on another connection.
CREATE FUNCTION auth.keep_platform_admin() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF OLD.role = 'platform_admin' AND OLD.banned IS NOT TRUE AND
     (TG_OP = 'DELETE' OR NEW.role IS DISTINCT FROM 'platform_admin' OR NEW.banned IS TRUE) THEN
    PERFORM pg_advisory_xact_lock(hashtext('optisensus_admin_survivor'));
    IF NOT EXISTS (SELECT FROM auth."user" WHERE id <> OLD.id AND role = 'platform_admin'
                   AND banned IS NOT TRUE AND (OLD.must_change_password OR NOT must_change_password)) THEN
      RAISE EXCEPTION 'LAST_PLATFORM_ADMIN' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER keep_platform_admin BEFORE UPDATE OR DELETE ON auth."user"
FOR EACH ROW EXECUTE FUNCTION auth.keep_platform_admin();
COMMIT;
