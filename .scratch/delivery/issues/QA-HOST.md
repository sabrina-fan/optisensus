# QA-HOST · 【平台新增】业务服务器切换

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** ENG-ENV、SH-007

**Status:** done

**负责人**　Codex 主线程

**验收证据**　evidence/QA-HOST.md

**复用核对**　已核对 `ENG-ENV`、`SH-007`、`QA-FRAME`、`QA-IC` 与远端部署隔离约束；复用旧 release 的回退与历史读取能力，在独立服务器实际部署 `qa-host-b6b0b6e5` / `254c672c5bb1`，补做最终版本断开开发机继续、断传重选、幂等对账和 UTC 时区回归。未修改 `/data/tc-ai/runtime`、SCRM、BoomAI、Nginx、生产数据库或 `references/`。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-HOST.md、Optisensus/.scratch/delivery/evidence/QA-HOST.md、Optisensus/.scratch/delivery/evidence/qa-host/、Optisensus/infrastructure/database/src/prisma.mts、Optisensus/infrastructure/database/support/compose.test.yaml、Optisensus/infrastructure/database/test/database.test.mts、tc-agent-runtime/platform/database/src/client.ts、tc-agent-runtime/platform/database/src/integration.test.ts

**原任务归属**　QA-HOST

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [x] **QA-HOST**　获准后在独立业务测试服务器用专用身份复跑，关开发机验证服务端任务继续、断传可重新选择。
- [x] 切换前后仅一个派发方，查原单不重发，私网故障可回退。
- [x] 仅在获准的测试环境演练，按切换前后两端日志比对任务数、历史版本、预留和费用，不执行生产发布。

## 验收收口

- **最终版本复跑**　`qa-host-b6b0b6e5` 与 `254c672c5bb1` 已部署并保持四服务 active；断传重选、关 SSH 隧道后服务端继续、`intentKey` 重放 `attempts=1`、中台不可达降级与回退均通过。
- **时区根因修复**　联调发现中台 `TIMESTAMPTZ` 在 `Asia/Shanghai` 服务器上偏移 8 小时；两仓连接池固定会话为 UTC，先写失败回归测试后修复，Optisensus `b6b0b6e5` 与 tc-agent-runtime `254c672c` 分别提交并重新部署；旧错误记录保留为对照，新任务时间线正确。
- **边界**　仅使用服务器本地 COS 文件系统模拟器，真实 COS 未提供；未推送到远端、未执行生产发布，未改动 SCRM 与 Nginx。完整证据见 [验收证据](../evidence/QA-HOST.md)。
