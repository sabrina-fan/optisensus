ALTER TABLE "business"."book_creation_runs"
  ADD COLUMN "removed_at" TIMESTAMP(3),
  ADD COLUMN "removed_by_user_id" TEXT,
  ADD CONSTRAINT "book_creation_runs_removal_pair"
    CHECK (("removed_at" IS NULL) = ("removed_by_user_id" IS NULL));

ALTER TABLE "business"."project_edit_approval_flows"
  ADD COLUMN "removed_at" TIMESTAMP(3),
  ADD COLUMN "removed_by_user_id" TEXT,
  ADD CONSTRAINT "project_edit_approval_flows_removal_pair"
    CHECK (("removed_at" IS NULL) = ("removed_by_user_id" IS NULL));
