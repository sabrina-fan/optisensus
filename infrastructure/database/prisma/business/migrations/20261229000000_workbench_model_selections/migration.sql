-- MP-005-C: 工作台本机模型选择及允许的业务参数（按 workspace_id + owner_namespace 隔离，不含任何凭据或共享目录配置）。
CREATE TABLE "business"."workbench_model_selections" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_namespace" TEXT NOT NULL,
    "workbench" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "profile_key" TEXT NOT NULL,
    "default_parameters_json" TEXT NOT NULL DEFAULT '{}',
    "updated_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "workbench_model_selections_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workbench_model_selections_workbench_check" CHECK ("workbench" IN ('ic', 'cy', 'jm')),
    CONSTRAINT "workbench_model_selections_purpose_check" CHECK (char_length("purpose") BETWEEN 1 AND 64),
    CONSTRAINT "workbench_model_selections_profile_key_check" CHECK (char_length("profile_key") BETWEEN 1 AND 128)
);

CREATE UNIQUE INDEX "workbench_model_selections_scope_purpose_key"
ON "business"."workbench_model_selections"("workspace_id", "owner_namespace", "purpose");

CREATE INDEX "workbench_model_selections_scope_idx"
ON "business"."workbench_model_selections"("workspace_id", "owner_namespace");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."workbench_model_selections" TO "identity_app";
