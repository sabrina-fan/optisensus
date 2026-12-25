# QA-APP · 【三个工作台】应用与工作台隔离

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** CY-006、ENG-ENV、IC-006、JM-010

**Status:** done

**负责人**　Claude Code DeepSeek V4.1 Flash（qa-app 工作树）

**验收证据**　evidence/QA-APP.md

**复用核对**　已核对 BASE-004、BASE-008、MP-005-C、MP-009、MP-012 证据与 docs/Optisensus.md 第 13、16～18 章；复用既有跨仓 `local-synthetic` 联调、frame-studio HTTP 访问/撤权/SSE/撤权窗口测试、identity 服务身份探针、storage-verify 与离线 Chromium 闭环。仅在确有验收缺口时补强：双应用同键/跨应用/容量/伪造身份联调，三单台与多台六作用域同名资源 HTTP 矩阵及撤权窗口记录，以及相应联调环境容量策略。未修改 `references/`、`docs/` 共享文档、其他 QA 票或 tc-agent-runtime 源码。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-APP.md、Optisensus/.scratch/delivery/evidence/QA-APP.md、Optisensus/.scratch/delivery/evidence/qa-app/integration-evidence.json、Optisensus/.scratch/delivery/evidence/qa-app/integration-evidence.pre-cleanup.json、Optisensus/.scratch/delivery/evidence/qa-app/base-008-integration-a-pre-cleanup.json、Optisensus/.scratch/delivery/evidence/qa-app/base-008-integration-b-pre-cleanup.json、Optisensus/.scratch/delivery/evidence/qa-app/base-008-integration-initial.png、Optisensus/.scratch/delivery/evidence/qa-app/base-008-integration-succeeded.png、Optisensus/tools/dev/integration/identity-token.mts、Optisensus/tools/dev/integration/identity-verify.mts、Optisensus/tools/dev/integration/identity-verify-http.mts、Optisensus/tools/dev/integration/identity-verify-context.mts、Optisensus/tools/dev/integration/identity-verify-cross.mts、Optisensus/tools/dev/integration/identity-verify-capacity.mts、Optisensus/tools/dev/integration/identity-forgery.mts、Optisensus/tools/dev/integration/service-env.mts、Optisensus/tools/dev/integration/integration-env.test.mts、Optisensus/apps/api/test/support/frame-studio-http-harness.mts、Optisensus/apps/api/test/support/qa-access-http-flow.mts、Optisensus/apps/api/test/support/qa-access-http-support.mts、Optisensus/apps/api/test/frame-studio-access-http.test.mts

**原任务归属**　QA-APP、QA-ACCESS

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [x] **QA-APP**　同一键在 A 内重放，在 B 独立执行，核对尝试、限流、缓存、对象和两账。
- [x] 互查、跨应用取消、伪造身份均拒绝，A 耗尽额度不影响 B。
- [x] **QA-ACCESS**　三单台账号和多台账号交叉访问同名项目、素材、任务、SSE、取消与下载。
- [x] 未登录 401，越权 403 不泄露元数据，撤权后停止新授权，旧访问窗口实测。

## 验收收口

- **QA-APP**　`qaapp-1225d` 两批均通过同键重放同执行、B 应用同键独立执行、跨应用读写/认领/取消/事件 403、用量互查 404、18 项伪造身份与越权 scope 拒绝、A 队列/并发上限 429 且 B 不受影响、对象存储跨应用拒绝、两应用独立用量账本与清理释放。
- **QA-ACCESS**　三单台与多台账号在六个同名资源作用域隔离；未登录 401，越权 403 不泄露元数据，多台跨工作台 403 且响应与不存在项目一致；撤销权益后立即停止新授权与 SSE，旧预览窗口实测 10ms 残窗、到期 410 且不再请求平台对象。
- **边界**　仅本机合成环境，无真实 COS/真实模型/付费任务；`MP-001.md` 证据文件缺失，已用 BASE-004 与平台实测覆盖并记录待补索引。`pnpm verify` 在既有 Knip 未使用导出阶段失败，QA-APP 新增项为 0。完整结果与首败见 [验收证据](../evidence/QA-APP.md)。
