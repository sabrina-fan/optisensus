-- CreateTable
CREATE TABLE "business"."workspaces" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspaces_name_check" CHECK (length(btrim("name")) > 0)
);

-- CreateTable
CREATE TABLE "business"."memberships" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "memberships_role_check" CHECK ("role" IN ('owner', 'admin', 'member', 'viewer')),
    CONSTRAINT "memberships_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "business"."workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "business"."invitations" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "invited_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMP(3),
    "accepted_by_user_id" TEXT,
    "revoked_at" TIMESTAMP(3),
    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "invitations_role_check" CHECK ("role" IN ('owner', 'admin', 'member', 'viewer')),
    CONSTRAINT "invitations_status_check" CHECK ("status" IN ('pending', 'accepted', 'revoked')),
    CONSTRAINT "invitations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "business"."workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- DropIndex
DROP INDEX "business"."workbench_entitlements_workspace_id_owner_namespace_workbench_key";

-- CreateIndex
CREATE UNIQUE INDEX "workbench_entitlements_workspace_id_workbench_key" ON "business"."workbench_entitlements"("workspace_id", "workbench");

-- CreateIndex
CREATE UNIQUE INDEX "workbench_entitlements_owner_namespace_key" ON "business"."workbench_entitlements"("owner_namespace");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_workspace_id_user_id_key" ON "business"."memberships"("workspace_id", "user_id");

-- CreateIndex
CREATE INDEX "memberships_user_id_idx" ON "business"."memberships"("user_id");

-- CreateIndex
CREATE INDEX "invitations_workspace_id_email_idx" ON "business"."invitations"("workspace_id", "email");

-- CreateIndex
CREATE INDEX "invitations_workspace_id_status_idx" ON "business"."invitations"("workspace_id", "status");

-- Runtime roles receive DML only on the table owned by their module.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."workspaces" TO "identity_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."memberships" TO "identity_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."invitations" TO "identity_app";
