-- 一张在途原单，另有未确认币种、非金额、旧小数微元与越界样例。
INSERT INTO business.budget_accounts
(id,workspace_id,owner_namespace,workbench,user_id,model,unit,limit_amount,reserved_amount,updated_at)
VALUES
('a','w','ns','ic','u','model','provider_fee_micros',100000000,3256800,now()),
('duration','w','ns','ic','u','model','compute_ms',6000,0,now()),
('tokens','w','ns','ic','u','model','input_tokens',8000,0,now()),
('over','w','ns','cy','u','model','provider_fee_micros',1000000000000000000,0,now());

INSERT INTO business.pricing_rule_terms
(id,rule_id,unit,estimate_amount,multiplier_numerator,multiplier_denominator)
VALUES ('term','price','provider_fee_micros',3256800,1,1), ('time','price','audio_ms',800,1,1);

INSERT INTO business.budget_reservations
(id,account_id,workspace_id,owner_namespace,project_id,workbench,user_id,model,unit,
 task_id,pricing_rule_id,estimated_amount,multiplier_numerator,multiplier_denominator,metadata,updated_at)
VALUES ('hold','a','w','ns','p','ic','u','model','provider_fee_micros','order','price',3256800,1,1,
 '{"synthetic":"unchanged","feeMicros":3256800}',now());

INSERT INTO business.ledger_entries
(id,account_id,workspace_id,owner_namespace,project_id,workbench,user_id,model,unit,task_id,
 reservation_id,kind,reserved_delta,idempotency_key)
VALUES ('reserve','a','w','ns','p','ic','u','model','provider_fee_micros','order','hold','reserve',3256800,'original');

INSERT INTO business.jm_tasks
(id,workspace_id,owner_namespace,workbench,project_id,name,kind,script,speed,budget,spent,
 credit_budget,segments,created_by_user_id,updated_at)
SELECT id,'w','jm','jm','p','合成','narration','测试',4,100000000,spent,50,'[]','u',now()
FROM (VALUES ('legacy',100.25), ('plain',3256800), ('unsafe',9007199254740992)) AS inputs(id,spent);

INSERT INTO business.jm_task_rounds
(id,task_id,workspace_id,owner_namespace,workbench,project_id,round_number,round_key,name,status,
 archived_at,budget,spent,snapshot,created_by_user_id,updated_at)
SELECT id,id,'w','jm','jm','p',1,'r1','合成','complete',now(),budget,spent,
 jsonb_build_object('spent',spent,'budget',budget),'u',now() FROM business.jm_tasks;
