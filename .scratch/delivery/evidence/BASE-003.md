# BASE-003 · 分配账号并恢复登录

版本　Optisensus 基于 cc11b2a 的工作树，tc-agent-runtime 基于 5f13271d 的工作树。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Next.js 16.5.3、NestJS 12.3.2、Prisma 7.10.1、better-auth 1.7.32、PostgreSQL 临时容器、Chromium 161。仅使用合成账号、合成服务身份与本地测试中台，未连接生产数据库或真实第三方账号。

复跑　Optisensus 执行 `UV_OFFLINE=1 pnpm verify`、`pnpm --filter @optisensus/database test`、`pnpm --filter @optisensus/api test`、`pnpm --filter @optisensus/web build`、`pnpm --filter @optisensus/web test`；tc-agent-runtime 执行 `pnpm --filter @tongchong/platform-api test`、`typecheck`、`build`、`node platform/scripts/boundary.mjs`、`boundary.test.mjs`、`verify.mjs`。两仓均执行 `git diff --check`。

结果　Optisensus 数据库 16 项、API 18 项、Web Node 12 项、Playwright 5 项全部通过，Web 生产构建与全量 `pnpm verify` 通过；架构检查可维护性问题 0，新增代码重复率 4.36% 触发非阻断预警。tc-agent-runtime 66 项测试、类型检查、构建、6 项边界测试与 9 项验证全部通过。Better Auth 使用官方 Prisma 适配器、admin 插件、密码哈希、会话签发与吊销、权限校验接口，未保留自研兼容层。

## 验收覆盖

- 公开注册页、`POST /api/auth/sign-up/email` 与 `POST /api/auth/sign-up` 均不可用，不写入 `auth.user`。仅管理员凭据可创建合成账号，重复邮箱返回 `EMAIL_IN_USE`。
- 管理员分配账号后，首次登录返回 `mustChangePassword=true`；改密前访问 `/workbench` 与 `/v1/workbench` 被 `PASSWORD_CHANGE_REQUIRED` 拦截，改密后旧密码与旧会话失效，需使用新密码重新登录。
- 忘记密码只创建待审核请求；未审核、拒绝、过期、重复使用均无法重置。管理员审核通过后才签发两分钟有效的短时一次性链接，审批表只存 SHA-256 摘要；重置后旧密码与旧会话失效，日志与页面不出现口令、重置令牌或私钥。
- 业务 API 使用仅存于后端的 Ed25519 私钥签发 30 秒服务令牌；中台仅配置公钥，按 EdDSA 校验签名、签发方、受众、客户端、租户、命名空间、scope、期限与 `jti` 重放。仅 Cookie、过期、错误受众、篡改载荷或错误签名均被拒绝，响应与日志不返回令牌。
- Web BFF 只转发认证与工作台路径，限制方法、请求体大小与允许的 Better Auth Cookie；工作台接口只接受 GET，拒绝路径穿越与无关 Cookie。

## 首败与修复

首轮子线程交付因离线缓存缺少 `better-auth`，改用自研兼容层。验收判定其不符合既定技术栈，退回同一线程返工。返工安装并锁定 `better-auth@1.7.32`（因发布不足一天，在 `pnpm-workspace.yaml` 精确放行对应包），接入官方 `prismaAdapter`、`admin()` 插件、`signInEmail`、`getSession`、`changePassword`、`revokeSessions`、密码哈希与重置能力。主线程独立复跑上述命令全部通过后签收。

## 截图

![首次登录进入改密页](base-003/change-password-required.png)

![工作台受保护入口与服务身份探针](base-003/workbench-probe.png)

![一次性重置成功提示](base-003/reset-success.png)

## 缺口与回退

本票未部署到生产或测试服务器，未接入真实 SSO/邮件、COS 或模型服务，也未验证跨仓真实部署联调。`changePassword` 与 `resetPassword` 的改密、用户标记和会话清理为顺序调用，未包裹在单一数据库事务内；中途故障可能留下部分完成状态，后续若要求强一致需补事务或补偿测试。`pnpm architecture` 新增重复率 4.36% 为测试替身与控制器包装代码的预警，不阻断交付，留待前三批 AGY 架构评审一并判断。

回退时撤销两仓本票提交并恢复锁文件；已应用的认证迁移为向前迁移，生产回退须先备份并按数据库变更流程处理测试或生产库，不得直接删除已有账号数据。
