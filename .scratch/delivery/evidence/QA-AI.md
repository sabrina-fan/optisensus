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
