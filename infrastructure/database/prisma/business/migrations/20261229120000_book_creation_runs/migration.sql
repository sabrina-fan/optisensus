-- CreateTable
CREATE TABLE "business"."book_creation_runs" (
    "id" TEXT NOT NULL,
    "book_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "draft_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "batch_id" TEXT,
    "batch_index" INTEGER,
    "request" JSONB NOT NULL,
    "plan" JSONB NOT NULL,
    "model" JSONB,
    "billing" JSONB,
    "confirmation" JSONB,
    "render" JSONB,
    "style_id" TEXT,
    "layout_option" INTEGER,
    "source_export_id" TEXT,
    "draft_export_id" TEXT,
    "error_code" TEXT,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "book_creation_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "book_creation_runs_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "book_creation_runs_kind_check" CHECK ("kind" IN ('single', 'batch')),
    CONSTRAINT "book_creation_runs_mode_check" CHECK ("mode" IN ('smart', 'random', 'pick', 'follow', 'free')),
    CONSTRAINT "book_creation_runs_status_check" CHECK ("status" IN ('awaiting-confirmation', 'completed', 'failed')),
    CONSTRAINT "book_creation_runs_batch_index_check" CHECK ("batch_index" IS NULL OR ("batch_index" >= 1 AND "batch_index" <= 999)),
    CONSTRAINT "book_creation_runs_layout_option_check" CHECK ("layout_option" IS NULL OR ("layout_option" >= 0 AND "layout_option" <= 2)),
    CONSTRAINT "book_creation_runs_version_check" CHECK ("version" >= 1),
    CONSTRAINT "book_creation_runs_request_check" CHECK (jsonb_typeof("request") = 'object'),
    CONSTRAINT "book_creation_runs_plan_check" CHECK (jsonb_typeof("plan") = 'object'),
    CONSTRAINT "book_creation_runs_model_check" CHECK ("model" IS NULL OR jsonb_typeof("model") = 'object'),
    CONSTRAINT "book_creation_runs_billing_check" CHECK ("billing" IS NULL OR jsonb_typeof("billing") = 'object'),
    CONSTRAINT "book_creation_runs_confirmation_check" CHECK ("confirmation" IS NULL OR jsonb_typeof("confirmation") = 'object'),
    CONSTRAINT "book_creation_runs_render_check" CHECK ("render" IS NULL OR jsonb_typeof("render") = 'object'),
    CONSTRAINT "book_creation_runs_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "business"."books"("id") ON DELETE CASCADE
);

-- CreateIndex
CREATE INDEX "book_creation_runs_book_id_created_at_idx"
ON "business"."book_creation_runs"("book_id", "created_at");

-- CreateIndex
CREATE INDEX "book_creation_runs_workspace_id_owner_namespace_workbench_idx"
ON "business"."book_creation_runs"("workspace_id", "owner_namespace", "workbench");

-- CreateIndex
CREATE INDEX "book_creation_runs_book_id_batch_id_idx"
ON "business"."book_creation_runs"("book_id", "batch_id");

-- Runtime role receives DML only on the tables owned by the books module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."book_creation_runs" TO "books_app";
