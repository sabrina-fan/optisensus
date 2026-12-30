CREATE TABLE "business"."canvas_node_orders" (
    "id" TEXT PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "canvas_id" TEXT NOT NULL,
    "node_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "source_digest" TEXT NOT NULL,
    "source_version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "task_id" TEXT,
    "applied_version" INTEGER,
    "applied_outputs" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (jsonb_typeof("applied_outputs") = 'array'),
    CHECK ("applied_version" IS NULL OR ("task_id" IS NOT NULL AND jsonb_array_length("applied_outputs") > 0))
);
CREATE UNIQUE INDEX "canvas_order_request" ON "business"."canvas_node_orders"
    ("workspace_id", "owner_namespace", "user_id", "canvas_id", "request_key");
CREATE UNIQUE INDEX "canvas_order_task" ON "business"."canvas_node_orders"
    ("workspace_id", "owner_namespace", "canvas_id", "task_id");
CREATE INDEX "canvas_order_pending" ON "business"."canvas_node_orders"
    ("workspace_id", "owner_namespace", "user_id", "canvas_id", "applied_version");
GRANT SELECT, UPDATE, INSERT ON TABLE "business"."canvas_node_orders" TO "canvas_app";
