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

- [ ] **QA-JM**　仅开即梦，以获准样片实际生成口播和带看，复核连续性、预算、取回、重做、合成及下载。
- [ ] 注入丢回执和重复通知，原授权查单且只结算一次，手工导入仅验恢复。
- [ ] 核对 9:16 口播首段 720p、后续 480p 及第一段尾帧，带看各段 480p 与服装连续性。API 差异、真人授权、音色和无水印条件逐项留证。

## 阻塞与当前结论

离线模拟验收证据见 [QA-JM 验收证据](../evidence/QA-JM.md)：口播/带看编排、预算、丢回执/幂等查单、停止/恢复、单段重做、参考/服装/尾帧、合成/下载、回收站与草稿/轮次均已复跑，API、Web、数据库、`pnpm check`、`pnpm architecture --fitness` 与 `git diff --check` 通过（JM-004 Web 旧断言与 JM-015 草稿刷新恢复期望冲突已单独记录）。

**当前仍阻塞，未签收**：测试中台 5 个模型档案均为百炼/火山 Agent Plan 文本、TTS、转写、OCR 或实时 ASR，无 `video.generate`/Seedance 档案；本机私有模型环境无 `ARK_VIDEO_API_KEY`/`VOLCANO_API_KEY`（仅核对变量名，未读取密钥值）；`ENG-RIGHTS` 明确即梦正式接口与真人资料“未放行”，缺正式授权、账号开通、无水印书面确认、采购/预算与具名责任人。因此未调用真实付费 API，真实 Seedance 生成/取回、真实连续性/预算回执/重做/合成/下载及真实丢回执/重复通知均缺少真实证据，不能以模拟器替代。全部 checkbox 保持未勾选，待负责人提供授权与凭据后按原入口复跑补证。
