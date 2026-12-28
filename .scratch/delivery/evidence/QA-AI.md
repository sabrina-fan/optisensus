# QA-AI 验收证据

## 三工作台提示词离线对照（20261227）

[功能映射、原版定位、新版入口、指纹与复跑命令](QA-AI/prompt-parity-audit-20261227.md)以 `f00bb911` 为代码基线。原版只读，22 组固定文本和拼接片段逐字一致。独立重建 IC-017 的 3 组输入与 CY-011 的选题消息，后者另核对模拟网关记录。83 个定向文件首轮 **519/529** 通过，IC-017 合成管理员初始化 500 单独复跑通过，**9 项首轮稳定失败**。后续确认均为旧断言或测试替身，修订后按组复跑 **529/529** 通过，保留首轮与瞬时首败记录。

| 首轮影响 | 复现与判断 |
|---|---|
| IC-010（4 项） | 首轮实收多出空 `input.historyRange`，待核定无历史时的字段约定 |
| JM-007/010（3 项） | 提示词逐字断言通过，旧整单预期漏列 MP-005 报价锁 `expectedModel` |
| JM-012（1 项） | 重做已取消，平台用量未知，预留 500、结算 0，测试预期释放 |
| JM-013（1 项） | 503 后按原键查单，模拟器原单仍失败，未发分析，复核为 review |

复验关闭 IC-010 空历史区间、JM-007/010 报价锁、JM-012 已知释放语义、JM-013 瞬时查单失败四组差异，未改产品代码。各组结果：IC 152/152、CY 65/65、JM 235/235、补充组 40/40、Web 20/20、JM 计量与找回 17/17；过程中两次测试启动瞬时连接错误均在单独及整组复跑通过。当前树 `pnpm verify` 退出 0，既有样例 74/78 一致，4 项待定；`pnpm check`、API 构建、架构边界 33 项和 `git diff --check` 均通过。未新增真实调用或供应商出口证据。保留历史记录，当前签收仍按[工单](../issues/QA-AI.md)六项标准执行。

## 本地确定性回环（20261227）

[本轮提交核对、CY-011 缺口与修复、IC-010 纯工具回执、IC-006 参数、JM-004 百炼字段/热词/边界/恢复/流式计量证据](QA-AI/local-loopback-20261227.md)记录了当前工作树在 `367a2c7c` 基线上的补充。发现并修复 CY-011 选稿丢失 `researchRun` 的持久化缺口，补 IC-010 纯工具回执、重启续轮与规范化请求指纹测试，补 JM-004 四类提示字段合计 400 码点、401 码点零送单、热词与规范化请求指纹测试。API 定向 13 文件 **87/87**、同步模型参数 **5/5**、Web 提示词模型 **17/17** 通过，`pnpm check` 通过。`pnpm verify` 退出 1，唯一阻断是未改动文件中的 3 个未使用导出，未关闭检查或调整基线。真实同版百炼文件转写、火山实时转写、真实凭据、费用留存、真实 COS 与授权样片仍是外部阻塞，QA-AI 保持 `in-progress`，六项验收不勾选。

## 视频接口复测（2026-12-26）

QA-JM 和 QA-AI 共用[这份脱敏记录](QA-AI/happywan-smoke-20261226.json)。首次出站因保留地址被拦截，未创建任务。使用核验过的公网解析并保留 TLS、私网限制后，Seedance 唯一一次创建返回 HTTP 403，未取得任务号。按负责人决定显式改用阿里 HappyWan，未自动重投。

本机中台 `15b296d7`、MP-005 `0.7.0`、临时 PostgreSQL 与本地 COS 模拟器。加密写入独立档案后，合成提示词请求 2 秒、480p、9:16、静音、无人物和参考素材，保留水印。一次创建、七次查单、一次取回，经历 pending → running → succeeded。实测 MP4 为 H.264、480×854、49 帧、2.041667 秒、无音轨，310872 字节。幂等回读为同一任务，一条用量回执为 `unknown`，数量 0 不能解释为免费。测试数据和临时档案已清理。

只证明中台文本视频接口可用。服务器未更新。参考素材、真人和音色授权、无水印、实际计费与口播带看完整业务路径均未由此次冒烟证明。下文保留先前版本的环境与判断。

> 2026-12-26 验收范围更新。下文保留当时的测量与判断。当前签收以 [QA-AI 工单](../issues/QA-AI.md) 为准，历史人工评分和重复生成对比要求已取消。

版本　Optisensus 分支 `work/qa-ai`（基线 `e0cd4f8a`，本轮仅新增/更新本票证据与工单记录，未改源码、共享文档或 `references/`）；远端测试中台 `https://airesp.tongchongpet.cn/platform-api` `/version`：`platform-api 0.1.0`、commit `ff502db5c94e396c38977f3d84125617dc2ee9a1`、releaseId `ff502db5c94e`、`dirty=false`、builtAt `2026-12-25T15:25:23.136Z`，`/health` 200；Node.js 26.14.0、pnpm 11.21.0、TypeScript 7.0.2。仅使用获准的远端测试服务身份（测试环境 `tc-internal`，不读取、保存、打印或提交密钥、JWT、签名 URL）及合成/公开许可样片；未调用未获授权的 Seedance、真人声音/人脸或私人素材；未修改 `tc-agent-runtime`、共享文档或其他 QA 票。

复跑　`QA_ONLY_FILE_REALTIME=1 node /tmp/qa-ai-spotcheck.mjs`（本轮真实抽检脚本，只写脱敏结果到 `evidence/QA-AI/real-spotcheck-20261225.json`）；`node /tmp/qa-ai-speech-matrix.mts`（离线合成矩阵，写 `evidence/QA-AI/speech-matrix-20261225.json`）；`node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/speech-http.test.mts apps/api/test/speech-boundary.test.mts apps/api/test/speech-synthesis-http.test.mts apps/api/test/speech-synthesis-boundary.test.mts apps/api/test/speech-analysis-http.test.mts apps/api/test/speech-analysis-faults-http.test.mts apps/api/test/speech-analysis-boundary.test.mts apps/api/test/models-http.test.mts apps/api/test/models-stream.test.mts apps/api/test/models-ocr.test.mts apps/api/test/models-rejection.test.mts apps/api/test/models-fault.test.mts apps/api/test/models-modes.test.mts`；`node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/jm-transcription-policy.test.mts apps/api/test/jm-transcription-http.test.mts apps/api/test/jm-segment-review-http.test.mts apps/api/test/jm-005-segmentation-http.test.mts apps/api/test/script-pairing-http.test.mts apps/api/test/script-pairing-draft-http.test.mts apps/api/test/remake-plan-media.test.mts`；`node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/models-publish.test.mts apps/api/test/models-admin-lifecycle.test.mts`；`node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/jm-transcription-domain.test.mts apps/api/test/jm-segment-review-domain.test.mts apps/api/test/jm-005-pace-domain.test.mts apps/api/test/script-pairing-domain.test.mts`；`node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/remake-plan-domain.test.mts`；`node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/jm-005-segmentation-domain.test.mts apps/api/test/jm-narration-domain.test.mts`；`pnpm --filter @optisensus/storage-driver test`；`pnpm exec vitest run contracts/mp-005/contract.test.mts contracts/mp-006/contract.test.mts contracts/mp-006/synthesis-contract.test.mts`；`pnpm check`；`pnpm architecture --fitness`；`git diff --check`。

结果　本票保持 `in-progress`，6 条验收项均未勾选。门禁与定向回归通过，并完成最小真实抽检（普通文本成功、OCR 1 次成功、文件转写 MP3/WAV 成功、实时转写 WebSocket 成功）。首次真实 TTS 调用暴露平台配置缺陷 `QA-AI-DEFECT-1`：已发布档案的 `voice` 为普通字符串，平台按契约拒绝（403 `SPEECH_VOICE_UNAVAILABLE`）；修正档案为显式 `enum` 并发布配置版本 2 后，真实 TTS 复测成功（MP3 归档、哈希与字节数一致、24 kHz 单声道、字符计量 15/29，900 ms），同键改音色 409，未授权音色 403。仍缺原版回放、人工预固定容差/评分、具名复核人、原始授权样片、真实 COS、Seedance 授权、真实费用/留存核对及业务缓存失效链路，不能判定验收通过。

## 1. 环境、边界与脱敏

- 真实调用基地址 `https://airesp.tongchongpet.cn/platform-api`；`/health` 200，`/version` 200 且 commit/releaseId 同上。
- 使用测试环境服务身份调用，JWT 仅内存签发、最大 30 秒 TTL，不落盘；证据不保存 JWT、私钥、服务密钥、签名 upload URL 或 read-grant URL；`Authorization`/`getObject` 等仅用于内存请求。
- 缺失 `model.read` scope 的只读边界真实返回 403 `FORBIDDEN`（19 ms）；具备 scope 的 capabilities 读取 24 ms。
- 合成样片：ENG-ENV 留存的合成 TTS 样本 `/tmp/platform-tts.mp3`（复制到 `evidence/QA-AI/tts-synthetic-eng-env.mp3`，44,251 B，24 kHz 单声道 MP3，2.208 s，sha256 `1ab29d27fe1c61cfd7d06c6c460d49876eb39937aaaa319500255e57309a35b5`）；ENG-ENV 合成 OCR 样片 `/tmp/platform-ocr.png`（复制到 `evidence/QA-AI/ocr-synthetic-eng-env.png`，1000×360 PNG，24,621 B，sha256 `8e9abc5fa4ebc8a7f3190a8e29fe16f163d7f278a73d80113f51616509ec3762`）；仓库既有合成波形 `apps/web/public/ic-003/fixtures/pace-sample.wav`（16 kHz 单声道 PCM16 纯音，3.2 s，102,444 B）仅用于音高/失败对照，不用于冒充语音识别质量。
- 未读取、打印、提交或截图任何密钥值；未触碰 `references/`；未修改 `docs/`、其他票或 `/Users/tongchong/Desktop/tc-agent-runtime`；未 push、未部署、未购买资源、未开通模型。

## 2. 已配置服务、模型与输入限制（真实只读）

`GET /v1/models/capabilities` 200（24 ms），当前发布 5 个档案，均为 `active`、`authorized=true`、`available=true`、`rateLimit=null`、授权过期 `expiresAt=null`：

| 用途 | profileKey | provider / modelId | configVersion | 输入限制/参数（来自 capabilities） | 真实调用结论 |
| --- | --- | --- | --- | --- | --- |
| `text.generate` | `bailian-chat-default` | bailian / `qwen-plus` | 1 | `parameters:{}`；未暴露最大输入/输出 token、单价或留存期限 | 成功 |
| `speech.transcribe` | `bailian-file-transcription` | bailian / `qwen-audio-3.0-asr-flash` | 2 | `language` string 2–16 字符，默认 `zh`；平台归一化输出 16 kHz 单声道 WAV；未暴露费用/留存 | MP3 与解码 WAV 均成功 |
| `vision.ocr` | `bailian-ocr-default` | bailian / `qwen-vl-ocr-2025-11-20` | 2 | `parameters:{}`；请求示例 `frameTimeMs=0`、`minConfidence=0.3`；能力未声明图像尺寸上限、费用/留存 | 成功识别两行；前 3 轮空白见 §3.3 |
| `speech.synthesize` | `bailian-tts-default` | bailian / `qwen-audio-3.1-tts-flash` | 1 | `voice` string 1–128 字符默认 `longanlingxin_v3.1`；`rate` 0.5–2 默认 1；`format` enum `wav\|mp3` 默认 `mp3`；`sample_rate` 8000–48000 默认 24000；未暴露费用/留存 | 403 平台音色校验拒绝，详见 §3.2 |
| `speech.transcribe.realtime` | `volcengine-realtime-asr-default` | volcengine-agent-plan / `bigmodel` | 1 | `parameters:{}`；语音帧 `format/sampleRate/channels` 契约 0.4.0；未暴露费用/留存 | WebSocket 成功 |

未发现且无法真实调用的用途/档案：`speech.analyze`、`depth.frame-sequence`、图像/视频/工作流生成（含 Seedance）均不在 capabilities 中，也未取得相应授权，未调用。费用方面仅普通文本与 OCR 返回 token 用量（见 §3）；语音三端点 `usage` 均为 `null`，capabilities 无单价/结算字段；留存策略未在接口返回，本票无法核对真实计费和留存期限，列为补充缺口。真实对象存储实际由平台端本地 COS 模拟存储承接，未做真实 COS 联调。

## 3. 真实抽检明细（脱敏记录见 `evidence/QA-AI/real-spotcheck-20261225.json`）

### 3.1 普通文本 `text.generate`

- 输入：文本请求 prompt `请只回复：QA-AI 连通正常`（15 字符，sha256 `27cbbc5a…`），`profileKey=bailian-chat-default`，`contractVersion=0.6.0`。
- 输出：`QA-AI 连通正常`，provider `bailian`，model `qwen-plus`，configVersion 1；usage `inputTokens=19 / outputTokens=7 / totalTokens=26`；提交 202，提交至终态总延迟 573 ms。
- 幂等/换参：同幂等键更换输入，返回 409 `MODEL_IDEMPOTENCY_CONFLICT`（20 ms），未重复调用供应商、未复用旧结果。
- 首跑修复：首次 401 因服务身份 JWT TTL 超过测试身份最大 30 秒；改为 `exp=now+30` 后成功。

### 3.2 TTS `speech.synthesize`：平台缺陷 `QA-AI-DEFECT-1`

- 输入：`text=这是一次合成语音抽检。`（11 字符，sha256 `242ea3c8…`），`voice=longanlingxin_v3.1`（与 capabilities 默认值一致），`rate=1`，`profileKey=bailian-tts-default`，contract 0.4.0。
- 实际输出：`POST /v1/speech/syntheses` 返回 403 `SPEECH_VOICE_UNAVAILABLE`，retryable=false，24 ms，未产生供应商调用/音频，也未进入轮询和幂等换参校验。
- 根因（只读核对）：`tc-agent-runtime/platform/api/src/models/service.ts` 的 `parameterEnum` 对非 enum 字段（当前 `voice` 为 `type=string`）返回 `[]`；`speech/synthesis-service.ts` 将空数组合法音色集合视为没有可用音色，提交阶段 403。平台实现与 MP-006 契约“只允许 `parameters.voice` 枚举中已授权音色”一致，缺陷在已发布档案配置。
- 修复与复测（2026-12-25 17:33 UTC）：将测试中台 `bailian-tts-default` 的 `voice` 修正为 `type=enum`、`enum=[longanlingxin_v3.1]`、默认同值并发布配置版本 2。真实调用 `POST /v1/speech/syntheses` 返回 202，任务 `succeeded`，总延迟 900 ms，输出 MP3 57,211 B，下载 200，sha256 `bd0c17b1…` 与平台一致，`ffprobe` 确认 24 kHz 单声道 MP3；`metering={characters:15, providerCharacters:29}`。同幂等键改音色返回 409 `SPEECH_IDEMPOTENCY_CONFLICT`，独立请求未授权音色返回 403 `SPEECH_VOICE_UNAVAILABLE`。脱敏记录见 `evidence/QA-AI/tts-recheck-20261225.json`。
- 边界：首轮 403 记录保留在 `real-spotcheck-20261225.json` 的 `defects[0]`；真实 ASR 语音样本复用 ENG-ENV 此前已保存的合成 TTS 样本，非真人、非私人素材。

### 3.3 OCR `vision.ocr`

- 输入：`evidence/QA-AI/ocr-synthetic-eng-env.png`（1000×360 PNG，24,621 B，sha256 `8e9abc5f…`；合成文字 `中台 OCR 测试`、`OCR 2026`），`frameTimeMs=0`、`minConfidence=0.3`，contract 0.6.0。
- 输出：provider `bailian`，model `qwen-vl-ocr-2025-11-20`，configVersion 2，succeeded；usage `419/86/505` tokens；总延迟 728 ms（上传 86 ms）；识别两行：
  - `中台 OCR 测试`，box `[0.3365,0.670833,0.39,0.169444]`，confidence=null
  - `OCR 2026`，box `[0.3765,0.756944,0.298,0.147222]`，confidence=null
- 幂等：同幂等键改 `frameTimeMs=1000` 返回 409 `MODEL_IDEMPOTENCY_CONFLICT`（19 ms）。
- 前 3 轮（保留在 JSON `ocrPriorAttempts`）：本票现场用 `@napi-rs/canvas` 生成的 760×260 PNG、1200×420 PNG、1200×420 JPEG 均返回 succeeded 但 `lines=[]`（总延迟 735 / 896 / 861 ms，usage 分别为 251/88/339、567/88/655、567/88/655 tokens），无识别文本。换用 ENG-ENV 的 AppKit 合成样片后成功；差异待查（疑似现场图片字体/渲染或尺寸文本布局），不代表一般 OCR 质量通过，也未做人工核对图像内容与实际框选准确性。

### 3.4 文件转写 `speech.transcribe`（无损与压缩对照）

复用 ENG-ENV 合成 TTS 样本（`evidence/QA-AI/tts-synthetic-eng-env.mp3`，24 kHz 单声道 MP3，2.208 s，44,251 B，sha256 `1ab29d27…`），另用 FFmpeg 解码为同语音 PCM WAV（106,062 B，24 kHz 单声道，sha256 `f264b6c2…`）：

| 输入 | 上传/提交/轮询 | 归一化 | 实际转写输出 | 模型调用 | 同 key 改粒度 |
| --- | --- | --- | --- | --- | --- |
| 解码 WAV 106,062 B | 上传 100 ms；202 提交 29 ms；轮询 1136 ms；总 1165 ms | 16 kHz 单声道 WAV，70,734 B，`durationPts=35328` | `这是一次合成语音测试。`；1 句、8 词，句/词时间 120–2200 ms，`repeatedLinesPreserved=true` | `qwen-audio-3.0-asr-flash` configVersion 2，succeeded，usage=null | 改 sampleRate 16000→24000 返回 409 `SPEECH_IDEMPOTENCY_CONFLICT`（15 ms） |
| 原 MP3 44,251 B | 上传 85 ms；202 提交 34 ms；轮询 2207 ms；总 2241 ms | 16 kHz 单声道 WAV，70,752 B，`durationPts=35328` | `这是一次合成语音测试。`；1 句、8 词，句/词时间 120–2200 ms | 同上，succeeded，usage=null | 409 `SPEECH_IDEMPOTENCY_CONFLICT`（15 ms） |

- 对照结论：同一合成语音的压缩 MP3 与解码 WAV 真实识别文本一致，均完整输出句末词和标点；仅 2.208 秒单句样例，不能替代长文/重复口播/背景音乐/真人音质结论。
- 历史纯音失败对照（保留在 JSON `fileTranscriptionPriorAttempts`）：仓库 `pace-sample.wav` 纯正弦音 WAV 与衍生 MP3 在归一化成功后均被上游拒绝，provider 返回 `MODEL_PROVIDER_REJECTED`（总延迟 1264 / 1010 ms）；这是真实链路拒绝，不作为语音识别结果，也未自动转自托管。

### 3.5 实时转写 `speech.transcribe.realtime`（WebSocket）

- 输入：由同一合成 TTS 样本解码的 24 kHz 单声道 PCM16（105,984 B，2.208 s，sha256 `41aab76e…`；压缩源 sha256 `1ab29d27…`），`audio.format=pcm_s16le`、`profileKey=volcengine-realtime-asr-default`、`parameters={}`、contract 0.4.0。
- 提交：201；`stream.path=/v1/speech/realtime-transcriptions/{id}/stream`；提交 25 ms。
- WebSocket 事件：`ws_open` 17 ms → `ready` 105 ms → 4 个音频分片 `ack`（123/141/159/176 ms，区间 0–552/552–1104/1104–1656/1656–2208 ms）→ `ending` 190 ms → `partial` 432 ms `这是一` → `replace` 552 ms `这是一次。` → `final` 609 ms `这是一次合成语音测试。`（endMs 2202）→ `receipt`（finalPackage=true）→ `end` succeeded；WS 总耗时 609 ms，端到端 694 ms。
- 模型调用：`volcengine-agent-plan / bigmodel` configVersion 1，succeeded，output 与终稿一致，`stream.complete=true`、`chunkCount=3`，usage=null。
- 幂等：同幂等键改 sampleRate 返回 409 `SPEECH_IDEMPOTENCY_CONFLICT`（18 ms）。
- 观察项：终态 `finalPackage=true` 与 `unconfirmedRanges=[{startMs:0,endMs:2208,reason:"unconfirmed"}]` 并存；需上游确认该字段语义是否仅表示逐片确认状态而非终稿缺失，本票不据此判缺陷或质量通过。
- 历史纯音对照（`realtimePriorAttempts`）：纯音 PCM 3.2 s 返回 succeeded、文本为空、`unconfirmedRanges 0–3200`、WS 357 ms、总 405 ms；与无语音输入一致，不代表语音识别质量。

## 4. 语音/标点/时长等离线自动评估（`evidence/QA-AI/speech-matrix-20261225.json`）

全部为本地 Node 纯函数自动评估（无网络、无供应商、无付费），延迟为本地函数耗时（p50 约 0.003–1.5 ms，**不是**网络或供应商延迟）；原版回放、人工容差、人工评分、具名复核人均缺失，以下只证明仓库实现对这些合成样例的自动行为：

| 场景 | 输入摘要 | 自动实际输出（摘要） | 自动结论/缺口 |
| --- | --- | --- | --- |
| 短句末字/补句号 | `你好世界` | `你好世界。`（补句号，不改字词） | 自动补标点通过；需人工回听确认断句 |
| 句末逗号 | `今天天气很好，` | `今天天气很好。` | 自动转句号；需人工回听 |
| 半角标点与重复台词 | 同一句重复两遍，半角 `,` | 全角 `，`，两遍均保留，去标点文本一致 | 自动通过；两遍 `restorePunctuation` 均生效 |
| 繁简/异体字 | `今天天氣很好,我們一起去公園散步` | `今天天气很好我们一起去公园散步`；`妳後壹贰叁……` → `你后一二三……` | OpenCC 归一通过；不等价任意同音字 |
| 10 秒两遍重复口播 | `repeatedTenSecondTimeline`（9.72 s，2 句，繁体原始文本） | 原文两遍保留；分段 `0–4280 ms`、`5760–9720 ms`；`reviewCount=2`；第一段疑词 `公园`、标点仅预览；时间摘要 `sentenceCount=2, wordCount=16, repeatedLinesPreserved=true`；原始繁简文本与校订稿及备份均保留 | 自动初筛：保留两遍台词与时间，标待复核；无人工复核 |
| 静音边界/旁白间隙 | `LINE`，4 s，静音 `[0,1.49]` / `[0,1.50]`；长静音 `[4.68,6.88]`；片头动作 3 s 豁免 | 1.49 s `passed`；1.50 s `review`（超 1.5 秒静音）；4.68–6.88 s `review`；片头动作窗内 2.9 s `passed`，越界/钳制后 `review` | 固定策略 `noiseDb=-40, minDurationMs=1500`；仅自动提示，非人工听感 |
| 漏词/短句末字 | 台词 `…一起去公园散步`，识别 `…一起去`，3.2 s | `review`，coverage 0.733、tail_coverage 0.6，`missed_words=["公园散步"]`，原因含漏词/结尾不完整 | 自动初筛复核；仅提示，不自动判身份/重做 |
| 音高/背景音乐误报 | 仓库 `pace-sample.wav`（16 kHz 单声道纯音）+ 合成正弦 180/125 Hz、48 kHz、全零；`auditSpeechAnalysis` 正常/短人声/音乐/无字/纯静音 | 仓库纯音估计 333.3 Hz；180 Hz→181.8 Hz，125 Hz→125 Hz；48 kHz 与全零→null；125 Hz 相对 180 Hz 提示偏低、240 Hz 提示偏高，160–210 Hz 不提示；正常人声 `shortVoiceMissed=false`，短人声 340–540 ms 标漏检，持续能量/无字 BGM 标音乐误报并阻断虚假语速，纯静音 `noValidVoice=true`、speechRate=null | 自动初筛提示需人工试听；未做真实 BGM 听感/原版对比，不能判人工质量通过 |
| 旁白时长/语速 | 自动估算 `一二三四五六七八九十。` speed 5；指定总时长 10 s；61 句微调 | 自动总 5 s、1 段、speech_rate=2；指定 10 s 按自然语速调整为 5 s；微调总 60 s、2 段 `[30,30]`、speech_rate=5.08 | 自动规划符合合成断言；未做真人 TTS 成片旁白时长试听与人工评分 |

### 离线/契约/模拟回归

| 测试 | 结果 |
| --- | --- |
| 语音/模型核心 13 文件（speech-http、speech-boundary、speech-synthesis-http/boundary、speech-analysis-http/faults-http/boundary、models-http/stream/ocr/rejection/fault/modes） | 72/72 通过，72.7 s |
| 语音/业务 HTTP 7 文件（jm-transcription-policy/http、jm-segment-review-http、jm-005-segmentation-http、script-pairing-http/draft-http、remake-plan-media 真实 FFmpeg） | 38/38 通过，87.2 s |
| 模型发布/管理生命周期 2 文件 | 9/9 通过，12.3 s；覆盖发布 v2 新模型/凭据/参数、同幂等键换参 409、回退 v3、旧任务保留原版本、停用/启用、授权撤销/恢复/过期 |
| 语音领域 4 文件（jm-transcription-domain、jm-segment-review-domain、jm-005-pace-domain、script-pairing-domain） | 28/28 通过，253 ms |
| `remake-plan-domain` | 6/6 通过，68 ms；短人声漏检、BGM 误报、纯静音不输出虚假语速、镜头版本引用等 |
| `jm-005-segmentation-domain` + `jm-narration-domain` | 17/17 通过，115 ms；旁白分段、目标时长、语速与模型参数校验 |
| `pnpm --filter @optisensus/storage-driver test` | 18/18 通过，0.5 s；含未授权拒绝、不同项目同摘要不命中、不同 `policyFingerprint` 不互相命中、路径遍历/非法请求 |
| 契约测试（MP-005、MP-006、MP-006 synthesis，Vitest） | 3 文件 61/61 通过，311 ms |

## 5. 模型/音色/粒度/授权变更与缓存失效核对

- 真实接口已验证同幂等键换输入/参数/归一化采样率/OCR frameTime 返回 409（模型/语音均无重复调用）；模型/语音/OCR 幂等摘要冲突均保留证据。
- 离线模型生命周期测试覆盖发布新版本、换凭据/参数、回退旧版本、停用/启用、授权撤销/恢复/过期；`storage-driver` 包测试覆盖 `policyFingerprint` 隔离。
- 边界：全仓 `policyFingerprint` 仅存在于 `packages/storage-driver` 及其自身测试，未发现 `apps/api` 业务链路接入；业务当前使用幂等摘要校验（409 冲突），未验证独立结果缓存失效。远端未执行真实模型目录切换、音色变更或授权撤销，也无真实 TTS 音色可切换（现场 403）。因此“改变模型、音色、时间粒度或授权时缓存失效”不能由本票判定通过，仅记录离线覆盖与未接线边界。
- 失败未自动转自托管：真实 TTS 403 与纯音文件转写 `MODEL_PROVIDER_REJECTED` 均直接返回失败，未观察到自动切换自托管；代码检索未发现模型/语音链路自托管回退实现，但未做全仓穷尽审计。

## 6. 首次失败与修复记录

1. 真实 spotcheck 首跑全部 401：测试身份 JWT 设为 180 秒超过最大 TTL；改为 30 秒后 capabilities/text/OCR/转写恢复。
2. 文件上传 PUT 首次 403：签名 upload URL 缺 `partNumber=1` 查询参数，平台按分片上传拒绝；补上后 create/put/complete、read-grant 均成功。
3. 仓库纯音 WAV/MP3 文件转写在归一化成功后返回 `MODEL_PROVIDER_REJECTED`；改用 ENG-ENV 合成 TTS 样本后 WAV/MP3 均成功转写，纯音结果保留作链路失败证据。
4. OCR 前 3 轮现场 canvas 合成图 succeeded 但 `lines=[]`；第 4 轮复用 ENG-ENV AppKit 样片成功识别两行，保留前 3 轮记录，待查渲染差异，不宣称一般 OCR 质量。
5. TTS 默认音色真实调用 403 `SPEECH_VOICE_UNAVAILABLE`，已记录平台缺陷 `QA-AI-DEFECT-1` 与最小复现，未修改中台代码；改用 ENG-ENV 已留存合成样本做 ASR 抽检。
6. 实时转写当前平台返回与纯音输入相比新增语音识别文本；`unconfirmedRanges` 与 `finalPackage=true` 并存仅作为观察项记录，未修改或绕过平台。

## 7. 验证门禁

| 命令 | 结果 |
| --- | --- |
| `pnpm check` | 通过（JS/TS 3337 个、Python 10 个、TS 7.0.2；格式/Lint/类型/边界/契约检查通过） |
| `pnpm architecture --fitness` | 通过：6 套件 27/27，`newDebt=0`，可维护性提醒 0；重复片段对 1936 |
| `git diff --check` | 通过（退出码 0，见交付复跑） |

## 8. 阻断与缺口（本票不能标记 done 的原因）

1. **人工复核缺失**：无预先固定的质量指标/容差、无人工听感评分、无具名复核人、无原版授权样片与 `references/` 原版回放结果；自动指标、合成样本和真实 ASR 文本不能替代人工质量通过。
2. **原始授权样片与原版对照缺失**：仅有合成样片和仓库波形；未取得与原版同一授权无损/压缩样片及原版输出，无法核对词、标点、重复句、字幕、繁简、末字、静音、音高、旁白时长的原版一致性。
3. **真实 COS 与 Seedance 缺失**：平台存储由本地 COS 模拟承接，未验证真实 COS 联调；无 Seedance 档案/授权，未调用，且 capabilities 无 `speech.analyze`、`depth.frame-sequence`、生成类模型可用于真实付费抽检。
4. **费用与留存无法核对**：capabilities 未返回单价/计费/留存策略；TTS 已返回字符计量（15/29），文本与 OCR 返回 tokens，但文件/实时转写 `usage=null`；未获取账单或留存配置，不能确认费用口径与留存期限。
5. **缓存失效与模型切换未在真实目录验证**：`policyFingerprint` 未接入业务 API，远端仅验证 TTS 配置版本从 1 修正到 2 后新任务使用新配置，未执行完整回退、授权撤销或音色切换；仅有幂等 409 与离线生命周期/包级测试。
6. **三工作台分台证据不足**：本票仅在单一远端测试命名空间做接口级抽检；未对三个工作台逐台页面、人工交互和分台漏报/误报做浏览器/人工复核；本票无 UI 改动，故无页面截图。
7. **OCR 与前 3 轮空结果差异待核**：现场 canvas 图 3 次 `lines=[]` 与 ENG-ENV 样片成功并存，需后续固定字体/尺寸样片复核，不能据此给一般 OCR 质量结论；`unconfirmedRanges`/`finalPackage` 语义需上游确认。

## 9. 证据文件

- `evidence/QA-AI.md`：本文件。
- `evidence/QA-AI/real-spotcheck-20261225.json`：真实中台 capabilities/文本/TTS 缺陷/OCR/文件转写/实时转写及前置尝试；已脱敏，无密钥、JWT、签名 URL。
- `evidence/QA-AI/tts-recheck-20261225.json`：TTS 档案修正并发布配置版本 2 后的真实复测（成功合成、归档下载校验、幂等冲突与未授权音色拒绝）；已脱敏，无密钥、JWT、签名 URL。
- `evidence/QA-AI/speech-matrix-20261225.json`：本地离线合成矩阵（实际输出与本地函数延迟）；不冒充人工复核或网络延迟。
- `evidence/QA-AI/tts-synthetic-eng-env.mp3`、`evidence/QA-AI/ocr-synthetic-eng-env.png`：ENG-ENV 留存合成样本副本（非真人/非私人素材）。

本轮未修改任何源码、共享文档、其他票或 `references/`；仅本票证据与工单记录待本地提交，不 push。

## 10. 本轮增量：业务结果缓存 policyFingerprint 接入（`work/qa-ai-r2`，2026-12-25）

> §1–§9 为历史基线与真实抽检记录，原样保留。§5、§8 中“`policyFingerprint` 未接入业务 API / 业务缓存链路”的代码边界是本轮之前的状态；本轮在独立工作树 `work/qa-ai-r2`（分支 `work/qa-ai-r2`，基线 `c42521dc`）完成本地接入与模拟/离线验证，未执行真实远端模型/音色/授权切换，真实 COS、Seedance、人工听感与费用留存等外部缺口仍未闭合。本票继续 `in-progress`，6 条验收项均未勾选。

### 10.1 分支、提交与边界

- 工作树：`/Users/tongchong/Desktop/worktrees/optisensus/qa-ai-r2`；分支 `work/qa-ai-r2`；基线 `c42521dc`。
- 失败测试证据：`48a460e3`（业务缓存策略指纹失败测试）、`a5ffc55`（JM 语速分析模型配置/授权预检失败测试）。
- 最小实现：`58eb1687`（业务缓存 `policyFingerprint` 接入与 JM pace 语速分析策略预检；含测试基座默认语音能力 profile 种子）。
- 仅写当前工作树；未 push、未部署、未改远端、未改 `references/`、未改供应商适配器/中台源码/契约版本；未使用真实 COS、生产凭据、私人素材或付费任务。
- 本轮为离线/本地模拟器验证，无 UI 改动，未产生可截图页面。

### 10.2 只读审计与缓存接入关系

| 业务链路 | 既有权威键/缓存 | 实际影响结果的策略 | 本轮接入与复用 |
| --- | --- | --- | --- |
| 图书语音时间轴 CAS | `book-creation-cas.ts` 的 `casKeyOf('timeline:v2', parts)` 与原子 CAS；原键含 bookId/draftId/audio 版本、sha256、byteSize | 作用域（用户/工作台/命名空间/项目/角色/写权限）、book/draft、音频版本与摘要、`speech.transcribe` 档案 key/configVersion/modelId/参数 schema、请求参数、MP-006 0.4.0 时间粒度、时间轴 schema 1.0、授权状态/到期与配方 | 复用 `casKeyOf`/原子 CAS 与损坏回源逻辑，key 追加 `bookTimelinePolicyFingerprint`；每次锁定前先查 capability 并校验 available/authorized/有效期，撤销或过期不读旧缓存，不转自托管；损坏时间轴回源重建且保留正式文件 |
| 图书成片 CAS | `book-studio-film-cache.ts` 复用 `casKeyOf('film:v2', parts)`，原键含 `contentDigest` | 作用域、audio 版本/摘要/字节/类型、脚本与配音 `contentDigest`、渲染尺寸/帧率、配色与配方、写权限边界 | 复用原 `contentDigest` 与 CAS，key 追加 `bookFilmPolicyFingerprint`；缓存命中前校验摘要/策略，损坏回源重建；不删除缓存根目录其他正式对象 |
| 素材预览缓存 | `asset-preview-cache.ts` 的 `PreviewCacheStore`、`previewScopeHash`、`previewIdempotencyKey` | 作用域（工作台/projectId 纳入 v2 scope hash）、源素材版本与 sha256/byteSize、预览配方（box 1280x720/max fps30/`sourceProbe` 推导 recipeId）、MP-003 V3 契约时间粒度、授权边界与成员写权限 | 复用 `PreviewCacheStore` 路径与幂等键机制；entry 增加 `sourceVersionId`/`policyFingerprint`/`idempotencyGeneration`；命中前重算配方与策略，篡改/损坏/策略变化回源重建，清理只作用于对应作用域；跨项目同摘要不串缓存 |
| JM 尾帧缓存 | `JmTailFrameCache`、`isTailCacheValid`、`tailFrameIdempotencyKey`（`jm-tail-<32hex>`） | 作用域（用户/命名空间/工作台/项目）、首段版本/sha/字节/尺寸/类型、MP-003 契约帧选择/PNG 输出/最大字节、时间粒度、授权边界、缓存 schema | 复用原缓存校验与幂等键格式；cache 增可选 `policyFingerprint`，新提取写入并由 `isTailCacheValid` 严格匹配；旧缓存无指纹按失效处理，幂等键纳入策略避免跨策略撞旧 execution；读取授权继续由平台授权与成员角色校验 |
| JM 服装提取缓存 | `reference-policy-base.ts` 的 `wardrobeCacheKey`（保持 `wardrobe-v1-<64hex>`） | 作用域（含 workbench）、源 sha/尺寸、裁剪版本、输出尺寸、MP-003 契约、授权边界与配方 | 复用 `wardrobeCacheKey`，将 workbench 与 `wardrobePolicyFingerprint` 纳入哈希材料，保持版本前缀与同摘要新版本命中语义；缓存校验继续验证归属/授权 |
| JM 语速分析（`speech.analyze`） | `pace.ops.ts` 复用 `paceIdempotencyKey` 与平台幂等回放 | 作用域、音色版本/sha/字节/类型、`speech.analyze` 档案 key/configVersion/modelId/参数 schema/请求参数、静音与归一化参数、MP-006 0.4.0 时间粒度、授权状态/有效期、配方 | 新增 `jm/pace-policy.ts`；提交/读取授权前先查 `analysis-default` capability 并校验授权，策略指纹追加到幂等键（截 16 hex 保证 ≤128）；模型配置变化产生新键和新分析，授权撤销返回 403 且不提交，恢复后重新校验 |
| Popost 语音合成 | 平台 `speech.synthesize` 幂等键 | 作用域、文本摘要/长度、`speech.synthesize` 档案 key/configVersion/modelId/参数 schema/请求参数、音色、MP-006 0.4.0 时间粒度、授权状态、配方 | 复用平台幂等键并追加策略摘要（32 hex）；合成前预检 capability、授权有效期与 `voice` enum，音色/参数变化产生新键，撤销直接 403 `POPOST_VOICE_UNAVAILABLE` 且不提交旧结果、不替换系统语音 |

敏感字段边界：`policyFingerprintOf` 使用递归排序键的 canonical JSON 与 SHA-256 域分离前缀，明确拒绝 `secret/credential/password/token/apiKey/authorization/signed/signature/privateKey/cookie` 等敏感键（仅允许显式 `authorizationBoundary`）；指纹与错误不输出明文凭据；所有策略只纳入摘要、版本、参数与授权状态，不纳入 URL、JWT、密钥或签名。测试断言响应不含敏感标记。

其他模型/语音入口只读核对结果：JM 转写（`jm/transcription.ops.ts`）与 JM 分段复核（`jm/segment-review-evaluate.ts`）已有 capability/授权预检并使用随机 UUID 幂等键，非确定性结果回放；编辑停顿（`editor-pause-platform.service.ts`）与重制计划（`remake-plan/analysis.service.ts`、`platform.service.ts`）使用随机 UUID 幂等键、无本地结果缓存，本轮为保持其他工作台行为未改；`script-video` 以任务表状态与确定性幂等键持久化任务（键含作用域/稿本/版本/类型/条目/attempt/profileKey），无应用级结果缓存，本轮未改其行为；`depth`/`image-workflows`/`book-creation-free` 为持久化任务/执行幂等记录，不是本轮结果缓存接入范围。`packages/storage-driver` 仅有作用域 `policyFingerprint` 字段与 `projectScopeDigest`（Worker 只读磁盘缓存），不计算业务策略且 API 不依赖该包，本轮保留 API 各自权威缓存键。

### 10.3 本机测试与门禁结果

失败测试证据（先红）：

- `48a460e3` 时 `qa-policy-book-timeline-http`：2 失败（模型配置变化、授权撤销）、1 通过（损坏回源）；`qa-policy-preview`：2 失败（跨项目隔离、配方篡改/损坏）、1 通过（成员降级回归）；`qa-policy-jm-http`：1 失败（尾帧隔离/降权）、1 通过（服装基线）；`qa-policy-popost-http`：2 失败（模型配置变化、授权撤销）、1 通过（音色/参数变化）；领域策略/键测试在实现前因 API/行为缺失失败。
- `a5ffc55` 时 `jm-005-segmentation-http`：6 通过、2 失败（语速分析模型配置变化后复用旧幂等键；授权撤销返回 200 而非 403）。

实现后（最终构建 `pnpm --filter @optisensus/api build` 通过）：

| 命令/测试集 | 结果 |
| --- | --- |
| `qa-policy-fingerprint` + `qa-policy-keys` + `qa-policy-book-film` | 10/10 通过，179 ms |
| `qa-policy-book-timeline-http` + `qa-policy-preview` + `qa-policy-jm-http` + `qa-policy-popost-http` | 11/11 通过，49.7 s |
| `jm-005-segmentation-http`（含新增模型配置变化/授权撤销 2 项） | 8/8 通过，10.5 s |
| 图书/批量回归 16 文件（book-studio-domain/creation/creation-free/book-http/pdft/http、creation-*、batch-*、render） | 37/37 通过，500.2 s |
| 预览/画框/波普回归 8 文件（preview-domain/policy/preview-http、canvas-frame-domain/http、popost-domain/http/license-http） | 40/40 通过，70.7 s |
| JM 回归 7 文件（jm-006、jm-007、jm-008 领域与 HTTP、jm-010-generation-http） | 56/56 通过，56.1 s |
| JM 领域回归（jm-005-pace-domain、jm-005-segmentation-domain、jm-narration-domain） | 20/20 通过，155 ms |
| `pnpm check` | 通过：JS/TS 3399、Python 10、TS 7.0.2；格式/Lint/类型/契约/边界检查通过 |
| `pnpm architecture --fitness` | 退出码 1：架构测试 28/28 通过，但 `newDebt=1`，唯一问题为基线已存在的 `contracts/mp-005/contract.test.mts` `max-lines`（401 行）；该文件与基线 `c42521dc` 内容一致（SHA-256 相同），本轮未修改，也未放宽基线或配置；重复片段对 1974、新增重复率 2.28%、可维护性提醒 1 |
| `pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform` | 通过：MP-002 0.1.0、MP-003 0.1.0、MP-003-V2 0.2.0、MP-003-V3 0.3.0、MP-005 0.6.0、MP-006 0.4.0 两仓一致 |
| `git diff --check` | 通过（提交前执行，退出码 0） |

### 10.4 本轮首败与修复补充

1. 预览损坏缓存重建首跑返回 502 `PLATFORM_REQUEST_FAILED`：新建 entry 重置 attempt 后用同策略旧幂等键，与平台已存 execution 请求摘要冲突；增加随机 `idempotencyGeneration` 并纳入 `previewIdempotencyKey`，仅新尝试使用新键，旧发现重试语义保留。
2. JM 尾帧成员提取首跑 `IDEMPOTENCY_CONFLICT`：新成员策略变化但旧尾帧幂等键仅含任务/版本/源摘要；将策略指纹纳入 `tailFrameIdempotencyKey`（保持 `jm-tail-*` 格式）后通过。
3. 初版 JM 语速模型变化测试因“先成功后重试”自然触发测量锚点/任务版本变化而误绿，不能暴露旧幂等键回放；在模拟器增加“语音分析提交已落库后断开响应”测试支持，保持同一任务版本制造 `analysisId=null` 失败测量，再发布模型配置验证重试键必须变化；加强后两测试在实现前均为红，再转绿。
4. 架构可维护性初跑引入 7 项新债（`jm/types.ts` 超行、`policy-fingerprint` 复杂度、`book-studio-http-setup` 函数行数、`book-studio-platform.service` 行数/复杂度、`popost/speech.service` 复杂度、`tail-frame.ops` 复杂度），已通过拆分 `jm/tail-frame-types.ts`、`book-studio-capability.ts`、`jm/pace-policy.ts` 与局部函数降复杂度消除；剩余唯一基线 `contracts/mp-005/contract.test.mts` 问题未动。

### 10.5 仍阻断的外部项与 QA-FINAL 判断

代码层面的四类业务结果缓存（图书时间轴/成片、素材预览、JM 尾帧/服装）及 JM 语速分析/ Popost 语音确定性幂等入口已在本机模拟/离线测试中接入并验证；但以下外部证据仍缺，**不能进入 QA-FINAL**，本票保持 `in-progress`、6 条验收项不勾选：

1. 人工听感评分、预先固定质量指标/容差、具名复核人缺失；无原版授权样片与原版回放对照。
2. 真实远端模型目录切换、音色切换、授权撤销/过期后的业务缓存重新校验未执行（本轮仅本地模拟器；历史真实抽检的 TTS 配置版本 1→2 修复记录保留在 §3.2）。
3. 真实 COS 未联调（平台为本地模拟存储）；Seedance 及真实付费生成授权/档案缺失，未调用。
4. 真实费用口径、计量与留存期限未完整暴露，无法核对账单与留存。
5. 三工作台逐台人工交互/漏报误报复核缺失；OCR 前 3 轮空结果差异、实时转写 `unconfirmedRanges`/`finalPackage` 语义仍待后续确认。
6. 本轮无 UI 改动，无截图；上述外部项需主线程另行取得授权并留存证据后再更新验收结论。

### 10.6 主仓合并后补强：尾帧视图策略版本

- **背景**：合并复核发现 `tailFrameView` 在未传期望指纹时仍会把缺少 `policyFingerprint` 的旧尾帧缓存标成 `cache_ready=true`，与提取、生成和读取授权路径的严格校验不一致。
- **修复**：尾帧缓存写入 `policyVersion=1`，`isTailCacheValid` 统一要求当前版本与有效 64 位策略指纹；`tailFrameView` 及所有严格提取路径因此不会把旧缓存展示为可用。
- **复跑**：`qa-policy-keys` 与 `jm-006-prompts-domain` 15/15 通过；`qa-policy-jm-http` 与 `jm-010-generation-http` 16/16 通过；`pnpm --filter @optisensus/api build` 通过。
- **结果**：本地代码缺口进一步收窄；§10.5 所列外部阻断项保持不变，QA-AI 仍为 `in-progress`。

## QA-AI 追加离线复核（2026-12-27 UTC）

[完整请求、复现脚本、来源与指纹](QA-AI/prompt-parity-audit-20261227.md#追加核验--12-月-27-日-utc)。业务基线 b6b26f3a、中台 b1dc0579。独立回环核对 IC-017 横屏与 CY-011 普通选题的业务出站消息、合成工具历史及两种 ASR 输入，5 份正文指纹复跑一致。中台 8 文件 82/82 通过。业务 12 文件两轮 56/59，JM-004 三例在只读及可执行查询连续消耗模拟步骤后读到后续阶段，保留首败。新增 qa-ai-file-asr 通过，另存非空热词红例。

JM-004 按历史只声明语言的档案提交热词和 small，业务回显两项但仅语言出站。百炼聊天探针未带出 temperature、max_tokens，CY-011 原调研限定提示与强制绑定待确认。历史模型与视频适配器均有版本差异。仅离线合成，未实调或增加费用，六项继续待验。仅 API 和适配器，无页面截图。

### JM-004 提示词、热词与识别模式映射复核（2026-12-27 UTC）

原版基线为 `references/即梦自动生成工作台/app/transcription.py:19–25,42–48`。模式仅 `small`/`medium`，默认 `medium`；热词 trim 后上限 600 字，按 `[,，;；、\n]+` 拆分去重、最多 60 个并以中文逗号连接。原版固定 `initial_prompt` 为“大家好，今天和大家聊一聊。”，热词非空时追加“可能出现的词语：<热词>。”，同时设置原始 `hotwords`。新版保留原始 `keywords` 档案通道；档案仅声明 `hints` 时映射为“可能出现的词语：<热词>”，仅声明 `prompt` 时按原版初始提示写入，同时声明时两通道均写。原版 Whisper 解码参数 `language='zh'`、`beam_size=5`、`temperature=0.0`、`vad_filter=True` 及 20 秒切块尚未映射到百炼文件转写，继续列为适配差异。

只读回环探针在本地假服务器上调用 `BailianModelProviderAdapter`，未真实外联或产生费用。`hints` 与 `prompt` 各自 400 Unicode 码点通过、401 码点被拒；两者同时存在时均以 `input_text` 发送；`keywords`、`transcribeModel`、空 `hints` 被该适配器拒绝；仅 `language='zh'` 的请求可通过且不含 `input_text`。

本轮修复 3 个缺口，均在允许写入范围内：

1. `apps/api/src/jm/transcription-policy.ts` 与 `apps/web/lib/jm-transcription-form.ts` 对映射后的 `hints`/`prompt` 按 `Array.from(value).length` 检查 400 码点，超限在业务提交前返回参数错误；原始 `keywords` 通道仍保留 600 字上限。`qa-ai-file-asr` 验证 400 码点受理、401 码点 400 拒绝且模拟平台 0 次转写请求；Web 单测覆盖补充平面字符计数及 `hints` 392/393、`prompt` 400/401 边界。
2. 空热词时删除客户端自填 `hints` 并交由档案默认值规范化，不再允许绕过映射直接透传；不支持热词的档案拒绝非空热词。仅允许 `small` 的模式枚举按档案拒绝默认 `medium`，显式 `small` 才能提交。
3. Web 与 API 对齐模式枚举的缺省值、允许范围及 `minLength`/`maxLength` 语义。`TranscriptionOptions.tsx` 区分“档案未声明模式参数”与“声明了但不含 `small`/`medium`”，并显示热词映射通道和 400 码点说明。

验证结果：

| 命令 / 检查 | 结果 |
| --- | --- |
| `pnpm --filter @optisensus/api build` | 通过；首次先跑 API 单测时因 `dist` 未重建出现 2 项新断言失败，重建后复跑全绿 |
| `pnpm --filter @optisensus/web typecheck`、`pnpm --filter @optisensus/web build` | 通过 |
| Oxlint（type-aware）与 Oxfmt 定向 6 个允许的代码/测试文件 | 通过 |
| `node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/qa-ai-file-asr.test.mts apps/api/test/jm-transcription-policy.test.mts apps/web/test/jm-transcription-model.test.mts` | 17/17 通过 |
| 扩展 JM-004 回归（增加 `jm-transcription-http`、`jm-transcription-domain`、`jm-004-recovery-http`） | 32/35 通过；3 项失败均为已登记的旧模拟器读进度顺序问题，位于 `support/jm-004-transcription-happy.mts:198`、`support/jm-004-transcription-recovery.mts:108,239`，无新增失败 |
| `node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/qa-jmtext-boundary.test.mts apps/api/test/jm-004-lookup-http.test.mts` | 13/13 通过 |
| 浏览器页面实测（本地合成档案 `speech-hints-no-mode`） | 模式下拉禁用并提示未声明模式；热词说明显示 `hints` 映射与单条 400 码点上限；外联拦截 0 项；截图 `/tmp/qa-ai-ui-evidence/transcription-options.png` |
| `git diff --check` | 通过 |
| 全仓 `pnpm check` | 被本票范围外并行改动阻断：`apps/api/src/hypit-remake/{canvas,gateway}.ts`、`platform-gateway.service.ts` 格式问题及 hypit UI 4 条 lint；未修改这些文件或放宽规则 |

仍缺证据与外部阻断：本轮只有本地中台回环，未调用真实供应商；原版 Whisper 解码参数与 20 秒切块无法直接映射到百炼文件转写；仅声明 `hints` 或仅声明 `prompt` 的档案无法同时复现原版 `initial_prompt` + `hotwords` 双通道，且新版 `hints` 带“可能出现的词语：”前缀而原版 `hotwords` 为原始关键词，需 JM/MP-006 负责人确认适配；MP-005 契约 README 未写明百炼单条 400 码点限制，该限制来自适配器实现与回环实测。QA-AI 原有阻断仍在，包括人工听感与原版授权样片、真实模型/音色切换、真实 COS、Seedance/真实付费授权、真实费用与留存、三工作台人工交互/OCR/实时终稿语义。QA-AI 保持 `in-progress`，6 项验收均未勾选，本轮未提交或推送。

### JM-004 模式过滤与百炼适配器复核（2026-12-27 UTC）

在 feature/sunwentong 当前工作树按 pstack 的 principle-fix-root-causes 复现。首轮纯函数 7/8，maxLength=4 仍列出 small、medium。Playwright 首轮 0/1，上传合成视频后该档案的模式框仍可选。现由 transcriptionModeError 统一校验枚举与长度。声明模式但没有合法选项时，初值为空，模式框与提交按钮禁用；未声明模式时保留档案默认行为。maxLength=5 初选 small，minLength=6 初选 medium。切换至无热词能力的档案后可清空原热词。[实测截图](QA-AI/jm-004-mode.png)

- `node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/qa-ai-file-asr.test.mts apps/api/test/jm-transcription-policy.test.mts apps/web/test/jm-transcription-model.test.mts apps/web/test/web-test-registry.test.mts` 通过 20/20。通用 small 载荷使用 mock 供应商，仅核对业务响应与模拟中台收到的参数。
- `pnpm --filter @optisensus/web exec playwright test -c playwright.config.mts qa-ai-transcription.spec.mts --global-timeout=180000 --output=/tmp/qa-ai-mode-ui` 通过 1/1，外联拦截记录为空。
- Web typecheck 初次报字段可能为空，提取 modeField 后 `pnpm --filter @optisensus/web typecheck` 与 `pnpm --filter @optisensus/web build` 通过，6 个代码及测试文件 Oxlint --type-aware、Oxfmt 和 git diff --check 通过。

中台 b1dc0579 的 platform/api/src/models/bailian-speech.ts 第 256、329 行限定参数。只读调用本地已构建的 invokeBailianSpeech，读取合成音频时主动停止。transcribeModel 与 keywords 均在读取前 rejected，hints 与 prompt 各进入读取一次。以下从业务仓根目录复跑，退出码 0。

```sh
node --input-type=module <<'JS'
import {invokeBailianSpeech} from '../tc-agent-runtime/platform/api/dist/models/bailian-speech.js'
import assert from 'node:assert/strict'
for (const parameters of [{transcribeModel:'small'}, {keywords:'甲'}, {hints:'甲'}, {prompt:'甲'}]){
 let reads=0
 await assert.rejects(invokeBailianSpeech({providerOptions:{endpoint:'https://example.invalid'},input:{assetVersionId:'ver-1',format:'wav',sampleRate:16000}, parameters,readVersionBytes:async()=>{reads++;throw Error('stop before network')}}),{kind:'rejected'})
 console.log(parameters, reads)
 assert.equal(reads,parameters.hints||parameters.prompt?1:0)
}
JS
```

本轮仅离线验证，真实供应商接收、原版 Whisper 参数及热词双通道差异与前述外部缺口仍待核验。QA-AI 保持 in-progress。

## 并行收口复验 · 2026-12-27 UTC

[业务请求、原版依据、供应商出口指纹与复跑脚本](QA-AI/business-loopback-20261227.md) · [JM-004 页面实测](QA-AI/jm-004-unicode.png)

当前工作树 feature/sunwentong，业务 b6b26f3a、中台 b1dc0579，保留并行修改。pstack 使用 principle-test-behavior-not-implementation 与 principle-fix-root-causes，从 API、表单与模拟订单复现。verify-optisensus 用于离线验收及失败复跑。

- 红测 0/4。600 个扩展汉字被 API 拒绝，Web 计为 1200 字，空热词未预检默认 hints，空白提示返回 202。修复原始输入计数、规范化后的空白提示及 Web 默认值校验，档案独立 minLength/maxLength 仍按其契约。双提示映射前先拒绝空白默认值且发单 0 次，合法输入覆盖默认值后仅提交一次。浏览器上传合成样例，输入“合成词，𠀀，末字”显示 8 字和 3 项，外联记录为空。
- 定向 API/Web 29/29，追加终态保存恢复 1/1，扩展 54/54，IC-006 5/5，缓存指纹 3/3。独立旧套件 jm-transcription-http 2/5，happy:198、recovery:108,239 在 normalizing 处提前得到 transcribing、saving、transcribing。模拟器每次 GET 消费步骤的问题仍待范围负责人处理。终态测试单独验证保存、重开、失败和重试。
- doctor、API/Web build 和各自 typecheck、定向 Oxlint --type-aware 与 Oxfmt 通过。affected --plan 选择 full。JM-004 新版行为 7/7。全仓 typecheck 和严格对照受范围外 apps/api/test/jm-happywan-profile.test.mts:179 TS2739 阻断，wardrobe.extraction 类型缺 platform_version_id 与 image_sha256。full 首次输入变动，第二次同时有该文件格式与类型问题，第三次仍报类型错误。运行记录位于 .cache/verify/，full 依次为 eabda14c3a0149938c591f8c6730b2ad、64ffaf4fa1b84bc0a575b1416f98f649、6eea327f7683463d935c5543df8ed4e4，feature JM-004 为 623056e8e7844a24945ba82f82e38e9d、7b22e208db1d4f34a74ce556fec2bf15。
- 仅离线合成与历史证据复核。IC-006 采样、IC-010 工具及截断、CY-011 输出限制和研究选题、JM-004 解码与热词通道、同版真实受理和计量仍待签收。工单保持 in-progress。

```sh
pnpm run doctor
pnpm --filter @optisensus/api build
pnpm --filter @optisensus/web build
pnpm --filter @optisensus/api typecheck
pnpm --filter @optisensus/web typecheck
node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/{jm-transcription-policy,qa-ai-file-asr}.test.mts apps/web/test/jm-transcription-model.test.mts
node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/{qa-ictext-context,qa-ica-history,qa-booktext-ideas,qa-edittext-gateway,qa-policy-book-timeline-http,qa-policy-popost-http,qa-jmtext-boundary,jm-004-recovery-http,jm-004-lookup-http,qa-spjm-recovery-http,qa-jmbill-receipt}.test.mts
node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/{qa-icw-planning,qa-policy-fingerprint,jm-transcription-http}.test.mts
pnpm exec oxlint --type-aware apps/api/src/jm/transcription-{parameters,policy}.ts apps/web/lib/jm-transcription-form.ts apps/api/test/{jm-transcription-policy,qa-ai-file-asr}.test.mts apps/web/test/jm-transcription-model.test.mts
pnpm exec oxfmt --check apps/api/src/jm/transcription-{parameters,policy}.ts apps/web/lib/jm-transcription-form.ts apps/api/test/{jm-transcription-policy,qa-ai-file-asr}.test.mts apps/web/test/jm-transcription-model.test.mts
node tools/dev/behavior.mts JM-004
pnpm typecheck
pnpm affected --plan
pnpm verify full --json
pnpm verify feature JM-004 --json
```

## IC/CY 百炼出口修复 · 2026-12-27 UTC

业务仓 feature/sunwentong b6b26f3a、中台 b1dc0579，均含本地并行改动。沿用 [首轮原文与差异](QA-AI/business-loopback-20261227.md)。pstack 按可观察行为、根因和边界校验处理，real-world-testing 用于 HTTP 回环。中台已有 service.ts、invocation-state.test.ts 修改，本轮避开。未发现同文件写入冲突。

| 场景 | 首败 | 修复与复验 |
|---|---|---|
| IC-006 创意工作流 | workflow_agent.go:51–64 的 0.2 在同步和 SSE 请求均缺失 | 百炼聊天请求仅提取有限数值 temperature，专用词和空设置回退均实收 0.2，保留消息原文 |
| IC-010 工具轮次 | canvas-agent.ts:285–299,659–686 要求的 auto、工具 name、无正文的 null 序列化有差异。缺 text 的读取回执在业务入口 422，空字符串对照 200 | 显式 historyRange 并声明工具时发送 tool_choice=auto、name 与 tool_call_id，工具调用的空正文转 null。普通无工具历史保留既有协议。中台纯工具回复正文规范为空字符串，业务兼容旧回执缺正文，调用结构和重复 ID 仍校验。两种回执均可继续下一轮，重放仅保存一份提案 |
| IC-010 / CY-011 未完成输出 | canvas-agent.ts:372、planner.py:339–348。同步与 SSE 的 length、max_tokens、content_filter 和纯空白共 8 项误判成功 | 明确失败返回 failed，保留请求号和用量，后续 usage、[DONE] 不覆盖失败。有效纯工具回执可通过，普通断流仍为 interrupted。结构化响应及失败不写选题的既有回归通过 |
| CY-011 调研选题 | book_studio.py:416–427,454–479,495。现有选题 POST 拒绝轮次参数，首败 400 | 既有 /ideas 在 mode=ai 下接受可选 researchRun，沿用原版 16 位小写十六进制。先按本书已登记记录的 researchRun 过滤再取最近十条。未知轮次 422 且无送单，拒绝客户端传入引用集合。按原版调研系统词 SHA-256 f66dd46dbf8bcdbf4f6a8465e7d47d607db8af5a86c0d6d85418165f4df4aa1f 验证。任一条漏绑或混入别轮 ID 整批拒绝，合法三条保存轮次和对标 ID，重启后复读一致。普通 AI 选题和本地基础稿回归通过 |

中台出口首轮按场景分组 7 项失败，拆开同步与流式后 11/11 复现。复测中台 5 文件 56/56，业务 IC 29/29、CY 17/17。另取业务合成请求 6 份，以两个独立进程传递 messages、parameters、purpose，在本机 127.0.0.1 捕获 9 个 HTTP 请求。按原有授权工具和合成模型 qa-text 比较，完整请求差异 0。以下 SHA-256 为观测记录，原版预期保留。

| 出口 | 次数 | UTF-8 SHA-256 |
|---|---:|---|
| IC-010 首轮 | 1 | b94bd956bdf493409ff5c6bceaa896440640c78e1c7fbeaa114ceba21f4b6269 |
| IC-010 续轮三种终止 | 3 | bebd3993774f97872f724d4c30c3c996e974175cc28a41766db7f158e7ad7be8 |
| CY-011 普通选题截断、空白 | 2 | c7d084e80410a7c092b8b1ecfce1dd0812bd44336521f9fc8d68b0db03a92cd2 |
| CY-011 本轮对标 | 1 | 625cbc54cd18cad19bff6f689ad79252a6fa6103a45e0237bd72709e7a33b003 |
| IC-006 专用词 | 1 | 0a9f6158ab820af5e458495d5c3fd2b4a884f539d65509b631e233b028033ef2 |
| IC-006 短回退 | 1 | 8da8378260bd20de4c9c1bbb275dd17275b0ede1ae47a167c0bcc862a5a364db |

业务 API 首次构建遇 hypit 并行类型错误，复跑 build、API typecheck 通过。中台 API typecheck、模块边界检查及 13/13 边界测试通过。两仓定向 Oxlint --type-aware、Oxfmt、git diff --check 通过。业务架构首轮本次 4 项函数长度或复杂度问题已修复，复跑边界通过，仍有 11 项范围外告警，含 MP-003、task、hypit 和上轮 qa-ai-file-asr.test.mts:310。根 typecheck 在 mp003-v31-contract.test.mts 和 tasks-policy-http.test.mts 失败。全仓 verify 记录 .cache/verify/bb7b521d088d49c2beae5b9a38afeac1/run.log，另有 task 格式、MP-003 和 JM-008 未使用类型。JM 本轮只读。真实调用 0 次。线上受理、真实用量、独立调研采集和页面触发仍待核验。旧回环脚本含修复前成功回执读取逻辑，仅用于追溯首败。

```sh
# Optisensus
pnpm --filter @optisensus/api build
pnpm --filter @optisensus/api typecheck
node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/{ic-010-parity,qa-ictext-context,qa-ica-history,qa-icw-planning,ic-006-parity-http}.test.mts
node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/{qa-booktext-references,qa-booktext-ideas,book-model-http,book-studio-domain}.test.mts
node_modules/.bin/oxlint --type-aware apps/api/src/{canvas-assistant-output,book-studio-ideas-{operations,references,support},books/studio-{policy,types}}.ts apps/api/test/{ic-010-parity,qa-booktext-references}.test.mts
node_modules/.bin/oxfmt --check apps/api/src/{canvas-assistant-output,book-studio-ideas-{operations,references,support},books/studio-{policy,types}}.ts apps/api/test/{ic-010-parity,qa-booktext-references}.test.mts
pnpm typecheck
pnpm architecture
pnpm verify full --json
# tc-agent-runtime
pnpm --filter @tongchong/platform-api typecheck
node_modules/.bin/oxlint --type-aware platform/api/src/models/{bailian-provider,bailian-protocol.test,dialogue}.ts
node_modules/.bin/oxfmt --check platform/api/src/models/{bailian-provider,bailian-protocol.test,dialogue}.ts
node --test --test-timeout=60000 platform/scripts/boundary.test.mjs
node --input-type=module -e "import {checkPlatformBoundaries} from './platform/scripts/boundary.mjs'; const failures=await checkPlatformBoundaries('platform'); console.log(failures); process.exitCode=Number(failures.length>0)"
# tc-agent-runtime/platform/api
../../node_modules/.bin/vitest run --no-cache --maxWorkers=1 --testTimeout=15000 src/models-l.test.ts src/models/{bailian-protocol,bailian-provider,bailian-vision,provider-sse}.test.ts
```

## JM-004 百炼文件转写复验（2026-12-27 UTC）

业务 b6b26f3a、中台 b1dc0579 当前工作树。按 pstack 的行为测试、根因和边界原则及两仓验收技能，只读核对原版。本文更新此前单 user 混排提示与音频的出口记录。原版预期、上轮回环和真实历史样本保留。签收仍阻断。

### 依据和适用范围

- JM 原版 `references/即梦自动生成工作台/app/transcription.py:8–75`，`core.py:334–357`，`transcript_punctuation.py:56–78`，`punctuation_model.py`。另两条 `speech_review.py:118,136` 属复核。CY 原版 `CY-Studio/app/book_audio.py:16–17` 有词时取前 150 字、禁跨段、beam 4，无词 beam 5，技能 `skills/talking-head-shotcraft/scripts/pipeline.py:69` 支持自动或所选语言。IC `InfiniteCanvas/portable/desktop/popost/analyze.py:362` 是音频 VAD，160/250/60 ms 不适用于 JM。
- BoomAI `server/src/modules/commerce/commerce-asr-provider.ts:231–265` 用独立 user 上下文和末条 user 音频、zh、句终、声道 0、全文与词定稿检查。其 Fun-ASR 文件 URL 异步链另算。只读 heirloom-lite 722fc34e3 的 `apps/worker/src/transcription/asr-hotwords.ts:54–85`、`tencent-asr.provider.ts:84–109,233–261`，腾讯按词取最大权重、HotwordList、句级毫秒、任务号查单。豆包使用上下文。均不能推导百炼默认权重。
- [百炼同步 Qwen-Audio-ASR HTTP](https://help.aliyun.com/zh/model-studio/qwen-audio-asr-http-api) 与[即时热词及上下文限制](https://help.aliyun.com/zh/model-studio/improve-asr-accuracy)，仅核对 qwen-audio-3.0/3.1-asr-flash。业务 `transcription.ops.ts` 解析档案、保存参数和指纹，MP-006 `speech/service.ts:351–396` 交标准化音频和参数，MP-005 `models/bailian-speech.ts` 校验后 POST multimodal-generation，SSE disable。按已知版本、摘要、字节数和媒体类型读取 WAV，供应商仅见 Data URI。真实档案、地域、受理、识别质量及计量待最小授权验证。

### 逐项对照

| 项目 | 原版 | 当前出口及影响 | 可行选项与签收 |
| --- | --- | --- | --- |
| 引擎和模式 | faster-whisper medium 默认，可选 small | 百炼档案指定模型。medium 是兼容选项，未声明 small 时拒绝，不能保证速度精度一致 | 保留 Whisper 路径或批准云模型分档，阻断 |
| 执行、缓存 | CPU、int8、4 线程，核验 revision 和四个模型文件 | 云端无这些控制。请求及档案指纹用于恢复，档案变更后只查原单，无法固定云权重缓存 | 固定本地快照或按服务版本回归，阻断 |
| task | transcribe | 文件识别路径，返回文字 | 离线路由已核，真实效果待验 |
| language | 固定 zh | 已声明语言字段无值时补 zh，显式值及档案默认保留。language、languageHints、language_hints 转数组，冲突或超过 4 项拒绝。缺字段时自动识别，提示也非强制语种 | 发布仅 zh 档案或批准多语种差异，阻断 |
| 音频 | 16 kHz 样本计时 | 标准化 WAV 单声道，sample_rate 为实际采样率字符串。冲突拒绝 | 复用原资产授权，待验实际转码 |
| beam_size | 5 | 同步协议无对应控制，候选排序可能不同 | 保留原解码或批准差异，阻断 |
| temperature | 0.0 | 同步协议无对应控制，重复性待验 | 同音频重复比对或保留原引擎，阻断 |
| vad_filter | true | 无该开关，静音过滤由云端决定 | 原引擎或独立 VAD 回归，阻断 |
| min_silence_duration_ms | 500 | 无同义字段，停顿处分句可能不同 | 独立 VAD 对照，阻断 |
| speech_pad_ms | 400 | 无同义字段，首尾音可能变化 | 核对句尾与重叠边界或保留原引擎，阻断 |
| condition_on_previous_text | false | 未传历史，云端内部跨段条件不可控 | 保留原引擎或批准实测差异，阻断 |
| chunk_length | 20 秒解码窗 | 单音频单请求，现有适配器上限 300 秒，不能控制模型窗口 | 保留原解码，或另评长音频、拼接、幂等和计量，阻断 |
| initial_prompt | 大家好，今天和大家聊一聊。非空追加“可能出现的词语：合成词，末字。” | prompt 档案走独立 user/input_text，末条 user/input_audio。hints 仅为领域提示。最多 5 条，按同轮合计 400 码点拒绝超限。业务旧双提示逐条校验可通过，合计越限在中台拒绝 | 发布单 prompt 加独立词表档案，或批准缩短策略。缺字段和超限仍阻断 |
| hotwords | 空为 None，否则为中文逗号连接的词串，独立于 prompt。首尾清理后最多 600 码点，分隔去空、保序去重至多 60 词 | 声明 keywords 并显式指定 hotwordWeight 后才转 parameters.vocabulary。1–5 或 50，50 最多 50 词，非 ASCII 混合词最多 15 字符，纯 ASCII 最多 7 段。非法值或缺权重拒绝，空词无需权重。仅 hints/prompt 的旧档案仍只有上下文 | 权重 3 仅为合成样例。需决定权重、地域和档案发布或保留 Whisper。无创建词表请求，阻断 |
| word_timestamps | true，句首尾秒保留两位 | 百炼自带毫秒词句时间，3.0 依句终，3.1 校验 fixed。缺时间保留空值回听，未结束或单声道句文与全文不符拒收 | 核验真实音频边界与毫秒差，阻断 |
| 标点和简繁 | raw 逐句留存并繁转简，有 CT-Transformer ONNX 时去旧标点重排、保留前稿 | 中台词标点与繁简，JM 规则恢复、保留 raw 和 beforePunctuation，断句可异 | 同模型复刻或批准规则差异，阻断 |
| 重复和复核 | 保留重复台词，低概率词逐次记录，probability <0.55 | 保留台词和不同时间，低置信词在句内去重，仅有 confidence 时判断。fixed 只表示时间定稿 | 核验重复低置信词展示及缺值策略，阻断 |
| 句级复核 | avg_logprob <−0.65、no_speech_prob >0.6、compression_ratio >2.4 | 三项无同义回执，整句低把握、弱人声、疑似重复提示缺失 | 保存原引擎指标或另定复核标准，阻断 |
| 保存和恢复 | 空、乱码、至少 3 个 ﹔/﹕、句长 ≥12 秒且有效字数小于秒数时拒写 | 同步适配层先校验简体句及时间，异常走失败态。旧稿、版本与备份保留，成功重试再备份。缺时间无法判密度 | 合成回执通过，真实回听待验 |

### 首败和复测

- 先跑客户入口，缺权重 202 应为 400，语言别名缺省得到空对象，乱码回执 succeeded 应为 failed。中台首次 7 项失败，追加同轮长度及 3.1 未固定时间后 9/48 失败。原有百炼混排断言按官方协议和 BoomAI 独立消息顺序调整。Whisper 基线沿用原文。
- Web 合成表单 → 业务 HTTP → 捕获 1 个模拟语音订单 → 独立进程传该单参数给中台适配器 → 127.0.0.1 捕获 1 次 POST。另造 21 秒 16 kHz 单声道静音 WAV，完整 JSON 与预写期望一致，含默认 zh、原提示、两词各权重 3、音频全文。中间转码和计量未在该回环运行。零真实外呼。
- 业务 API/Web 60/60，另跑旧 jm-transcription-http 5/5，上轮 3 项进度失败本次未复现。提取密度判断后恢复 2/2，Web 夹具去除未用导出后 15/15。新版行为 7/7。中台 6 文件 88/88，平台边界 13/13、扫描 0 项。两仓相关包 typecheck、定向 oxlint --type-aware、oxfmt --check、git diff --check 通过。
- 业务 architecture 边界通过，命令因 task-dispatch.ts 和 tasks-policy-http.test.mts 可维护性失败。迁移报告 ddad82019702499586569c962544cf18 的 JM-004 matched 13、replayCount 0，整体 MP-004「权威未受理允许补交」差异。后续全仓 typecheck 及 feature cbd0f8d476d542eb87de80d2d35d476d 受 frame-jobs-recovery-http.test.mts:262–263 两个取消字段缺失阻断。full 58958237fe9f40e291d805f75f306561 受 MP-003、JM-008 的 Knip 未用导出阻断。无本轮同文件覆盖冲突。

```sh
pnpm --filter @optisensus/api build
node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/{qa-ai-file-asr,qa-ai-file-asr-recovery,jm-transcription-domain,jm-transcription-policy,qa-jmtext-boundary,jm-004-lookup-http,jm-004-recovery-http}.test.mts apps/web/test/jm-transcription-model.test.mts
node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/jm-transcription-http.test.mts
node tools/dev/behavior.mts JM-004
pnpm migration:gate JM-004
pnpm verify feature JM-004 --json
# tc-agent-runtime/platform/api
../../node_modules/.bin/vitest run --no-cache --maxWorkers=1 --testTimeout=15000 src/models/bailian-protocol.test.ts src/models/bailian-provider.test.ts src/speech/{mp006-transcript-defects,transcript,speech-normalization-recovery,http-common}.test.ts
```

**独立离线复验（20261227 UTC）**　[逐字差异、实测命令及回环复现](QA-AI/recheck-offline-20261227.md)。22 组片段一致，业务 121/121，页面 1/1，中台两组 77/77、91/91。JM-004 双提示合计 402 码点业务受理后被适配器拒绝，IC-010 手册和工具描述存在原版差异。采样与推理字段、Whisper 替代方案及同版真实联调仍待核。保持 in-progress，六项未签收。

## 当前版最小真实冒烟（2026-12-27 UTC）

**版本与范围**　中台 `platform-api 0.1.0`，提交 `14e58961e5d641120ead96d01159c7ba8fd421b1`，`releaseId=14e58961e5d6`，部署快照 `dirty=false`。按负责人授权，使用独立命名空间 `qa-ai-real-20261227` 和合成文本、合成语音、合成 OCR 图片，仅对已部署中台公开入口做最小真实调用。本次不修改仓库配置，也不替代业务页面、权限、恢复、容量或最终 QA-AI 签收。

**结果**　五类接口均实际通过。Chat `bailian/qwen-plus` 返回「QA-AI 20261227 线上连通正常」，tokens 31/19/50。TTS `qwen-audio-3.1-tts-flash` 返回 24kHz 单声道 MP3，68,251 字节、3.408 秒，下载摘要 `4dfb34b9…c30bf1` 与原产物一致。文件转写 `bailian/qwen-audio-3.0-asr-flash` 返回「这是一次合成语音测试。」，1 句、8 词、0 时间缺口。OCR `bailian/qwen-vl-ocr-2025-11-20` 识别「中台 OCR 测试」「OCR 2026」，tokens 419/86/505。实时 ASR 在修正验收客户端等待器后通过 `-002` 完成真实流式调用。

**实时 ASR 首败与复验**　首次 `-001` 已收到 HTTP 201、WebSocket 101 和合规 `ready/streaming`，失败来自验收客户端把 `{index,event}` 包装对象误判为事件，在发送 PCM 前主动关闭；服务端随即将同一会话置为 `interrupted / MODEL_STREAM_INTERRUPTED`，未确认平台缺陷。离线等待器红绿对照与单次尝试守卫通过，同一尝试日志再次调用会在请求前触发 `POST_ALREADY_ATTEMPTED`。随后使用新固定键 `qa-ai-real-20261227-realtime-002` 仅 POST 一次，实际发送 105,984 字节、5 个 PCM 分片，5 个 ack 均为 `replayed=false`，发送 end 后收到 `succeeded`，终稿「这是一次合成语音测试。」。编号为 transcription `srt_4a963b5f-994b-4fe0-b2e3-2bec6859af11`、invocation `05d80b2d-178a-4834-b44e-8f1cc5364e53`、usage `usage_88e3d004-e3a5-4e85-8e37-ea304cecfd93`。

**费用与时间戳边界**　五个成功接口的供应商费用均 `unknown`，不能据此声称免费或推定为 0。实时 ASR 供应商未返回 usage，记录保持 `unknown/0`、`provider_fee_micros quantity=null, source=unknown`；终稿缺少 `startMs`，平台保留 `null`，因此 `unconfirmedRanges=[{startMs:0,endMs:2208,firstSequence:1,lastSequence:5}]`。Chat 与 OCR 的 token 数、TTS 的字数和文件转写的本地规范化用量仍不替代供应商账单。

**调用与恢复核对**　文件转写初次只用 `speech.read` 轮询时作业停在 `normalizing`，随后仅对同一作业以 `speech.read speech.execute` 执行只读 GET 推进到 `succeeded`，没有再次 POST 或新增模型调用。实时 ASR `-001` 与 `-002` 各使用独立幂等键且数据库各 1 条，无自动重投。该次共 6 条模型调用、2 条实时会话，`-001` 为验收客户端中断，`-002` 成功。

**证据与缺口**　脱敏结果、产物和 SHA-256 清单归档在 [real-20261227](QA-AI/real-20261227/SUMMARY.md)，包含首次与修正后的实时 ASR 摘要及数据库只读对账。该轮只证明中台真实接口受理、取回、解析、保存和用量留存；业务 WebSocket 路由仍未接入，供应商实际费用、跨仓端到端业务页面、失败恢复与全部签收条件仍待验，QA-AI 保持 `in-progress`。

**Seedance 单次真实尝试**　同一已部署版本使用纯文本、9:16、480p、4 秒、开启水印、无音频、无参考的单次 `video.generate` 请求，只提交 1 次并只读查询 1 次。[脱敏记录](QA-AI/real-20261227/seedance-real-20261227.json)显示调用在 463 ms 内以 `MODEL_PROVIDER_REJECTED`、`retryable=false` 失败，`providerRequestId=null`，无输出、无用量，未创建可追踪供应商任务。遵守单次约束未重投，该结果只证明当前账号或凭据被供应商拒绝，不能作为 Seedance 受理、计费或业务验收证据。

## 9aee MediaKit 与 HappyWan 真实调用补充（2026-12-27 UTC）

**版本边界**　以下四条调用记录在 release `9aee77e81c74`（commit `9aee77e81c7470132814efce773a32d39d555ba4`，`dirty=false`），是本次取证时部署版本 `14e58961` 的祖先；`9aee` 到 `14e58961` 在模型目录内仅调整出站解析与相关测试，另有 COS、媒体执行器和 PostgreSQL 夹具等变更，MediaKit 与 HappyWan provider 未变。它们与前述 `14e58961` 的五类最小冒烟分属不同调用，不得混写版本。

**四条成功调用**

- MediaKit 深度 invocation `6e8029a2-1730-472d-ace5-4c2c40d314d3`：640×360、30 fps、90 帧 3 秒输入，取回 HEVC Main 10 640×360、90 帧 3 秒产物；`depth-flow.py` 回放 89/89、46 键、`netDxPx=-175.264`。
- MediaKit 人声分离 invocation `314d0a33-f82a-45b3-9399-1f08f4804436`：16 kHz 单声道 3 秒输入，取回 44.1 kHz 3 秒 voice/background 双轨；48 kHz 重采样后输入与 voice 相关 0.954663、与 background 相关 0.302575、双轨和与输入 0.999984。
- MediaKit VAD invocation `25e9d0e5-18c8-41ab-a319-cf718c4e7ead`：输出 `410–2240 ms`，`durationMs=3000`、`precisionMs=10`。
- HappyWan reference invocation `da508f28-fab5-4fac-9add-94b9fd873f91`：视频 `reference` 加音频 `audio_reference`，参数 `durationSec=2`、`watermark=true`、`generateAudio=false`、`omniReferenceTaskType=reference`；产物 H.264 480×854、24 fps、49 帧、实际 2.041667 秒，带 `AI Generated` 水印；回执 `durationMs=2000` 与实际媒体时长不同。

**计量与签收边界**　四条用量记录均为 `state=unknown`、`quantity=0`，`provider_fee_micros` 为 `null/unknown`，实际费用未知。实时 ASR 中台端已通过，但业务 WebSocket 路由仍未接入；MediaKit 与 HappyWan 只验证平台侧真实受理、取回和离线回放，不替代业务全链路、授权样片、费用和最终签收。证据见[实时/接口汇总](QA-AI/real-20261227/SUMMARY.md)、[四条调用与计量](QA-AI/real-20261227/remote-successful-invocations-20261227.json)、[MediaKit 统计](mediakit-20261227/remote-9aee-verification.json)、[深度对照图](mediakit-20261227/remote-9aee-source-depth.png)和[HappyWan 成片](mediakit-20261227/remote-9aee-happywan.png)。

## JM-004 百炼提示合计上限复验

业务 `feature/sunwentong b6b26f3a`、中台 `b1dc0579`，含并行未提交改动。QA-AI 保持 **in-progress**。本次关闭双提示超限在受理后才失败的问题。[旧回环](QA-AI/recheck-offline-20261227.md)记录修复前状态，其中断言 402 码点受理的脚本只适用于当时版本。

### 根因与修复

中台 `platform/api/src/models/bailian-speech.ts:304–322` 的 collectHints 依次收集 `hints`、`input_text`、`inputText`、`prompt`，同名输入与参数互斥。各项非空白，最多 5 条，以空串连接后合计最多 400 Unicode 码点。JM 的音频输入不另带上下文，档案只允许标量，四个字段最多产生四条。独立热词 `keywords` 不参与合计。未改中台、原版、业务入口或档案上限。

原实现仅逐条检查 hints、prompt。现在 API 的 `jm/transcription-parameters.ts` 在档案归一化、用户热词映射及默认值生效后检查全量文本，resolveSpeechModel 在 beginTranscription 之前返回 `JM_MODEL_PARAMETERS_INVALID`。Web `jm-transcription-form.ts` 合并实际可编辑参数、映射值和缺省值，在 buildTranscribePayload 阶段阻止提交。两端按原文合计，无分隔符、无裁剪。保留非百炼档案逐条校验。受本票写入范围限制，页面固定说明仍标示单条上限，点击提交时显示同轮合计及 400 码点边界。

### 红测和结果

- API 先用 186 个扩展汉字得到 202，期望 400。Web 表单首测错误放行，旧浏览器包搭配新 API 仍有一条 POST。修复后合计 402 返回 400，原有 376 字加重复末词的过长样例改验拒绝。公开查询转写为 null、用量预留为空，模拟语音送单 0。183 个扩展汉字加分隔和重复末词，去重后 185 码点，映射合计 400，202 且仅送单一次。完整两条文本、末字及保存参数均验证。
- 页面正例首轮 409，合成档案缺定价。仅给测试档案配置本地测试预算，未改生产设置。复跑 Playwright 2/2。402 时浏览器保留原输入且 POST 0，手动减一字后 400 时仅 POST 一次，返回 202。[本轮截图](QA-AI/jm-004-hint-total-20261227.png)来自独立输出目录，合成样例，全程拦截外联。
- 单字段 400/401、零提示、空白拒绝、四字段缺省和覆盖、通用供应商不合计均通过。四字段额外回环把 183 个 𠀀 映射到 hints 和 prompt，input_text 缺省为文本 `000`。inputText 为“末字”时合计 401，Web 拒绝，绕过表单直送 API 为 400，订单 0。改为“末”时合计 400，202、订单 1。独立进程以该单参数和合成音频 URL 调用原中台适配器，127.0.0.1 实收 1 次，四条上下文逐字、逐角色、按序匹配，音频最后。请求体 JSON.stringify UTF-8 SHA-256 为 `ab1aafb3af444daa5ec008cf095bec0465727f06fbff1ca558297dc93d88cf11`。
- 实际使用 Matt implement、tdd、pstack 行为测试、边界、根因与实证原则。定向 Node 9 文件 69/69，无跳过或取消。API/Web 构建、类型、定向 Oxlint、Oxfmt 和 git diff --check 均通过。未跑全仓门禁。未真实调用、付费、提交或推送。云端替代 Whisper 的解码、标点、热词权重、IC-010 工具差异与同版真实联调仍待决定或授权。

```sh
export npm_config_offline=true NEXT_TELEMETRY_DISABLED=1
pnpm --filter @optisensus/api build
pnpm --filter @optisensus/web build
node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/{qa-ai-file-asr,qa-ai-file-asr-recovery,jm-transcription-domain,jm-transcription-policy,qa-jmtext-boundary,jm-004-lookup-http,jm-004-recovery-http,jm-transcription-http}.test.mts apps/web/test/jm-transcription-model.test.mts
(cd apps/web && pnpm exec playwright test test/qa-ai-transcription.spec.mts --output="$(mktemp -d /tmp/qaai-pw.XXXXXXXX)" --global-timeout=210000 --reporter=line)
pnpm --filter @optisensus/api typecheck
pnpm --filter @optisensus/web typecheck
files=(apps/api/src/jm/transcription-parameters.ts apps/web/lib/jm-transcription-form.ts apps/api/test/qa-ai-file-asr.test.mts apps/web/test/{jm-transcription-model.test,qa-ai-transcription.spec}.mts)
pnpm exec oxlint --type-aware "${files[@]}"
pnpm exec oxfmt --check "${files[@]}"
git diff --check
```

<details>
<summary>四字段合成回环复跑，业务仓根目录执行</summary>

```sh
python3 - <<'PY'
from pathlib import Path
import os,subprocess
doc=Path('.scratch/delivery/evidence/QA-AI/business-loopback-20261227.md').read_text()
business,provider,_=[block.split('\n```')[0] for block in doc.split('```js\n')[1:]]
def run(js,cwd='.',**env):
    cmd=['node']+(['--import','tsx'] if cwd!='.' else [])+['--input-type=module']
    return subprocess.check_output(cmd,cwd=cwd,input=js,text=True,timeout=120,env=dict(os.environ,**env))
js=business[:business.index('const { harness')]+business[business.index('const env ='):business.index('  sim.seedProfile(ns,')]
js+="""
  const {buildTranscribePayload} = await import('./apps/web/lib/jm-transcription-form.ts')
  const text={type:'string',required:false}
  const parameters={hints:text,prompt:text,input_text:{...text,default:'000'},inputText:text}
  const profile={profileKey:'qa-four',displayName:'合成提示',credentialAlias:'qa-asr',purpose:'speech.transcribe',
    provider:'bailian',modelId:'qwen-audio-3.0-asr-flash',capabilities:['speech.transcribe'],parameters}
  sim.seedProfile(ns,profile)
  const keywords='𠀀'.repeat(183)
  const orders=()=>sim.requests.filter(x=>x.method==='POST'&&x.path==='/v1/speech/transcriptions')
  for(const inputText of ['末字','末']){
    const result=buildTranscribePayload({profile:{...profile,available:true},values:{inputText},keywords,transcribeModel:'medium'})
    assert.equal(result.ok,inputText==='末')
    const body=result.ok?result.value:{modelProfileKey:'qa-four',keywords,modelParameters:{inputText}}
    const r=await transcribe(base.ctx,base.group,base.project.id,base.task.id,body)
    console.log(inputText,result.ok,r.status,r.body.code,orders().length)
    assert.equal(r.status,inputText==='末'?202:400)
    if(!result.ok)assert.equal(orders().length,0)
  }
  assert.equal(orders().length,1)
  console.log(JSON.stringify(orders()[0].body.model))
} finally {await env.stop()}
"""
rows=run(js).splitlines()
print(*rows[:-1],sep='\n')
p=provider[:provider.index('  const tool =')]+"""
  const audioUrl='https://audio.example.test/qa.wav'
  await send({...jm,input:{audioUrl,format:'wav',sampleRate:16000}},{output:{text:'末字。',sentence:[]}})
  const k='𠀀'.repeat(183)
  const texts=['可能出现的词语：'+k,'000','末','大家好，今天和大家聊一聊。可能出现的词语：'+k+'。']
  assert.deepEqual(seen[0].input.messages,[
    ...texts.map(text=>({role:'user',content:[{type:'input_text',text}]})),
    {role:'user',content:[{type:'input_audio',input_audio:{data:audioUrl}}]}])
  console.log(seen.length,Array.from(texts.join('')).length,hash(JSON.stringify(seen[0])))
}finally{server.closeAllConnections();server.close()}
"""
print(run(p,'../tc-agent-runtime',QA_SAMPLES='[null,null,'+rows[-1]+']'))
PY
```

</details>

## 四角色合入后的跨仓复验（2026-12-28 UTC）

业务服务以正式签名连接本机中台 `e818e38d`，使用临时数据库和回环供应商。以下计量均来自合成回执，未向真实供应商发单。设置 `OPTISENSUS_RUNTIME_ROOT` 指向同版已构建的中台仓根，构建业务 API 后从业务仓根执行下列命令。

```sh
pnpm --filter @optisensus/api... build
node --test --test-concurrency=1 --test-timeout=200000 \
  apps/api/test/qa-ic-ai-runtime.test.mts apps/api/test/qa-jm-asr-runtime.test.mts
```

[IC-010](../../../apps/api/test/qa-ic-ai-runtime.test.mts) 和 [JM-004](../../../apps/api/test/qa-jm-asr-runtime.test.mts) 均已登记在 API 的 `test:qa`。整合 `0465566f` 时两文件共 5/5，零跳过。

| 入口 | 首次失败及修复 | 本机观察 |
|---|---|---|
| IC-010 画布助手 | 首版测试将未知费用视为已结算。按 [MP-COST](MP-COST.md) 核对待核预留。首版夹具产生 7 条维护性问题，`cfc1dfd9` 拆分后整合检查新债为零。 | 工具历史 3 次请求各有独立用量单。通用、剧本、图片、视频、音频、画板 6 组各一次，每次输入 4、输出 2 个 token。撤销授权后新请求和原单重放均 403，无新增出站和预留。 |
| JM-004 对标视频 | 初用计价夹具返回 WORKER_UNAVAILABLE。`d565e726` 使用真实本机媒体 Worker 和独立业务 API，六文件复验 24/24。 | 10 秒单声道 16 kHz 合成音频用 ALAC 无损封装在 MP4。核对送出 PCM 指纹、热词权重 3、繁简稿和 0–1200、6000–7200 ms 两段重复句。非法权重 400、撤权 403 均无发单。成功一次，31 加 11 个 token，未知费保留 100 token 预留，结算为零，重查无新增回执或流水。 |

IC-010 原生回退信号在业务侧仍为 422，同键重查后出站与预留仍各一笔。原版自动切换结构化输出的行为及手册、工具描述差异未获批准。文件转写成功也不能证明业务已接入实时语音。QA-AI 继续待验。

### CY-011 选题授权与重查

业务 `567243a7` 的成功请求只发送本书第 4–6 页及本轮对标。六份稿件和选稿经另一进程读回一致。输入 31、输出 11 个 token，费用未知，保留 100 token 预留。GET 查单字段不变，同键 POST 仅刷新预留的 updatedAt，稿件、版本、余额、流水与回执均未新增。

撤权后新请求原先显示 502。停用、撤权、过期三种状态在中台能力目录均可区分，直接提交均为 403。业务 `1032d1a7` 在选题接口同时核对状态码和错误码，整合 `73df22a6`。三种拒绝分别提示，预算缺价、缺账户及余额不足均为 409，服务身份配置异常为 503。通用拒绝及供应商错误仍显示通用失败。拒绝场景中没有新增供应商请求、稿件或预算流水。

双仓探针 1/1，通过回环模拟百炼验证。首败和复跑记录保存在 ic011-import-qa 工作树的 `.cache/qa-cy-wire/auth/`，含 red-wire.log、replay.log 和 report.md。以下正式 HTTP 测试整合复跑 16/16。未使用真实书籍、供应商或付费账号。

```sh
node --test --test-concurrency=1 --test-timeout=180000 \
  apps/api/test/{qa-booktext-references,qa-booktext-ideas,book-model-http,book-studio-reference-http}.test.mts
```

### IC-017 分镜与直接生成

业务 `1032d1a7` 连中台 `e818e38d`，正式 HTTP 到本机同步模拟上游，首轮通过，复跑 1/1。按[独立原版指纹](QA-AI/prompt-parity-audit-20261227.md)复核消息。竖屏 8 秒与横屏 12 秒的分镜消息分别为 795、756 字节，竖屏直接生成提示词为 284 字节。已登记的三组及横屏完整百炼请求均匹配。另按同一静态拼接规则核对竖屏完整请求和横屏直接生成。

两笔分镜和四笔视频逐单核对用途、参数、任务及用量。重启后重查、同键重放均未新增任务。分别撤销分镜及视频授权后，新副本的对应任务拒绝受理，原四份视频仍可下载，字节与合成 MP4 一致。回执合计 336 token，费用未知，预留共 600，六笔预留和六笔待核，结算为零。未测真实供应商或异步流程。私有复跑材料位于 ic011-import-qa 的 `.cache/qa-ic017-wire/`，含 report.md、static.log、replay.log 和 probe.mts。

### IC-006 创意工作流

业务 `cfc1dfd9`、中台 `e818e38d`，使用临时 PostgreSQL、正式 HTTP 和本机文本及图片模拟服务。静态对照便携版 0.8.5 与公开版 `7db82413`。初次探针混用了请求和文本摘要，图片模拟器的请求分支顺序也有误。校正后重跑通过，原版未执行。

- 缺省系统词 1607 字节，SHA-256 为 `117140adf07d0dc1ba4b17b2241517c07d255129d8472f3b429afd4c486f6e8c`。显式空值回退 103 字节，SHA-256 为 `7ec0dc2965200912e0a516111650eac54bd5bfcfddc4b718d04fa19221c3896e`。两者与静态指纹逐字一致。另验专用词和工作空间覆盖，四条路径实收温度均为 0.2。
- 档案未声明温度时返回 400 MODEL_INVALID_PARAMETERS，无供应商出站，已预留的额度全额释放。撤权后新键 403。成功文本调用的合成回执为输入 4 和输出 2 个 token，费用未知保留待核。同键重放不重复发单。
- 图片提交、查任务和取图各一次。撤权后可查原单，项目资产摘要一致，新请求无占用。回执未知金额未结算。私有探针与指纹见 ic011-canvas 工作树的 `.cache/ic006-wire-1228/`，包括 rerun.sh、report.md、run.log 和 evidence.json。

### JM-005 校速和 JM-013 复核

业务 `e62e258c` 首次在正式中台 `e818e38d` 用合成音色测量，模型档案声明语言为标量，业务却固定提交数组。中台返回 MODEL_INVALID_PARAMETERS，业务 502，已预留但没有供应商调用。修复 `82caf5ee` 将实际语言参数纳入指纹，按档案校验中文，保留旧 HTTP 空定义通道。丢回执后切换档案曾导致恢复 502，现以原单参数查找。无本地证据时只在明确幂等冲突后才按既有参数格式查原单，不重发受理。

- 业务整合 `155b03a1` 与中台 `2a2aa682`。正式业务 API 直连中台，使用临时 PostgreSQL、媒体 Worker 与本机供应商模拟服务。校速、分段、成片复核与恢复共 66/66。双仓回环分别测 languageHints、language_hints、language、未声明、禁止中文五组，5/5 通过。三种语言字段各只传所声明的中文标量，未声明时不增加字段，禁止中文时在业务入口返回 400 且无出站和账本变化。每组撤权 403，临时环境均回收。
- 合成六秒单声道 WAV，重复八字短句。间隔 1500 毫秒时有效时长 5500 毫秒、每秒 2.91 字。间隔 1501 毫秒时保留 300 毫秒，有效时长 4300 毫秒、每秒 3.72 字。换音色后不自动分析。成片先转写再分析，漏尾四字需复核，静音 1499 毫秒通过、1500 毫秒需复核。换片清除人工确认。主回环 8 次出站，8 笔预留，各一份回执，金额未知未结算。
- 复跑使用 Node 单工执行 apps/api/test 下 jm-005-*、jm-segment-review-* 和 qa-spjm-recovery-http 测试。私有探针见 ic011-import-qa 工作树 `.cache/qa-pace-wire/report.md` 与 fault2.log，含真实 202 响应丢失和本批业务进程退出后的查单验证。整合树 qa-regression-1228 的 `.cache/pace-merged/probe.mts` 另补 languageHints。未验证真实供应商质量和实际费用。

### IC-010 显式自动回退

业务 `b124abae` 与中台 `2a2aa682`。API `68c7026b`、Web `600fbe11`。原版运行时在收到专用信号后改用结构化输出。旧业务请求显式选择 auto 首败 400，修复后又复现模型档案撤销后原单仍可读，现为 403。默认 native 保留原有拒绝行为，用户可在[正式画布助手](qa-final-1228/assistant-auto.png)选择自动回退。切换本身不发单，不同模式各自保存历史。

- 执行 `node --test --test-concurrency=1 --test-timeout=205000 apps/api/test/{qa-ic-ai-runtime,ic-010-tool-json}.test.mts`。授权范围内仅当本轮有工具、收到完整信号、没有错误或工具调用时允许回退一次。第二笔重新核对授权、能力与预算。核对两笔独立预留、用量与审计，重放不新增。首笔期间撤权、第二笔预算不足和错误文本内含信号均不再调用。模型档案撤销后不能取回原回执。
- 本机两仓正式服务连接模拟百炼。Playwright 的 ic-010-board-mcp 自动回退用例核对费用说明、授权节点和历史隔离，画布一次普通回复只发单一次。信号触发两次计量由 API 用例单独验证。默认方式、手册与工具描述仍有原版差异，未签收真实账单或完整提示词一致性。

## JM-004 正式业务文件转写（2026-12-28 UTC）

业务 `d7a37e0a` 使用临时 PostgreSQL 和合成空间，经正式签名调用已部署中台，部署版本沿用交接记录 `14e58961`，该批未单独取版本。预检最初把用途与能力混用，匹配 0 项。分别核对 `speech.transcribe` 与 `audio.transcribe` 后，仅已授权的百炼文件识别 v2 匹配。复用仓内合成测试语音，音频 SHA-256 前缀 `1ab29d27fe1c61cf`，封装为 2.208 秒黑屏 MP4，48,719 字节。没有新增语音合成。

- 提交前落排他标记，正式业务仅 POST 一次，202。按原单查得成功，1 句 8 词，120–2200 ms，缺口 0，正文与合成稿一致。重启后读取同单同稿，持久化仍为 1 行。非成员查询档案及原单均 403。
- 原单摘要前缀 `8c3cdbf2e12ad6`，用量摘要前缀 `d507151cdfd414`，仅一条成功回执。用量未知，业务预留 100 token 转复核，结算 0，实扣未知。删除与清除各 200，释放 1 个持有，临时视频、转写记录和本机测试库已清。中台依原策略留存，未证实远端物理删除。
- 独立树 `ic011-canvas/.cache/jm-asr-live/` 保留脱敏核对记录与已提交标记。后续按原订单只读复查，不重发。本项覆盖文件转写，不签实时语音或其他素材识别质量。

## 独立中台模型回执

业务 `520dcb2c` 联调 `0e29dc19`。IC 正式业务接口调用百炼 qwen-plus v1 一次，输入 2409、输出 9，单回执。重启重放账本不变，撤权后原单和新键均 403，工程 v3 重开和 ZIP 回导一致。[JM 转写](QA-JM.md#独立中台转写及视频核价)也只发一单。两者均无可信实扣，未按零元结算。仅 HTTP，未覆盖真实视频生成与退款。

## 2026-12-28 证据复核

按 `5cb7fe21` 核对已提交记录，未重复送单。六项验收均保留缺口。

| 项目 | 可复核证据 | 仍缺 |
| --- | --- | --- |
| 调用清单 | [三台入口与原版定位](QA-AI/prompt-parity-audit-20261227.md) | IC-013、IC-016、CY-002、CY-003、CY-014、CY-016 逐入口分支、默认值或无调用依据 |
| 供应商出口 | [IC-017](#ic-017-分镜与直接生成)、[IC-006](#ic-006-创意工作流) 已做请求比对 | [网关矩阵](../../../apps/api/test/support/qa-ai-egress-matrix.mts) 只记录模拟网关请求。助手手册与工具描述等仍需完整出口证据 |
| 参数 | [IC-010 显式回退](#ic-010-显式自动回退) 和 JM-004 热词边界可复查 | 核准助手默认模式、转写解码窗口、热词权重和置信度映射的差异 |
| 异常与重放 | [同一原单并发查账](../../../apps/api/test/budgeted-call-failure-http.test.mts) 验证只结算一次 | 对各适用入口补重复回执、断流恢复与结果保存证据 |
| 语音 | [校速与复核](#jm-005-校速和-jm-013-复核) 覆盖静音边界和漏词 | 三台分别串联固定回执、合成音频、音画时长及用户复核 |
| 真实调用 | [五类平台回执](QA-AI/real-20261227/SUMMARY.md) 和[独立中台业务回执](#独立中台模型回执) | Seedance 仅有拒绝记录，无产物。已有成功回执的费用缺失时仍为未知 |

## 2026-12-28 六个业务入口与回执复验

业务起点 `3d2afb61`，中台工作树 `f330ec60`，本机签名 HTTP 与供应商替身。档案、文本指纹、场景差异及命令见各台记录。实测不涉及新增付费订单。

|入口|复核结果|仍需判定|
|---|---|---|
|[IC-006](QA-actions-ic.md#ic-006)|草拟四分支的完整请求与独立静态基准一致，温度 0.2。图片提交、查单、下载各一次。|图片供应商超时和断传|
|[IC-010](QA-actions-ic.md#ic-010)|工具轮次、续轮、空白、断流、超时和重启并发重放。显式 auto 才能触发额外计量。|原核心手册与现 system 比较首差字节 2134，工具文案和默认回退不同|
|[CY-011](QA-actions-cy.md#cy-011)|普通选题与限定本轮各两条消息逐字匹配，换档或改上限重放 409。|其他 PDF 解析结果及 Responses 路径|
|[CY-007](QA-actions-cy.md#cy-007)|显式 API 参数及 JSON Schema 送达。同步响应截断后原键恢复。|原工具指令与受控补丁差异。页面保存 xhigh 后改片仍可发送档案 high。有图时需核对图片本身。|
|[JM-004](QA-actions-jm.md#jm-004)|两条重复句、末句和回读按固定回执核对。正式双仓专测验百炼替身实际音频及热词。|旧 Whisper 与百炼的解码差异，长片真实逐字时间|
|[JM-005](QA-actions-jm.md#jm-005)|业务 `ff3ac974` 双仓校速及故障恢复 2/2。首次私有夹具缺开通号 403，补齐后替身收到标量 `language_hints=zh`，16 字 5500 ms 得 2.91 字/秒，丢回执和重启只查原单。|真实校速渠道及音色质量|

[JM-013](QA-actions-jm.md#jm-013) 复核在转写后独立分析。业务 `ff3ac974` 跑 `qa-jm-asr-runtime`、`qa-ic-ai-runtime`、`jm-005-segmentation-http` 合计 28/28。中台 `f330ec60` 的 usage、execution-inline-usage、models-s 三组 26/26，涵盖乱序和重复通知、双实例同键冲突、迟到及取消。业务 `142d7853` 双仓模型与即梦人民币 2/2，预留 5.000125 元，计算 3.25 元，模拟确认 3.10 元，余额 96.90 元，单次出站。真实费用缺失时保持待核。

### 公共 SSE 的独立回环

业务 `ff3ac974`，见[控制器](../../../apps/api/src/model-gateway.controller.ts#L40)和[订正后的工作台路由](MP-005-L.md#L11)。只验证公共 API。未找到六个页面直接使用该 SSE 的证据。各台同步 JSON、任务进度及实时转写 WS 分开记录。日志位于 `ic011-canvas/.cache/sse-wire/`。首轮代理缓冲无法证明实时到达，改为直连签名中台并以客户端放行第二块。重复包注入只用于首轮。

check.mts 每项首次 POST 后重启本批业务进程，按 invocationId GET 对比完整原单，再并发两次同键 POST。每次回读只出现一次 completed，replayed=true，调用记录、输出、用量与原单完全一致。中台签名查用量，核 subjectId、单回执、实际 token 和费用状态，业务 summary 查预留与账本。下列前六项见 check.log，同一逻辑下每项独立键。

|场景|供应商行为|业务实收与计量|
|---|---|---|
|gate|发甲，收到业务客户端第一块才放行乙及结束|两个顺序 chunk、一个 completed，甲乙，succeeded，4+2=6 token|
|dup|重复空 delta 的 stop 终包、usage 和 [DONE]|输出甲乙一次，6 token，未加倍|
|cut|首块甲后断开 socket|只持久化甲，interrupted，缺用量保持 null|
|eof|首块甲后正常 EOF，未给完成信号|同上，未冒充成功|
|idle|首块后挂起，档案 5000ms，替身保底断开 8000ms|5032ms 结束，保留甲，interrupted，缺用量保持 null|
|partial|甲后仅发用量再 EOF|interrupted，已收 4+1=5 token 保留|
|disconnect|业务客户端收到甲后取消读取，重启业务，恢复查单|disconnect.log，GET 200，原单已成功，双重放均仅 completed、甲乙。客户端停止读取不表明上游已取消|
|double|在 dup 基础上，私有代理原样复制首轮真实中台 completed 帧一次|double.log，签名中台 3 个流请求含重放 2 次，供应商只 1 次，业务首轮只出一个终态，6 token，重启 GET 及同键并发一致|

interrupted 场景最终 SSE 事件名仍为 completed，内部 stream.complete=false、chunkCount=1、MODEL_STREAM_INTERRUPTED。8 个场景均为每键一次供应商 POST、一个预留、一份用量回执、reserve/review 各一，未知费用待核，结算 0。未把缺失 token 当作 0。没有检验真实账单、矛盾的费用通知、跨实例竞争、中台崩溃、非空正文增量重复或六个产品页面的流式交付。

## 原版优先与语音复核

2026-12-28，按用户决定优先保留原版提示词、默认值、模型参数、工具说明及调用逻辑。确有缺陷才调整，差异单列，不能用成功响应代替完整出口比对。

- IC-003 / IC-010，单音频与图像、视频混合工具的声明被中台拒绝 400。业务 0f9cd210、21d44bbf 合入 b40e3afb，将不兼容的嵌套字段说明移至工具级，超长说明连同字段名完整放入系统消息并计入上下文。属于协议适配，提示词位置发生变化。双仓回环与媒体专项 97/97，覆盖丢回执、重启、音色和同键计量。见 ic011-canvas/.cache/ic-schema/report.md。
- CY-004，句级有末字而词表短缺时原先漏报待核。9b4fe882 合入 4cea9c2d，缺词时标记 missing_word_evidence，原句和时码不变。领域 13/13、HTTP 8/8、双仓回环 1/1。三条转写路径各一单，重启无重复，300 帧音画均为 10 秒。见 ic011-import-qa/.cache/cy-speech-edge/report.md。
- 均使用本机合成素材与供应商替身，未据此确认真实识别质量、供应商主动重复推送或实际扣费。

## CY-004 与 CY-007 业务整合复验

2026-12-28，Optisensus `c24049b3` 与本机中台 `f330ec60`。正式 HTTP、临时 PostgreSQL、合成素材与模拟供应商。无真实付费。

- CY-004，整合 `9b4fe882` 后原有重复句用例出现误报。原句“公園。”只返回末词“園”和时码，不能仅凭字数少就判丢末字。`1ae000d1` 改为核对规范化句尾与末词。保留原断言。语音回环与底稿 HTTP 9/9。实读两句字幕分别为 0–6、6–10 秒，导出视频 300 帧，音画均 10 秒。
- CY-007，工作台已保存 xhigh 时曾仍发档案默认值 high。`c5059486` 后使用[已选档案](QA-AI/cy-007-model.png)，同档继承、单次覆盖、异档隔离。`09cb7d34` 恢复[14,000 字说明](QA-AI/cy-007-14000.png)，新版完整提交，超一字禁交。旧版 API 未声明新协议时保留旧限额。
- 原视觉请求只发送定位文本。首次显式传图被 API 拒绝，网页也缺少选择项。`dd2a70a1` 接入[主动选择当前画面](QA-AI/cy-007-send.png)，默认关闭。切换模型或更改所选批注要重新勾选。服务端按项目版本、授权与摘要复核，取帧任务只读取已登记的图片。两张合成截图的字节与摘要不同。双仓回环实收 14,000 字和当前 JPEG 一张，SHA-256 为 `4e91ac0aebdb8876d20bc1b4726a777eda79ee6b98a58bcb3d7324bd53c1baa4`。历史图排第一、当前图排第二时，实际发送的第一张定位为 1。静态替换图未发。回放 200，换模式同键 409，纯历史和纯文本模型各 400，上游仅一单。
- `1145632d` 拆分取帧登记与共享版本校验。撤回引用后，已存批注重新送模 409，模型受理数不变。三张通过，四张 422。新增视觉档案首次共用文字凭据别名，导致旧拒绝用例 403，隔离测试别名后恢复原 422。API 35/35、浏览器 5/5、签名回环 1/1。复跑入口为 `apps/api/test/cy-007-parity-http.test.mts`、`edit-revision-http.test.mts`、`apps/web/test/cy-007-parity-browser.test.mts`。本机探针位于 `.cache/cy-wire-main/image.mts` 与 `.cache/cy-speech-pair-end/edge.mts`。

### 原版差异

静态对照 `references/CY-Studio/app/task_codex.py` 154–211、808–843、982–1028 及 `web/task-codex.js` 308–324。定位前缀 89 字节一致。原版工程模式还会按阶段自动附排版图或视频 12%、50%、88% 三帧，能接收手选旧图及静图，口播和图书分别使用工程指令及工具。当前只允许主动选择的当前帧参与视觉请求，保留受控配方补丁、审批及历史定位。未启用自动外发、旧工程工具或本地文件指令。107 项静态指纹见 ic011-import-qa/.cache/cy-original-patch/report.md。未签完整提示词、工具和调用逻辑等价。

### IC-010 工具与手册差异

业务 `c7b682c8` 对照 InfiniteCanvas upstream 正式画布。ic011-canvas/.cache/ic-parity-close/report.md 记录 13 份手册与 27 个同名工具的 UTF-8 指纹。27 个工具级说明均有差异。原版最长 117 个 UTF-16 码元，仅视频工具含四个一级字段说明，按现行方式拼入工具说明后为 491 码元。中台拒绝嵌套说明能解释字段位置调整，无法解释其他文本差异。原版中性样例静态组合 43,584 字节，新版单项 get_node 合成样例 8,472 字节。样例上下文不同，长度不能直接折算遗漏比例。保留权限、本人确认及单次计量限制，手册与默认调用差异继续核对。

### IC-010 工具与领域手册复验

`b5c63709` 和 `870a6886` 调整受控工具说明和十册领域提示。原版 27 项中 5 项原文一致，12 项复原原说明并附边界，10 项保留授权、执行及参数差异。十册按当轮范围提供，不能据此签署完整系统消息一致。独立测试 131/131，详见 ic011-canvas 工作树 .cache/ic-text-parity/report.md 和 audit。

旧的 qa-ictext-context 和 qa-ai-ic-wire 把“更新授权范围内文本节点的标题或正文”写作预期。原版 InfiniteCanvas upstream 的 canvas-agent-tools.ts 第 154 行和产品均为“更新现有文本节点的标题或正文。”。用户确认按原版核实后同步。`10fe76da` 仅修正两处对应文字和注释。原严格比较、权限与计量断言保留。整合复跑 8/8，含 128 KiB 边界、整轮裁剪与提交前画布不变。

CY 的单图来源与双实例计量详见[排版复验](CY-007.md#选中排版图与并发复验)。

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　9fa558b4、02e361bd、c3b6d94e。

复跑　按 [协议矩阵](SH-AI-MODE.md) 复跑，使用 t18h 的 guide.tsv、hash.tsv、fixtures.log 与三台供应商出口逐字段比较。

结果　原版片段 22 组和动态样例 4 组相等仅限 t16d 样本。t18h 指出 IC 手册及工具文案、CY 研究与审批、JM 解码与热词映射未完全一致。定价夹具已修，见 [QA-JM](QA-JM.md)。保留 CY-012 批量夹具、全部失败分支与已发布配置下完整请求的技术复验。

原始记录　../qa-web-regression-1228/.cache/qa-ai/report.md、../qa-ai-parity-close-1228/.cache/qa-ai-parity-close-1228/report.md、../sh-ai-mode-1228/.cache/sh-ai-mode-1228/report.md。

相邻工作树路径以业务仓工作树根目录为起点。

<a id="development-close-1228"></a>

## 2026-12-28 · QA-AI 锁版开发签收

版本　业务 `6644368c`，中台 `c337e501`。语音测试夹具修复 `31a29304` 已合入业务主线 `6818e13a`。以下统计对应本次复核的业务锁版及夹具修复。

复跑　使用隔离 PostgreSQL、本机签名 HTTP、合成中台与供应商替身、离线 Chromium，按两项前置和六条主体验收逐项核对。214 次通过，扣除 10 次同用例采集复跑后为 204/204。11 个签名场景覆盖旧档案、原生工具、严格与普通 JSON Schema、提示词 JSON、非法回执与原单重放。留存 128 份出站请求指纹，场景和指纹不另计测试数。

结果　八项在模型可验范围内通过，未发现稳定产品缺陷。22 组静态文本中 21 组逐字一致。CY-005 原工程写入指令与当前只读研究指令的首差在 UTF-8 字节偏移 23（从零计），保留原基线。4 个固定合成输入的动态样例均一致，另核对了 CY-011 完整两条消息。历史实调归档初查 27 份匹配，缺少被 Git 忽略的 `realtime-002.selfcheck.log`。从同项目 `ic011-integration` 工作树找到同哈希原件后，归档校验 28/28 通过。

**首败与复测**　语音跨仓测试在 CY 工作台开通前查询成员角色，返回 403 `ROLE_FORBIDDEN`，尚未进入语音调用。仅调整测试夹具，先由空间负责人开通工作台，再分配协作角色。复测 8/8 通过，保留撤权、跨用户隔离、丢回执后只查原单和单次结算断言。

**签收边界**　未运行原版，未新增真实外联或付费。历史回执只证明原版本与原路径，归档校验不代表同锁版真实联调。IC 手册与工具、CY 研究与工程权限、JM 语音参数的未批准差异继续阻断对应功能。差异裁决、真实供应商实收与实付账单见[人工验收清单](../human-acceptance.md#qa-ai)，费用未知时不得按零元签收。盲听见 [MP-VAD 人工验收](../human-acceptance.md#mp-vad)。

原始记录　以 `qa-ai-final-1228` 工作树为根，目录 `.cache/qa-ai-current-1228/6644368c/`。总报告与逐项判定见 `report.md`、`matrix.tsv`、`totals.tsv`，复跑命令与首败见 `commands`、`cross.log`、`cross2.log`。对照与实收见 `frozen.tsv`、`text-diff.tsv`、`signed.tsv`、`fingerprints.tsv`，归档校验与待决项见 `archive-paths`、`archive-verified.log`、`decisions.tsv`。
