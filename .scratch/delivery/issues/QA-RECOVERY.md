# QA-RECOVERY · 【平台新增】稳定性与灾备

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** CY-006、ENG-OFF、JM-011、QA-HOST

**Status:** done

**负责人**　Claude Code（本工作树 `work/qa-recovery`）

**验收证据**　evidence/QA-RECOVERY.md

**复用核对**　已核对 `QA-HOST`、`QA-RUNTIME`、`MP-003`、`CY-006`、`ENG-OFF`、`JM-011` 与 `BASE-007` 的恢复、租约、查单、用量回执和清理证据；复用现有业务/平台公开 API、合成身份与媒体夹具、临时 PostgreSQL/Redis、本地 COS 文件系统模拟器及本地模拟供应商，在独立 `qa-rec-final03` 环境完成全量演练。未使用真实 COS、真实付费模型、私人素材或生产凭据；未修改 `/data/tc-ai/runtime`、SCRM、BoomAI、Nginx、`references/` 或 `docs/`；未提交、未推送、未部署。

**写入文件**　Optisensus/tools/dev/recovery/、Optisensus/.scratch/delivery/issues/QA-RECOVERY.md、Optisensus/.scratch/delivery/evidence/QA-RECOVERY.md、Optisensus/.scratch/delivery/evidence/qa-recovery/qa-rec-final03.json；tc-agent-runtime 无写入（只读检查与运行平台测试）

**原任务归属**　QA-RECOVERY

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [x] **QA-RECOVERY**　隔离测试环境依次模拟断网、容器重启、临时盘丢失和换机，恢复 Compose 并接回测试库与对象存储。
- [x] 对账历史、引用、审批、在途任务和费用，缺失对象不发布，兼容版本可回查。
- [x] 模拟旧执行迟到、租约过期、重复派发、凭据轮换及授权过期。核实先查单再恢复、完成结果只补传。

## 验收收口

- **最终复跑**　`node tools/dev/recovery/drill.mts --run-id qa-rec-final03 --stage full --evidence-dir .scratch/delivery/evidence/qa-recovery --runtime-root /Users/tongchong/Desktop/tc-agent-runtime`：196 项检查全通过，`failed:false`，`cleanupStatus:ok`；服务进程/端口、临时数据库、Compose 容器/卷/网络与临时工作区全部清理。证据见 [QA-RECOVERY](../evidence/QA-RECOVERY.md) 与 `evidence/qa-recovery/qa-rec-final03.json`。
- **对账与边界**　断网恢复、服务/容器重启、临时盘丢失、保留卷拓扑 B 重建均保留历史、草稿、审批、在途输出与费用；缺失源对象 `PROBE_FAILED`/`SOURCE_NOT_READY` 不落任务不预留，未确认输出 `EVIDENCE_MISSING` 不登记不发布，清理不误删正式对象；重复派发查单接管、租约接管与旧尝试迟到拒绝、取消、授权续签、超时回收和 10 个关键任务审计均已实测。仅验证本地合成环境与本地 COS 文件系统模拟器，真实 COS/真实供应商联调与页面截图不适用。
- **门禁**　`pnpm test` 退出 0；18 个业务 API 相关回归文件通过；平台只读测试 API 106 项、媒体 Worker 66 项通过；`pnpm check`、`pnpm architecture --fitness`（`newDebt:0`）、`git diff --check` 均通过。无未解决缺口，可进入 QA-FINAL 评审。
