-- Better Auth admin 插件所需的用户与会话列；auth_app 沿用既有表级 DML 授权。
ALTER TABLE "auth"."user" ADD COLUMN "role" TEXT;
ALTER TABLE "auth"."user" ADD COLUMN "banned" BOOLEAN DEFAULT false;
ALTER TABLE "auth"."user" ADD COLUMN "ban_reason" TEXT;
ALTER TABLE "auth"."user" ADD COLUMN "ban_expires" TIMESTAMP(3);
ALTER TABLE "auth"."session" ADD COLUMN "impersonated_by" TEXT;
