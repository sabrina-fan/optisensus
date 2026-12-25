-- CreateTable
CREATE TABLE "business"."book_studio_states" (
    "id" TEXT NOT NULL,
    "book_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "state" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "book_studio_states_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "book_studio_states_workbench_check" CHECK ("workbench" = 'cy'),
    CONSTRAINT "book_studio_states_version_check" CHECK ("version" >= 1),
    CONSTRAINT "book_studio_states_state_check" CHECK (jsonb_typeof("state") = 'object'),
    CONSTRAINT "book_studio_states_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "business"."books"("id") ON DELETE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "book_studio_states_book_id_key"
ON "business"."book_studio_states"("book_id");

-- CreateIndex
CREATE INDEX "book_studio_states_workspace_id_owner_namespace_workbench_idx"
ON "business"."book_studio_states"("workspace_id", "owner_namespace", "workbench");

-- Runtime role receives DML only on the tables owned by the books module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."book_studio_states" TO "books_app";
