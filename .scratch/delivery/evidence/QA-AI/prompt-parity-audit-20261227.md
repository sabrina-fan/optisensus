# QA-AI 三工作台提示词离线对照 · 20261227

**结论**　维持 `in-progress`，六项验收不勾选。对照了 22 组原版固定文本或确定性拼接片段，UTF-8 全部相同。83 个定向文件首轮 519/529 通过，1 项初始化异常复跑通过，9 项首轮失败。其中 IC-010 四项、JM-007/010 三项为旧请求断言漏列字段，JM-012 和 JM-013 各一项为旧测试状态假设与测试替身瞬时故障缺失。后续按当前两仓契约修订旧测试与测试替身，未改产品代码，最终按组复跑 **529/529** 通过；首轮记录保留在下方。其余通过项只覆盖列明的样例和边界，尚未取得三台全路径供应商出口的同输入对照。

**范围**　按指定文件名归档，本机日期 2026-12-26（PST）。业务仓 `feature/sunwentong`，起点 `f00bb911fdc9230b9722fb49f487787f8bc2df2f`，开工时工作树干净。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2。沿用 [QA-AI 工单](../../issues/QA-AI.md) 和[历史证据](../QA-AI.md)。从根目录只读解析快照，无导入、安装或执行。只用合成样例、回环服务和本地模拟网关。未连接真实模型、付费、使用私人素材或改写原版基线；后续只修订新版旧断言和测试替身。

## 失败与复验

- **IC-010 的差异在 `input.historyRange`**。首轮无历史时，期望未列该字段，实收为 `{"start":1,"end":1}`。首次失败分别在 `ic-010-parity.test.mts:63,340` 和 `qa-ictext-context.test.mts:73,156`。对照 TAP 中的 expected 和 actual，逐字段核对消息和工具，保留数组顺序，未发现正文差异。对象键的展示次序不影响深比较。失败用例后续断言（包括提案第二轮）不作通过计。
- 新版 `canvas-assistant-run.ts:207–238` 以系统和上下文后的索引计历史区间，`canvas-assistant-gateway.ts:26–36,197` 把区间随消息发送。提交 `082b3e52` 引入长对话预算处理，`qa-ica-history.test.mts:109` 明确检查有历史时的 `{start:1,end:19}`。四例均在空区间处中止。需 IC-010 与 MP-005 负责人核定空历史字段约定，再按该约定处理并复测。未裁掉字段放行，也未据此判定供应商拒收。
- **IC-017 首轮前置失败**。`ic-017-prompts.test.mts:57` 的首例在 `support/platform-admin-http.mts:114` 合成管理员初始化时返回 HTTP 500 / INTERNAL_ERROR，尚未进入分镜比较。原文件独立复跑 5/5 通过，原因未定，保留首次记录。
- **JM-007/010 的差异在顶层 `expectedModel`**。`jm-007-original-request.test.mts:25,180,295` 分别在第 42、235、319 行调用 `assertRequest`，第 145 行完整请求比较失败。三次失败均已先通过第 140–141 行的实发正文与回执逐字比较。期望漏列版本锁，实际值为 `{"modelId":"vendor-l-seedance-jm-generated-v1","configVersion":1}`。按字段路径和媒体索引核对首轮与复跑 TAP，未见其他差异。首例与第二例停在首段，第三例停在第二段，不签收后续换装、续段及重做。
- [MP-005 0.7.0 的报价锁](../../../../contracts/mp-005/README.md#按报价锁定模型)明确允许该字段，且不传给供应商。`395ce942` 之后 `jm/generation-submit.ts:145–146,278` 使用已经核价的模型与版本，`support/qa-jmscenes-request.mts:102–104` 已断言同一字段。此处定位为旧测试预期遗漏，应由 JM-010 维护方在原断言中核对锁定值，保留逐字与整单校验。
- **JM-012 取消与预留分开核算**。`qa-jmtext-remake.test.mts:103–122` 确认已取消、未切换片头和版本、手改仍在。预算断言预期 cancelled + settled，实收 review_required + settled。用相同合成流程另查 `readBudget`，原片结算 80，重做单 `platform_usage_unknown`，预留 500、结算 0、实测量 null（测试账本单位）。`jm/budget-receipt.ts:193–204,221–230` 区分 released 与 unknown。对照 `qa-jmbill-receipt:111`，确认释放且无冲突才退预留。需 JM 计量维护方分别固定释放、未知、迟到费用回执，不能将未知视为免费。
- **JM-013 原单持续 503**。`qa-jmtext-boundary.test.mts:141–162` 合成 2.4 秒重复句片段，首次查询失败后将模拟器默认场景改为成功。重试期望 passed，实收 review。通过同一合成夹具另查，两次复核 HTTP 200、放行均 409。POST 依次为 `/v1/speech/transcriptions`、`/v1/speech/transcriptions/lookup`，无分析 POST。新版 `jm/segment-review-evaluate.ts:131–153` 恢复时查原单。`support/mp-006-simulator-routes.mts:33,52,95–100,164` 在建单时保存场景，原单仍保留 getFailure。此例的第二次转写提交预期与找回逻辑不同，未验证恢复后的末字和静音。需 JM-013 维护方用原单查询先失败后恢复的场景核对只提交一次、只补分析和最终放行。
- 两项补查复用测试对外 HTTP 入口与合成夹具，未改测试。按 verify-optisensus-formal 的范围核对 `docs/pstack.md` 和 `tools/formal/Frame.tla:35–41`，MP-003 的单键抽帧模型未描述 JM 模型费用未知或语音查单。本轮无该协议变更，未运行 `pnpm formal`，不据此签收 JM。

## 后续复验收口

首轮 9 项稳定失败均已定位到新版旧断言或测试替身，未发现需要改产品代码的确定性缺陷：

- **IC-010（4 项）**：`input.historyRange={start:1,end:1}` 是当前 MP-005 长对话协议允许的空历史区间，正文、工具及顺序未变。`ic-010-parity` 与 `qa-ictext-context` 补齐该字段，并保留第二轮 `{start:1,end:4}` 的精确断言。
- **JM-007/010（3 项）**：MP-005 `0.7.0` 报价锁要求业务请求携带 `expectedModel`，平台不向供应商转发。`jm-007-original-request` 的整单断言补齐当前核价版本 `{modelId,configVersion:1}`，逐字正文与媒体顺序断言不变。
- **JM-012（1 项）**：平台用量未知时不能释放用户预留。测试用 `setUsageOverride(...,{state:'released'})` 模拟独立查单确认释放，再断言取消后预留结算；未知用量保留 `review_required` 由现有其他用例覆盖。
- **JM-013（1 项）**：旧模拟器让一次 `GET 503` 永久留在原转写记录，产品按原幂等键查单复用的行为本身正确。测试替身改为一次性瞬时故障，并严格断言重试路径为转写建单、原单查询、分析提交，不重复提交转写。

当前两仓版本按原 83 文件分组复跑如下。IC-017 首轮合成管理员 500 未复现，完整复跑包含该文件；两次测试进程间的瞬时连接错误也保留首败，并在单独及整组复跑通过。

| 分组 | 文件 | 本轮通过 / 总数 | 退出码 |
|---|---:|---:|---:|
| IC | 30 | 152 / 152 | 0 |
| CY | 20 | 65 / 65 | 0 |
| JM | 18 | 235 / 235 | 0 |
| 补充语音、原片、图鉴与视频节点 | 9 | 40 / 40 | 0 |
| Web | 4 | 20 / 20 | 0 |
| JM 计量与恢复对照 | 2 | 17 / 17 | 0 |
| **总计** | **83** | **529 / 529** | **0** |

补充组首次复跑 39/40，`book-studio-reference-http` 一次 `ECONNRESET`，单独 3/3 与整组 40/40 通过。JM 计量与恢复组首次复跑在启动钩子遇到一次 `ECONNREFUSED`，单独 14/14 与整组 17/17 通过。两次均为瞬时连接错误，未据此修改产品；首轮日志保留在本机 `.cache/qa-ai-recheck-*.tap`，不入仓库。全部组均无跳过或取消。

## 功能、请求与证据

版本依据见[原版行为与效果基线](../../../../docs/baseline/original-behavior.md)和[原包摘要](../../../../docs/baseline/release-sha256.txt)。下表新版路径以 `apps/api/src/` 为根，W 表示 `apps/web/`。测试名省略 `apps/api/test/` 和 `.test.mts`，W 测试位于 `apps/web/test/`。区分原文静态比对、固定输入模拟出口、业务行为和待核路径。模型档案及参数均限合成设置。

### IC · 无限画布

U 为 `references/InfiniteCanvas/upstream/`，公开版 `7db82413a275773e621d3dffc614894e7a1a6b20`。页面相对 U 下 `web/src/app/(user)/`。P 为 `references/InfiniteCanvas/portable/` 0.8.5，私有提交未知。P 页包相对 `web/.next/static/chunks/app/(user)/`。

| 功能与触发 | 原版来源 | 新版入口及请求 | 定向测试与边界 |
|---|---|---|---|
| IC-003 节点生成 | U `canvas/components/canvas-node-generation.ts:36–133,212`、`canvas/[id]/canvas-client-page.tsx:3371` | W `app/ic-001/canvas/canvas-node-request.ts` → `model-gateway-generation.ts` 等。按连线和选中项取正文，区分纯文本、双图、首尾帧、语音 | W `ic-003-parity`、`qa-ictext-{nodes,generation}`、`qa-icvnode-http`。验证重复引用、换行、负向排除、首帧版本和重放，未覆盖全部模型 |
| IC-004/007/008 镜头、全景、生图和视频 | P `canvas/[id]/page-6deea4affe1289d6.js:1,2810`，U `canvas/utils/canvas-panorama.ts:6–32`、`image/page.tsx:396`、`video/page.tsx:482` | W `lib/camera/{camera-control,panorama-prompt}.ts`、`lib/ic-generation-prompt.ts` → `mp-005-generation.ts`。全景有图和无图区分，普通视频例为 6 秒竖屏，图、视频、音频按序，负词独立 | W `ic-004-camera-prompts`、`qa-ictext-{image,video}`。7040 组合摘要与两种表单的模拟出口分开核验，不外推其他模型 |
| IC-006 图片工作流 | U `web/src/components/workflows/creative-workflow-workspace.tsx:591–609,1864–1912`、`service/settings.go:127`、`service/workflow_agent.go:212–229` | `image-workflows/{assistant,planning,generation}.ts`。助手专用词、默认或短回退，文本先于图片。普通模板替换变量，布尔值转文字，追加字面负词。系列 1–20 张，双换行拼段，先规划再逐图发单 | `ic-006-parity{,-http}`、`qa-ictext-{batch,series}`、`qa-icw-*`、`qa73-icw-prompts`。含空串、Unicode、默认值、非 JSON、超限、改词和版本锁。原版含无需审核分支，自动派发条件待单列确认 |
| IC-009/012、SH-004 引用与配置 | U `prompts/page.tsx:17`、`web/src/app/(admin)/admin/prompts/page.tsx`、`service/settings.go:123–195` | `prompts/snapshot.ts`、`prompt-http.service.ts`、`ic-system-prompts.ts`。库引用冻结正文，空间覆盖 image/video/text/workflow/workflowAgent，默认无覆盖 | `prompt-http`、`prompts-domain`、W `prompt-library-query`、`qa71-ic-system-prompts-http`。配置读回和越权仅证明管理行为 |
| IC-010 画布助手 | U `canvas/agent/skills/core.ts`、`canvas-agent-skills.ts:80`、`canvas-agent-context.ts:75–98`，P 同上画布页包 | `canvas-assistant-prompt.ts`、`canvas-assistant-run.ts` → `canvas-assistant-gateway.ts`。公共手册选段、授权节点、工具说明、轮次与提案。正文和提示词各 4000 UTF-16 单元 | `ic-010-parity`、`qa-ictext-context`、`qa-ica-*`。原文四段指纹见 `ic-010-parity:311–329`，手册选段和受控工具有适配，四例失败如上 |
| IC-014/015 旁白、复刻 OCR 与人声 | P `desktop/popost/voice.ps1:6`、`replica.mjs:58` → `analyze.py:122–132,259–333,355–371` | `popost/speech.service.ts`、`remake-plan/{ocr-dispatch,analysis.service}.ts`。RapidOCR 无提示词，替换为 `vision.ocr`，PNG、毫秒位置、`ocr-default`、空参数。人声走独立分析 | `ic-014-speech-lookup`、`ic-015-{ocr-parity,speech-lookup}`、`qa-ictext-voice`。验证取样、阈值、失联查单与重放，识别文字和音色效果未比 |
| IC-017 脚本直连或先分镜 | P `script-video/page-0c0ac75aa0d49120.js:1`，零基偏移见脚本 | `script-video/{prompts,model.service}.ts`。分镜 system → user JSON，`script.storyboard` 参数为空对象。直连按指令、原稿、拍摄要求双换行拼接。开分镜仅用指令和非空分镜回执 | `ic-017-prompts`、`qa-icsv-*`。空白回退、引号、反斜杠、重复句、180 位边界、重开与工作流锁版。首次失败另记 |

IC-001/002/005/011 的项目、编辑、导演与素材入口，本轮只追到被引用的输入。IC-013 Hypit 编译和 IC-016 深度捕捉的独立调用未完整追踪，不推断全程无模型。IC-015-B、IC-016 的业务签收仍按各自证据核查。

### CY·Studio

原版 `references/CY-Studio/app/`，分享版 1.3.0（包日期 2026-12-19）。`planner.py:316–328` 的 Chat 分支发送 messages、可选 reasoning_effort，Responses 分支为 input、store=false、可选 reasoning.effort。新版走档案配置与 MP-005。以下均未捕获供应商适配器最终的 model、推理强度、采样或输出上限。

| 功能与触发 | 原版来源 | 新版入口及请求 | 定向测试与边界 |
|---|---|---|---|
| CY-001/004 停顿与文案配对 | `engine.py:242,507`、`web/app.js:144,256,315,342` | `editor/pause-cuts.ts`、`script-pairing-{http,platform}.service.ts`。自动或手选稿后取原声时间，缺时间保留人工复核。停顿裁切需确认 | `qa-edittext-{pauses,pairing-http,boundaries}`。重复句、末字、并发与重开。未证实原识别引擎的解码参数一致 |
| CY-005 参考片研究 | `task_codex.py:47,60,996,1014`，`engine.py:439–454` | `reference-model.service.ts` 的 vision 分支使用 `reference-proposals/vision-text.ts`，原自定义工程 developer 指令映射为 system，user 文本和图片、受控取帧工具。propose 分支为五帧摘要、`style-default`、`tone=clean`、`cy_style_proposal` JSON Schema | `qa-cyref-{vision,motion,authorization}`、`cy-005-parity{,-http}`、`qa-edittext-gateway`。八图样例、六时刻运动和五帧摘要分开。原工具集合、工程路径和模型协议不同，待确认 |
| CY-006/007/008 审批后改片与重开 | `web/task-codex.js:322`、`task_codex.py:810,825–841,996,1014` | `edit-revision-model.service.ts:70–105`。定位文案保留播放器序号、版本、时间，按审批目标生成结构化补丁。原 prompt 上限 14000 字符，新版测试覆盖输入 4000 与网关 32 KiB | `cy-007-parity-http`、`qa-cyrev-http`、`qa-edittext-{gateway,boundaries}`。原版可操作工程，现限制补丁，角色、工具与边界须审定。`qa-cyoriginal-{hold,render}` 验证原片工程持有和渲染，不能充当原提示词证据 |
| CY-009/011 参考视频与图鉴 | `book_render.py:69,78,116`、`gallery.py:31,137` | `books/studio-reference.ts:113` → `book-studio-reference-model.ts`。有片先分析六帧再规划，有图鉴再融合。三段 system 原文相同，逐次校验颜色、动作与来源 | `book-studio-reference-{gallery,http,layout}` 配合静态脚本。动态帧字节、图鉴顺序和工具外层待完整对照 |
| CY-010/011 PDF 选题 | `book_studio.py:454–492` | `book-studio-ideas-support.ts`。跳前三页，正文须超过 240 码点，按步长取至多 18 页、每页至多 1600 码点、最近 10 条参考。基础稿本地生成，AI 分支 system 后接带空格的 user JSON | `book-model-http`、`qa-booktext-{ideas,references,parity}`。覆盖 240/241、扩展字、标题空白和无效引页。原 research_run 追加词、限定参考与强制绑定尚未核齐 |
| CY-012/015 自由创作和混批 | `book_free.py:23–30,89,149–180,216–222,378–402`、`book_mix.py:125–128`、`book_batch.py:119` | `books/creation-free-prompt.ts`。确认后锁定转写时间，导演 system、含音效键的前缀、紧凑 JSON、结构化结果，失败分支检查修正与重复确认 | `book-model-http`、`book-free-repair-http`、`book-studio-creation-free-domain`、`qa-booktext-{timeline,batch,parity}`。覆盖空要求、批次序号和重开，待核全风格、随机种子与修正提示 |
| CY-013 原稿校对 | `book_alignment.py:36–44`、`book_animation.py:127–150` | `manuscript/{proofread,sequence,plan}.ts`、W `lib/manuscript-model.ts`。识别后按原稿与时间校对，冲突保留识别值 | API 和 W `cy-013-manuscript-parity`。验证繁简、数字、重复句与截图时间，属于回执处理 |

CY-002/003 的自动选镜与代码动画指令、CY-014 配乐和 CY-016 交接未完整追到出口。CY-017～020 仍按待定占位处理。

### JM · 即梦自动生成工作台

原版 `references/即梦自动生成工作台/app/`，Windows 便携版 20261219。新版下表以 `apps/api/src/jm/` 为根。原版 `browser_worker.py:574–614` 先准备引用，再填编辑器并依次绑定素材。新版 `generation-plan.ts` → `generation-submit.ts` 固定档案版本、prompt、durationSec、draft、omniReferenceTaskType 和媒体引用。此处只验证新版业务请求。

| 功能与触发 | 原版来源 | 新版入口及请求 | 定向测试与边界 |
|---|---|---|---|
| JM-004 转写 | `transcription.py:19–25,42–48` | `transcription-{policy,views}.ts`、`transcription.ops.ts`。原 Whisper 有问候初始词、可选关键词后缀和热词，中文、beam=5、温度 0、VAD 500/400 ms、逐词时间、20 秒块。模拟请求核到 zh、keywords、medium | `jm-transcription-policy`、`qa-jmtext-boundary`。空词、混合分隔、600 字上限。MP-006 未在该处暴露 initial_prompt 与解码参数，列为适配缺口 |
| JM-005 分段 | `core.py:55,150`、`balanced_segments.py` | `pace.ops.ts`、`balanced-segments.ts`。显式应用才重排，换音色清旧测量 | `jm-005-parity-{http,segmentation}`。14/15 字、1500/1501 ms 停顿、5/30 秒及保留手改。汇总回执未证明原始词时间 |
| JM-001/006/010/015 连续口播 | `core.py:12,113–144`、`shooting.py:12–131`、`tour_camera.py:44–45`、`prompt_budget.py:32–49`、`unified_save.py:177–197` | `prompt-rules.ts:139–192`、`prompt-copy.ts`、`prompt-budget.ts`、`prompts.ops.ts`。手改优先，否则按任务和轮次取日光、场景、服装、语速及结尾。连续段人物 → 首段尾帧 → 音色，首段不带尾帧 | `jm-006-original-{word,round}`、`jm-006-prompts-{domain,http}`、`qa-jmscenes-narration`、`qa-jmtext-boundary`。覆盖默认、自拍、车辆、重复句、换轮、万码点压缩、14500 UTF-16 本地上限及 4000 合成档案拒绝。未覆盖全部自由组合 |
| JM-007/008/010 场景带看 | `tour.py:126–140,198–245`、`tour_itinerary.py:58–72`、`wardrobe_reference.py:23` | `tour/{rules,segment-model}.ts`、`generation-references.ts`。文字先场地后产品，媒体按人物、音色、可选产品、场地、首段服装的顺序。三段工厂例为 24/22/20 秒，`video-generation-tour`、9:16、480p、draft=true、watermark=false、count=1 | `jm-007-original-{direct,plan,request,round}`、`jm-007-tour-optimize`、`qa-jmscenes-{tour,route}`。核对逐字输入、附件组合与换装，模拟档案不能证明真人或无水印授权 |
| JM-009～013 重做、找回和复核 | `segment_remake.py:17`、`task_restart.py:71`、`core.py:215–233`、`speech_review.py:35–106` | `generation-remake.ts`、`generation-submit.ts`、`segment-review.ops.ts`。重做按预览锁定手改、版本和报价，重放找原单，转写成功才分析 | `jm-010-order-parity`、`qa-jmtext-{boundary,remake,versions}`。区分请求摘要与文本指纹，保留末字、静音、历史片段提示和人工复核。真实费用待核 |

JM-002/003 仅覆盖素材引用和档案前置，JM-014/016 合成与回收只涉及已生成版本。本轮没有据此判定其余分支无调用。

## 指纹与复算

所有文本按解码后的 UTF-8 计算 SHA-256，不额外去空白、合并换行、转换繁简或归一化 Unicode。JSON 分隔符沿用对应路径。以下是独立读取原版后与新版比对的 22 组数据，顺序为 IC 7、CY 7、JM 8。CY 自定义工程指令含 `task_codex.py:996` 的追加段，不能只取第 60 行。JM 的 next 合并普通非末段和收势两段。各行依次为名称、字节数、指纹。

```text
workflow 1607 117140adf07d0dc1ba4b17b2241517c07d255129d8472f3b429afd4c486f6e8c
fallback 103 7ec0dc2965200912e0a516111650eac54bd5bfcfddc4b718d04fa19221c3896e
STORYBOARD_SYSTEM_PROMPT 522 16a5f7cd20e88c917025668502c7b00113befcb380be04a1054efea5984e5f3d
DEFAULT_SHOOTING_REQUIREMENTS 168 306f488c580586bb0176b820f7ad7c7a3d84dd217bfc1e6bb385778f7bdd83ba
FALLBACK_SHOOTING_REQUIREMENTS 63 c3d614035e6cba733135d112cdeb63fe72729496a7401704d8e944eb75fdf63e
VIDEO_PROMPT_WITH_STORYBOARD 45 97fe4a71bb42ca6dba745e9edaa6b422964dfb9f0e9a21a393dac583302806d6
VIDEO_PROMPT_NO_STORYBOARD 189 2cff8330e2be52b91a3bf5d4033339a0d9132abf8769c91c2ab675e9dbcad5fe
developer 1763 e7fd45a83951b7cbbccfc611b0dd67bcb324ab37625ee03e620c053ed6852000
ideas 948 f61606290e8b0b0a68c940722f0d2c5b29bfc9ab43b58c12598e84b8d577ce2d
analyzePrompt 520 644f1ec3f264d1dad8aba748d3cc30c4eadb4bd1ebbac691daca4a80b194feca
planPrompt 581 d00614e138db377a7a0b79438f7fa5bf1c254c6f7af2dd03e1cbcebaac1735da
stylePrompt 861 0e1af47f423068a0d75fca51b42dc5cabc0323511940be5dbfd9642bc87c654e
director 199 445733ee0e87bd13ab29c4004b698fad1e792a14ded10f633cf3c4ce1d2e6acf
free-prefix 4879 332ba56956b10cf1c66d1d5a48f85c90558514c6378b0824c436f522dae6fec6
scene 1179 2fa9c44e96a7971efa5f98f843f8fada1e2e54bc24394d0acdf0f67116b0f475
end 42 5fd30b7910adcfa91ac1ebb4c98077196e0e359e7111c09e4915d2891fbc7b9d
next 446 dd5d05094e87c1a293dc61efe704e4a27546c416085df91c143bf163423d72e6
middle 282 b1d46b56d0bd1cbaebab477282b3b97b108c0dc8b88752f48d2a932ba813b566
morning 33 e85f986168b267aaa9218aa003c6a0395e31a8a6313c50a42bf6c76ec4b7aeb8
afternoon 33 5c2ca572e0fb8fa442255d409bb62b61473dac78e26977e026df92dc34ffa9c7
speech 93 546a2026e05c8162e1feafb4d8437311dc8140892f832c4edb639db630beb149
clarity 87 3e9ffa50612390e606bfae70899fb4d674d01f99b29aa7201583f0a019b07a38
```

### 动态样例

前三行分别是 IC-017 竖屏 8 秒和横屏 12 秒的紧凑 messages 数组，以及关闭分镜时的直连 prompt。第四行是 CY-011 合成图书第 4–6 页的 user 文本。四项由原版文字与测试输入独立拼接，和现有断言的固定值相同。最后一行是 CY-011 完整 messages 紧凑序列化值，另用 TAP 日志解码后核对了该次记录中的 purpose、profileKey、parameters 和 input。报告器转义还原发生在 JSON 解析前。

```text
IC-017-9:16 795 10a1c832efa2975eb585498d9df0d6e14983f9392b609fa74f29b9b775719147
IC-017-16:9 756 3b39076a5298cfe32db6fcf67282a0e61387114ac72fabb63af9895e3ccf2d25
IC-017-direct 284 a54b61421b7d8f18ace931aca97131f7bd0b6790651e3b6f7b1ed45369b8ff53
CY-011-user 2501 e7212211bd7facbd14efdbc61b1195dc6f0ec622c7c959337982b98f946960c0
CY-011-pair 3606 e80df326e01ba1e75569288538f925a18e4ac40e93c70c0ea813f6adc007aafc
```

下表引用测试的独立预期或运行时诊断，不把新版实收回填为原版预期。日光分支随合成任务与轮次决定，列出两个基准不代表每次都走两个分支。

| 位置与对象 | SHA-256 |
|---|---|
| W `ic-004-camera-prompts:39–51` 全部组合，按机身、镜头、焦距、光圈枚举，每条加 LF | `fc171068df59ddb117f3047140787a45573e7616f0e28a1b997389a84b7a49d2` |
| `qa-ictext-series:45–46` 单 user 消息，1 张、空风格 | `3833991e7de761b380561b0d0b9017dd01bca80fa48e0ae2965214d2e6669ec1` |
| 同上，20 张、缺省风格 | `096a37a523aec8454a96ae7227f9d98a716a7fb37590b7ae394d71315b7cdd82` |
| `cy-005-parity-http:71` 仅本次五帧提案 system，user 含动态资产 ID，不作稳定基准 | `7e6aa4f2a64c0a2e24795bba4299a225c1e0b984cd143eea2e4e1b6aca5727ca` |
| `jm-006-original-word` 固定机位首段早晨 / 下午 | `5cc0c097fa2e208e7c3189fc9f2bd870b6d733e915a120554fcb501bd7fd1723` / `1eb2672a2bf87c74e6726d09ca355c3a3e447072720738de39522c5c2c8269cd` |
| `support/jm-007-original-factory.mts:66–86` 24 秒首段早晨 / 下午 | `35218736c1a08a48cbc7e7a15319996af94357ced76b096bb27bdde008459195` / `2e31608a35ad954162417ba1dd173e3073175b0785463f9f5845b55f1438f6b4` |

JM-006 另有自拍、车辆、自填、续段、末段与手改，完整清单见 `jm-006-original-word.test.mts`。JM-007 的独立填充模板、22/20 秒续末段见上述 factory。场景集合见 `support/qa-jmscenes-fingerprints.mts`，`support/qa-jmscenes-request.mts:84–102` 先确认预期属于集合，再核实实收与预期及请求结构。

<details>
<summary>19 个原版文件的原始字节 SHA-256，路径相对 references/</summary>

```text
9903c9450b8f4f8a04c88af5f9847823852297c0bc6b8a35bb481b296aff09da InfiniteCanvas/portable/web/.next/static/chunks/app/(user)/script-video/page-0c0ac75aa0d49120.js
8a203e42d06e5521346d028e218ffe0458a3883faea384c954011d0e740f4816 InfiniteCanvas/portable/web/.next/static/chunks/app/(user)/canvas/[id]/page-6deea4affe1289d6.js
8e18a2ac00f90c7cef3df3daf58a76e432c7c80010a503c219b57c2ba9980307 InfiniteCanvas/portable/desktop/popost/analyze.py
9b9fa85dd1637544eb461db25fc23f2808b98950a1f5d15101f0a8889c328369 InfiniteCanvas/upstream/service/settings.go
ba09098210fc79bccdad91e6d49bfd290ffaa720327f4a8a81dadfdc567177c2 InfiniteCanvas/upstream/service/workflow_agent.go
d4e2bbf902b308a1b80ba82d0f1d200f58fd2b7a75708e2cfc0e64b12e08cb50 CY-Studio/app/task_codex.py
6d5df54ca6cca896882b1a44258bf2e6490637ae9476673349dd1e4b59d4c31b CY-Studio/app/book_render.py
f40572b098a246b89fa3eaf1e080244dd57e72826f4d7de6fe1766397d8091f8 CY-Studio/app/book_studio.py
f66fd5f96fb2fb0886406fdad729a603bd0de5b6ef02f655fc106993a856e039 CY-Studio/app/book_free.py
6a704efb4727ab12d2efecc54a0e730e9ac1005a9fec427969e97bb23f4b300b 即梦自动生成工作台/app/core.py
307355d0111511d42bc4580d73925752ce3b27276d7377647fe613070d1c8f17 即梦自动生成工作台/app/shooting.py
346b10793f8ba74f9f96e4b82623cfb72843b0cac09f68bc4d7177104715a92a 即梦自动生成工作台/app/tour_camera.py
5d8ae9044af1f85c9db8e582915471adfe61b6372c57a959baf0acd9c6fdc2d4 即梦自动生成工作台/app/tour_life.py
925d6da3a39be684f5e4de128fab2db3ac0ea79636488cd53b0d314e76e04a66 即梦自动生成工作台/app/tour_sound.py
19d953bb221f75aefc24dede1caa0dbe9452d7adbda1fe4d81d6f7fe99b275e7 即梦自动生成工作台/app/tour_daily_realism.py
9df04ef8026cd3dca6b81bf5f0ba6116808cc575fa5a6e7ba39d63dc9570b243 即梦自动生成工作台/app/prompt_wording.py
27d335849a14df8979acb76d28f3fbbaeeeb085c08ef127f67049349defced96 即梦自动生成工作台/app/tour.py
a33b10192b15016d2df2549325ad08f6565f2e183b00103ddcf7a8df714589d0 即梦自动生成工作台/app/browser_worker.py
46743bab8449b42444891b48f93dbab5509ce381b2a7013c086140884036da8f 即梦自动生成工作台/app/prompt_budget.py
```

</details>

<details>
<summary>从仓库根目录复算 22 项原文和动态样例</summary>

按下节运行 CY 组，保留 TAP 输出并通过环境变量 `CY_LOG` 提供路径即可复验最后一项。脚本只按当前快照行号和偏移读取指定字面量。原文件或声明格式变化后应重新核对来源。

```sh
python3 - <<'PY'
from pathlib import Path
import ast, hashlib, json, re
R, A = Path('references'), Path('apps/api/src')
U, P = R/'InfiniteCanvas/upstream', R/'InfiniteCanvas/portable'
C, J = R/'CY-Studio/app', R/'即梦自动生成工作台/app'
def check(name, original, current):
    a, b = original.encode('utf8'), current.encode('utf8')
    h = lambda t: hashlib.sha256(t).hexdigest()
    if a != b:
        i = next((i for i, pair in enumerate(zip(a, b)) if pair[0] != pair[1]), min(len(a), len(b)))
        raise ValueError(name, i, h(a), h(b))
    print(name, len(a), h(a))
def literal(p, line, index=0):
    tree = ast.parse(p.read_text(encoding='utf-8-sig'))
    nodes = [n for n in ast.walk(tree) if isinstance(n, ast.Constant)
             and n.lineno == line and isinstance(n.value, str)]
    return sorted(nodes, key=lambda n: (-len(n.value), n.col_offset))[index].value
def ts(file, label):
    s = (A/(file+'.ts')).read_text().split(label, 1)[1].lstrip()
    if s.startswith(chr(96)):
        return s.split(chr(96))[1]
    return ast.literal_eval(re.match(r"'(?:\\.|[^'\\])*'", s)[0])
assistant = 'image-workflows/assistant'
go = (U/'service/settings.go').read_text()
check('workflow', go.split('WorkflowAgent: '+chr(96))[1].split(chr(96))[0],
      ts(assistant, 'const instruction ='))
go = (U/'service/workflow_agent.go').read_text()
check('fallback', re.search(r'systemPrompt = "(.+?)"', go)[1],
      ts(assistant, 'system: configured.trim() ||'))
page, = P.rglob('page-0c0ac75aa0d49120.js')
for offset, key in [(9688,'STORYBOARD_SYSTEM_PROMPT'), (10491,'DEFAULT_SHOOTING_REQUIREMENTS'),
                    (12111,'FALLBACK_SHOOTING_REQUIREMENTS'), (13454,'VIDEO_PROMPT_WITH_STORYBOARD'),
                    (13472,'VIDEO_PROMPT_NO_STORYBOARD')]:
    check(key, json.JSONDecoder().raw_decode(page.read_text()[offset-1:])[0],
          ts('script-video/prompts', key+' ='))
task = C/'task_codex.py'
check('developer', literal(task,60)+literal(task,996), ts('reference-proposals/vision-text','developer:'))
check('ideas', literal(C/'book_studio.py',469), ts('book-studio-ideas-support','const IDEAS_SYSTEM ='))
for line, key in [(69,'analyzePrompt'), (78,'planPrompt'), (116,'stylePrompt')]:
    check(key, literal(C/'book_render.py',line), ts('books/studio-reference','const '+key+' ='))
free, new = C/'book_free.py', 'books/creation-free-prompt'
check('director', literal(free,89), ts(new,'const DIRECTOR ='))
sounds = ast.literal_eval(next(n.value for n in ast.parse(free.read_text()).body
                               if isinstance(n,ast.Assign) and n.lineno == 23))
prefix = literal(free,172)+','.join(sounds)+literal(free,180)
check('free-prefix', prefix, ts(new,'const INSTRUCTIONS =').replace(
    '$'+chr(123)+"FREE_SOUNDS.join(',')}", ts(new,'const FREE_SOUNDS =')))
core, cam, life = J/'core.py', J/'tour_camera.py', J/'tour_life.py'
for key, v in [('scene',literal(core,12)), ('end',literal(core,128,1)),
               ('next',literal(core,128)+literal(core,130)), ('middle',literal(core,131)),
               ('morning',literal(cam,45)), ('afternoon',literal(cam,45,1)),
               ('speech',literal(life,36)), ('clarity',literal(life,37))]:
    check(key, v, ts('jm/prompt-copy','  '+key+':'))
def fixture(name, content, test):
    digest = hashlib.sha256(content.encode()).hexdigest()
    if digest not in (Path('apps/api/test')/(test+'.test.mts')).read_text():
        raise ValueError(name, digest)
    print(name, len(content.encode()), digest)
def compact(x):
    return json.dumps(x, ensure_ascii=False, separators=(',',':'))
def raw(pos):
    return json.JSONDecoder().raw_decode(page.read_text()[pos-1:])[0]
portrait = '竖屏 8 秒\n旁白：  "再来"\\再来！\n甲：走，走！'
for ratio, seconds, text in [('9:16',8,portrait), ('16:9',12,'横屏 12 秒\n旁白：出发。')]:
    payload = {'画幅':ratio, '总秒数':seconds, '拍摄要求':raw(12111), '原稿':text}
    messages = [{'role':'system','content':raw(9688)}, {'role':'user','content':compact(payload)}]
    fixture('IC-017-'+ratio, compact(messages), 'ic-017-prompts')
fixture('IC-017-direct', '\n\n'.join([raw(13472),portrait,'跟拍  两人\n不要 "字幕"']), 'ic-017-prompts')
chapter = '\n'.join(['实操步骤"\\𠀀'] + ['甲'*25]*10)
payload = {'book':'合成图书','evidence':[{'page':n,'text':chapter} for n in (4,5,6)],'references':[]}
user = json.dumps(payload, ensure_ascii=False)
fixture('CY-011-user', user, 'book-model-http')
import os
if os.environ.get('CY_LOG'):
    row = next(s[2:] for s in Path(os.environ['CY_LOG']).read_text().splitlines()
               if s.startswith('# {"purpose":"book.ideas"'))
    cy = json.loads(row.replace('\\\\','\\'))
    expected = [{'role':'system','content':literal(C/'book_studio.py',469)}, {'role':'user','content':user}]
    assert cy == {'purpose':'book.ideas','profileKey':'book-ideas-default','parameters':{},'input':{'messages':expected}}
    check('CY-011-pair',compact(expected),compact(cy['input']['messages']))
PY
```

</details>

## 测试盘点与复跑

从仓库根目录用 `rg --files apps/api/test apps/web/test | rg '(prompt|original|parity).*\.(test|spec|unit)\.mts$'` 找到 44 个文件。API 29 个，其中 27 个工作台测试已纳入，另 2 个 `budget-replay-parity` 属通用预算。Web 15 个中运行 4 个。未执行的浏览器文件为 `cy-005-parity-browser`、`cy-006-original-browser`、`cy-007-parity-browser`、`cy-013-manuscript-parity-browser`、`ic-003-parity-browser`，以及 `ic-006-parity`、`ic-009-prompts`、`ic-010-parity`、`jm-005-parity`、`jm-006-prompts`、`qa71-ic-system-prompts` 六个 spec。另按断言内容选取网关、文本、语音、版本等 API 测试 50 个，针对两项 JM 状态差异加跑 2 个对照文件。去重后共 79 个 API 文件、4 个 Web 文件。

`pnpm run doctor`、`pnpm --filter @optisensus/api build` 退出 0。下列按组独立运行，使用 Bash 或 zsh。API 各主组外层限时 900 秒，补充组 480 秒，单文件复测 300 秒。Web 表单使用本地拦截。首轮统计按 Node TAP 汇总，含嵌套测试，不累计重跑。

```bash
api_tests() {
  node --test --test-reporter=tap --test-concurrency=1 --test-timeout=240000 "$@"
}
api_tests apps/api/test/{ic-006-parity*,ic-010-parity,ic-015-ocr-parity,ic-017-prompts,prompt-http,prompts-domain,qa71-ic-system-prompts-http,qa73-icw-prompts,qa-ictext-*,qa-ica-*,qa-icw-*,qa-icsv-*,qa-icmask-model}.test.mts
export CY_LOG="$(mktemp)"
api_tests apps/api/test/{cy-005-parity*,cy-007-parity-http,cy-013-manuscript-parity,qa-booktext-*,qa-cyref-*,qa-cyrev-http,qa-edittext-*,book-model-http,book-free-repair-http,book-studio-creation-free-domain}.test.mts > "$CY_LOG"
api_tests apps/api/test/{jm-005-parity*,jm-006-original-*,jm-006-prompts-*,jm-007-original-*,jm-010-order-parity,jm-007-tour-optimize,qa-jmtext-*,qa-jmscenes-*}.test.mts
api_tests apps/api/test/{ic-014-speech-lookup,ic-015-speech-lookup,book-studio-reference-*,qa-cyoriginal-*,jm-transcription-policy,qa-icvnode-http}.test.mts
node --test --test-concurrency=1 --test-timeout=120000 --test-reporter=tap apps/web/test/{ic-003-parity,ic-004-camera-prompts,prompt-library-query,cy-013-manuscript-parity}.test.mts
api_tests apps/api/test/ic-010-parity.test.mts
api_tests apps/api/test/ic-017-prompts.test.mts
api_tests apps/api/test/qa-ictext-context.test.mts
api_tests apps/api/test/jm-007-original-request.test.mts
api_tests apps/api/test/qa-jmtext-boundary.test.mts
api_tests apps/api/test/qa-jmtext-remake.test.mts
api_tests apps/api/test/qa-jmbill-receipt.test.mts apps/api/test/qa-spjm-recovery-http.test.mts
```

| 首轮分组 | 文件 | 通过 / 总数 | 退出码 |
|---|---:|---:|---:|
| IC | 30 | 147 / 152 | 1 |
| CY | 20 | 65 / 65 | 0 |
| JM | 18 | 230 / 235 | 1 |
| 补充语音、原片、图鉴与视频节点 | 9 | 40 / 40 | 0 |
| Web | 4 | 20 / 20 | 0 |
| JM 计量与恢复对照 | 2 | 17 / 17 | 0 |
| **总计** | **83** | **519 / 529** | **未通过** |

上述各组均无跳过或取消。Web 首次用了名称过滤表达式，TAP 确认仍运行镜头图片和视频表单两例。上方列出无过滤复跑命令，20/20 再次通过。API 按文件名排序分组执行，下面为单文件复验，未替换首次结果。

| 文件 | 通过 / 总数 | 退出码 | 结论 |
|---|---:|---:|---|
| `ic-010-parity` | 9 / 11 | 1 | 空历史字段两例 |
| `qa-ictext-context` | 0 / 2 | 1 | 同一差异两例 |
| `ic-017-prompts` | 5 / 5 | 0 | 首次初始化异常未复现 |
| `jm-007-original-request` | 1 / 4 | 1 | 顶层模型锁三例 |
| `qa-jmtext-boundary` | 5 / 6 | 1 | 复核未放行 |
| `qa-jmtext-remake` | 7 / 8 | 1 | 用量未知保留预留 |

**工程门禁**　`pnpm --silent verify drift --json` 无可复用基线。预演后以 `UV_OFFLINE=1 npm_config_offline=true pnpm --silent verify full --json` 运行，首次遇迁移锁退出 8。锁释放后通过，退出 0，运行摘要与日志位于本机 `.cache/verify/43fe492ed4e6426ab4024d29bc75689d/`。该轮工作树已有其他票的并行变更。核验中 HEAD 经其他线程提交前移至 `dd63c594`，与起点差异仅 QA-SHARED、QA-RUNTIME 记录及附件。原版既有 16 条样例回放、新版登记样例 74/78 一致，4 项待定。未启动原应用或复现其真实模型请求。该门禁不替代上述定向测试。

**签收缺口**　首轮 9 项定向失败已复验关闭。IC 受控工具、CY 自定义工程到声明式补丁、JM 解码提示和媒体上传到版本引用仍须各功能负责人确认差异，保留原版预期。按路径补齐供应商适配器末端的完整消息、工具、历史、模型、采样、上限、回执及计量对照，补全异常、超时、取消与重复回执矩阵。真实文本、TTS、OCR、转写和 HappyWan 仅引用历史证据，尚未完成版本与路径复核。此次未做真人、真实计费或外部联调。未变更 UI，未生成该审计的业务截图。

在 `dd63c594` 写入本票三份记录后再次运行离线 full，退出 0，本机 `.cache/verify/7c9f62e480cf46efb4d735d6e9afa239/` 的摘要与日志确认 16 条回放通过、74/78 一致。报告脚本复算 27 条文本与消息摘要，另核对 19 个来源文件的字节摘要。

**当前树收口复验（2026-12-26 23:25 UTC）**　`pnpm verify` 退出 0，本机 `.cache/verify/e5ac634a499049deacd420eae6c25969/summary.json` 为 `revision=dd63c594`、`trackedDirty=true`、74/78 一致；脏工作树仅为本票测试与证据改动。`pnpm check` 通过（JS/TS 4181、Python 10、TS 7.0.2）；`pnpm --filter @optisensus/api build` 通过；`pnpm architecture --fitness` 33 项通过、`newDebt=0`；`git diff --check` 通过。

核验时采用 pstack 的行为断言、根因追踪和产物复核原则，结合 verify-optisensus 记录本地门禁、首败与复验。未改测试、产品或其他工单。

## 追加核验 · 12 月 27 日 UTC

Optisensus `feature/sunwentong` 基线 `b6b26f3aebd22fd8dbfcc1af18d8d51fb1b14055`，中台独立工作树 `b1dc0579cd4d68cb12eea756567163c2d623f570`，Node 26.14.0。业务仓同时有 IC-013 在途改动。用 pstack 行为断言、Matt tdd、verify-optisensus 核对公开入口、外部请求和回执。未修改产品源码或原版。下文所有回环均为离线合成样例。六项签收继续阻断。

### 已复现的差异

1. **JM-004 热词和模式未送达**。原 `transcription.py:19–48` 选 medium 或 small，逐项清理并去重，以中文逗号连接，非空同时用于 hotwords 和 initial_prompt。空热词时原文为“大家好，今天和大家聊一聊。”，有词时追加“可能出现的词语：合成词，末字。”。这两份提示分别为 39、84 字节。新版 `apps/web/lib/jm-transcription-form.ts:81–93` 提交专用字段，`jm/transcription-policy.ts:139–153` 仅对同名档案参数赋值，`jm/transcription.ops.ts:158–180` 发送 parameters。以历史百炼只声明 language 的档案复现，传入非空热词与 small 返回 202，回显两项，出站仅 `{"language":"zh"}`，两种原提示从字节 0 缺失。直接传 modelParameters.hints 得 400 JM_MODEL_PARAMETERS_INVALID。中台 `bailian-speech.ts:256–267,282–296,329,557–575` 接受 hints、prompt 等文本，每项最多 400 码点，拒绝原名 keywords 与 transcribeModel。不得把支持 600 字的模拟档案等同百炼。建议 JM 与 MP-006 负责人确定能力展示和显式转换，超限及无法应用时给出可操作反馈，避免显示为已应用。
2. **IC/CY 百炼聊天参数**。独立适配器传入 `{"temperature":0.2,"max_tokens":97}`，最终 JSON 两项均缺失。中台 `models/bailian-provider.ts:138–145,210,234` 同步和流式共用正文拼装，含 model、messages 和按需映射的工具、响应格式、流参数。当前两个业务样例 parameters 为空，额外参数探针独立合成。建议 MP-005 核准档案可声明参数列表与拒绝规则。尚无证据表明线上档案实际声明这两项。
3. **CY-011 调研选题缺分支**。原 `book_studio.py:416–427,454–479,495` 按本轮 ID 过滤后取最近 10 条，system 在 948 字节后追加“本轮只使用所给的本次已核查对标，每条至少绑定1个referenceId。”，共 1032 字节，校验每条引用并标记 researchRun。新版 `book-studio-ideas-operations.ts:27–41`、`book-studio-ideas-references.ts:44–68`、`book-studio-ideas-support.ts:32–85` 只见普通选题与引用序列化。首差为原版零基 UTF-8 偏移 948 的“本”，新版到结尾。需 CY 负责人确认该调研入口范围和绑定要求。
4. **JM-004 旧替身每次读均推进**。两轮 `jm-transcription-http` 均有 3 项失败。happy:198、recovery:108、239 分别期望 normalizing，实际 transcribing、saving、transcribing。`contracts/mp-006/README.md:7` 允许只读关联已受理结果，新增执行须双权限。业务 `platform-gateway.service.ts:292–296,390` 先只读再按权限推进，`support/mp-006-simulator-routes.mts:136–169` 对两次 GET 均消费步骤。中台 `speech/service.ts:226–281` 执行前检查权限。建议替身按权限区分已受理结果与新的执行步骤，再核对分析替身同类逻辑。保留三个首败，未调整旧断言。

### 补充调用链

| 功能 | 原始触发和请求 | 新版对应及影响 |
|---|---|---|
| IC-003/006/007/008/010/012 | U `router/router.go:42–46,71,76–79` 公开图像创建与编辑、Responses、Chat、音频合成与视频创建查询。U `handler/ucloud.go:21–62` 按渠道改为异步任务。U `service/settings.go:749–757,874–882,903–915,956` 管理测试分别为 user “hi”、同一句“你好，这是语音模型测试。”配 tongtong/wav/1 或 assistant，MiMo 设计音色在其前加 user “自然清晰的年轻女声”，Seedance 仅检查配置 | 这些管理测试与渠道适配只能证明可选路径。业务发送见上表，未证明相同渠道被触发。IC-010 新版另有 `canvas-assistant/memory.ts:13,126–179` 续跑摘要，4000 Token，和普通长对话裁剪分别计。工具回放用下方合成链核对 |
| IC-013/014/015/016 | P `desktop/popost/voice.ps1:5–14` 按每行汉字选择首个 zh/en 系统音色输出 WAV。P `desktop/popost/depth.py:13,56,85–113,208–245` 用 VideoDepthAnything ViTS，280、fp32、CUDA 失败退 CPU，0.2/99.8 百分位归一、重叠融合并写视频。两者无对话提示 | `popost/speech.service.ts:116–193` 授权音色、按原单号和原键找回。百炼 TTS 传 text、voice、format、sample_rate、rate，默认 wav 和 1。OCR 适配器 `bailian-ocr.ts:283–297` 用户图像先于可选文字，IC-015 默认无文字。深度 `depth-gateway.ts:37–70` 以版本、摘要、类型、帧数和间隔提交，多段增加起止帧，百炼明确拒绝，未验证真实深度。IC-013 在途 `hypit-remake/gateway.ts` 仅观察到转写查单和文本加帧请求，未锁版本，单独待核 |
| CY-002/003/005/006/007 | `engine.py:537–538,560,925` 配置存在时传 `codex_director.analyze`，无配置走本地。`planner.py:391–429` 的 api_plan 在此调用点未选中。`codex_director.py:23–37,40–85,89–119` 组合导演前缀、TRUST、RULES、任务及 JSON，分析取稿前 16000、750 条字幕各 120 字，布局取 32 个候选、80 条上下文，视觉最多四图，校验三款及落帧。反馈另用 schema。原 `deep_codex.py:51–90` CLI Responses、默认 low、两类重试 0、150 秒，单段 stdin 加附件，CLI 内层角色待证 | 新版 `reference-model.service.ts:57–62,195–207`、`edit-revision-model.service.ts:70–105,208–213` 为 system/user、结构化提案或补丁，反馈无帧时 trimEnd，有帧时追加序号和时间。首段分别起于“你是短视频视觉风格研究助手”“你是 CY·Studio 结构化改片配方助手”，原“你是朝阳剪辑 Hub 的剪辑导演”在第 3 个码点分歧。自动分析、布局与补丁并非逐条等价，需逐条评审 |
| CY-009/012/013/015 | `book_direct.py:75–76` 自由创作排除普通分镜，`book_story.py:234–253,309–312` 有 provider 时 system 后 user 编码书名和旁白，最多三批各 80 镜。shots 四元组限定编号、类型、原文短词与动作，滤保护镜头。另 `book_animation.py:71–83,203,221` → `book_audio.py:11–17` 带词时前 150 字作 initial_prompt、beam=4、禁跨段，普通 beam=5，均 zh、VAD、逐词 | `books/creation-free-prompt.ts` 请求对象式 shots 与代码，独立普通分镜四元组入口未定位。`book-studio-voice-request.ts:23–40` 按音频授权版本与模型档案提交，未见 Whisper 解码参数直接映射 |
| JM-004/005/013 | `transcript_punctuation.py:10–23,56–78` 识别缺标点块或新鲜识别重排时调用 `punctuation_model.py:17–55`，CT-Transformer ONNX，400 步、左右各 80、预测插入位置，末尾补句号。复核 `speech_review.py:117–118,135–136` 分普通与逐词两路，zh、beam=5、VAD。均无聊天提示 | `jm/punctuation.ts:139–204,289–310` 基于文本和段落容量，核对去标点字符一致，保留回听预览，未证明相同语义断句。`jm/segment-review-evaluate.ts:103–168` 转写后独立分析，丢响应先找原单。真实词级时间、复核一致性待验 |
| Ollama、实时及媒体 | 根目录 `rg --hidden --no-ignore -il 'ollama|11434' references` 仅 P `web/.next/server/chunks/8237.js:10,128` 的 ollama、OllamaFilled 图标。文本快照未见调用，无法推断外置程序。JM 原浏览器引用见上表 | MP-006 实时 WebSocket 为平台能力，未在上述三台文件链确认启用。Seedance 适配器测试 :305–317、373–408、513–548 检查首尾帧和图→视频→音频→视频→音频，文本首尾空白被 trim。HappyWan 文本样例与 JM 真人引用分开待验 |

### 首败复现与回环复跑

新增 `apps/api/test/qa-ai-file-asr.test.mts` 固定历史语言档案，验证默认 zh、显式 en、空分隔词、错误参数拒绝、音频摘要及每组恰一单。SHA-256 `e7909dfe212630d8b05550c2d0c46b7495511ba72d8d4cffeffa73298e6aabf2`。非空热词为独立红例，保留下方命令，防止将已知差异作为期望固化。业务仓根目录运行，预期仍失败在缺失 keywords 和 transcribeModel。

```sh
python3 - <<'PY'
from pathlib import Path
import subprocess
source = Path('apps/api/test/qa-ai-file-asr.test.mts').read_text()
source = source.replace("keywords: ' ，;\\r\\n、； '", "keywords: '合成词，末字', transcribeModel: 'small'")
source = source.replace("posted.keywords, ''", "posted.keywords, '合成词，末字'")
source = source.replace("parameters: { language }", "parameters: { language, keywords: '合成词，末字', transcribeModel: 'small' }")
raise SystemExit(subprocess.run(['node','--input-type=module-typescript'], cwd='apps/api/test', input=source, text=True, timeout=120).returncode)
PY
```

中台回环抓取解码 JSON 后按 JSON.stringify 的 UTF-8 计算 SHA-256。前 3 组为适配器独立输入，后 2 组经业务 API 提交，提取 MP-005 消息及参数后交给独立进程，固定合成模型 qa-text。未覆盖中台档案选择、远端执行与结算。探针记录温度和上限缺失的现状，差异仍待批。

| 请求 | 完整正文指纹 |
|---|---|
| 聊天工具及历史、空对象与空文本、首尾空格、换行 | `514f9c380b278c1e5b2f293e04b0213359bc132b306ae632aa9205b373121e8d` |
| ASR 仅语言 | `72a58d471ee8cbaac9953b54e061cca556c26a9ae5e652a33102039b4c173c10` |
| ASR 明确 hints 后音频 | `938356fa23a517c1425a87cad5c4d536512b24c8b6aabbfe82efb25145a914c8` |
| IC-017 横屏 12 秒，空白拍摄要求回退 | `8758d60fd36b232971fc9c9240b1227121e1799f8c03af1101123e8336097ca3` |
| CY-011 第 4–6 页 241 码点，正文含扩展字和转义 | `c7d084e80410a7c092b8b1ecfce1dd0812bd44336521f9fc8d68b0db03a92cd2` |

以下只在各自仓库运行测试依赖，两进程仅传合成 JSON。业务仓与中台为相邻目录。

```sh
python3 - <<'PY'
from pathlib import Path
import os, subprocess
report = Path('.scratch/delivery/evidence/QA-AI/prompt-parity-audit-20261227.md').read_text()
def block(name):
    return report.split('// ' + name + '\n', 1)[1].split('\n```', 1)[0]
samples = subprocess.check_output(['node','--input-type=module'], input=block('business-samples'), text=True, timeout=120)
subprocess.run(['node','--import','tsx','--input-type=module'], cwd='../tc-agent-runtime', input=block('provider-loopback'), text=True, env=dict(os.environ, QA_SAMPLES=samples), timeout=30, check=True)
PY
```

```js
// business-samples
import assert from 'node:assert/strict'
import { startModelHarness } from './apps/api/test/support/mp-005-harness.mts'
import { modelRequests } from './apps/api/test/support/script-video-http-model-helpers.mts'
import { createScriptVideoTarget, scriptVideoContextOf, scriptVideoRequest, seedScriptVideoModels } from './apps/api/test/support/script-video-http-flow.mts'
import { startBookStudioApiHarness } from './apps/api/test/support/book-studio-http-setup.mts'
import { createSyntheticGroup } from './apps/api/test/support/projects-http-flow.mts'
import { studioPdf } from './apps/api/test/support/book-studio-fixture.mts'
import { importStudioBook, generateIdeas } from './apps/api/test/support/book-studio-http-client.mts'
import { seedLProfile } from './apps/api/test/support/mp-005-l-fixtures.mts'
const samples = []
const ic = await startModelHarness()
try {
  const ctx = scriptVideoContextOf(ic)
  const target = await createScriptVideoTarget(ctx,'qa-forward')
  seedScriptVideoModels(ic.simulator,target)
  const result = await scriptVideoRequest(ctx,target,'POST','',{
    requestKey:'qa-forward',name:'横屏',scriptsText:'横屏 12 秒\n旁白：出发。',
    settings:{aiStoryboard:true,storyboardProfileKey:'storyboard-default',shootingRequirements:' \t\n '}
  })
  assert.equal(result.status,201)
  samples.push(modelRequests(ic.simulator)[0].body)
} finally { await ic.close() }
const cy = await startBookStudioApiHarness()
try {
  const group = await createSyntheticGroup(cy.ctx,'qa-ideas','cy')
  const profileKey = 'book-ideas-default'
  seedLProfile(cy.simulator,group.namespace,{profileKey,modelId:'synthetic-book-ideas',purpose:'book.ideas',parameters:{}})
  cy.simulator.publish(group.namespace,profileKey,{})
  const p = '实操步骤"\\' + '甲'.repeat(19) + ('\n' + '乙'.repeat(26)).repeat(7) + '\n' + '丙'.repeat(25) + '𠀀'
  const book = await importStudioBook(cy.ctx,group,studioPdf([p,'','',p,p,p]))
  await generateIdeas(cy.ctx,group,book.id,{mode:'ai'})
  assert.equal(cy.submissions.length,1)
  samples.push(cy.submissions[0])
} finally { await cy.stop() }
console.log(JSON.stringify(samples.map(({input,parameters,purpose}) => ({input,parameters,purpose}))))
```

```js
// provider-loopback
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { BailianModelProviderAdapter } from './platform/api/src/models/bailian-provider.ts'
const seen = []
const server = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = JSON.parse(Buffer.concat(chunks))
  seen.push(body)
  console.log(req.url, createHash('sha256').update(JSON.stringify(body)).digest('hex'))
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify({id:'qa', request_id:'qa', output:{text:'末字。'}, choices:[{message:{content:' 末字。\n'}}]}))
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
try {
  const adapter = new BailianModelProviderAdapter({allowPrivateNetwork:true})
  const send = (purpose, modelId, input, parameters) => adapter.invoke({
    invocationId:'qa', idempotencyKey:'qa-' + seen.length, purpose, modelId, configVersion:1, parameters, input,
    providerOptions:{endpoint:'http://127.0.0.1:' + server.address().port,timeoutMs:2000},
    credential:{alias:'qa',mode:'encrypted',secret:'synthetic'}
  })
  const tool = {name:'read',description:'读“甲”\n末字。',parameters:{type:'object',properties:{}}}
  const messages = [
    {role:'system',content:' 合成。\n'},
    {role:'user',content:'甲\n甲？'},
    {role:'assistant',content:'读取',toolCalls:[{id:'c1',name:'read',arguments:{}}]},
    {role:'tool',name:'read',toolCallId:'c1',content:'{"text":""}'},
    {role:'user',content:' 末字🌙。 '}
  ]
  const input = {messages,tools:[tool],historyRange:{start:1,end:4},responseFormat:{type:'json_object'}}
  const chat = await send('text.generate','qa-text',input,{temperature:0.2,max_tokens:97})
  assert.equal(chat.output.text,' 末字。\n')
  assert.deepEqual(seen[0],{model:'qa-text',messages:[
    messages[0],messages[1],
    {role:'assistant',content:'读取',tool_calls:[{id:'c1',type:'function',function:{name:'read',arguments:'{}'}}]},
    {role:'tool',tool_call_id:'c1',content:'{"text":""}'},messages[4]
  ],tools:[{type:'function',function:tool}],response_format:{type:'json_object'}})
  const model = 'qwen-audio-3.0-asr-flash'
  const audio = {audioUrl:'https://audio.example.test/qa.wav',format:'wav',sampleRate:16000}
  const asr = params => send('speech.transcribe',model,audio,params)
  const text = '合成词，末字'
  for (const extra of [{keywords:text},{transcribeModel:'small'}]) {
    await assert.rejects(asr({language:'zh',...extra}),{kind:'rejected'})
  }
  for (const hints of [[],[text]]) {
    const result = await asr({language:'zh',...(hints.length ? {hints} : {})})
    assert.equal(result.output.transcription.transcripts[0].sentences[0].text,'末字。')
    const content = [...hints.map(text => ({type:'input_text',text})),{type:'input_audio',input_audio:{data:audio.audioUrl}}]
    assert.deepEqual(seen.at(-1),{model,input:{messages:[{role:'user',content}]},parameters:{format:'wav',sample_rate:'16000',language_hints:['zh']}})
  }
  const hash = value => createHash('sha256').update(value).digest('hex')
  const samples = JSON.parse(process.env.QA_SAMPLES)
  assert.equal(samples.length,2)
  for (const [index,sample] of samples.entries()) {
    const {messages} = sample.input
    assert.deepEqual(messages.map(row => row.role),['system','user'])
    assert.deepEqual(sample.parameters,{})
    if (index === 0) {
      assert.equal(hash(JSON.stringify(messages)),'3b39076a5298cfe32db6fcf67282a0e61387114ac72fabb63af9895e3ccf2d25')
    } else {
      assert.equal(hash(messages[0].content),'f61606290e8b0b0a68c940722f0d2c5b29bfc9ab43b58c12598e84b8d577ce2d')
      assert.equal(hash(messages[1].content),'a389096a40d7ced17b6b5cc8aec2ad7921fdbdc21ecfbe1556685aea05e57d2d')
    }
    await send(sample.purpose,'qa-text',sample.input,sample.parameters)
    assert.deepEqual(seen.at(-1),{model:'qa-text',messages})
  }
  assert.equal(seen.length,5)
} finally {
  server.closeAllConnections()
  server.close()
}
```

### 追加指纹、命令与边界

原文只读 AST 提取，取字面量自身 UTF-8 SHA-256，保留原版配置。动态导演规则仅表示注明的规则段。

| 原版路径与行号 | SHA-256 |
|---|---|
| CY book_studio.py:469+470 研究版 system | `f66dd46dbf8bcdbf4f6a8465e7d47d607db8af5a86c0d6d85418165f4df4aa1f` |
| CY book_story.py:237 普通分镜 system | `86192c4e75e040ce1f9f1a0660fda3c4539f21304b572cefb7041b4713e4d1b7` |
| CY codex_director.py:33 分析规则 | `f3982cf41ac86925ba7077df61d3e33dbbf66e19b2dc9e1e6572a3c31022185f` |
| CY codex_director.py:61 布局规则 | `0a0020a24c8f33ed58b6dfa7007a4fd42c07589b7772b758de601db4f7fba86b` |
| JM transcription.py:42 空词 | `17cd927b27d5b3c16f5e07f9ba077a6e68a6cd5db7272a9a9e5dcbbe7a41d89d` |
| JM transcription.py:42–43 合成词，末字 | `431d6a92f55515779405848a94e140efe3a98aa3f8be24e861f3cca0966418ed` |

```sh
python3 - <<'PY'
import ast,hashlib,pathlib
def show(key,text):
 print(key,len(text),len(text.encode()),hashlib.sha256(text.encode()).hexdigest())
for f in ['CY-Studio/app/book_studio.py','CY-Studio/app/book_story.py','CY-Studio/app/codex_director.py','即梦自动生成工作台/app/transcription.py','InfiniteCanvas/portable/desktop/popost/depth.py','即梦自动生成工作台/app/punctuation_model.py']:
 p=pathlib.Path('references',f)
 print(f,hashlib.sha256(p.read_bytes()).hexdigest())
 if 'depth.py' in f or 'punctuation_model' in f:continue
 literals={n.lineno:n.value for n in ast.walk(ast.parse(p.read_text())) if isinstance(n,ast.Constant) and isinstance(n.value,str) and len(n.value)>2}
 if 'book_studio' in f:
  show('ordinary',literals[469])
  show('research',literals[469]+literals[470])
 if 'book_story' in f:show('story',literals[237])
 if 'codex_director' in f:
  for i in [33,61]:show(str(i),literals[i])
 if 'transcription' in f:
  show('plain',literals[42])
  show('hints',literals[42]+literals[43]+'合成词，末字。')
PY
```

业务仓 12 个文件，首轮 dot 与复跑 TAP 均 **56/59**，退出 1，无跳过或取消。首轮失败与复跑相同，见上方 JM-004 三项。当前新增档案用例通过，独立差异脚本退出 1，确认缺两字段。上述回环脚本整段复跑退出 0，五个请求体指纹相同。中台 8 文件 **82/82**，退出 0。模拟器覆盖重复提交、拒绝、取消、失联找回、未知费用保留及迟到回执的登记样例，未核销真实费用。

```sh
# Optisensus
node --test --test-reporter=dot --test-timeout=120000 --test-concurrency=1 apps/api/test/{qa-ai-file-asr,qa-jmtext-boundary,jm-transcription-http,qa-ictext-context,ic-015-ocr-parity,models-depth,models-depth-async,qa-jmbill-receipt,qa-spjm-recovery-http,qa-booktext-ideas,qa-edittext-gateway,jm-007-original-request}.test.mts
node --test --test-reporter=tap --test-timeout=120000 --test-concurrency=1 apps/api/test/{qa-ai-file-asr,qa-jmtext-boundary,jm-transcription-http,qa-ictext-context,ic-015-ocr-parity,models-depth,models-depth-async,qa-jmbill-receipt,qa-spjm-recovery-http,qa-booktext-ideas,qa-edittext-gateway,jm-007-original-request}.test.mts
pnpm run doctor
pnpm --filter @optisensus/api typecheck
pnpm exec oxlint apps/api/test/qa-ai-file-asr.test.mts
git diff --check
# tc-agent-runtime/platform/api
../../node_modules/.bin/vitest run --no-cache --maxWorkers=1 --testTimeout=10000 src/models/{bailian-provider,bailian-vision,bailian-protocol,seedance-provider,happywan-provider,volcengine-agent-plan-provider,outbound-adapters,provider-sse}.test.ts
```

doctor、定向 lint 与差异空白检查通过。API 类型检查首轮在并行改动 `hypit-remake/link.ts:29` 报 TS2345，后续由该范围更新后复跑通过。离线取证期间业务仓又出现 JM 生成计划及 IC-013 并行变更，以上并非最终锁版门禁。只覆盖 API 与适配器请求，无可展示页面截图。历史全量 verify 不能替代本轮。

| 历史证据 | 版本与路径复核 |
|---|---|
| real-spotcheck-20261225.json，SHA-256 `ca29904ab5d256eb9f2408b71d9be18007a45a01de73f3fa1c805edc67454654` | 记录中台 ff502db5。qwen-plus v1、qwen-vl-ocr-2025-11-20 v2 走模型调用，qwen-audio-3.0-asr-flash v2 为文件转写，qwen-audio-3.1-tts-flash v1 曾 403，后续 v2 见历史 §3.2。bigmodel v1 为实时流。按 `git diff --stat ff502db5 b1dc0579 -- 'platform/api/src/models/bailian*.ts' platform/api/src/models/volcengine-agent-plan-provider.ts platform/api/src/speech` 这些实现均有改动。尚缺同版本真实验收 |
| happywan-smoke-20261226.json，SHA-256 `0dfb5be1a46e7aea2801768923ef9049d6e5a6be045e6bfc7a496f8b0239b2fd` | 15b296d7 到 b1dc0579，HappyWan 与 Seedance provider 增加 405/501 查单不支持，HappyWan 取消后确认另行查询。仅复用旧版单次 HappyWan 纯文本视频成功与 Seedance 403，真实参考素材、无水印、费用与授权待核 |

仍缺三台所有分支的逐字对照、完整 CLI 内部消息、各渠道实际路由、OCR 空结果与实时终稿差异、同版模型目录及音色授权变更、真实账单和业务回执。未实调、付费、推送、部署或提交。
