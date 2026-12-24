# BASE-001 · 两仓独立构建、启动与回退（双仓本地验收）

版本　2026-12-24 独立复验 Optisensus 945d6d7 与 tc-agent-runtime 1fc4e7be。初测基于 4a814f9 工作树。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2；业务 API 锁定 @nestjs/common、@nestjs/core、@nestjs/platform-fastify 12.3.2、fastify 5.12.7、reflect-metadata 0.2.2、rxjs 7.8.2；Web 锁定 next 16.5.3、react/react-dom 19.3.1。

复跑　本仓：包管理器命令 `pnpm` 子命令 `install --frozen-lockfile --ignore-scripts`、`pnpm typecheck`、`pnpm --filter @optisensus/api test`、`pnpm --filter @optisensus/web build`、`BASE001_SCREENSHOT_DIR=.scratch/delivery/evidence/base-001 pnpm --filter @optisensus/web test`、`pnpm exec vitest run tools/dev/release.test.mts`、`pnpm release:build base-001-a`、`pnpm release:activate base-001-a`、`pnpm release:build base-001-b`、`pnpm release:activate base-001-b`、`pnpm release:rollback`、`node .cache/base-001/verify-release.mts <预期版本>`、`node --test tools/migration/layers.test.mts`、`pnpm check`、`pnpm knip`、`pnpm architecture`、`pnpm verify`。运行记录在 `.cache/base-001/`（首败 `first-fail-*.log`、重评红测 `red-*.log`、当前 `*-final.log`、`release-test.log` 与 `release-*.log`）。

结果　2026-12-24 双仓本机联调通过，见文末。以下为早期业务单仓记录。Optisensus 单仓完成：锁定安装、TS7 严格检查、生产构建与独立进程启动通过；经本地合成 HTTP 中台替身验证正常、Worker 不可用、中台中断、超时、异常响应、业务 API 停机与恢复，页面展示相应状态与关联 traceId；发布构建/激活原子化，失败不撕裂 API 与 Web 且允许重试；生产版本 base-001-a/base-001-b 激活与回退均通过健康探针核验。按主线程分仓指令，本线程未修改或运行 `tc-agent-runtime`；中台写入、中台/Worker 分开启停、Linux 媒体镜像、SCRM 运行时隔离及双仓最终合验留给另一线程和主线程，因此本票保持 `in-progress`，不标 `done`。

## 范围与两仓差异（本线程）

- **Optisensus 侧**：新增 `apps/api`（NestJS 12 + Fastify 5，TS7 编译到 `dist/`，提供 `GET /health`、`GET /ready`，均带 `Cache-Control: no-store`）、`apps/web`（Next.js 16 App Router，BFF `GET /api/status`、`GET /api/health`，独立 `scripts/start.mts` 生产入口与信号监管 `scripts/supervise.mts`）。浏览器只访问 Web 同源入口，Web 服务端再经 HTTP 访问业务 API，业务 API 经 HTTP 访问中台；两仓不互引源码，业务 API 不加载 Express 或 `@mastra/nestjs`。
- **合成中台探针**：`tools/dev/base-001-platform.mts` 默认监听 `127.0.0.1:4000`（测试使用随机端口可配置），`GET /ready` 校验 `X-Trace-Id` 为 UUID（缺失或非法返回 400 `INVALID_TRACE_ID`）并以 JSON `traceId` 回传；就绪返回 `200 {status:"ready",workerReady:true,traceId}`，Worker 不可用返回 `503 {status:"not_ready",workerReady:false,traceId,code:"WORKER_NOT_READY",message:"执行进程未就绪",retryable:true}`；支持 `timeout` 挂起模式模拟超时；中断由业务 API 识别为 `PLATFORM_UNAVAILABLE`，非法响应识别为 `PLATFORM_RESPONSE_INVALID`。
- **回退工具**：`tools/dev/release.mts` 将 API `dist/` 与 Web `.next/` 快照到 `.cache/releases/optisensus/<版本>/`，嵌入 `release.json`，通过 `activate`/`rollback` 事务切换上一版本并由两端 `/health`、`/api/health` 读出实际版本。
- **未在本仓实现**：数据库（BASE-002）、跨仓启停编排（BASE-008）、中台服务与执行进程。

## 首败与定向复跑（TDD 公开入口）

| 接缝 | 首次失败记录 | 复跑命令与结果 |
|---|---|---|
| HTTP 就绪逻辑 | `.cache/base-001/first-fail-readiness.log`：`ERR_MODULE_NOT_FOUND apps/api/src/platform-readiness.ts` | `pnpm --filter @optisensus/api test`：13/13 通过（`.cache/base-001/api-test-final.log`） |
| 独立生产进程入口 | `.cache/base-001/first-fail-process.log`：`Cannot find module apps/api/dist/main.js` | 同上，独立进程用例覆盖 `/health`、`/ready`、异常上游响应、中断、恢复、上游诊断日志、`no-store` 与 SIGTERM 退出 0 |
| 依赖边界 | `.cache/base-001/first-fail-dependencies.log`：缺少 `apps/api/package.json` | 同上，依赖用例扫描清单、源码、构建产物与仓外路径 |
| 网页入口 | `.cache/base-001/first-fail-web.log`：缺少业务 API 模块；`.cache/base-001/first-fail-web-entry.log`：`Cannot find module apps/web/scripts/start.mts` | `BASE001_SCREENSHOT_DIR=.scratch/delivery/evidence/base-001 pnpm --filter @optisensus/web test`：Node 6/6 + Playwright 3/3 通过（`.cache/base-001/web-test-final.log`） |
| 发布原子性与重试（重评） | `.cache/base-001/red-release.log`：激活失败后 API 已切到 v2 而 Web 仍为 v1；构建复制失败后残留半成品快照目录 | `pnpm exec vitest run tools/dev/release.test.mts`：3/3 通过（`.cache/base-001/release-test.log`） |
| `/api/status` 载荷校验（重评） | `.cache/base-001/red-route.log`：缺 traceId 的 ready 响应被 200 原样透传（期望 502） | `node --test apps/web/test/status-route.test.mts`：3/3 通过（含在 `web-test-final.log`） |
| 页面误报与对象 message（重评） | `.cache/base-001/red-web-resilience.log`：缺 traceId 的 ready 响应显示 `data-state="ready"` / 服务正常 | Playwright 第 2 用例加载/异常/无 code/对象 message/非 JSON 均安全不可用，通过（`web-test-final.log`） |

浏览器场景在 Chromium 中拦截所有非 Web 同源请求并阻断 WebSocket，断言业务 API 停机期间不访问中台、中台中断期间请求数不增加、超时与异常响应均安全不可用并可恢复；服务端探针测试分别核对 `X-Trace-Id` 回传与 UUID 校验、网络断开与 `WORKER_NOT_READY` 区分，以及恢复后新 traceId、逐条请求日志关联和 `Cache-Control: no-store`。

## 重评两项风险：修复与回归

1. **发布 build/activate 失败撕裂活动版本与失败快照锁版本**
   - `tools/dev/release.mts`：`build` 开始前将现有活动 `apps/api/dist`、`apps/web/.next` 备份移走，使 tsc/Next 在干净目录构建且不覆盖活动版本；成功后将产物复制到 `.staging-<id>-<uuid>`、写入 `manifest.json` 与两端 `release.json`、原子 `renameSync` 为正式快照，并在 finally 中无论构建成败都清理新构建目录并恢复原活动版本。复制/发布失败删除 staging 与未完成目标，同版本可重试；Web 构建命令失败时不会留下 API 已切新而 Web 仍旧的撕裂状态。`activate`/`rollback` 先在同级隐藏目录暂存两端副本并校验产物，再依次备份旧 active、换入新 active、原子写入 `state.json`；任一步失败将两端 active 回滚为原目录并清理暂存/备份，成功后才清理备份。
   - 回归：`tools/dev/release.test.mts` 用真实 CLI 与临时工作区验证 3 个场景：Web 父目录不可写导致激活失败时，API 与 Web 活动版本均保持 v1、状态不变，恢复权限后重试 v2 成功；构建复制阶段失败不留正式快照目录，移除失败条件后同版本重试成功；Web 构建命令失败（API 构建已产出新文件且 Web 留下损坏产物）时两端活动版本仍为 v1、无快照残留，修复后同版本重试成功且快照为 v2。
2. **页面/`/api/status` 对非法载荷误报就绪或崩溃**
   - `apps/web/app/api/status/route.ts`：仅放行契约内载荷（200 ready、503 `WORKER_NOT_READY`、503 `PLATFORM_UNAVAILABLE`、502 `PLATFORM_RESPONSE_INVALID`），校验 UUID `traceId`、非空字符串 `message`、`retryable`、`service` 与 HTTP 状态/错误码对应；缺失或类型错误（含对象 `message`）、状态不匹配、非 JSON、非预期上游状态均转为 502 `BUSINESS_API_RESPONSE_INVALID` 安全载荷（新 UUID traceId、`service:"optisensus-web"`、`no-store`）。
   - `apps/web/app/page.tsx`：严格解析并校验页面收到的 `/api/status` 状态码与载荷；仅 HTTP 200 + `status:"ready"` + `workerReady:true` + 合法 UUID traceId + 契约字段时显示“服务正常”；加载中、断网、无 code、异常响应均不显示就绪，“响应代码”仅在 `view.state === "ready"` 时显示“就绪”，其余显示 `—`；对象 `message` 或字段类型错误转安全“业务响应异常”；支持 `BUSINESS_API_UNAVAILABLE`、`BUSINESS_API_RESPONSE_INVALID`、`PLATFORM_RESPONSE_INVALID` 文案。
   - 回归：`apps/web/test/status-route.test.mts` 覆盖 200 ready/503 两种合法载荷与 5 类非法载荷；Playwright 第 2 用例覆盖加载中延迟、缺 traceId ready、对象 message、200/503 无 code、500 文本；第 3 用例覆盖业务 API 停机、中台超时、中台异常响应与恢复。

## 生产构建与回退实测

- 锁定安装复跑：包管理器命令 `pnpm` 子命令 `install --frozen-lockfile --ignore-scripts` → `Already up to date`，exit 0（`.cache/base-001/install-frozen.log`）；版本记录见 `.cache/base-001/versions.log`。
- 生产构建：API `tsc -p tsconfig.json` 输出 `dist/`；Web `next build` 通过并生成 `/`、`/api/health`、`/api/status` 路由（`.cache/base-001/web-build.log`）。
- 发布 A：`release:build base-001-a`（`.cache/base-001/release-build-a.log`）、`release:activate base-001-a`（`.cache/base-001/release-activate-a.log`）后启动生产 API 与 Web，`/health` 与 `/api/health` 的 `release` 均为 `base-001-a`，`/ready` 与 `/api/status` 返回 `ready` 且 `stub.requests` 关联各自 traceId（`.cache/base-001/release-verify-a.log`）。
- 发布 B：`release:build base-001-b`（`.cache/base-001/release-build-b.log`）、`release:activate base-001-b`（`.cache/base-001/release-activate-b.log`）后同样核对两端 `release=base-001-b`，状态 `ready` 且 traceId 与 A 不同（`.cache/base-001/release-verify-b.log`）。
- 回退：`release:rollback`（`.cache/base-001/release-rollback.log`）将 active 恢复为 `base-001-a`、previous 记为 `base-001-b`；再次启动生产进程核对两端 `/health`、`/api/health` 均回到 `base-001-a`，`/api/status` 经合成中台返回 `ready`，traceId 关联通过（`.cache/base-001/release-verify-rollback.log`）。发布状态见 `.cache/base-001/release-status.log`（`.cache/releases/optisensus/` 下有两版快照）。

## agy 评审第 5/6/8/12/13/15 项核对（仅业务侧）

| 编号 | 处置 | 业务侧修复与证据 |
|---|---|---|
| 5 静态模块边界可绕过 | 采纳（业务侧） | `apps/api/test/dependencies.test.mts` 改扫描 API/Web 清单全部依赖段、`apps/api/src`、`apps/api/dist`、`apps/web/app`、`apps/web/scripts`；识别副作用 `import 'express'`、`require`、`createRequire`、动态 `import()`、`@tongchong/*`、跨仓相对路径与仓外绝对路径；增加扫描器正反例回归，13/13 通过（`api-test-final.log`）。中台侧脚本不在本线程范围。 |
| 6 探针缓存头与上游诊断日志 | 采纳（业务侧） | 业务 API `/health`、`/ready` 返回 `Cache-Control: no-store`；`checkPlatformReadiness` 保留可选 `upstream` 诊断（HTTP 状态与平台原 `code`），控制器日志输出 `upstreamHttpStatus`、`upstreamCode`；进程测试断言两类状态头、逐条请求日志含 traceId 及 500 上游状态/错误码（`api-test-final.log`）。中台/Worker 日志由另一线程负责。 |
| 8 验证脚本与 E2E 漏回归 | 采纳（业务侧） | 合成中台补齐 UUID 校验与 `timeout` 模式；`platform-readiness.test.mts` 补超时中止、非 JSON 200、302 拒绝且不跟随、带 `?/#` URL、畸形 503、上游诊断及合成中台 400；`status.spec.mts` 补业务 API 停机 `BUSINESS_API_UNAVAILABLE`、中台超时 `PLATFORM_UNAVAILABLE`、异常响应 `PLATFORM_RESPONSE_INVALID` 与恢复；`process.test.mts` 对每条就绪请求校验日志 traceId（`api-test-final.log`、`web-test-final.log`）。我方 `verify.mjs`（属另一线程）未改。 |
| 12 发布元数据与重复 | 部分采纳（业务侧） | 业务 API `release.ts` 改为模块加载期读取一次（路径已由 `import.meta.url` 锚定）；Web `/api/health` 改为从模块位置向上定位含 `package.json` 的应用根并加载期缓存 `.next/release.json`，不再依赖 `process.cwd()`；生产发布 A/B/回退实测两端 release 同步切换（`release-verify-*.log`）。未跨应用抽共享包（两应用独立构建，保持隔离），中台发布脚本由另一线程负责。 |
| 13 配置解析、启动脚本与工程元数据 | 部分采纳（业务侧） | API 整数配置改用 `/^\d+$/u` 并拒绝空串、`1e3`、`3001.0`（回归覆盖于 `platform-readiness.test.mts`）；Web 启动入口端口同样严格校验；新增 `scripts/supervise.mts` 处理重复信号、转发、超时 `SIGKILL` 强制退出返回失败码并区分父进程信号与子进程被外部杀掉，`supervise.test.mts` 3/3 通过；API/Web 补 `typecheck` 脚本与 `engines.node` 约束，两个包 typecheck 通过。未采纳控制器配置经 Nest DI 注入（仅去重偏好、当前无行为缺陷）；Dockerfile `TMPDIR` 属另一线程。 |
| 15 端口竞争与缺失单测面 | 部分采纳（业务侧） | `release.test.mts` 补发布 CLI 单测 3/3；`services-harness.mts` 的 `startOnFreePort` 对端口绑定失败有限重试 3 次、`waitForHttp` 检测子进程提前退出，API 进程与 Web 测试均经此启动；合成中台 UUID/超时已有测试。`compare.mts` 与 FRAME-01 相关测试面不属本票范围，未改。 |

## 工程检查与边界

- `pnpm --filter @optisensus/api typecheck`、`pnpm --filter @optisensus/web typecheck`：TS 7.0.2 严格检查通过（`.cache/base-001/typecheck-api.log`、`typecheck-web.log`）。
- `pnpm knip`：通过（`.cache/base-001/knip.log`）；本线程文件定向 Oxfmt 检查通过（`.cache/base-001/format-owned.log`）。
- 边界规则调整：`tools/migration/policy.mts` 允许 Next.js 服务端路由、启动脚本、测试和配置文件使用 Node/服务端能力，并忽略 `node_modules` 内部路径；浏览器页面仍禁止 Node 能力，`tools/migration/layers.test.mts` 增加正反例回归，`node --test tools/migration/layers.test.mts` 2/2 通过（`.cache/base-001/layers-test.log`）。
- `tools/dev/checks.test.mts` 同步补充 `NODE_ENV: 'test'`，以适配 Next 全局类型对 `ProcessEnv` 的必填要求；此前 `pnpm exec vitest run tools/migration/layers.test.mts tools/dev/checks.test.mts` 通过（`.cache/base-001/policy-tests.log`）。
- 工作树同时存在其他线程对 `tools/frame-baseline/*`、`tools/dev/frame-*` 的在途修改；本线程未改动这些文件。工作区级 `pnpm typecheck`/`pnpm check`/`pnpm architecture`/`pnpm verify` 在本次复核时因上述并发在途文件报错（`frame-oracle.test.mts:311`、`frame-receipts.test.mts`、`receipts.mts` 等），本线程相关文件在 API/Web 定向测试、类型检查、Oxfmt 与架构工具对业务文件的检查中无债务；最终 `pnpm verify` 需在并发修改收口后重跑（记录见 `.cache/base-001/typecheck.log`、`check-final.log`、`architecture.log`、`verify.log`）。

## 截图（Playwright 实测）

![就绪状态](base-001/ready.png)

![Worker 不可用状态](base-001/worker-unavailable.png)

![中台中断状态](base-001/unavailable.png)

![恢复后状态](base-001/recovered.png)

![业务 API 不可用状态](base-001/business-api-unavailable.png)

![中台响应异常状态](base-001/platform-response-invalid.png)

## 缺口与移交

- 本线程按分仓授权禁止修改或运行 `tc-agent-runtime`，因此中台侧写入、中台独立启动、Worker 单独停机、Linux 媒体镜像（FFmpeg/FFprobe、临时盘、网络权限）、SCRM 隔离运行时核验及双仓最终联调未在本文件留证，由另一线程执行、主线程合验。
- 未创建数据库、未编写其他票功能、未做跨仓启停编排（BASE-008）。
- 本工作树未提交、未暂存、未推送，发布快照 `dirty=true` 绑定于工作树而非新提交；远端 CI 未运行。
- 未做真实中台/模型/COS 联调或付费调用；仅本地合成 HTTP 探针与浏览器外联拦截验证。

## 双仓本机验收 · 2026-12-24

先用工作树补测，再从上方两个提交独立取出代码，按锁文件离线安装，分别生产构建，并从浏览器复验。中台只安装 platform/api 和 platform/workers/media。此记录更新上方单仓阶段的待联调结论。中台目录执行 `node platform/scripts/verify.mjs` 通过 9 阶段，`node platform/scripts/verify-media-image.mjs` 通过 4 阶段。Colima arm64 验证 FFmpeg、FFprobe、只读根目录、512 MiB 临时盘和禁网。中台只修改 platform 与工作区依赖，不引入 SCRM 路由、配置或队列。构建和回退细节见中台 platform/README.md。

本机用 Node 分别启动中台 platform/workers/media 与 platform/api 的 dist/main.js，业务 apps/api/dist/main.js 和 apps/web/scripts/start.mts。按顺序监听回环地址 43610～43613。依次用 PLATFORM_WORKER_URL、TC_PLATFORM_BASE_URL、OPTISENSUS_API_BASE_URL 指向前一进程，浏览器只允许访问业务 Web。页面与业务日志核对完整 traceId，中台在线的三次同时核对中台日志。

| 操作 | 页面结果 | traceId 前八位 |
|---|---|---|
| 打开首页 | 服务正常 | 007c4f3c |
| 单停 Worker 后重试 | 执行进程未就绪 | a68f1ae0 |
| 再停中台 API 后重试 | 中台服务不可用 | b285c6b2 |
| 重启 Worker 和中台 API 后重试 | 服务正常 | f1aad953 |

截图按顺序见 base-001/pair0.png 至 pair3.png。四个进程均已关闭。此处仅验收本地启动与回退，未部署、未使用真实业务数据。干净副本运行 `pnpm verify full` 通过（e3b3e4f2e2084fd3a3512741236c4a18）。新版业务验收仍为 0/78。

## 前期评审复核

sunwentong MacBook 的 agy Gemini Helium XHigh 审查开发快照。第 1、2 项分别复现构建失败导致活动版本不一致、异常载荷误报就绪。新增构建失败重试、回退、加载态和错误响应测试。第 5～8、12、13、15 项补充模块边界、探针日志、强退退出码、异常响应、发布信息及隔离验证。保留中台两个可独立部署的产物，不因少量重复引入跨包运行时依赖。合成回退不证明线上无停机发布。
