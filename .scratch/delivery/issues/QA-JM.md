# QA-JM · 【即梦自动生成工作台】16 项独立验收

**What to build:** 按锁定的两仓版本核对下列行为，复用同版本的实测记录，列出缺口与复测结论。

**Blocked by:** ENG-ENV、JM-011、JM-015、JM-016

**Status:** in-progress

**原任务归属**　QA-JM

**负责人**　Claude Code（本工作树 `work/qa-jm`，QA-JM 独立验收）

**复用核对**　已核对 ENG-ENV、ENG-RIGHTS 与 JM-001、JM-002、JM-004～JM-016、MP-005-S、MP-006-* 证据及当前实现；复用临时 PostgreSQL、本地 COS 文件系统模拟器、MP-005/MP-003 本机模拟器、离线 Chromium 与现有 API/Web/数据库测试入口。未重复实现业务能力；只新增本票证据与截图，未修改产品代码、共享文档、其他 QA 票或 `references/`。离线模拟覆盖口播/带看、预算、丢回执/幂等查单、停止/恢复、重做、参考与服装/尾帧连续性、合成/下载、回收站和草稿/轮次；真实 Seedance 与真实 COS 未验。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-JM.md、Optisensus/.scratch/delivery/evidence/QA-JM.md、Optisensus/.scratch/delivery/evidence/QA-JM/01-narration-initial.png 至 07-async-refreshed.png

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

## 验收标准

- [ ] **QA-JM**　仅开即梦，用固定回执覆盖口播与带看的分段、参考传递、预算、重做、合成和下载。按负责人决定，与 QA-AI 共用所选视频接口的最小真实生成、取回、保存与用量证据。同一接口无需逐模式反复付费。
- [ ] 在模拟环境注入丢回执和重复通知，原授权查单且只结算一次，手工导入仅验恢复。
- [ ] 核对 9:16 口播首段 720p、后续 480p 及第一段尾帧，带看各段 480p 与服装参考版本传递。API 差异、真人授权、音色和无水印条件逐项留证。

## 阻塞与当前结论

离线模拟验收证据见 [QA-JM 验收证据](../evidence/QA-JM.md)：口播/带看编排、预算、丢回执/幂等查单、停止/恢复、单段重做、参考/服装/尾帧、合成/下载、回收站与草稿/轮次均已复跑，API、Web、数据库、`pnpm check`、`pnpm architecture --fitness` 与 `git diff --check` 通过（JM-004 Web 旧断言与 JM-015 草稿刷新恢复期望冲突已单独记录）。

**当前进度（2026-12-26）**　火山直连提交返回 403，负责人明确改用阿里 HappyWan。本机中台的[纯文本视频实测](../evidence/QA-AI/happywan-smoke-20261226.json)覆盖一次创建、查单、取回、保存与回读。尚需对照口播及带看完整请求和参考传递，核实真人、音色与无水印交付条件。未经授权不外发人物资料。
