# QA-SHARED · 【三个工作台】共用能力与独立运行

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** ENG-OFF、QA-APP、QA-CY、QA-IC

**签收前置**　QA-JM

**Status:** in-progress

**原任务归属**　QA-SHARED

**负责人**　QA-SHARED 独立验收线程（Claude Code）

**复用核对**　复用既有 `apps/api/test/{projects,canvas,assets,preview,permissions,delivery,drafts,jm-016-recycle,worker-*}-*.test.mts`、`apps/api/test/{qa-policy,models,canvas-archive,editor-delivery,book-pdf,personal-assets,library,project-history}-*.test.mts`、`apps/web/test/{permissions,sh-004-models,sh-005-workflows,delivery,drafts,ic-001b-canvas-archive,jm-016-recycle,jm-015-draft-reuse,frame-studio,qa-frame-reopen,jm-004-transcription}.spec.mts` 与 `sh-002-preview-browser`、`cy-016-delivery-browser` 入口；本次新增 QA-SHARED 三工作台同名隔离/关闭回退、禁用 Agent 直连网关、双引擎预览与原片保护、关浏览器后独立 Worker 终态的定向测试，未修改产品行为，仅修复测试夹具环境变量和本地 WebKit 缓存路径回退。

**写入文件**　Optisensus/apps/api/test/qa-shared-agent-gateway.test.mts、Optisensus/apps/api/test/qa-shared-isolation-http.test.mts、Optisensus/apps/api/test/support/qa-shared-shared-setup.mts、Optisensus/apps/api/test/support/qa-shared-export-rename-checks.mts、Optisensus/apps/api/test/support/qa-shared-delete-restore-checks.mts、Optisensus/apps/api/test/support/qa-shared-closure-checks.mts、Optisensus/apps/api/test/support/api-http-test-env.mts、Optisensus/apps/web/test/qa-shared-preview-browser.test.mts、Optisensus/apps/web/test/qa-shared-worker-browser.test.mts、Optisensus/apps/web/test/support/qa-shared-preview-checks.mts、Optisensus/apps/web/test/support/qa-shared-worker-browser-checks.mts、Optisensus/apps/web/test/support/frame-studio-web-services.mts、Optisensus/.scratch/delivery/evidence/QA-SHARED.md、Optisensus/.scratch/delivery/evidence/qa-shared/、Optisensus/.scratch/delivery/issues/QA-SHARED.md、Optisensus/.scratch/delivery/ownership.md、Optisensus/.scratch/delivery/ticket-plan.md

**本地验收记录**　evidence/QA-SHARED.md

**阻断**　QA-JM 仍为 `in-progress`：缺少真实 Seedance 凭据、无 `video.generate` 档案且 ENG-RIGHTS 未放行即梦正式接口与真人资料，真实 Seedance/正式 JM 链路未实测且不能用模拟替代；已将 QA-JM 从 Blocked by 调整为签收前置，本地验收可继续但最终签收仍阻断，QA-SHARED 保留 `in-progress`，不伪造完成。真实无独显双设备矩阵未覆盖：本机仅完成 macOS Chromium 161 与 WebKit 2388 软件渲染双引擎实测，Windows 与真实无独显物理设备差异见证据文档。

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [ ] **QA-SHARED**　同名工程分别改名、删除、恢复和导出。依次关闭其他工作台，在两端浏览器用无独显设备验证预览与原片保护。
- [ ] 关闭模块不丢持有，单模块回退不影响其他结果，中台离线按授权边界降级。
- [ ] 禁用 Agent 后固定流程仍能直接调用网关。关闭浏览器后已受理任务继续，未上传文件重新选择。分别回归三类入口、策略、权限、模型缓存及导出格式。
