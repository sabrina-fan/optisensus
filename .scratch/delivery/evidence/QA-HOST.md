# QA-HOST 验收证据 · 业务服务器切换

版本　Optisensus `b6b0b6e5b73d1e0bede05e95ba94b209e01a5d05`（测试 release `qa-host-b6b0b6e5`）；tc-agent-runtime `254c672c5bb1bb00791f7261e974fc44765d6327`（测试 release `254c672c5bb1`）。服务器 `ubuntu@124.221.89.232`，独立目录 `/data/tc-ai/optisensus-test` 与 `/data/tc-ai/platform-api`，保留 `qa-host-49c3b71c`、`qa-host-846610c7` 和 `6edd9d670728` 作为回退版本。全程未修改 `/data/tc-ai/runtime`、SCRM、BoomAI 或 Nginx；未复制或部署 `references/`。

复跑　在独立服务器用专用合成身份完成：断传后新建上传仅保留旧 `pending` 1/2 分片并完成新版本；提交取帧后受理并立即关闭本机 SSH 隧道，约 26 秒后恢复隧道对账仍为 `succeeded`；同 `intentKey` 重放返回 `replayed=true`、`attempts=1` 且不新增执行；模拟提交响应丢失时先查原单再采用原执行，平台执行与 attempt 均只增加 1；中台不可达时业务 `/ready` 返回 503 且历史可读、恢复后返回 200；切回旧版再回切新版后历史与账务一致；数据库会话时区回归与 UTC 新任务复测通过。`pnpm check`、双仓数据库完整测试与类型检查通过。

结果　QA-HOST 三项验收标准在独立测试服务器和本地 COS 文件系统模拟器范围内全部通过。联调中发现中台 `TIMESTAMPTZ` 在服务器 `Asia/Shanghai` 时区下偏移 8 小时，两仓以先失败后通过的数据库回归测试固定连接会话为 UTC，分别提交 Optisensus `b6b0b6e5` 与 tc-agent-runtime `254c672c` 后重新部署复测；修复前错误记录保留为回归对照，不再作为正确结算依据。真实腾讯云 COS 仍待提供，未声称完成真实 COS 联调；本轮不执行生产发布。

## 1. 部署与隔离

- 业务新 release 为 `/data/tc-ai/optisensus-test/releases/qa-host-b6b0b6e5/workspace`，`current` 已原子切换，`optisensus-test-api` 与 `optisensus-test-web` 均为 `active`，`/health` 与 `/api/health` 均返回 `qa-host-b6b0b6e5`。
- 中台新 release 为 `/data/tc-ai/platform-api/releases/254c672c5bb1`，`current` 已原子切换，`tc-platform-api` 与 `tc-platform-media-worker` 均为 `active`；公网 `/platform-api/version` 与带 `X-Trace-Id` 的 `/ready` 返回正确 commit、`dirty=false`、`ready` 和 `workerReady=true`。
- 部署前备份位于 `/data/tc-ai/optisensus-test/backups/before-b6b0b6e5/`；中台保留旧 release 目录。部署包排除了 `references/`、`.scratch/`、`.git/`、`node_modules/` 和 `.env*`，未修改 SCRM 配置或 Nginx。

## 2. 验收项

- **断传重选。** 旧上传只传第 1/2 分片并保持 `pending`，`source-readiness` 返回 `UPLOAD_PARTIAL`；重新创建上传完成 5,500,000 字节视频，只生成一个素材版本，新版本摘要、字节数和活动引用一致。最终版本复跑记录见 `qa-host/utc-timezone-repair.json`。
- **断开开发机后继续。** 取帧任务 `tsk_c59910b5-3334-4aad-a7c8-95bd0c9209d8` 于 `2026-12-25T20:32:24.034Z` 受理，随后关闭本机 SSH 隧道；平台独立于 `20:32:24.228Z` 成功，恢复隧道后于 `20:32:52.662Z` 对账为 `succeeded`，结算与平台实测用量回执均已入账。
- **丢失响应与幂等。** 此前故障代理验证提交 `202` 后丢弃响应，首次对账返回 `SUBMIT_UNAVAILABLE`；再次对账先调用 lookup 并采用原执行，平台执行与 attempt 均只增加 1。最终版本以同一 `intentKey` 重放返回 HTTP 200、`replayed=true`、`attempts=1`，未重发执行。
- **唯一派发与故障降级。** 切换前后均由业务 API 单一派发，outbox 完成且无重复；中台不可达时 `/health` 仍 200、`/ready` 返回 503 `PLATFORM_UNAVAILABLE`，历史素材和任务可读，新上传返回 503，恢复配置后 `/ready` 回到 200。
- **回退与数据一致性。** 切回 `qa-host-846610c7` 后历史素材、任务、预留与账本可读；回切 `qa-host-49c3b71c` 与最终 `qa-host-b6b0b6e5` 后计数一致，没有重复派发。最终合成数据计数见 `qa-host/utc-timezone-repair.json`。

## 3. 时区缺陷与修复

- 首次失败：`@prisma/adapter-pg` 向服务器发送无时区 UTC 文本，服务器 PostgreSQL 默认 `Asia/Shanghai`，导致 `TIMESTAMPTZ` 被按 `+08` 解释。修复前 `run_9128a82d-548c-47b8-aced-523dfe80311c` 实际于 `20:14:19Z` 成功，数据库却记录为 `12:14:19+00`，偏移 28,800 秒，会影响授权过期、租约、超时和结算时间。
- 修复：两仓数据库连接池统一传入 `options: '-c timezone=UTC'`，测试容器显式保持服务器 `Asia/Shanghai`，断言 Prisma 会话为 `UTC`、`localOffsetSeconds=0`，中台进一步断言 `DateTime` 持久化 epoch 与 JS UTC 一致。修改前两仓回归测试均失败，修改后 Optisensus 数据库包 21 项与 tc-agent-runtime 数据库包 49 项全部通过。
- 复测：最终版本新任务 `tsk_20f90a02-39ee-4cf7-8ec7-eda8c097ad02` 的业务创建时间、平台执行时间和业务结算时间均与 UTC 日志一致；断开隧道任务 `run_110e96dd-3ede-48b8-aa51-8dfcb16259cd` 同样记录正确 UTC，并产出 1 条 `usage_receipt` 与 `compute_ms=179`、`provider_fee_micros=0` 两条实测计量。

## 4. 证据与边界

- 原始与结构化证据：`qa-host/baseline-before-deploy.json`、`qa-host/fault-drop-reconcile.json`、`qa-host/platform-unavailable-degrade.json`、`qa-host/rollback-old-release-readback.json`、`qa-host/restored-new-release-readback.json`、`qa-host/utc-timezone-repair.json`。
- 证据目录保存于 `.scratch/delivery/evidence/qa-host/`，不进入部署包，不包含 Cookie、密码、JWT 或模型密钥。
- 仅验证独立测试服务器、合成身份和服务器本地 COS 文件系统模拟器；真实 COS、真实模型供应商、真人与付费素材仍按环境缺口保留，未宣称通过。
