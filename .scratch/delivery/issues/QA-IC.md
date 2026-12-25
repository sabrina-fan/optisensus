# QA-IC · 【无限画布】17 项验收与取帧复用

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** IC-001-B、IC-002、IC-003-B、IC-004、IC-005、IC-006、IC-007、IC-008、IC-009、IC-010、IC-011、IC-012、IC-013、IC-015-B、IC-016、IC-017、QA-FRAME@重开

**Status:** in-progress

**负责人**　Claude Code（本工作树 `work/qa-ic`）

**复用核对**　已只读核对 `AGENTS.md`、`.scratch/delivery/guide.md`、`docs/Optisensus.md` 第 13/16–18 章、`docs/to-do-list.md`、相关 IC-001-B～IC-017 与 QA-FRAME 工单/证据、`references/` 原版依据及实际代码；复用既有 API/Web/Playwright 定向用例与 QA-FRAME 重开证据，仅新增本票证据与独立取证脚本（辅助脚本未纳入提交）。未修改产品源码、共享文档、`references/`、`tc-agent-runtime` 或其他工单；真实本地栈仅使用临时 PostgreSQL/Redis、`LocalFsObjectStore` 本地 COS 文件系统模拟器、合成素材与确定性模拟模型，未使用真实 COS、生产凭据或付费任务。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-IC.md、Optisensus/.scratch/delivery/evidence/QA-IC.md、Optisensus/.scratch/delivery/evidence/qa-ic

QA-FRAME 的「重开」检查点已满足，可先复用 `evidence/QA-FRAME.md` 的取帧与跨机重开证据；真实 COS、完整 CY-007/11 与 SH-002/003 联合缺口仍保留在 QA-FRAME。

**原任务归属**　QA-REUSE、QA-IC

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [ ] **QA-REUSE**　仅画布权限用同一接口取参考帧，核对两仓轨迹、图像版本和时间。
- [ ] 不能读 CY 工程，独立核验画布 PNG 与 CY JPEG，Hypit 与口播尾帧另按各自入口验收。
- [ ] **QA-IC**　只开画布，在 Windows 和 macOS 完成导入、编辑、生成、复刻、深度和交付，核对每项原版入口与输出。
- [ ] 重载、取消迟到、素材同步和跨机导出均复测，定制构建缺证据单列。
- [ ] 无个人模型工具环境核对 IC-006～010，含独立 MCP 撤权。对照定制和公开素材包，复测保存前后、旁白优先级、OCR 和短人声。


**进度（2026-12-25）**　已完成 QA-REUSE 真实本地中台双仓取帧对照（画布 PNG 与 CY JPEG 输出格式/版本/摘要/时间/像素独立核验，跨工作台读取全部 403）；完成 macOS 真实本地只画布浏览器端到端与 Windows win32 Chromium 跨机复验（工作台权限、交付创建/清单/授权下载/重载、提示词快照读回、公开/定制形态素材包导入/同步/重载/导出、画布取帧与 v3 归档导入/编辑/重载/导出、重载/取消迟到/素材同步与跨机导出）；完成 IC-006～010 无个人模型工具环境定向复跑（含独立 MCP 撤权）、Hypit 与口播尾帧各自入口复跑及 OCR/短人声/旁白优先级复测；`pnpm check`、`pnpm architecture --fitness`、`git diff --check` 均通过。发现并记录两项真实本地产品缺陷：`QA-IC-DEFECT-TASK-GRANTS`（`apps/api/src/task-media.gateway.ts:29,208-224` 占位授权域名导致 IC-015 复刻取帧与 CY-007 frame-studio 在真实本地中台失败 `GRANT_UPLOAD_FAILED`）与 `QA-IC-DEFECT-WEBM-STORAGE`（中台默认存储白名单缺 `video/webm` 导致仓库公开样例包导入 415/503）。证据见 [QA-IC](../evidence/QA-IC.md) 与 `.scratch/delivery/evidence/qa-ic/`。

**阻塞（保持 in-progress，不勾选）**　不满足全部验收项：两项真实本地产品缺陷未修复（真实本地 IC-015 复刻取帧与 CY-007 frame-studio 失败；公开 WebM 样例导入失败）；无真实 COS 联调（仅本地文件系统模拟器）；公开 0.8.6/定制 0.8.5 原版实测素材包 ZIP 未随仓库提供（仅字段形态合成包对照，未宣称原版字节）；Windows 仅验证浏览器客户端，服务与数据库托管在 macOS，未在 Windows 本机重建/托管；生成/复刻/深度使用确定性模拟供应商而非真实模型；QA-FRAME 记录的真实 COS、完整 CY-007/11 与 SH-002/003 联合缺口继续保留。以上不作通过声明。
