# QA-AI · 【三个工作台】模型与语音质量

**What to build:** 真实操作只使用逐项确认的模型与样片授权。语音和其他模型分别出具结论。仅使用其他验收票已留存的同版证据或获准的补测，不重复付费。

**Blocked by:** ENG-ENV、MP-005-I、MP-005-S、MP-006-R

**签收前置**　CY-004、IC-015-B、IC-016、JM-013

先核对模型接口，再分台验语音与图像质量。Agent 评测由 ENG-EVAL 单独交付，QA-SEC 复核。

**Status:** in-progress

**负责人**　Claude Code（DeepSeek V4.1 Flash，`work/qa-ai` 工作树）

**复用核对**　已核对 `.scratch/delivery/issues/` 与 `evidence/` 下 ENG-ENV、MP-005-I、MP-005-S、MP-006-R、CY-004、IC-015-B、IC-016、JM-013 的既有记录、当前 `work/qa-ai` 语音/模型/OCR/转写测试与真实公开入口；复用 ENG-ENV 留存的合成 TTS/OCR 样片、仓库合成波形与既有离线用例，未重复购买资源或修改中台共享配置。验收约定与缺口见 `evidence/QA-AI.md`。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-AI.md、Optisensus/.scratch/delivery/evidence/QA-AI.md、Optisensus/.scratch/delivery/evidence/QA-AI/real-spotcheck-20261225.json、Optisensus/.scratch/delivery/evidence/QA-AI/speech-matrix-20261225.json、Optisensus/.scratch/delivery/evidence/QA-AI/tts-synthetic-eng-env.mp3、Optisensus/.scratch/delivery/evidence/QA-AI/ocr-synthetic-eng-env.png

**验收证据**　evidence/QA-AI.md

**原任务归属**　QA-AI、QA-SPEECH

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**当前阻塞（2026-12-25）**　本票保持 `in-progress`，未勾选验收项，不能改 `done`：真实抽检确认 TTS 默认音色 403 `SPEECH_VOICE_UNAVAILABLE`（平台缺陷 QA-AI-DEFECT-1，需中台修复后重测）；缺原版授权样片/原版回放、预固定容差、人工听感评分与具名复核人；缺真实 COS 与 Seedance 授权/档案；费用口径与留存期限在 capabilities 未暴露；`policyFingerprint` 未接入业务缓存链路且未在远端执行模型/音色/授权切换；未做三工作台逐台人工复核。已取得的真实文本、OCR、MP3/WAV 文件转写、WebSocket 实时转写与离线回归证据见 `evidence/QA-AI.md`。

## 验收标准

- [ ] **QA-AI**　逐用途核对获准服务、模型版本、输入限制、费用、留存和实际输出，人工对照预先固定的质量指标。
- [ ] 模拟、人工导入和缺授权结果单列，云方案不达标保留功能并逐项上报。
- [ ] 对照原始授权样片预先记录容差、人工评分和复核人，验证改变模型、音色、时间粒度或授权时缓存失效。失败不得自动转自托管。
- [ ] **QA-SPEECH**　按原版同一无损与压缩样片核对词、标点、重复句、字幕、繁简、末字、静音、音高和旁白时长。
- [ ] 分台记录漏报、误报、延迟和人工复核，不能用一家通过替代其他两家。
- [ ] 用短句末字、两遍重复口播、背景音乐与无语音片段逐项核对，保留输入摘要、原版结果、延迟和复核结论。
