-- 回退前先停签、归档原单与所有回执并核平超支。不能删除待核原单。
BEGIN;
LOCK TABLE business.budget_accounts, business.ledger_entries IN ACCESS EXCLUSIVE MODE;
-- 使用不影响余额的 review 行承载独立原单。历史流水与 JM 凭据不回填。
ALTER TABLE business.ledger_entries ADD COLUMN video_order jsonb,
 ADD CONSTRAINT video_order_scope CHECK (video_order IS NULL OR (
   workbench IN ('ic','cy') AND kind='review' AND unit='provider_fee_micros'
   AND fee_currency IS NOT DISTINCT FROM 'CNY' AND jm_video_order IS NULL
   AND project_id IS NOT NULL AND project_id <> '' AND (video_order->>'operation' IN ('media.generate','video.generate')
   AND video_order->>'kind'='video' AND video_order->>'taskId'=task_id
   AND video_order->>'accountId'=account_id AND video_order->>'priceVersion'<>''
   AND video_order->>'userId'=user_id AND video_order->>'model'=model
   AND video_order#>>'{scope,projectId}'=project_id AND video_order#>>'{scope,workspaceId}'=workspace_id
   AND video_order#>>'{scope,ownerNamespace}'=owner_namespace AND video_order#>>'{scope,workbench}'=workbench
   AND video_order->>'reservationId' IS NOT DISTINCT FROM (reservation_id)
   AND ((reservation_id IS NULL AND video_order->'estimate'='null'::jsonb AND video_order->>'source'='unknown')
     OR (reservation_id IS NOT NULL AND jsonb_typeof(video_order->'estimate')='number'
      AND (video_order->>'source' IS NULL OR video_order->>'source' IN ('provider','admin'))))
   AND video_order->>'inputDigest'<>'' AND video_order->>'profileKey'<>''
   AND video_order->>'keyDigest'<>'' AND video_order->>'requestDigest'<>'') IS TRUE));
CREATE UNIQUE INDEX video_task ON business.ledger_entries(task_id) WHERE video_order IS NOT NULL;
CREATE UNIQUE INDEX video_key ON business.ledger_entries(owner_namespace,(video_order->>'keyDigest')) WHERE video_order IS NOT NULL;
CREATE UNIQUE INDEX video_invocation ON business.ledger_entries(owner_namespace,(video_order->>'invocationId')) WHERE video_order IS NOT NULL;
CREATE UNIQUE INDEX video_usage ON business.ledger_entries(owner_namespace,(video_order->>'usageId')) WHERE video_order IS NOT NULL;

-- 仅返回当前开通号。锁与业务账本事务同寿命，避免等待余额时沿用已撤销的权限。
CREATE FUNCTION business.video_opening(ws text, ns text, wb text, project text, actor text)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT e.id FROM business.workbench_entitlements e
 JOIN business.workspaces w ON w.id=e.workspace_id
 JOIN business.memberships m ON m.workspace_id=w.id AND m.user_id=actor
 JOIN business.projects p ON (p.workspace_id,p.owner_namespace,p.workbench)=(w.id,e.owner_namespace,e.workbench)
 WHERE w.id=ws AND e.owner_namespace=ns AND e.workbench=wb AND wb IN ('ic','cy') AND p.id=project
 AND (m.workbench_roles->>e.id) IN ('admin','member') FOR SHARE OF w,e,m,p
$$;
REVOKE ALL ON FUNCTION business.video_opening(text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.video_opening(text,text,text,text,text) TO assets_app;

CREATE FUNCTION business.lock_video_account(ws text, ns text, wb text, actor text, target text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE fee_id text;
BEGIN
 -- 与普通预留/释放保持相同的单位顺序，避免持有费用账户后倒序等待非费用项。
 PERFORM id FROM business.budget_accounts
   WHERE workspace_id=ws AND owner_namespace=ns AND workbench=wb AND user_id=actor AND model=target
   ORDER BY unit,id FOR UPDATE;
 SELECT id INTO fee_id FROM business.budget_accounts
 WHERE workspace_id=ws AND owner_namespace=ns AND workbench=wb AND user_id=actor AND model=target
   AND unit='provider_fee_micros' AND fee_currency='CNY';
 RETURN fee_id;
END
$$;
REVOKE ALL ON FUNCTION business.lock_video_account(text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.lock_video_account(text,text,text,text,text) TO assets_app;

CREATE FUNCTION business.video_by_key(ns text, digest text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT video_order FROM business.ledger_entries WHERE owner_namespace=ns AND video_order->>'keyDigest'=digest
$$;
REVOKE ALL ON FUNCTION business.video_by_key(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.video_by_key(text,text) TO assets_app;

CREATE FUNCTION business.video_by_invocation(ns text, ref text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 SELECT video_order FROM business.ledger_entries WHERE owner_namespace=ns AND video_order->>'invocationId'=ref
$$;
REVOKE ALL ON FUNCTION business.video_by_invocation(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.video_by_invocation(text,text) TO assets_app;

CREATE FUNCTION business.save_video(ref text, task text, account text, body jsonb)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
 UPDATE business.ledger_entries SET video_order=body
 WHERE id=ref AND task_id=task AND account_id=account AND reason='video_order' RETURNING true
$$;
REVOKE ALL ON FUNCTION business.save_video(text,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION business.save_video(text,text,text,jsonb) TO assets_app;

-- 原 JM 函数和判据保持不变。
ALTER TABLE business.budget_accounts DROP CONSTRAINT budget_accounts_amounts_check,
 ADD CONSTRAINT budget_accounts_amounts_check CHECK (
 limit_amount >= 0 AND reserved_amount >= 0 AND settled_amount >= 0 AND reversed_amount BETWEEN 0 AND settled_amount
 AND (reserved_amount + settled_amount - reversed_amount <= limit_amount
 OR (workbench IN ('jm','ic','cy') AND fee_currency IS NOT DISTINCT FROM 'CNY' AND unit='provider_fee_micros')));
DROP TRIGGER guard_jm_video_debit ON business.budget_accounts;
CREATE TRIGGER guard_jm_video_debit BEFORE INSERT OR UPDATE ON business.budget_accounts
FOR EACH ROW WHEN (NEW.workbench NOT IN ('ic','cy')) EXECUTE FUNCTION business.guard_jm_video_debit();

CREATE FUNCTION business.guard_project_video_debit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.reserved_amount + NEW.settled_amount - NEW.reversed_amount <= NEW.limit_amount THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' OR NEW.reserved_amount > OLD.reserved_amount OR NEW.limit_amount < OLD.limit_amount
 OR NEW.reversed_amount < OLD.reversed_amount OR
 (NEW.id,NEW.workspace_id,NEW.owner_namespace,NEW.workbench,NEW.user_id,NEW.model,NEW.unit,NEW.fee_currency)
 IS DISTINCT FROM (OLD.id,OLD.workspace_id,OLD.owner_namespace,OLD.workbench,OLD.user_id,OLD.model,OLD.unit,OLD.fee_currency)
 THEN RAISE EXCEPTION 'invalid budget increase' USING ERRCODE='23514'; END IF;
 IF NEW.settled_amount > OLD.settled_amount AND NOT EXISTS (
 SELECT 1 FROM business.ledger_entries e JOIN business.ledger_entries o
 ON (o.account_id,o.task_id,o.project_id,o.workspace_id,o.owner_namespace,o.user_id,o.model,o.workbench)
 = (e.account_id,e.task_id,e.project_id,e.workspace_id,e.owner_namespace,e.user_id,e.model,e.workbench)
 WHERE (e.account_id,e.workspace_id,e.owner_namespace,e.workbench,e.user_id,e.model,e.unit,e.fee_currency)
 = (NEW.id,NEW.workspace_id,NEW.owner_namespace,NEW.workbench,NEW.user_id,NEW.model,NEW.unit,NEW.fee_currency)
 AND e.kind='settle' AND e.reason='project_confirmed_video' AND e.idempotency_key='video:charge:'||o.task_id
 AND e.reservation_id IS NOT DISTINCT FROM (o.reservation_id)
 AND e.settled_delta=NEW.settled_amount-OLD.settled_amount
 AND o.video_order->>'gross'=e.settled_delta::text AND o.video_order->>'balanceBefore'=OLD.settled_amount::text
 AND o.video_order->>'invocationId'<>'' AND o.video_order->>'usageId'<>''
 AND o.video_order->>'provider'<>'' AND o.video_order->>'configVersion'<>''
 AND o.video_order->>'credentialAlias'<>'' AND o.video_order->>'state'='confirmed'
 AND o.xmin=pg_current_xact_id()::xid AND e.xmin=pg_current_xact_id()::xid
 ) THEN RAISE EXCEPTION 'missing confirmed project video debit' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_project_video_debit BEFORE INSERT OR UPDATE ON business.budget_accounts
FOR EACH ROW WHEN (NEW.workbench IN ('ic','cy')) EXECUTE FUNCTION business.guard_project_video_debit();
COMMIT;
