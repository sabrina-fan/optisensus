CREATE TABLE "business"."image_order_bindings" (
    "id" TEXT PRIMARY KEY CHECK ("id" ~ '^[a-f0-9]{64}$'),
    "request_digest" TEXT NOT NULL CHECK ("request_digest" ~ '^[a-f0-9]{64}$'),
    "metered" BOOLEAN NOT NULL,
    "ready" BOOLEAN NOT NULL DEFAULT false,
    "invocation_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ("invocation_id" IS NULL OR ("ready" AND btrim("invocation_id") <> ''))
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."image_order_bindings" TO "assets_app";
