# BASE-004 · 成员授权与服务端隔离

版本　Optisensus 基于 `53bea9c`，tc-agent-runtime 基于 `b999f794`。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Next.js 16.5.3、NestJS 12.3.2、Fastify 5.12.7、临时 PostgreSQL 容器与 Chromium。仅使用合成账号、合成服务身份、本地测试中台和临时数据库，未连接生产数据库、真实中台服务器或第三方模型。

复跑　Optisensus 执行 `pnpm check`、`pnpm typecheck`、`pnpm contract:compare`、`pnpm architecture`、`pnpm verify`、`pnpm --filter @optisensus/database test`、`pnpm --filter @optisensus/api test`、`pnpm --filter @optisensus/web test`、`pnpm test:containers` 与 Web 生产构建；tc-agent-runtime 执行 `pnpm --filter @tongchong/platform-api test`、`typecheck`、`build`、`node platform/scripts/boundary.mjs`、`node --test platform/scripts/boundary.test.mjs` 与 `node platform/scripts/verify.mjs`。两仓均执行 `git diff --check`。

结果　Optisensus 数据库 16/16、业务 API 23/23、Web Node 15/15、Playwright 7/7、容器数据库权限测试、Web 生产构建与全量 `pnpm verify` 全部通过；架构检查可维护性提醒 0，新增代码重复率 2.43%，未触发阻断。tc-agent-runtime 平台 API 84/84、类型检查、构建、边界检查 6/6 与平台验证 9/9 全部通过。

## 验收覆盖

- IC 单工作台、CY 单工作台、JM 单工作台和多工作台四类合成用户只能看到并操作已开通的工作台、所属项目和有效成员关系；多工作台用户分别获得独立、全局唯一且形如 `ns_<32位十六进制>` 的不透明 `ownerNamespace`。
- 邀请已有分配身份的成员加入空间，验证邀请被接受前的空状态、只读、成员、工作台开通、项目访问和角色变化；并发降级两个所有者时数据库只保留一个所有者，重复接受邀请不会生成重复成员或重复权限。
- `owner`、`admin`、`member`、`viewer` 的角色管理边界生效；撤权或移除成员后，旧会话立即失去新的页面访问和资格校验，不依赖重新登录才停止授权。越权请求响应不返回目标对象名称、归属或其他元数据。
- 业务 API 与网页验证同源请求、CSRF 来源、允许的方法和 Cookie 边界，并输出安全响应头；直接篡改角色、工作台、空间、项目归属或 `actorId` 均拒绝，不能以服务身份替代用户授权。
- 业务后端使用仅存于后端的 Ed25519 私钥签发短时 EdDSA JWT，令牌头携带 `kid`。中台支持多个调用方独立公钥和同一调用方多把 `kid` 轮换公钥，校验 `issuer`、`audience`、`clientId`、`environment`、`tenantId`、`ownerNamespace`、`scope`、`exp` 和 `jti`；资源操作还校验 `actorId` 与资源归属。
- 中台对资源创建、读取和更新记录授权审计；跨应用、环境、租户、工作台或命名空间的读取、更新与伪造均被拒绝，拒绝响应不泄露对象元数据。

## 首败与修复

首次网页联调时，Next.js 内部请求地址为 `localhost`，浏览器公开地址为 `127.0.0.1`，请求来源判断错误地按内部地址比较，登录返回 `AUTH_ORIGIN_FORBIDDEN`。现优先读取 `OPTISENSUS_PUBLIC_WEB_URL`，未配置时根据受信任的 `X-Forwarded-Proto`、`X-Forwarded-Host` 或 `Host` 计算允许来源，并将来源判断拆成独立函数以通过复杂度检查。修复后重跑网页登录、首次改密、工作台访问、权限生命周期和全部浏览器测试均通过。`pnpm verify` 同时发现并清理了无用导出。

## 截图

![IC 单工作台所有者总览](base-004/01-ic-overview.png)

![多工作台详情](base-004/07-multi-detail.png)

![撤权后直达工作台仍被拒绝](base-004/16-revoked-ic-denied.png)

共 17 张自动核验截图保存在 `base-004/`，另有 CY、JM、多工作台总览，直接未授权访问，邀请人开通前空状态，只读、成员、项目与工作台开通变化，撤权后总览和成员移除后详情等完整路径证据。

## 缺口与回退

本票未与真实中台服务器、部署实例或线上数据库联调，动态 `ownerNamespace` 的跨服务表现仅由本地 API、合成中台和临时 PostgreSQL 验证。`jti` 防重放目前保存在单进程内存中，只保证单实例在令牌有效期内不重复使用；多实例部署前必须接入共享防重放存储或网关层保证，不能把当前实现当作跨实例保证。

回退时撤销 Optisensus `53bea9c` 与 tc-agent-runtime `b999f794` 两个本地提交并恢复锁文件；已执行的数据库迁移按向前迁移处理，生产回退须先备份并按数据库变更流程处理已有账号、空间、授权、项目与审计记录，不得直接删除数据。
