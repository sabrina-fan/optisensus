# QA-AI 本地确定性回环（2026-12-27）

**范围**　当前工作树 `/Users/tongchong/Desktop/.optisensus-worktrees/20261227-1217/qa-ai`，分支 `work/qa-ai-close-1227`，基线 `367a2c7c`。仅使用合成素材、合成凭据和本地中台模拟器，未访问远端服务、Tailscale、SCRM 或真实供应商，未读取或输出密钥、`.env`、签名 URL 或私人素材，未改 `references/` 或其他工单。

**结论**　核对已提交实现后，发现并修复 1 处真实业务缺口，补齐 2 组 JM-004 公开 HTTP 边界回归，并为 IC-010 纯工具回执、重启续轮和规范化请求指纹补齐行为测试。IC-006 未发现新的本地产品缺口。QA-AI 保持 `in-progress`，工单六项验收标准均未签收。

## 1. 核对过的提交与对应结论

| 提交 | 核对范围 | 本轮结论 |
| --- | --- | --- |
| `a7a30617` | IC-010 系统手册、工具语义、查询范围与画布图操作 | 现有实现继续复用，未重复修改 |
| `7cc48731` | IC-010 只读续轮保留原生工具历史 | 已与纯工具回执测试交叉核对 |
| `ab5243c9` | JM-004 百炼提示字段、语言、热词权重、400 码点校验与校订稿保护 | 本地实现成立，补公开入口组合边界与请求指纹 |
| `b896f64e` | CY-011 研究引用校验与选题持久化 | 选题自身保存正常，选为草稿时仍丢失 `researchRun`，本轮修复 |
| `2213577c` | MP-006 语音档案版本锁定与预留退回 | 作为计量与恢复回归上游，不重复实现 |
| `45862a1a` | 画布只读工具续轮与 OCR 未知置信度 | 作为 IC-010 只读工具历史回归上游，不重复实现 |
| `367a2c7c` | 当前 HEAD | 上述新增测试与 CY-011 最小修复均建立在该基线上 |

## 2. CY-011：研究选题选为草稿时保留研究轮次

**真实缺口**　`StudioIdea` 已保存 `researchRun`，公开入口 `selectIdea` 先成功生成草稿，但 `selectDraftFromIdea` 未复制该字段。随后保存、编辑或重启后，选题与草稿之间的研究轮次关系丢失。

**先红后绿**　先补公开 HTTP 行为测试，再运行定向文件，修复前在 `apps/api/test/qa-booktext-references.test.mts:188` 失败：`AssertionError: actual undefined, expected '0123456789abcdef'`。最小修复是给 `StudioDraft` 增加可选 `researchRun`，并在 `selectDraftFromIdea` 存在时原样复制。复测覆盖选题生成、选为草稿、编辑草稿、进程重启后四项均保留同一轮次。

**提示词一致性**　本轮未改 CY-011 提示词。继续引用 20261227 离线对照：调研稿 system SHA-256 `f66dd46dbf8bcdbf4f6a8465e7d47d607db8af5a86c0d6d85418165f4df4aa1f`，完整用户与消息配对 SHA-256 `e80df326e01ba1e75569288538f925a18e4ac40e93c70c0ea813f6adc007aafc`。

## 3. IC-010：纯工具回执、重启续轮与原序历史

公开 HTTP 入口新增测试使用 `get_node` 合成只读授权和合成节点，验证以下行为：

1. 模型返回 `text: ''` 加原生 `toolCalls` 时，业务保留空的 assistant `content` 与同一 `toolCallId`、工具名和参数，不把纯工具调用改成正文回复。
2. 工具回执写入完整授权节点结果和当前画布上下文，工具定义仍来自 `canvas-assistant-prompt.ts` 与 `canvas-assistant/catalog.ts` 的公共手册和工具目录。
3. 进程重启后继续同一会话，下一轮仍按 `system → user → assistant(toolCalls) → tool → assistant` 顺序携带既有历史，后续只读轮使用 `historyRange {start:1,end:5}`。
4. 固定规范化请求指纹：同一轮工具续接为 `910eea92b906800f81b1ba52e95449e0e09b8bafe176f15e8f603aabd5a47f8e`，重启后下一轮首请求为 `1c093da85f42a92bbd6087fbc62e1182bc09c2c44d3235887eb2a0c0a0e40aab`。

指纹输入按固定字段顺序取 `expectedModel`（存在时）、`purpose`、`profileKey`、`parameters`、`input.tools`（存在时）、`input.historyRange`（存在时）、`input.toolHistory`（存在时）和 `input.messages`，排除传输上下文、trace、运行时幂等键，并把随机 `canvasId` 规范为 `<canvas-id>` 后计算 UTF-8 SHA-256。该值表示语义请求指纹，不冒充原始网络字节摘要。

## 4. IC-006：采样参数与原有提示词对照

核对 `apps/api/src/image-workflows/assistant.ts` 与只读原版 `references/InfiniteCanvas/upstream/service/workflow_agent.go`，助手请求继续发送 `parameters: { temperature: 0.2 }`，系列规划继续只发送文本与空参数，完整系统词、用户输入去除首尾空白和拒绝非 JSON 草稿的行为未变。

本轮 IC-006 HTTP 回归 6/6 通过，未改产品代码。`apps/api/src/image-workflows/assistant.ts` 公共默认系统词按 UTF-8 计算的 SHA-256 为 `117140adf07d0dc1ba4b17b2241517c07d255129d8472f3b429afd4c486f6e8c`，并由 `apps/api/test/ic-006-parity-http.test.mts` 逐字断言，本轮未见需要重复实现或改变预期的差异。

## 5. JM-004：百炼提示字段、热词、语言与请求指纹

**核对来源**　只读原版 `references/即梦自动生成工作台/app/transcription.py:19–25,42–48`。新版映射位于 `apps/api/src/jm/transcription-parameters.ts`、`transcription-policy.ts`、`transcription.ops.ts`、`transcription-sync.ops.ts` 与 `apps/web/lib/jm-transcription-form.ts`。

**全部提示字段**　新增公开 HTTP 回归同时声明 `hints`、`input_text`、`inputText`、`prompt`、`keywords`、`hotwordWeight` 和 `language_hints`。合成输入使用 `hotwordWeight=3`、`language_hints` 缺省中文和扩展汉字 `𠀀`：

- `hints` 逐字为 `可能出现的词语：热词，𠀀`，进入 `prompt` 后逐字为 `大家好，今天和大家聊一聊。可能出现的词语：热词，𠀀。`。
- `input_text` 与 `inputText` 保留调用方值，均计入百炼同一轮四个提示字段的累计长度。样本四字段合计正好 400 个 Unicode 码点，可提交。再加一个 `𠀀` 后为 401 码点，返回 `400 JM_MODEL_PARAMETERS_INVALID` 且零送单。
- `keywords` 独立保存规范化后的中文逗号分词，不混入四个提示字段的 400 码点合计。
- 规范化请求体指纹固定为 `c0ed4bce03e613e5c919d5ac1939a9cea7cdc3189afed2cfc6ed302d6a53d1bd`。该指纹包含 `contractVersion`、精确 `model` 和 `source.readGrant` 的固定摘要、字节数与基准版本占位，剔除随机幂等键、运行时上下文、签名 URL 和过期时间。

**热词边界**　新增公开 HTTP 回归还验证：`hotwordWeight=50` 时 50 个词接受、51 个词拒绝；非 ASCII 词 15 码点接受、16 码点拒绝；纯 ASCII 词 7 个片段接受、8 个片段拒绝。500/600 字、60 词、空白提示、缺权重和非法权重继续由原有领域与 HTTP 测试覆盖。

**语言**　`language`、`languageHints`、`language_hints` 三个别名缺省补 `zh`，显式语言和档案默认值优先，通用 provider 不自动补语言。该行为由现有 API 单元测试与 Web 表单测试继续覆盖。

## 6. Whisper 解码差异与时间、恢复、输出边界

**Whisper 差异登记**

| 原版 faster-whisper 行为 | 新版本地可核对行为 | 处理结论 |
| --- | --- | --- |
| `language='zh'` | 百炼语言别名缺省补 `zh`，可被显式语言或档案默认覆盖 | 已核对本地映射，真实供应商行为待联调 |
| `initial_prompt = 大家好，今天和大家聊一聊。` 加关键词后缀 | 导出为 `prompt` 字段，`hints` 使用 `可能出现的词语：…` 前缀 | 提示文本逐字核对，未改预期 |
| `hotwords=keywords or None` | 规范化 `keywords`，档案声明独立 `keywords` 时校验权重与长度 | 已核对本地映射，默认语音档案可能只声明语言 |
| `beam_size=5`、`temperature=0.0`、`vad_filter=True`、VAD 500/400 ms、`word_timestamps=True`、`condition_on_previous_text=False`、`chunk_length=20` | 当前 JM-004 标准档案映射不会自动注入这些解码参数，也不在本地执行 faster-whisper 解码 | 属真实模型适配差异，不能宣称参数完全一致，列为外部阻塞 |

**时间**　10 秒合成回执的句段为 `0–4280 ms` 与 `5760–9720 ms`，总时长为 10 秒，远端阶段映射、进度稳定和完成后 100% 均有回归。恢复用例同时覆盖失败、空回执、乱码、异常标点和长段漏词，均保留既有校订稿与备份关系。

**同步与流式输出**　`models-rejection` 5/5 通过，确认合法 `maxTokens=10` 原样传递，非法及越界输出限制在触达供应商前拒绝。`models-stream` 5/5 通过，确认正常分块顺序、重放不重复调用、断流保留已收 `部分`、`stream.complete=false`、查单和重放一致、取消不重复调用。当前 MP-005 视图与本地模拟器没有供应商 `finishReason` 或独立截断标记，因此“供应商命中 `max_tokens` 后部分文本如何区分”不能在本地确定性证明，需要真实同版供应商回执。

**缓存失效、异常、取消和单次计量**　`jm-004-lookup-http` 7/7 通过，覆盖撤权后只读找回原单、换模与异参不释放、停用与目录瞬断、同模型重新发布参数 schema 后只查不重交、旧记录无指纹时只查回。`jm-004-recovery-http` 6/6 通过，覆盖丢回执、换片、换语言、只有语言字段的档案、查不到原单和回执片源不符。`budgeted-call-speech-http` 12/12 通过，覆盖预留、结算、取消、4xx 释放、5xx 待核对、迟到用量、跨命名空间隔离和同键重放单次结算。

## 7. 本轮修改文件

- `apps/api/src/books/studio-types.ts`
- `apps/api/src/book-studio-ideas-support.ts`
- `apps/api/test/qa-booktext-references.test.mts`
- `apps/api/test/support/book-studio-http-client.mts`
- `apps/api/test/ic-010-parity.test.mts`
- `apps/api/test/qa-ai-file-asr.test.mts`
- QA-AI 工单与证据文件

## 8. 测试与门禁

| 命令 | 结果 |
| --- | --- |
| `pnpm --dir apps/api build` | 通过 |
| API 定向 13 文件串行回归（含 CY-011、IC-006、IC-010、JM 全字段、恢复、查单、预算、流式与同步模型入口） | **87/87 通过**，192.5 秒 |
| `pnpm --dir apps/api exec node --test --test-concurrency=1 --test-timeout=180000 test/models-rejection.test.mts` | **5/5 通过** |
| `pnpm --dir apps/web exec node --test --test-timeout=180000 test/jm-transcription-model.test.mts` | **17/17 通过** |
| `pnpm check` | 通过，JS/TS 4423 个、Python 33 个、TS 7.0.2 |
| `git diff --check` | 通过 |
| `pnpm verify` | 退出 1：`pnpm check` 部分通过，`unused:check` 报 `JM_REFERENCE_ROLES`、`CreationRankingEntry`、`PopostDub` 三个未使用导出。三个文件相对 HEAD 均无改动，本轮未改无关代码、未关闭检查、未调基线 |

首次 `pnpm check` 发现 `apps/api/test/ic-010-parity.test.mts` 格式差异，并因当前工作树缺少 `.venv` 的 Python 检查工具退出。执行定向 `pnpm fix` 后，使用 `UV_OFFLINE=1 pnpm python:sync` 依据锁定依赖创建本地 `.venv`，未联网下载或改锁文件，随后 `pnpm check` 通过。

## 9. 外部阻塞与保持未签收

1. **真实同版百炼文件转写联调缺失**，本轮没有授权凭据、真实供应商调用或真实输出截断回执。
2. **真实同版火山实时转写联调缺失**，本轮没有 WebSocket 真实服务或供应商侧错误、断开、截断、计量回执。
3. **供应商解码参数一致性与输出截断语义未闭合**，尤其是 Whisper 的解码配置、百炼/火山真实模型参数映射、`max_tokens` 命中后的行为，以及 `finishReason` 或等价终止原因。
4. **真实费用、留存与账单未核对**，没有付费调用和真实用量账本。
5. **真实 COS、当前不可用的 Seedance 和远端模型目录授权变更未验证**。
6. **原版授权无损样片、原版回放、人工质量复核未完成**。历史人工评分要求已按工单更新取消，但授权样片与原版回放的证据缺口仍保留，不能据此签收一般转写质量。

## 10. 截图与交付状态

本轮只有 API 行为、持久化与公开 HTTP 回归，没有 UI 或页面入口改动，因此无法提供能反映本次改动的页面截图。所有结论来自本地公开 HTTP、领域和 Web 表单模型测试。最终只做本轮负责文件的本地提交，不推送、不部署。
