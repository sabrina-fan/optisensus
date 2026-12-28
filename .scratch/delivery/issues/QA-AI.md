# QA-AI · 【三个工作台】模型调用、提示词与语音流程一致性

**What to build:** 从三个原项目的实际入口追到模型调用，以相同合成输入逐项对照新版流程、完整提示词、请求参数及结果处理。真实接口只做经授权的最小冒烟测试，优先复用同版本证据。

**Blocked by:** ENG-ENV、MP-005-I、MP-005-S、MP-006-R

**签收前置**　CY-004、IC-015-B、IC-016、JM-013、SH-AI-MODE

分工作台记录差异。取消模型主观评分、听感盲评、跨模型优劣排名和批量付费生成对比。Agent 评测由 ENG-EVAL 单独交付，QA-SEC 复核。

**Status:** done

**负责人**　Claude Code（DeepSeek V4.1 Flash，`work/qa-ai` 工作树）

**本轮收口**　Claude Code（DeepSeek V4.1 Flash，`work/qa-ai-r2` 工作树，基线 `c42521dc`；红测 `48a460e3`、`a5ffc55`，实现 `58eb1687`）

**复用核对**　已核对 `.scratch/delivery/issues/` 与 `evidence/` 下 ENG-ENV、MP-005-I、MP-005-S、MP-006-R、CY-004、IC-015-B、IC-016、JM-013 的既有记录、当前 `work/qa-ai` 语音/模型/OCR/转写测试与真实公开入口；复用 ENG-ENV 留存的合成 TTS/OCR 样片、仓库合成波形与既有离线用例，未重复购买资源或修改中台共享配置。验收约定与缺口见 `evidence/QA-AI.md`。

**写入文件**　Optisensus/.scratch/delivery/issues/QA-AI.md、Optisensus/.scratch/delivery/evidence/QA-AI.md、Optisensus/.scratch/delivery/evidence/QA-AI/real-spotcheck-20261225.json、Optisensus/.scratch/delivery/evidence/QA-AI/speech-matrix-20261225.json、Optisensus/.scratch/delivery/evidence/QA-AI/tts-synthetic-eng-env.mp3、Optisensus/.scratch/delivery/evidence/QA-AI/ocr-synthetic-eng-env.png

**本轮代码与测试**　`apps/api/src/policy-fingerprint.ts`、`asset-preview-cache-policy.ts`、`book-studio-cache-policy.ts`、`book-studio-capability.ts`、`jm/pace-policy.ts`、`jm/tail-frame-types.ts`、相关业务缓存/调用入口、`apps/api/test/qa-policy-*.test.mts`、`jm-005-segmentation-http.test.mts` 及模拟器测试支持（实现提交 `58eb1687`，清单见 `evidence/QA-AI.md` §10）。

**验收证据**　evidence/QA-AI.md

**原任务归属**　QA-AI、QA-SPEECH

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**当前进度（20261227 离线对照）**　[IC、CY、JM 提示词审计](../evidence/QA-AI/prompt-parity-audit-20261227.md)登记原版来源、新版入口、测试及指纹。22 组固定文本与拼接片段一致，定向首轮 519/529 通过，IC-017 初始化失败复跑通过。首轮 9 项稳定失败均定位在新版旧断言或测试替身，按当前两仓契约修订后，83 个文件按组复跑 **529/529** 通过；未改产品代码。保持 `in-progress`，六项均未签收。

**当前进度（20261227 本地回环）**　[本地确定性回环](../evidence/QA-AI/local-loopback-20261227.md)在 `367a2c7c` 基线核对已提交实现，发现并修复 CY-011 选题选为草稿后丢失 `researchRun` 的真实持久化缺口。IC-010 补纯工具空正文回执、完整工具结果、重启续轮顺序与固定规范化请求指纹。IC-006 核对助手 `temperature: 0.2`、系列规划参数及完整提示词，无新增产品缺口。JM-004 补百炼四类提示字段合计 400/401 码点、独立热词和 `hotwordWeight=50` 边界、语言别名及规范化请求指纹公开 HTTP 回归。API 定向 13 文件 **87/87**、同步模型参数 **5/5**、Web 提示词模型 **17/17** 通过，`pnpm check` 通过。`pnpm verify` 退出 1，唯一阻断为未改动文件中的 3 个未使用导出，未关闭检查或调整基线。真实同版百炼文件转写、火山实时转写、真实凭据、费用留存、真实 COS、Seedance 与原版授权样片仍为外部阻塞，保持 `in-progress`，六项均未签收。

**2026-12-28 原版优先**　完整核对提示词、默认值、模型参数、工具说明和调用逻辑。仅在有确证问题时调整，记录原行为、首败、修复与复测证据。见[语音与工具协议](../evidence/QA-AI.md#原版优先与语音复核)。

**剩余核验**　补齐未覆盖的调用分支、供应商出口完整消息和参数、回执与计量对照。历史文本、TTS、OCR、文件和实时转写抽检与缓存回归见 [QA-AI 证据](../evidence/QA-AI.md)，待逐项核对版本和路径。与 QA-JM 共用 [HappyWan 真实回执](../evidence/QA-AI/happywan-smoke-20261226.json)，不重复付费。存储按本轮 COS 模拟范围记录。历史评分缺口不再阻断。

**追加进度（20261227 UTC）**　业务基线 b6b26f3a、中台 b1dc0579。新增 `apps/api/test/qa-ai-file-asr.test.mts`。IC-017 与 CY-011 普通选题消息已用独立百炼回环复核，另核工具历史与文件转写，共 5 份请求体指纹。中台 82/82，业务 56/59，两轮均有 JM-004 三项模拟进度失败。热词与模式未送达、聊天采样和上限缺失、研究选题约束差异及历史版本复核见[追加证据](../evidence/QA-AI/prompt-parity-audit-20261227.md)。仍为 `in-progress`，保留外部阻断。

**JM-004 提示词映射收口（20261227 UTC）**　补齐 `hints`/`prompt` 热词映射、百炼单条 400 码点前置拒绝、空热词忽略客户端自填 `hints`、模式枚举与长度校验的 API/Web 对齐；Web 区分未声明模式与不支持的已声明模式，并展示热词映射通道及 400 码点说明。修改 `apps/api/src/jm/transcription-policy.ts`、`apps/api/test/qa-ai-file-asr.test.mts`、`apps/web/lib/jm-transcription-form.ts`、`apps/web/test/jm-transcription-model.test.mts`、`TranscriptionOptions.tsx`、`use-speech-transcription-model.ts` 及本票两份文档。定向 17/17、13/13 通过；扩展回归 32/35，3 项为已登记旧模拟器进度问题；API/Web 构建、Web typecheck、Oxlint/Oxfmt 与页面实测通过。全仓 `pnpm check` 被范围外 hypit/platform 改动阻断。未真实调用供应商，Whisper 解码参数与原始 `hotwords` 适配差异及原有外部阻断仍在；6 项验收未勾选，保持 `in-progress`，未提交/推送。

**并行复验（20261227 UTC）**　JM-004 修正 600 字码点计数与空白默认提示校验，补双提示送单及校订稿恢复测试。三台 6 份业务输入、11 次本地回环，详见[出口差异及复跑](../evidence/QA-AI/business-loopback-20261227.md)。IC-006 采样、IC-010 工具历史及纯工具解析、IC/CY 输出限制、JM 原版解码和同版真实调用待验。旧模拟进度 3 项失败，全仓与严格门禁受范围外类型错误阻断。保留 in-progress。

**IC/CY 出口复验（20261227 UTC）**　已修 IC-006 温度、IC-010 启用工具的历史和纯工具回执、同步与流式截断及空白拒绝、CY-011 本书调研轮次的引用校验与持久化。业务 46/46、中台 56/56，6 份合成业务请求经 9 次本地回环核对。详见[复验记录](../evidence/QA-AI.md#iccy-百炼出口修复--2026-12-27-utc)。全仓检查、调研采集到页面触发、JM 差异及真实同版联调待验，维持 in-progress。

**JM-004 文件转写（20261227 UTC）**　补齐百炼中文缺省、显式加权即时热词、上下文与音频顺序、截断和时间定稿校验、原版异常拒写。业务 60/60 加旧 HTTP 5/5，中台 88/88。21 秒合成 WAV 单次本地出口完整 JSON 匹配。解码窗、VAD、热词权重及实际档案、标点与复核差异、真实联调和仓级门禁仍阻断，保持 in-progress。见[逐项参数、影响和待决选项](../evidence/QA-AI.md#jm-004-百炼文件转写复验2026-12-27-utc)。

**人工验收**　[未完成项目与通过标准](../human-acceptance.md#qa-ai)

**锁版复核**　[查看 c80d5e44 判定与原始记录](../evidence/QA-AI.md#close-1228)

**开发签收**　2026-12-28，[锁版复核](../evidence/QA-AI.md#development-close-1228)去重后 204/204 通过。下列八项仅在模型可验范围内通过，历史进度和首败保留供追溯。[未批准的差异、真实供应商实收与账单](../human-acceptance.md#qa-ai)仍待人工验收，未批准差异继续阻断对应功能。盲听由 [MP-VAD](../human-acceptance.md#mp-vad) 单独验收。

## 验收标准

- [x] 按 [MP-SCHEMA](MP-SCHEMA.md) 与 [SH-AI-MODE](SH-AI-MODE.md) 核对三台适用入口、旧档案和手动模式。分别核实原生工具、严格与普通 JSON Schema、提示词 JSON 的供应商实收字段、响应校验和原版提示词差异。确认只在合规信号下额外调用一次，续轮、撤权、断流、重放和计量均有证据。模拟与真实支持范围分列。
- [x] 验证高级设置默认收起、普通文本不强加结构、动态工具参数无损。按[视频渠道决定](../video-provider-handoff.md)区分 HappyWan 功能测试与 Seedance 真实结果，复用 [QA-JM](QA-JM.md) 同版原单证据。原样保留 AI 水印，费用未知单列。

- [x] **QA-AI**　按 IC、CY、JM 的功能编号登记原版版本、文件和入口、触发条件、分支与调用顺序、提示词来源、模型参数、新版对应入口和测试。覆盖实际使用的模板、动态片段及默认值。标明仅适配、未调用、无提示词及新增能力的依据。原版缺证据时保留缺口。
- [x] 自动核对原模板及固定合成输入渲染后的完整请求。在供应商出口用测试替身捕获最终消息，按角色、顺序逐字比对系统指令、用户内容、历史上下文和工具描述。检查变量替换、空值、空格、换行、标点、转义、拼接与截断边界。按解码后的文本比较，不裁剪或归一化。逐项保存 UTF-8 指纹和脱敏差异位置，禁止用新版输出重录原版预期。
- [x] 比较模型配置、采样参数、输出限制、媒体引用及响应格式。模型或 API 更换时列出参数映射。未经确认的提示词或行为差异阻断对应功能，列出原值与新值的脱敏差异、原因、影响编号和负责人决定。批准后保留原基线并补差异回归。
- [x] 离线回放成功、空结果、异常、超时、取消和重复回执，核对解析、保存、重开、查单与单次计量。验证模型、音色、时间粒度或授权变化时缓存失效。不得静默换模或转自托管。
- [x] **QA-SPEECH**　分别用固定回执和合成音频验证三台各自的转写、标点、重复句、末字、繁简、时间戳、字幕、静音处理、旁白与音画时长。无提示词的接口核对热词、语言、音色和参数。保留产品内的用户复核流程。
- [x] 每种不同的真实接口路径仅做最小授权冒烟，核对请求受理、结果取回、解析、保存和用量。记录版本、脱敏回执与产物摘要，复用同版同路径证据。模拟、人工导入与未获授权项单列，缺授权不得实调。无需逐功能反复付费生成，接口成功不能代替流程与提示词对照。

**独立离线复验（20261227 UTC）**　[逐字差异、实测命令及回环复现](../evidence/QA-AI/recheck-offline-20261227.md)。22 组片段一致，业务 121/121，页面 1/1，中台两组 77/77、91/91。JM-004 双提示合计 402 码点业务受理后被适配器拒绝，IC-010 手册和工具描述存在原版差异。采样与推理字段、Whisper 替代方案及同版真实联调仍待核。保持 in-progress，六项未签收。

**JM-004 双提示合计上限修复（20261227 UTC）**　[复现、回环及实测截图](../evidence/QA-AI.md#jm-004-百炼提示合计上限复验)。按百炼四个提示字段的最终文本合计 400 码点，超限保留原文，Web 零提交，API 400、零记录、零预留、零送单。400 边界仅送一单。定向 Node 69/69，Playwright 2/2，API/Web 构建、类型、定向 lint、格式与差异检查通过。其他签收条件仍在，维持 in-progress。

**当前版最小真实冒烟（20261227 UTC）**　在已部署 `tc-agent-runtime/platform-api 14e58961` 使用合成输入和独立验收命名空间完成五类真实接口冒烟，Chat、TTS、文件转写、OCR、实时 ASR 均通过。实时 ASR 首轮 `-001` 因验收客户端等待器误判且未发送 PCM，修正后用新固定键 `-002` 完成 5 分片、5 ack、终稿与用量留存；充值、重投和自动重试均未使用。所有供应商费用保持 `unknown`，实时终稿缺少起点的未确认区间和业务 WebSocket 路由缺口已记录。详见[当前版最小真实冒烟](../evidence/QA-AI.md#当前版最小真实冒烟2026-12-27-utc)与[脱敏归档](../evidence/QA-AI/real-20261227/SUMMARY.md)。本次只完成平台最小真实入口，不替代业务全流程、恢复、容量或最终签收，保持 `in-progress`。

**Seedance 外部阻断（20261227 UTC）**　同版 `14e58961` 仅做一次纯文本 480p 视频提交与一次只读查询；调用返回 `MODEL_PROVIDER_REJECTED`、`retryable=false`，无供应商任务号、输出或用量。未重投，当前供应商账户或凭据仍不可用；详见[脱敏记录](../evidence/QA-AI/real-20261227/seedance-real-20261227.json)。业务视频验收继续阻断。

**9aee 真实能力补充（20261227 UTC）**　release `9aee77e81c74`（当前部署 `14e58961` 的祖先，provider 实现未变）完成四条真实调用：MediaKit 深度、分离、VAD 与 HappyWan reference（视频+音频参考）均 `succeeded`。深度回放 89/89、分离输入语音相关 0.954663、VAD 410–2240 ms；HappyWan 产物 2.041667 秒、带 `AI Generated` 水印，回执 2000 ms。四条用量均为 `unknown/0`、费用未知；实时 ASR 业务 WebSocket 路由仍未接入。详见[9aee 补充证据](../evidence/QA-AI.md#9aee-mediakit-与-happywan-真实调用补充2026-12-27-utc)。这些平台侧成功不替代业务全链路、授权、费用与最终签收，QA-AI 继续 `in-progress`。
