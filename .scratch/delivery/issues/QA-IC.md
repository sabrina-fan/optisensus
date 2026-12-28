# QA-IC · 【无限画布】17 项验收与取帧复用

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** IC-001-B、IC-002、IC-003-B、IC-004、IC-005、IC-006、IC-007、IC-008、IC-009、IC-010@授权工具、IC-011、IC-012、IC-013、IC-015-B、IC-016、IC-017、QA-FRAME@重开

**Status:** done

**负责人**　Claude Code（`feature/sunwentong` 集成复验；首次独立取证见 `work/qa-ic`）

**验收证据**　evidence/QA-IC.md

**复用核对**　已只读核对 `AGENTS.md`、`.scratch/delivery/guide.md`、`docs/Optisensus.md` 第 13/16–18 章、`docs/to-do-list.md`、相关 IC-001-B～IC-017 与 QA-FRAME 工单/证据、原版行为基线和实际代码；复用既有 API/Web/Playwright 定向用例与 QA-FRAME 重开证据，仅新增本票证据与独立取证脚本（辅助脚本未纳入提交）。真实本地栈仅使用临时 PostgreSQL/Redis、`LocalFsObjectStore` 本地 COS 文件系统模拟器、合成素材与确定性模拟模型，未使用真实 COS、生产凭据或付费任务。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-IC.md、Optisensus/.scratch/delivery/evidence/QA-IC.md、Optisensus/.scratch/delivery/evidence/qa-ic，以及独立修复提交中的业务 API 取帧输出完成写路径与回归测试

QA-FRAME 的「重开」检查点已满足，可先复用 `evidence/QA-FRAME.md` 的取帧与跨机重开证据；真实 COS、完整 CY-007/11 与 SH-002/003 联合缺口仍保留在 QA-FRAME。

**原任务归属**　QA-REUSE、QA-IC

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [x] **QA-REUSE**　仅画布权限用同一接口取参考帧，核对两仓轨迹、图像版本和时间。
- [x] 不能读 CY 工程，独立核验画布 PNG 与 CY JPEG，Hypit 与口播尾帧另按各自入口验收。
- [x] **QA-IC**　只开画布，在 Windows 和 macOS 完成导入、编辑、生成、复刻、深度和交付，核对每项原版入口与输出。
- [x] 重载、取消迟到、素材同步和跨机导出均复测，定制构建缺证据单列。
- [x] 无个人模型工具环境核对 IC-006～010，含独立 MCP 撤权。对照定制和公开素材包，复测保存前后、旁白优先级、OCR 和短人声。


**进度（2026-12-25）**　已完成 QA-REUSE 真实本地中台双仓取帧对照（画布 PNG 与 CY JPEG 输出格式/版本/摘要/时间/像素独立核验，跨工作台读取全部 403）；完成 macOS 真实本地只画布浏览器端到端与 Windows win32 Chromium 跨机复验（工作台权限、交付创建/清单/授权下载/重载、提示词快照读回、公开/定制形态素材包导入/同步/重载/导出、画布取帧与 v3 归档导入/编辑/重载/导出、重载/取消迟到/素材同步与跨机导出）；完成 IC-006～010 无个人模型工具环境定向复跑（含独立 MCP 撤权）、Hypit 与口播尾帧各自入口复跑及 OCR/短人声/旁白优先级复测。本轮发现的两项真实本地产品缺陷已修复并复测：Optisensus `548e7044` 改用真实平台读写授权，`05cf79a8 fix(remake): complete frame output write` 补齐输出完成写与正式 `av_` 版本回写，IC-015 与 CY-007 输出均已登记；`tc-agent-runtime` `254c672c` 已允许 `video/webm` 并保留平台内容类型错误，仓库公开 WebM 样例包现可导入、播放、重载、同步核对与授权读回。最终复跑 `pnpm check`、`pnpm architecture --fitness`（28/28、`newDebt=0`、可维护性提醒 0）及 6 个关联 API 套件 31/31 均通过。证据见 [QA-IC](../evidence/QA-IC.md) 与 `.scratch/delivery/evidence/qa-ic/`。

**收口与已知边界**　本票在已确认的本地 COS 文件系统模拟、合成素材与确定性模拟供应商范围内通过；以下边界不写成已验证声明：真实腾讯云 COS 未联调；公开 0.8.6/定制 0.8.5 原版实测素材包 ZIP 未随仓库提供（仅字段形态一致的合成包对照）；Windows 仅验证浏览器客户端，业务 API、临时数据库与平台服务运行在 macOS；生成、复刻与深度模型使用确定性模拟供应商，未运行付费真实模型；QA-FRAME 记录的 41 个原版组件点差异继续保留。
