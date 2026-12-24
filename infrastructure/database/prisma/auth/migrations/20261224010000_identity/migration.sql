-- 首次登录必须先修改初始密码，管理员审核后签发短时一次性重置链接。
ALTER TABLE "auth"."user" ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "auth"."password_reset_request" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "token_hash" TEXT,
    "expires_at" TIMESTAMP(3),
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMP(3),
    "reviewed_by" TEXT,
    "consumed_at" TIMESTAMP(3),
    CONSTRAINT "password_reset_request_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "password_reset_request_status_check" CHECK ("status" IN ('pending', 'approved', 'rejected', 'consumed'))
);

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_request_token_hash_key" ON "auth"."password_reset_request"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_request_user_id_idx" ON "auth"."password_reset_request"("user_id");

-- CreateIndex
CREATE INDEX "password_reset_request_status_idx" ON "auth"."password_reset_request"("status");

-- AddForeignKey
ALTER TABLE "auth"."password_reset_request" ADD CONSTRAINT "password_reset_request_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 运行时角色只获得新增认证表的 DML 权限。
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "auth"."password_reset_request" TO "auth_app";
