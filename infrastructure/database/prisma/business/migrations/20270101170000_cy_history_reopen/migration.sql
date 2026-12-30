-- removed_at 统一隔离非活动任务。旧移除记录没有关闭标志，不能重开。
ALTER TABLE business.project_edit_approval_flows
  ADD COLUMN task_closed boolean NOT NULL DEFAULT false,
  ADD CHECK (NOT task_closed OR removed_at IS NOT NULL);
ALTER TABLE business.book_creation_runs
  ADD COLUMN task_closed boolean NOT NULL DEFAULT false,
  ADD COLUMN task_project_id text,
  ADD COLUMN closed_draft_revision integer,
  ADD CHECK (NOT task_closed OR (removed_at IS NOT NULL AND task_project_id IS NOT NULL));
