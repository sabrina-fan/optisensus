# QA-AI · 【三个工作台】模型调用、提示词与语音流程一致性

**What to build:** 从三个原项目的实际入口追到模型调用，以相同合成输入逐项对照新版流程、完整提示词、请求参数及结果处理。真实接口只做经授权的最小冒烟测试，优先复用同版本证据。

**Blocked by:** ENG-ENV、MP-005-I、MP-005-S、MP-006-R

**签收前置**　CY-004、IC-015-B、IC-016、JM-013

分工作台记录差异。取消模型主观评分、听感盲评、跨模型优劣排名和批量付费生成对比。Agent 评测由 ENG-EVAL 单独交付，QA-SEC 复核。

**Status:** in-progress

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

**剩余核验**　补齐未覆盖的调用分支、供应商出口完整消息和参数、回执与计量对照。历史文本、TTS、OCR、文件和实时转写抽检与缓存回归见 [QA-AI 证据](../evidence/QA-AI.md)，待逐项核对版本和路径。与 QA-JM 共用 [HappyWan 真实回执](../evidence/QA-AI/happywan-smoke-20261226.json)，不重复付费。存储按本轮 COS 模拟范围记录。历史评分缺口不再阻断。

## 验收标准

- [ ] **QA-AI**　按 IC、CY、JM 的功能编号登记原版版本、文件和入口、触发条件、分支与调用顺序、提示词来源、模型参数、新版对应入口和测试。覆盖实际使用的模板、动态片段及默认值。标明仅适配、未调用、无提示词及新增能力的依据。原版缺证据时保留缺口。
- [ ] 自动核对原模板及固定合成输入渲染后的完整请求。在供应商出口用测试替身捕获最终消息，按角色、顺序逐字比对系统指令、用户内容、历史上下文和工具描述。检查变量替换、空值、空格、换行、标点、转义、拼接与截断边界。按解码后的文本比较，不裁剪或归一化。逐项保存 UTF-8 指纹和脱敏差异位置，禁止用新版输出重录原版预期。
- [ ] 比较模型配置、采样参数、输出限制、媒体引用及响应格式。模型或 API 更换时列出参数映射。未经确认的提示词或行为差异阻断对应功能，列出原值与新值的脱敏差异、原因、影响编号和负责人决定。批准后保留原基线并补差异回归。
- [ ] 离线回放成功、空结果、异常、超时、取消和重复回执，核对解析、保存、重开、查单与单次计量。验证模型、音色、时间粒度或授权变化时缓存失效。不得静默换模或转自托管。
- [ ] **QA-SPEECH**　分别用固定回执和合成音频验证三台各自的转写、标点、重复句、末字、繁简、时间戳、字幕、静音处理、旁白与音画时长。无提示词的接口核对热词、语言、音色和参数。保留产品内的用户复核流程。
- [ ] 每种不同的真实接口路径仅做最小授权冒烟，核对请求受理、结果取回、解析、保存和用量。记录版本、脱敏回执与产物摘要，复用同版同路径证据。模拟、人工导入与未获授权项单列，缺授权不得实调。无需逐功能反复付费生成，接口成功不能代替流程与提示词对照。
