# QA-SEC 验收证据 · 安全与审计验收

版本　Optisensus 工作树 `/Users/tongchong/Desktop/worktrees/optisensus/qa-sec`（分支 `work/qa-sec`，基线 `6bc5b9f371390fb35b25e12444b0fd1455528641`，本票验收改动仅在本地分支提交）；tc-agent-runtime 只读基线 `/Users/tongchong/Desktop/tc-agent-runtime`（HEAD `ab3aa29051789390a8bc9edc84c7f8428e2144df`，工作区无改动）。Node.js v26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Vitest 4.1.12；Docker 上下文 `colima-optisensus`（PostgreSQL 17、Redis 7，用于临时测试容器）。仅使用合成身份/工作台/项目/素材/归档、临时 PostgreSQL/Redis、本地 COS 文件系统模拟器、本机假外部接收端、离线测试与复用 `QA-APP` 离线 Chromium 记录；未访问真实 COS、真实 Langfuse/OTLP、真实模型供应商、付费任务、生产数据库或生产凭据；`references/` 全程只读，未修改共享 `docs/`、其他 QA 票或只读 `tc-agent-runtime`。

复跑　本票新增：`pnpm --filter @optisensus/api build` 后执行 `node --test apps/api/test/qa-sec-log-redaction.test.mts apps/web/test/qa-sec-browser-boundary.test.mts apps/web/test/qa-sec-proxy-boundary.test.mts`（5/5 通过），并执行 `pnpm fix` 定向检查这 3 个文件。业务与平台定向：`apps/api/test` 纯单测组合（identity-config、dependencies、models-boundary、models-admin-boundary、render-sandbox/recipe/license、canvas-package、canvas-archive、imports-archive、editor-delivery-domain）与 `packages/extensions/test` 4 文件（79/79）；`node tools/dev/node-test.mts` 运行身份/权限/管理（10/10）、扩展/观测/评测（13/13）、归档/导入/个人素材（18/18）、交付/历史（15/15）、归属/访问/队列（11/11）、执行器/任务（11/11）、模型管理/扩展服务（22/22）、画布助手（6/6）、渲染追加 5 文件（25/25）；`DOCKER_CONTEXT=colima-optisensus node --test infrastructure/database/test/auth-service.test.mts`（4/4）；`pnpm test:containers`；`pnpm exec vitest run tools/dev/integration/integration.test.mts tools/dev/integration/integration-env.test.mts`（10/10）；`pnpm --filter @optisensus/web build` 后扫描 `apps/web/.next/static`（96 个文件）及 `apps/web/app|lib|public` 的敏感标记；`node --test apps/web/test/delivery-route.test.mts`（2/3，唯一失败见下）。平台只读：`cd /Users/tongchong/Desktop/tc-agent-runtime && pnpm --filter @tongchong/platform-api exec vitest run src/service-auth.test.ts src/resource-auth.test.ts src/storage-dedup-grants.test.ts src/storage-holds-cleanup.test.ts src/storage-media-read.test.ts src/storage-authority.test.ts src/external-url.test.ts src/server.test.ts src/observability.test.ts --maxWorkers=1`（9 文件 90/90）、`node --test platform/scripts/boundary.test.mjs platform/scripts/write-release.test.mjs`（14/14）、`node platform/scripts/boundary.mjs`，执行后 `git status --short` 为空。工作区检查：`pnpm check`、`pnpm architecture --fitness`、`git diff --check` 与提交前 `git diff --cached --check`。

结果　QA-SEC 三项验收标准在现有授权的合成、离线与本地模拟器范围内均已实际复跑并通过：服务身份/短时 JWT、权限与拒绝记录、密钥与凭据脱敏、归档与导出包、脱敏日志、队列、扩展边界、浏览器无服务密钥、评测仅获准批次出口、跨仓导入/沙箱越界/越权副作用阻断、账号首次改密与审核重置/一次性过期、COS 授权签名（单元与本地模拟器）、CORS/同源与对象归属、保留期均取得运行证据；`pnpm check`、`pnpm architecture --fitness`（27/27、`newDebt=0`、可维护性提醒 0、新增重复率 1.72%）与空白检查通过。验收时发现 1 项既有测试期望漂移：`apps/web/test/delivery-route.test.mts:89` 仍期望 `Allow: GET, POST, PUT`，实现已为 `GET, POST, PUT, PATCH`（405 仍有效，不构成安全绕过）；该断言已在本票合入主分支时同步，复跑 `delivery-route.test.mts` 3/3 通过。**未执行真实 COS、真实 Langfuse/OTLP、真实模型供应商或付费任务联调，也未声称其通过**；本轮本地 COS 模拟器与离线测试证据按 `ENG-ENV` 本地 COS 边界记录，真实 COS 留作后续环境项。详细核对见下。

## 1. 同版复用与前置核对

- **前置**　`ENG-EVAL` 已完成且证据为 `evidence/ENG-EVAL.md`；`QA-APP` 已完成且证据为 `evidence/QA-APP.md`；`QA-RUNTIME@核心` 的核心证据为 `evidence/QA-RUNTIME.md`（该票因 `QA-RENDER`/真实环境缺口保持 `in-progress`，本票仅复用其核心跨仓/契约/平台与本地模拟器结论，不继承未完成的渲染与真实联调项）。
- **ENG-EVAL**　复用其评测默认关闭零出站、内容与批次 `exportApproved` 校验、用户/工作台/只读角色隔离、脱敏导出/工具证据/版本与评分、假 Langfuse 503 离线幂等补传及审计指标结论；本次在 `apps/api/test/agent-evaluation-http.test.mts` 以同版代码复跑 3/3 通过。
- **QA-APP**　复用其同键 A 重放/B 独立执行、跨应用读写/取消/事件 403、用量互查 404、18 项伪造身份与越权 scope 拒绝、跨应用对象存储隔离、三单台与多台六同名资源隔离、未登录 401/越权 403 不泄露元数据、撤权后停止新授权与旧窗口 10ms 实测、离线 Chromium `blockedExternalHosts: []` 结论；本轮不重复起浏览器进程，另用构建产物与源码扫描及 BFF 定向测试补充核对。
- **QA-RUNTIME@核心**　复用其六份契约逐字节一致、临时 PostgreSQL/Redis、本地 COS 文件系统模拟器、平台服务身份/资源鉴权/存储授权与清理、平台边界脚本 14/14 及跨仓本地模拟联调结论；平台仓保持只读，本次定向复跑 9 个平台 API 测试文件 90/90 与边界脚本 14/14。
- **ENG-ENV**　复用其“本地 COS 边界修正”：本轮无真实 COS 测试环境，真实 COS 联调不作为本轮通行条件且不得将本地模拟写成真实 COS 已验证；本票严格据此标注模拟与缺口。
- **BASE-003 / BASE-004**　核对既有首次改密、管理员审核重置、一次性与过期链接、会话失效、EdDSA 服务身份与平台管理员密钥/作用域分离结论；本次以定向测试补证运行记录。

## 2. 本票新增最小测试

| 文件 | 覆盖缺口 | 断言要点 | 实跑 |
|---|---|---|---|
| `apps/api/test/qa-sec-log-redaction.test.mts` | 原无 `sanitizeLogString` 直接单测 | `Authorization: Bearer ...` 脱敏、JWT 形态替换、签名查询参数移除、`data:` URI 截断、URL 凭据与片段移除、普通合成日志保留 | 1/1 通过 |
| `apps/web/test/qa-sec-browser-boundary.test.mts` | 浏览器源码与静态入口无系统化扫描断言 | 扫描 `apps/web/app`、`lib`、`public` 源码，禁止服务/平台管理员私钥、会话密钥、管理员令牌、模型凭据密钥、平台直连基地址与 `NEXT_PUBLIC_*` 敏感标记；只允许同源 `/api` 路径 | 2/2 通过 |
| `apps/web/test/qa-sec-proxy-boundary.test.mts` | 素材库与深度视频 BFF 缺少路由测试 | 跨源 POST/DELETE 403、非法方法 405 且 `Allow` 正确、非法/越界/错误工作台路径 400、被拒请求零上游调用；同源请求仅转发头白名单（不带 `Authorization`/`Origin` 越权值）、剥离上游 `Access-Control-Allow-Origin` 与 `Set-Cookie`、保留安全响应头 | 2/2 通过 |

3 个文件均经 `pnpm fix ...` 格式化与类型感知 lint 检查，复跑合计 **5/5 通过**。`apps/api/test/qa-sec-log-redaction.test.mts` 复用 API 构建产物 `dist/observability-log.js`，因此复跑前需先执行 `pnpm --filter @optisensus/api build`（`apps/api` 的 `test` 脚本本身先构建）。

## 3. 验收项逐项核对

### 3.1 服务身份、权限、密钥、归档、脱敏日志、队列、扩展边界与拒绝记录

- **服务身份与短时 JWT**　`identity-config.test.mts`（在 79/79 组）验证 EdDSA 私钥签发/公钥验签、篡改拒绝、`iss/aud/kid/clientId/environment/tenantId/ownerNamespace/scope/iat/exp/jti/actorId` 声明、业务 TTL 边界 1～300 秒（默认 30）、拒绝业务 scope 混入 `model.admin`、平台管理员独立 client/密钥/作用域及 HTTPS 安全 Cookie；平台 `service-auth.test.ts`、`resource-auth.test.ts` 验证平台侧最大 TTL、scope 白名单、密钥与资源授权（90/90 组内）。**已知边界**：`BASE-004` 记录的平台 jti 重放保护为单进程内存，本轮未新增多进程共享重放存储验证，沿用既有边界。
- **权限与受限操作拒绝记录**　`permissions-http.test.mts`、`admin-console-http.test.mts`（身份/权限/管理组 10/10）验证四类身份可见范围、直达未授权/伪造项目/篡改身份拒绝、撤权立即拒绝与敏感字段不下发；`models-admin-rejection.test.mts` 明确断言 `access.decision` 审计记录的 `outcome === 'denied'`、拒绝动作与原因（模型管理/扩展服务组 22/22）；`models-admin-guards.test.mts`、`models-admin-http.test.mts` 覆盖受限入口方法/角色拒绝、响应剥离注入密钥与额外字段、凭据仅返回 `mode=encrypted`、状态与 16 位 fingerprint、创建/轮换/吊销零明文密钥泄露；`observability-http.test.mts`（扩展/观测/评测组 13/13）验证审计、指标与日志脱敏。
- **归档与导出包**　`imports-archive.test.mts`、`canvas-package.test.mts`、`canvas-archive.test.mts`、`editor-delivery-domain.test.mts`（纯单测 79/79 内）覆盖路径越界、符号链接、损坏/重复/加密/ZIP64、摘要与版本失配、凭据/日志/临时文件过滤、导出清单与摘要；`imports-http.test.mts`、`canvas-archive-http.test.mts`、`personal-assets-http.test.mts`（归档/导入/个人素材组 18/18）验证合法归档导入/导出/再导入、重复幂等、冲突、平台失败回滚、缺媒体无写入、跨空间隔离与非法 ZIP/只读/跨工作台拒绝；`delivery-http.test.mts`（交付/历史组 15/15）验证按日期归档、清单摘要、部分补传幂等、下载授权过期与续签、拒绝本机路径且不写目录。
- **脱敏日志**　新增 `qa-sec-log-redaction.test.mts` 1/1 直接验证 `sanitizeLogString` 对 Bearer、JWT、签名查询参数、data URI、URL 凭据与片段的移除；`observability-http.test.mts` 验证同 traceId 关联、业务审计/指标/日志脱敏与 Langfuse 零出站；平台 `observability.test.ts` 及 `server.test.ts`（90/90 组内）验证平台请求上下文与日志清理。
- **队列与容器隔离**　`pnpm test:containers` 通过：临时 PostgreSQL 三模块各自读写通过、30 次越权操作均被拒绝；Redis `RPUSH/LPOP` 通过；`tasks-http.test.mts`、`executor-http.test.mts` 等执行器/任务组 11/11 通过；`QA-RUNTIME` 跨仓联调记录中队列/执行/清理残余为 0。
- **扩展边界**　`packages/extensions/test` 4 文件（纯单测 79/79 内）、`extensions-http.test.mts`（扩展/观测/评测组 13/13）与 `extensions-service.test.mts`（模型管理/扩展服务组 22/22）验证按授权发现/执行、未授权权限/作用域/篡改身份/只读角色/撤权拒绝且不泄露秘密、兼容升级保持历史锁定版本、缺失插件明确失败、批量注册原子回滚、产物按工作台命名空间隔离；`canvas-assistant{,-mcp,-policy}-http` 组 6/6 通过。

### 3.2 浏览器无服务密钥、评测出口、跨仓导入、沙箱越界与越权副作用

- **浏览器无服务密钥**　新增 `qa-sec-browser-boundary.test.mts` 2/2 通过；`pnpm --filter @optisensus/web build` 成功；扫描 `apps/web/.next/static` 96 个文件及 `apps/web/app|lib|public`，未命中服务私钥/会话密钥/管理员令牌/模型凭据主密钥/平台直连地址标记；`qa-sec-proxy-boundary.test.mts` 2/2 验证两个 BFF 仅同源、头白名单且剥离上游 CORS/Cookie；复用 `QA-APP` 离线 Chromium `blockedExternalHosts: []`。既有 Web 路由定向 45/46，通过项覆盖身份、画布归档、交付（除下述既有断言）、帧任务、项目历史、编辑交付、画布助手与状态路由；失败仅因 `delivery-route.test.mts:89` 旧 `Allow` 期望未包含 `PATCH`（见第 5 节），合入后已同步并复跑 3/3。
- **评测出口仅获准批次**　`agent-evaluation-http.test.mts` 3/3 通过：默认关闭且存在通用 `LANGFUSE_*`/`OTEL_*` 环境时零出站；未批准内容 400 `EVALUATION_CONTENT_NOT_APPROVED`、未批准批次导出 `EXPORT_NOT_APPROVED` 且零出站；显式启用后仅按 `exportApproved` 批次导出脱敏样例、工具证据、版本/评分、人工复核与离线幂等补传；复用 `ENG-EVAL` 同版结论。
- **跨仓导入阻断**　`dependencies.test.mts`、`models-boundary.test.mts` 在 79/79 组通过，禁止业务源码/产物导入 `@tongchong/*`、`tc-agent-runtime`、仓外路径与供应商/Express/Mastra 等越界依赖；只读平台 `boundary.mjs` 与 `boundary.test.mjs`、`write-release.test.mjs` 14/14 通过，拒绝第三方/SCRM/Mastra/越出包根目录/未声明包名与 require 导入；仓库 `pnpm check` 的 3 项导入契约 KEPT。
- **沙箱越界阻断**　`render-sandbox.test.mts`、`render-recipe.test.mts`、`render-license.test.mts` 在纯单测 79/79 组内通过，加上 `render-ast`、`render-inputs`、`render-output-probe`、`render-process`、`render-engine-preflight` 追加 25/25 通过：沙箱固定无网、零凭据、最小挂载、环境变量白名单、只读输入、临时目录 0700 与成功/失败清理、暂存原子发布、拒绝输入/临时目录与符号链接越界、路径/配方/许可门禁与引擎预检。
- **越权副作用阻断**　`delivery-http.test.mts` 验证拒绝本机路径不写目录；`project-history-http-{access,maintenance}.test.mts` 验证跨项目拒绝、访问链到期不取对象、删除/恢复拒绝且不改状态；`frame-studio-access-http.test.mts`（归属/访问/队列组 11/11）验证未认证 401、跨租户/工作台/项目/伪造归属 403、撤权后停止新签发与 SSE、旧窗口到期不再取对象、无副作用；`imports-http`、`canvas-archive-http` 缺媒体/坏摘要/坏文档不写入且回滚；复用 `QA-APP` 跨应用 403/404、18 项伪造身份拒绝与状态不变记录。

### 3.3 账号流程、COS 签名、CORS、对象归属、保留期与导出包

- **账号首次改密与审核重置**　`infrastructure/database/test/auth-service.test.mts` 4/4 通过：关闭公开注册/遥测、启用 admin 插件与 `mustChangePassword`、HTTPS 下 `__Secure-` 会话 Cookie、管理员分配账号首次登录必须改密且新旧密码/旧会话失效、未审核不能取得重置链接、批准后链接一次性且过期无效、重置后旧密码与旧会话失效；`identity-http.test.mts`（身份/权限/管理组 10/10）通过真实 HTTP 验证公开入口、首次改密、管理员审核重置（含拒绝路径）、旧会话失效、HTTPS 安全 Cookie 与服务身份探针；`identity-http` 支撑夹具覆盖脱敏日志无敏感字段。
- **短时 JWT**　见 3.1；`identity-config.test.mts` 验证 1～300 秒 TTL 边界与默认 30 秒、错误角色/非法密钥/越界配置拒绝、EdDSA 签发/验签与 scope 隔离；平台 `service-auth.test.ts`、`resource-auth.test.ts` 在 90/90 组内验证平台验签、最大 TTL、scope 与资源拒绝。
- **COS 签名（本地模拟与单元）**　平台 `storage-dedup-grants.test.ts` 验证读/写授权绑定对象、操作、范围、期限与续签上限，拒绝错对象、过期、篡改与越权；`storage-holds-cleanup.test.ts`、`storage-media-read.test.ts`、`storage-authority.test.ts` 与 `external-url.test.ts` 验证持有/清理互斥、宽限期、作用域清理隔离、Range/越界与存储边界；业务 `delivery-http.test.mts` 验证下载授权过期与续签，`frame-studio-policy.test.mts`（纯单测 79/79 内）验证预览令牌时限、篡改、过期与密钥配置。**以上均为合成密钥、单元断言与本地 COS 文件系统模拟器，不是真实腾讯云 COS 联调**；真实 COS 联调未执行并留作后续环境项。
- **CORS 与同源边界**　平台 `server.ts` 无 CORS 响应头、非 GET/OPTIONS 返回 405（`server.test.ts` 通过；补充只读内存探测 OPTIONS/POST `/v1/identity/probe` 返回 405 且无 `access-control-allow-origin`）；业务侧补充探测无 `access-control-allow-origin`；`qa-sec-proxy-boundary.test.mts` 2/2 验证跨源写入 403、错误方法 405、无上游调用、响应不暴露 ACAO 且剥离上游 ACAO/Set-Cookie；Web 既有路由测试验证 `sameOriginRequest`/路径/方法/头白名单与安全响应头；平台与业务日志均不输出 Cookie/Authorization/签名 URL。
- **对象归属与隔离**　复用 `QA-APP` 六个同名资源作用域与跨工作台 403/无元数据泄露；本轮 `projects-http.test.mts`、`assets-http.test.mts`、`permissions-http.test.mts`、`frame-studio-access-http.test.mts`、`delivery-http.test.mts`、`imports-http.test.mts`、`personal-assets-http.test.mts`、`project-history-http-access.test.mts` 等定向组通过，覆盖未登录 401、越权 403、不存在/跨域 404 与无响应泄露。
- **保留期与清理**　`project-history-http-maintenance.test.mts` 验证超 60 天拒绝恢复并标记过期不可恢复、实际到期清理释放持有并拒绝已清理访问、释放持有失败保留记录供重试、非法/越权拒绝；`project-history-http-access.test.mts` 验证确认删除移入回收区与 60 天到期、旧链接撤销；`frame-studio-policy.test.mts` 验证取消清理分类保留原片/已登记/持有，仅隔离清理迟到无引用临时文件；平台 `storage-holds-cleanup.test.ts` 验证宽限期临时分片清理、保留原片/正式结果与未知文件、并发清理互斥及 `storage.admin` 作用域隔离；本地 COS 模拟清理与持有记录见 `QA-RUNTIME`/`QA-APP` 复用。
- **导出包**　`personal-assets-http.test.mts` 验证重复导入独立条目、共享视频删除后其余可播放并可重新导出、非法压缩包/只读/跨区/跨工作台/释放重试不破坏素材；`editor-delivery-domain.test.mts` 验证项目 ZIP 导出路径、凭据/日志/临时文件过滤、篡改/摘要拒绝；`canvas-archive.test.mts`/`canvas-archive-http.test.mts` 与 `imports-archive.test.mts`/`imports-http.test.mts` 验证归档导入导出再导入、摘要/版本/加密/符号链接/路径越界拒绝；`delivery-http.test.mts` 验证按日期归档与清单摘要；`agent-evaluation-http.test.mts` 验证脱敏评测批次导出与幂等补传。

## 4. 定向实跑汇总

| 范围 | 命令/套件 | 结果 |
|---|---|---|
| 本票新增 | `qa-sec-log-redaction`（1）、`qa-sec-browser-boundary`（2）、`qa-sec-proxy-boundary`（2） | 5/5 通过 |
| 业务纯单测 | `identity-config`、`dependencies`、`models-boundary`、`models-admin-boundary`、`render-sandbox/recipe/license`、`canvas-package`、`canvas-archive`、`imports-archive`、`editor-delivery-domain`、`packages/extensions/test` 4 文件 | 79/79 通过 |
| 身份/权限/管理 HTTP | `identity-http`、`permissions-http`、`admin-console-http` | 10/10 通过 |
| 扩展/观测/评测 HTTP | `extensions-http`（8）、`observability-http`（2）、`agent-evaluation-http`（3） | 13/13 通过 |
| 归档/导入/个人素材 HTTP | `imports-http`、`canvas-archive-http`、`personal-assets-http` | 18/18 通过 |
| 交付/项目历史 HTTP | `delivery-http`、`project-history-http-access`、`project-history-http-maintenance` | 15/15 通过 |
| 归属/访问/队列 | `assets-http`、`frame-studio-access-http`、`projects-http` | 11/11 通过 |
| 执行器/任务 | `executor-http`、`tasks-http`、`tasks-policy-http` | 11/11 通过 |
| 模型管理/扩展服务 | `models-admin-http`（7）、`models-admin-rejection`（3）、`models-admin-guards`（4）、`extensions-service`（8） | 22/22 通过 |
| 画布助手 | `canvas-assistant-http`、`canvas-assistant-policy`、`canvas-assistant-mcp` | 6/6 通过 |
| 数据库账号服务 | `DOCKER_CONTEXT=colima-optisensus node --test infrastructure/database/test/auth-service.test.mts` | 4/4 通过 |
| 渲染追加 | `render-ast`、`render-inputs`、`render-output-probe`、`render-process`、`render-engine-preflight` | 25/25 通过 |
| 容器 | `pnpm test:containers`（PostgreSQL 三模块、30 次越权拒绝、Redis RPUSH/LPOP） | 通过 |
| 跨仓联调单测 | `integration.test.mts`、`integration-env.test.mts` | 10/10 通过 |
| Web 路由既有 | identity/canvas-archive/delivery/frame-jobs/project-history/editor-delivery/ic-010-assistant/status | 45/46，唯一失败为既有 `delivery-route` 旧 Allow 断言；合入后已修复并复跑 3/3 |
| 平台只读 | 9 个平台 API 测试文件（含 service-auth、resource-auth、storage-*、observability、server） | 90/90 通过 |
| 平台边界 | `boundary.mjs`、`boundary.test.mjs`、`write-release.test.mjs` | 14/14 通过，工作区无改动 |
| 代码质量 | `pnpm check` | 通过（JS/TS 3347、Python 10、TS 7.0.2、导入契约 3 KEPT） |
| 架构适应度 | `pnpm architecture --fitness` | 退出 0（6 套件 27/27、`newDebt=0`、维护提醒 0、新增重复率 1.72%；输出含出向依赖增长提示） |
| 空白与格式 | `git diff --check` / `git diff --cached --check` | 通过 |

## 5. 缺陷、首败与缺口

- **既有测试期望漂移（唯一失败，已修复）**　`apps/web/test/delivery-route.test.mts:89` 原断言错误方法的 `Allow` 响应头等于 `GET, POST, PUT`，实际为 `GET, POST, PUT, PATCH`；根因是原 `JM-008` 在 `apps/web/lib/identity-proxy.ts:295` 增加 `PATCH` 支持后未同步该旧测试。验收时最小复现为 2/3 通过；合入主分支后已把期望更新为 `GET, POST, PUT, PATCH`，复跑 `node --test apps/web/test/delivery-route.test.mts` 3/3 通过。该漂移只是既有测试失败/CI 噪音，不构成安全绕过——跨站 Origin/Sec-Fetch-Site 仍 403、非法路径仍 400、错误方法仍 405 且 `PATCH` 本身受同源与白名单约束。
- **真实外部联调缺口（不在现有授权内）**　未连接真实腾讯云 COS、真实 Langfuse/OTLP、真实模型供应商或付费任务；COS 授权签名与清理仅在单元测试及本地 COS 文件系统模拟器中验证，未验证真实 COS 签名 URL/桶策略/跨机行为；评测导出使用本机假 Langfuse/OTLP 接收端与合成数据；模型管理凭据加密仅以合成密钥验证响应/日志零泄露，未配置真实供应商密钥。按 `ENG-ENV` 本地 COS 边界，真实 COS 留作后续具备独立测试桶与测试凭据后的环境项，本证据不得被解读为真实 COS 或真实供应商已验证。
- **浏览器运行范围**　本票未另行启动 Chromium；浏览器无服务密钥与无越权外联结论由源码/构建扫描、BFF HTTP 测试及 `QA-APP` 同版离线 Chromium 记录共同支持，未进行真实公网跨源浏览器联调。
- **只读与范围遵守**　`references/` 全程只读未运行/复制/修改；`tc-agent-runtime` 仅执行已有测试/边界脚本，`git status --short` 为空；共享 `docs/`、其他 QA 票与生产配置未改动。

## 6. 结论

QA-SEC 的三项验收标准已在现有授权、锁定版本、合成数据、临时数据库/Redis、本地 COS 模拟器与离线测试范围内逐项实测通过，并明确区分了实际运行、本地模拟与未验证的外部缺口；验收时唯一失败为与安全边界无关的既有 Allow 期望漂移，已在第 5 节记录，并在合入主分支后同步复跑通过。本票全部验收项勾选，状态改为 `done`；真实 COS/真实 Langfuse/真实模型/付费任务仍按现有环境边界留待后续授权环境，不属于本轮已通过范围。
