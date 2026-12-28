# QA-AI 2026-12-27 中台真实接口冒烟

## 结论

- **5/5 成功**：Chat、TTS、文件转写、OCR 和实时 ASR（`-002`）均已完成真实验收。
- **实时 ASR 首轮 `-001` 为验收客户端失败**：已收到 POST 201、WebSocket 101 和 `ready/streaming`；验收客户端把 `{index,event}` 包装对象误判为事件，在发送 PCM 前主动关闭。服务端随后把同一会话置为 `interrupted / MODEL_STREAM_INTERRUPTED`，未确认平台缺陷。修正等待器后使用新固定键 `-002` 完成 5 分片、5 ack、终稿与用量留存，首轮历史记录保留。
- 每个固定幂等键只 POST 一次，未自动重投；未修改 Optisensus 或 tc-agent-runtime 仓库；主体证据位于 `/private/tmp/qa-ai-real-20261227`，脱敏归档见本目录。

以下五类请求只验中台接口。实时 ASR 收到终稿后仍有未确认时段，业务端尚无实时语音代理。文件转写、计量记录和真实结算分开核验。

## 目标版本

- API：`https://airesp.tongchongpet.cn/platform-api`
- 服务：`platform-api`，版本 `0.1.0`
- commit：`14e58961e5d641120ead96d01159c7ba8fd421b1`
- releaseId：`14e58961e5d6`，dirty：`False`，builtAt：`2026-12-27T21:35:48.438Z`
- 冒烟命名空间：`qa-ai-real-20261227`，actor：`qa-ai-real-auditor`

## 接口结果

| 接口 | 结果 | 摘要 | 供应商费用 |
|---|---|---|---|
| Chat | 成功 | `bailian/qwen-plus`；输出「QA-AI 20261227 线上连通正常」；tokens 31/19/50 | unknown |
| TTS | 成功 | `qwen-audio-3.1-tts-flash`；MP3 24kHz 单声道，68,251 字节，3.408 秒；下载摘要一致 | unknown |
| 文件转写 | 成功 | WAV 16kHz 单声道；「这是一次合成语音测试。」；1 句、8 词、0 时间缺口 | unknown |
| OCR | 成功 | `bailian/qwen-vl-ocr-2025-11-20`；识别「中台 OCR 测试」「OCR 2026」；tokens 419/86/505 | unknown |
| 实时 ASR（-002） | 成功 | 创建 201、WS 101、ready；发送 105,984 字节/5 分片，5 ack、succeeded、终稿「这是一次合成语音测试。」；`-001` 为客户端首败 | unknown |

## 关键编号

- Chat invocation：`2b531959-0212-4e2a-a225-9defa5df8ce7`，usage：`usage_2a382d45-668d-4314-8e86-f11d476c2cd3`
- TTS synthesis：`syn_6f48db57-22ef-4a40-99d2-cecfab3d03a7`，invocation：`93818b52-75e0-4873-a27b-08dc023ee7a1`，usage：`usage_d1fdcdee-78c4-4fef-b57b-e9dfa93fe1e6`
- 文件转写：`spc_75d2eaec-ee7e-41fb-bcf2-ae01d878c4c5`，invocation：`5c1973f1-6313-4377-b844-565945cb2b99`，usage：`usage_5085a7af-e490-47e9-b6e1-87c861674fa6`
- OCR invocation：`56bec50c-cbf2-41f2-8447-cb4e15799682`，usage：`usage_05c40cd5-5770-469d-aa49-b0f91c1bee88`
- 实时 ASR：`srt_66319b85-1ef8-401f-b62d-11b485f6ddbf`，invocation：`3ed54181-2ee4-4ae7-b9df-e478dc5b4412`，usage：`usage_233b5069-088e-4960-80a6-7e6e1198e0c9`

## 数据库只读核对

- 该命名空间恰好 5 条 `model_invocations`，Chat 与 OCR 的固定幂等键各 1 条；TTS、文件转写、实时 ASR 的固定幂等键在各自作业表各 1 条。
- 表计数：模型调用 5、语音合成 1、文件转写 1、实时转写 1、用量记录 6、用量回执 5、计量项 12。第 6 条用量是文件规范化本地执行 `run_725182d5-df3d-41ad-8153-98c0f6c77429`，状态 settled、数量 1，不是额外模型调用。
- 4 个成功调用各有 1 条 succeeded 回执；实时 ASR 为 failed 回执，会话和调用状态均为 `interrupted`，错误码 `MODEL_STREAM_INTERRUPTED`，chunk=0、final=0、last_sequence=null、usage=null。
- 五条 `provider_fee_micros` 均为 `quantity=null, source=unknown`。**费用为未知，不能推断为零。**

## 过程说明

- TTS 产物已下载并本地复算 SHA-256，匹配 `4dfb34b98161d9ed7213c9a1f8a4dbce4a3561a7c82d820789d2946bc5c30bf1`；ffprobe 为 MP3、24kHz、单声道、3.408 秒。
- 文件转写首次仅用 `speech.read` 轮询时作业停在 normalizing；随后对**同一作业**用只读 GET 加 `speech.read speech.execute` 推进到 succeeded，没有再次 POST，也没有重复模型调用。
- 原始 `realtime.raw.json` 中的 `websocket.audioBytes=105984`、`chunkCount=5` 是运行前写入的约定值，并非实际发送值。`realtime.json` 已根据客户端执行路径和数据库对账为**实际 0 字节、0 块**，并保留 `realtime.raw.json` 原始证据。
- 数据库表列出实时 ASR 的 `purpose=speech.transcribe.realtime`；原始客户端输出曾因脱敏规则误命中显示 `[redacted-jwt]`，对账文件使用数据库原值。

## 剩余缺口

1. 中台实时 ASR 已通过；业务 WebSocket 路由尚未接入，实时终稿缺少 `startMs` 的 `unconfirmedRanges=[0,2208]` 仍需业务层按未确认区间处理。
2. 五个接口的供应商费用仍为 unknown，不能推定为 0。
3. 实时 ASR `-001`、实时 `-002` 与其余四类最小冒烟各自独立；这次是最小云端冒烟，不替代页面、权限、异常恢复、容量与最终 QA-AI 签收。

## 脱敏证据

- `/private/tmp/qa-ai-real-20261227/summary.json`
- `/private/tmp/qa-ai-real-20261227/SUMMARY.md`
- `/private/tmp/qa-ai-real-20261227/version.json`
- `/private/tmp/qa-ai-real-20261227/state.json`
- `/private/tmp/qa-ai-real-20261227/chat.json`
- `/private/tmp/qa-ai-real-20261227/tts.json`、`tts-output.mp3`、`tts-output-probe.json`
- `/private/tmp/qa-ai-real-20261227/file-asr.json`、`recover-file-asr.mjs`
- `/private/tmp/qa-ai-real-20261227/ocr.json`
- `/private/tmp/qa-ai-real-20261227/realtime.raw.json`、`realtime.json`
- `/private/tmp/qa-ai-real-20261227/db-after.json`、`timeline-after.json`
- `/private/tmp/qa-ai-real-20261227/capabilities.json`、`invocations-before.json`、`namespace-before.json`


---

## 后续更新：实时 ASR 已通过 -002 完成真实流式验收

- 已确认 -001 是验收客户端等待器缺陷，不是平台缺陷；离线红绿对照与无自动重投守卫通过。
- 使用授权后的新固定键 `qa-ai-real-20261227-realtime-002` 仅 POST 一次，发送 105,984 字节/5 分片；5 个 ack 均 `replayed=false`，收到 `succeeded`。
- 最终文本：「这是一次合成语音测试。」；transcriptionId=`srt_4a963b5f-994b-4fe0-b2e3-2bec6859af11`；modelInvocationId=`05d80b2d-178a-4834-b44e-8f1cc5364e53`。
- 供应商未返回 usage，usageId=`usage_88e3d004-e3a5-4e85-8e37-ea304cecfd93` 的记录保持 `unknown/0`，provider_fee_micros 为 `null/unknown`，费用仍未知。
- 详细证据：`/private/tmp/qa-ai-real-20261227/realtime-002.SUMMARY.md`、`/private/tmp/qa-ai-real-20261227/realtime-002.summary.json`、`/private/tmp/qa-ai-real-20261227/realtime-002.result.json`、`/private/tmp/qa-ai-real-20261227/realtime-002.db-after.json`。

---

## 后续真实调用补充：MediaKit 与 HappyWan reference（release 9aee）

- **版本边界**：以下四条调用发生在中台 release `9aee77e81c74`（commit `9aee77e81c7470132814efce773a32d39d555ba4`，`dirty=false`），是本次取证时部署版本 `14e58961e5d641120ead96d01159c7ba8fd421b1` 的祖先。`9aee` 到 `14e58961` 在模型目录内仅调整出站解析与相关测试，另有 COS、媒体执行器和 PostgreSQL 夹具等变更，HappyWan 与 MediaKit 供应器实现未变；不得写成在 `14e58961` 上发起。
- **深度**：invocation `6e8029a2-1730-472d-ace5-4c2c40d314d3`，provider request `amk-tool-video-depth-3034922529026`。输入为 640×360、30 fps、90 帧、3 秒 H.264（218,726 字节，SHA-256 `8714907c…365521cc`）；输出 HEVC Main 10、640×360、30 fps、90 帧、3 秒（203,280 字节，SHA-256 `7d4ea2e9…4aa0f70f`）。`depth-flow.py` 回放为 89/89 帧、46 键、`netDxPx=-175.264`、无反向。
- **人声分离**：invocation `314d0a33-f82a-45b3-9399-1f08f4804436`，输入 16 kHz 单声道 3 秒 WAV（96,078 字节，SHA-256 `68c23962…b62de7`）；输出 voice/background 均为 44.1 kHz、3 秒、264,678 字节。重采样至 48 kHz 后，输入与 voice 相关 0.954663、与 background 相关 0.302575、voice 与 background 相关 0.005176、双轨和与输入相关 0.999984。
- **VAD**：invocation `25e9d0e5-18c8-41ab-a319-cf718c4e7ead`，输出 `410–2240 ms`，`durationMs=3000`、`precisionMs=10`。
- **HappyWan reference 模式**：invocation `da508f28-fab5-4fac-9add-94b9fd873f91`，provider request `a4f355d9-3ea3-4c6a-bd6a-e259168881ac`。视频 `crate-9aee.mp4`（role `reference`）与音频 `voice-9aee.wav`（role `audio_reference`）一起作为参考；参数 `durationSec=2`、`watermark=true`、`generateAudio=false`、`omniReferenceTaskType=reference`。产物 H.264 480×854、24 fps、49 帧，实际 2.041667 秒（261,647 字节，SHA-256 `a8eb8fdc…0a0c743`），带可见 `AI Generated` 水印；平台回执 `durationMs=2000` 与媒体实际时长不同。
- **计量边界**：上述四条调用均 `succeeded`；各用量记录 `state=unknown`、`quantity=0`，`provider_fee_micros` 为 `quantity=null, source=unknown`。费用仍未知，不能宣称免费，也不据此结清费用。
- **脱敏证据**：[四条调用与计量](remote-successful-invocations-20261227.json)、[MediaKit 回放与媒体统计](../../mediakit-20261227/remote-9aee-verification.json)、[深度对照图](../../mediakit-20261227/remote-9aee-source-depth.png)、[HappyWan 成片](../../mediakit-20261227/remote-9aee-happywan.png)。

版本复核　中台 `14e58961` 到 `4b7fc3c1` 仅改动 `platform/api/src/storage/publication.test.ts`。两版产品源码相同，本报告仍按发单时的发布版本归档。
