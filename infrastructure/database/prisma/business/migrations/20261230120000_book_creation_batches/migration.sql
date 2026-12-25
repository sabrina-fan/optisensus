-- CreateTable
CREATE TABLE "business"."book_creation_batches" (
    "id" TEXT NOT NULL,
    "book_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "enroll" BOOLEAN NOT NULL DEFAULT true,
    "request_digest" CHAR(64) NOT NULL,
    "items" JSONB NOT NULL,
    "summary" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "book_creation_batches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "book_creation_batches_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "book_creation_batches_status_check" CHECK ("status" IN ('running', 'awaiting-confirmation', 'completed', 'partial', 'failed')),
    CONSTRAINT "book_creation_batches_digest_check" CHECK ("request_digest" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "book_creation_batches_items_check" CHECK (jsonb_typeof("items") = 'array' AND jsonb_array_length("items") >= 1 AND jsonb_array_length("items") <= 30),
    CONSTRAINT "book_creation_batches_summary_check" CHECK (jsonb_typeof("summary") = 'object'),
    CONSTRAINT "book_creation_batches_version_check" CHECK ("version" >= 1),
    CONSTRAINT "book_creation_batches_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "business"."books"("id") ON DELETE CASCADE
);

-- CreateIndex
CREATE INDEX "book_creation_batches_book_id_created_at_idx"
ON "business"."book_creation_batches"("book_id", "created_at");

-- CreateIndex
CREATE INDEX "book_creation_batches_workspace_id_owner_namespace_workbench_idx"
ON "business"."book_creation_batches"("workspace_id", "owner_namespace", "workbench");

-- Runtime role receives DML only on the tables owned by the books module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."book_creation_batches" TO "books_app";
