-- 原平台微元上限不迁移、不折算。只有新建任务或用户显式设置时才保存积分上限。
ALTER TABLE "business"."jm_tasks"
  ADD COLUMN "credit_budget" DOUBLE PRECISION,
  ADD CONSTRAINT "jm_tasks_credit_budget_check" CHECK (
    "credit_budget" BETWEEN 1 AND 9007199254740991
    AND "credit_budget" = floor("credit_budget")
  );
