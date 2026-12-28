# QA-AI / QA-PARITY · CY 动作与出口核验

业务 `3d2afb61bc673e061ff1cc7ceed0c04584928824`，原版 CY-Studio 分享版 1.3.0（2026-12-19，仅读），确认稿 `598d2f2a`。只读中台工作目录 HEAD `f330ec60`，使用现有构建，未重新编译或保证全树与 HEAD 同源。实际 `platform/api/dist/models/bailian-provider.js` SHA-256 `30ee9d12170df1f566c05e772c63612da95d773cc370e701dcfba92952325ac2`。本轮未修改产品、测试基线或共享文件。pstack 实测、边界、幂等及 verify-optisensus 用于核验正式接口、回执、资源清理。未发生产品修复。

**可采信范围**　CY-011 选题和 CY-007 改片均由正式业务 HTTP 进入临时 PG/Redis，经过服务签名中台及百炼适配器，到本机合成 `POST /chat/completions`。拦截非回环连接。未发真实单。两入口均走同步 JSON，断流测试截断 HTTP 正文。普通模型成功、无效输出和不确定结果必须分开。两条链都没有出现同键二次上游调用。**不能签全量等价或真实费用**，尤其旧改片工程工具、推理档位和原生 ASR。

本轮独立复验日志位于 `ic011-import-qa/.cache/actions-1228/`，文中未链接的文件名相对此目录。历史记录按各自注明的版本读取。

## 逐号对照

每行依次对应 [三方表 L48–63](../../../docs/baseline/three-way-parity.md#L48) 与 [原版实测 L62–77](../../../docs/baseline/original-behavior.md#L62)。O 从 `references/CY-Studio/app/` 起算，稿号为 `docs/prototypes/redesign/scripts/cy.js` 行号，P 为 `/workbench/cy/projects/{projectId}/`，源码从 `apps/api/src/` 起算。无调用指该动作不主动提交生成模型，鉴权、媒体作业、ASR 与素材读写另列。D、V、S、R、W 指本轮日志，H 为历史，不把旧证据当成本版浏览器结果。

|编号|O 与稿号 → 现入口|触发、默认及出口依据|副作用、证据与边界|
|---|---|---|---|
|<a id="cy-001"></a>[CY-001](QA-PARITY.md#cy-001) · [三方表](../../../docs/baseline/three-way-parity.md#L48) · [实测](../../../docs/baseline/original-behavior.md#L62)|project_editor.py:51,136,210，engine.py:242，稿187,345,1089 → P/editor|替换、保存、重开按修订。长气口只建议，editor/pause-cuts.ts:130,206 按帧计算，确认才裁。静音分析与模型文案无关|S 两侧各留200ms，6s→3.8s，另例半帧实片保留0–51和114–179。H1 双轮编辑。跨端未复测|
|<a id="cy-002"></a>[CY-002](QA-PARITY.md#cy-002) · [三方表](../../../docs/baseline/three-way-parity.md#L49) · [实测](../../../docs/baseline/original-behavior.md#L63)|book_footage.py:34,64,107,128,142,316，稿754,826,862 → P/library|本书候选，翻书优先、忙时内页、唯一可复用，history 与同批避重。library/selector.ts、selector-rules.ts 基于探测、取镜键、镜长和版本评分，无模型输入|D 10例覆盖损坏、隐藏路径、首尾64KiB去重、偏移和重排。未重新做多进程崩溃|
|<a id="cy-003"></a>[CY-003](QA-PARITY.md#cy-003) · [三方表](../../../docs/baseline/three-way-parity.md#L50) · [实测](../../../docs/baseline/original-behavior.md#L64)|engine.py:499–516，task_autocut.py:131,236，稿1673–1735 → P/animation|原版 zh 识别后才可标长气口。稿默认 A、pause=false。animation-spoken.ts:27–65 要求显式 trim 和无稿底稿，关闭不分析，开启复用建议。animation/recipes.ts 走受控配方，另选提案、改片见005/007|D 关保原声两句，开确认才缩短，重试复用、越权和撤引用拒绝。旧代码代理的任意工程操作未证明等价|
|<a id="cy-004"></a>[CY-004](QA-PARITY.md#cy-004) · [三方表](../../../docs/baseline/three-way-parity.md#L51) · [实测](../../../docs/baseline/original-behavior.md#L65)|web/app.js:144,256,315，稿1033,1048 → P/script-pairing|同名唯一自动配，冲突手选或明确无稿。配对本身无模型，转写动作 script-pairing-draft.service.ts:43–102 按所选 speech 模型和原片版本提交，复用需同配置|H1 已配稿上传、刷新、导出 providerCalls 为空。无稿解码参数及真人识别待核|
|<a id="cy-005"></a>[CY-005](QA-PARITY.md#cy-005) · [三方表](../../../docs/baseline/three-way-parity.md#L52) · [实测](../../../docs/baseline/original-behavior.md#L66)|engine.py:199,399,439，task_codex.py:47,996，稿947 → P/reference-proposals|区间抽帧与提交分开。普通提案 use-reference-actions.ts:105 取所选或首档，style.propose 五帧摘要+cy_style_proposal。视觉研究需主动选档，reference-model.service.ts:142–165 用 text.generate+vision.analyze、参数 {}、受控取帧|D 第五帧合法，空结果、重复及越界引用拒绝，取消不重发。style-default、tone=clean 属夹具，非页面必发。原四帧样例和五帧测试不可互代。工具及真图出口待核|
|<a id="cy-006"></a>[CY-006](QA-PARITY.md#cy-006) · [三方表](../../../docs/baseline/three-way-parity.md#L53) · [实测](../../../docs/baseline/original-behavior.md#L67)|web/task-codex.js:230，task_autocut.py:131,236，稿1695–1811 → P/edit-approvals|普通选版或参考同范围三张不同帧，审批按排版、样片、成片推进。edit-approval-http.service.ts 校验状态与媒体，改片另点007|H1 旧审批失效，R 目标版本绑定。未重验全部否决和超时|
|<a id="cy-007"></a>[CY-007](QA-PARITY.md#cy-007) · [三方表](../../../docs/baseline/three-way-parity.md#L54) · [实测](../../../docs/baseline/original-behavior.md#L68)|web/task-codex.js:152–158,322，task_codex.py:810,825–841，稿1865,2094 → P/frame-jobs、P/revisions|取帧批注至多三张，提交才调 recipe.patch。RevisionPatchPanel.tsx:84–105 首可用档、起始无批注，edit-revision-model.service.ts:78–104,208–236 发声明式补丁|W、R 见下。D 32KiB+1拒绝、旧版本和播放器序号保留。原可操作工程，现限制配方，不能签字节等价|
|<a id="cy-008"></a>[CY-008](QA-PARITY.md#cy-008) · [三方表](../../../docs/baseline/three-way-parity.md#L55) · [实测](../../../docs/baseline/original-behavior.md#L69)|task_versions.py:16,56，web/history.js:62,144,176，稿514,579 → P/history、P/revisions|暂停、续作、按历史版本恢复由 project-history-store.ts 等保存，回收60天，浏览旧片无生成请求，重做另走对应阶段|H3 重开，R 保留原片。长期到期与进程中途强杀未测|
|<a id="cy-009"></a>[CY-009](QA-PARITY.md#cy-009) · [三方表](../../../docs/baseline/three-way-parity.md#L56) · [实测](../../../docs/baseline/original-behavior.md#L70)|gallery.py:31,137,168，book_render.py:116，稿879–947 → 工作台图鉴、P/books|gallery.service.ts 分页筛选和引用无生成。主动融合才调 book.layout，图鉴可独立或接参考片规划，来源需可用样片|D 图鉴六帧、截断、来源及词组检查。动态图片最终字节未对旧版|
|<a id="cy-010"></a>[CY-010](QA-PARITY.md#cy-010) · [三方表](../../../docs/baseline/three-way-parity.md#L57) · [实测](../../../docs/baseline/original-behavior.md#L71)|book_studio.py:110,142,149,172，稿1265,1300,1329 → P/books|导入、页码、旋转、封面由 book-studio-pages.ts 和 PDF 处理器完成，无生成。正文选题是独立动作|W 六页合成 PDF，仅读4–6页入选题。坏页、加密和大书沿用编号链接|
|<a id="cy-011"></a>[CY-011](QA-PARITY.md#cy-011) · [三方表](../../../docs/baseline/three-way-parity.md#L58) · [实测](../../../docs/baseline/original-behavior.md#L72)|book_studio.py:454–495，book_render.py:69,78,116，book_audio.py:13–17，稿1364,1395,1451 → P/books|本地基础稿不提交。AI 规则见下。参考片先六帧观察再规划，可加图鉴融合，book-studio-reference-model.ts:112–141 校验视觉、选择档案或 book-layout-default，默认参数来自同档。配音独立 speech.transcribe|W、V、S。D 4秒六帧，2秒或无权限不调，第二轮失败不重跑第一轮。三外部采集排除。H2 选稿重开|
|<a id="cy-012"></a>[CY-012](QA-PARITY.md#cy-012) · [三方表](../../../docs/baseline/three-way-parity.md#L59) · [实测](../../../docs/baseline/original-behavior.md#L73)|book_free.py:23,76,149,378，book_styles.py:205,260，稿1357,1620 → P/books|一键、批量、分步。智能、随机、指定、延续由 book-creation-planner.ts 选款，仍可能另转写。自由创作确认档案与计费摘要后锁时间轴，book-creation-free-execute.ts:145–201 传 {}，book.free 导演指令、分镜和音效键，最多一次修正|D 修正复用分镜、两回执分别结算，重复确认不重扣，余额不足不发第二次，超时不修正。此为模拟网关。旧缺省 medium 与平台默认、全部种子待核|
|<a id="cy-013"></a>[CY-013](QA-PARITY.md#cy-013) · [三方表](../../../docs/baseline/three-way-parity.md#L60) · [实测](../../../docs/baseline/original-behavior.md#L74)|book_alignment.py:23–44，book_animation.py:127–150，稿1103,1121,1184 → P/manuscript、P/books|识别后 manuscript/proofread.ts 等本地逐字校对，数字冲突保留原识别，人工另存。定时插图按帧，不因校对重发 ASR|V 覆盖繁简、扩展字、超3500字、同音末字和原时码保留。S 见下。多图未重跑|
|<a id="cy-014"></a>[CY-014](QA-PARITY.md#cy-014) · [三方表](../../../docs/baseline/three-way-parity.md#L61) · [实测](../../../docs/baseline/original-behavior.md#L75)|book_soundtrack.py:48–90，book_music.py:270，book_editor_sound.py:112,171，稿1214 → P/books、P/editor|原按帧落点和本地合成。sound-http.service.ts:235–250 默认 natural、静音列表和外部音为空。声音修订冻结，单镜禁音与配乐独立。混音无文本模型|D 重启、单项重试保持冻结轨，V 混音随剪点同步。无联网音效或真人听感证据|
|<a id="cy-015"></a>[CY-015](QA-PARITY.md#cy-015) · [三方表](../../../docs/baseline/three-way-parity.md#L62) · [实测](../../../docs/baseline/original-behavior.md#L76)|book_batch.py:49,119，web/book-studio.js:556,585,739，稿1443,1510,1600 → P/books|同名优先、冲突补交、至多30，book-creation-batch-runner.ts 分项调度，不另拼模型消息。按项转写、自由创作依011/012，成功项保留|V 批量缺回执转单项取原转写出片，S 入工程换帧率。H1 部分失败补交。未重跑30项|
|<a id="cy-016"></a>[CY-016](QA-PARITY.md#cy-016) · [三方表](../../../docs/baseline/three-way-parity.md#L63) · [实测](../../../docs/baseline/original-behavior.md#L77)|project_editor.py:51,87,121,210，稿418,442,477,598–629 → P/books#films、P/editor|历史回看与显式副本另存分开。editor-handoff.service.ts、导出器按修订交付 MP4、SRT、工程与归档素材，下载和重开不调模型|H3 四档高清及0→1→基于0另存2，D 声音版本，S 字幕。未复验跨机器工程包|

CY-017 独立自动剪辑、018 即梦数字人、019 短剧工作室、020 对标查找依 QA-FINAL.md:24 暂缓。无本轮可签入口或调用，不能解释为原版无该能力。

## 两个优先入口的实测与保留差异

W = defaults.log、wire3.log（各 2/2）。合成模型 qwen-cy-synthetic。通过正式档案、授权、开通号与预算 API 设置 total_tokens 预估100。验证请求为 POST、授权匹配且未保存授权值，观察中台收到的 input.messages 与替身解码后的 messages 逐对象相等，角色严格 system→user，无历史轮、工具或流式参数。下列为文本 UTF-8 字节数和 SHA-256，未裁剪、归一化或覆盖基线。

|分支|system|user|额外字段|
|---|---|---|---|
|CY-011 无台设置，空引用、兼容默认档|948 `f61606290e8b0b0a68c940722f0d2c5b29bfc9ab43b58c12598e84b8d577ce2d`|2417 `aae3e33e36f1b86ce8e3bb81afe4871e395967ced25ef0b79d694de5fd9fa312`|无|
|CY-011 台选档案和本轮对标|1032 `f66dd46dbf8bcdbf4f6a8465e7d47d607db8af5a86c0d6d85418165f4df4aa1f`|2556 `83392ac4f9be23f143d519d410160c3c8e3b430250034a6b9498bf0d122c5e0b`|temperature 0.25，top_p 0.85，max_tokens 768，reasoning_effort xhigh|
|CY-007 按页面字段，档案无默认|207 `206bd412ea095fc3f80e4d092e4da1182c733acc3466d0d929fbf06f7f741927`|933 `977f93638606c8dcdb35d542592d77636eeb20ecf36bb84d7f452d6a5e96b2dd`|仅 response_format|
|CY-007 显式 API 参数，排版阶段|同上|933 `5a9b68b70ba42d524e3002e53a37db0b599663d9a325e0c3b88d047ff86c1c63`|temperature 0，top_p 0.7，max_tokens 768，reasoning_effort xhigh，response_format|

- 选题 `StudioIdeaGeneration.tsx:59–78` → POST `/books/{id}/ideas` → `book-studio-ideas-operations.ts:26–61`。单次指定优先、台选其次、最后 book-ideas-default。只有同档继承台参数。页面未配置时带 profileFallback，按用户和会话保留重试键。按原版跳前三页、匹配章节且正文>240码点，步长 max(1,候选数整除16)，取≤18页、每页≤1600码点，最近10条参考。本轮限定来源且每稿必须绑定。static.py 仅读原版静态文字并计算系统摘要，context.py / plain.py 以本次 PDF 导入后、选题前的原始页表和已知夹具字段独立构造用户输入，固定六页故步长1，含换行、引号、扩展字、null、空列表及 Python 分隔空格。两个分支均无首个不同字节。仅证明本输入及渲染，不证明旧 PDF 提取器。无效 max_tokens 五类被拒。同键换默认上限至769或换档均409、无新增中台 POST，重开仍六稿。
- 旧版 `planner.py:316–328` 的 Chat 可附 reasoning_effort，Responses 使用 input、store=false、reasoning.effort。本轮只验 Chat。旧改片 `web/task-codex.js:152–158,322` 按草稿、书任务、供应商顺序取档，否则 medium。max 受风格版本限制，不支持降 xhigh。旧发 prompt、版本、effort、图像、帧与素材，允许14000字符。新版 `/patches/generate` 使用修改要求、当前修订、模板、配方、审批目标、批注、替换素材。无图去尾空白，有图追加播放器序号/版本/秒。输入4000及网关32768字节另验。仅允许三类补丁，出站 json_schema 名 cy_recipe_patch，schema JSON SHA-256 `9d4b62ba00705c4fd1dd3dd4b7c43294d786b06112c889094ac3ead1c976ee97`，与中台输入深比较通过。user 含动态项目上下文，跨批摘要变化正常。**改片没有原版同输入完整出口，不能提供可靠首差偏移**。原工程指令、工具、推理默认与受控补丁的差异需负责人决定。显式参数通过不代表 UI 提供原推理选择。带截图和换片路径只到模拟网关，见 R。

### 失败、重启和计量

|场景|选题|改片|
|---|---|---|
|正常→同键|200→200，同六稿，预留仅刷新时间戳，流水和账户不变|201→200，同 patchId，同一供应商调用|
|非 JSON 文本→原键|中台文本成功，业务422 BOOK_AI_INVALID_OUTPUT 两次，旧六稿不变|中台 MODEL_STRUCTURED_OUTPUT_INVALID，业务502 EDIT_REVISION_MODEL_FAILED 两次，保留旧片|
|HTTP 200 只有部分正文后断开|502 BOOK_AI_FAILED|504 EDIT_REVISION_MODEL_PENDING|
|供应商收齐不返回，超时5000ms|502 BOOK_AI_FAILED|504 EDIT_REVISION_MODEL_PENDING|
|中台成功后观察层丢弃首个 POST 响应|首次502，重启原键取回200，再次200|本次请求内查回201，重启后200、200，仅同一补丁|

后三行每项使用不同键，均停掉实际业务 API 再以同临时库、新 PID 重开并连续重放两次。服务端保留中台、上游和临时 PG。断开及超时中台 unknown、UPSTREAM_RESULT_UNKNOWN，重放状态不变。每场景替身只收1次，原键可能多次 POST 到中台。每键1预留、1用量回执，重复读到相同结果后账户和流水稳定。同步成功的合成用量 31+11=42 tokens，截断/超时无可确认 token。上游未返回费用，usage.state=unknown，预算 reserved，settledAmount 为0，**实际费用未知**。不覆盖同一供应商推送两份回执、迟到真实回调、跨中台重启、SSE、并发真实扣款与冲正。未发现需要改产品的确定性缺陷。

首败 wire.log 旧夹具缺开通号，wire2.log 预置身份需 seededOpeningId、改片在错误命名空间查单404。按实际身份开户查账后 wire3.log 通过。fault.log 将两入口丢回包均预判为失败，改片实际201。核 `model-gateway-generation.ts:33–59` 和 `edit-revision-model.service.ts:222` 后，在独立探针断言查回201、重启后同一补丁且流水稳定，见 retry.log。保留首败，未改既有断言。

本次最终故障证据 recover.log（选题1/1）、retry.log（改片故障1和正式审批专测含子例5，共6/6）。选题超时5120ms、改片5107ms。截断、超时均未写选题，丢包后六稿同轮引用重读一致。三场景累计流水行数按首次、重启第一次、第二次分别为选题 2/2/2、4/4/4、6/7/7，改片 2/2/2、4/4/4、7/7/7。丢回包后选题恢复首查补记一行，随后稳定，未增加预留。没有把查回原单当作零业务写入。

## 语音与字幕同步

- O book_audio.py:13–24 本地 Whisper CPU int8，中文、VAD、逐词时间，有词表时前150字符且不继承上段，beam 4，否则5。新版 book-transcription-policy.ts 按档案声明传递，auto 书名词表、guided 无自动词表。V 验证仅声明语言时只发 zh，台选 yue 和 punctuation=false 优先，撤权拒绝复用或静默换模。此处是固定回执与模拟转写。无证据证明真人解码、百炼 ASR 实际采纳所有参数或音色等价。
- V voice.log 23通过，其中 CY 20 项，同文件另3项非 CY 未计入。受理后回包无效，重启取原单，明确失败、取消后才重开新轮，错版本不绑定，不同主体缓存隔离。纯全文不绑定，重复句句首、前导静音与词表缺末字由句级保留，冲突退回识别字幕。D domain.log 35/35，覆盖模型修正、布局、音轨、动画、素材与改片网关。
- S sync.log 8/8。对固定词尾9.720s配独立生成的9.741s、16kHz单声道220Hz WAV，FFmpeg 解出155856样本，最后336样本含非零值。正式 alignScript、buildSrt 和 studioEditorSubtitles 的四段右开结束帧分别为30fps [72,173,222,293] 与25fps [60,144,185,244]，无空档，末句标点保留。SRT 最后7.400–9.767s，SHA-256 `a6e6e4acbaf0959342e77f6958100cf7164405abd7b5d63e6d8e0546a2d8a51e`。WAV 验证时长和尾音覆盖，文字来自独立固定回执。未把音调当真人识别，也未证明这条特殊尾音 MP4 烧录的像素或口型同步。

## 复用记录和最小复验

- H1 [QA-CY](QA-CY.md) 从986cd3a8起的历史工作树，原命令第5行 `node tools/dev/node-test.mts` 单工跑 Web qa-cy-talk、qa-cy-book、qa-cy-patch，报告 qa-cy/{talk,book,patch}-report.json。旧长测仅引用。
- H2 [QA-AI 575–584](QA-AI.md#L575) 567243a7 × e818e38d，`node --test --test-timeout=210000 .cache/qa-cy-wire/probe.mts`，选稿另一进程重读、撤权无上游。41485dca × 0e29dc19 私有 .cache/cy-wire-41485/replay.zsh 为旧换档记录。正式页 [QA-FINAL 214](QA-FINAL.md#L214) 合成轮次、跨书422、只读403，未以该段推定本版重测。
- H3 9d424897 私有 .cache/cy-export-gate/report.md:14–38 的 gate.mts 和 cy-008-pause-history-browser、cy-016-delivery-browser 实测横竖720/1080，早期副本入口缺口由 d7c4e47b 修复，整合216fbee6 的 [QA-FINAL 249–254](QA-FINAL.md#L249) 用 Playwright editor-copy.spec.mts、ui-005-editor-export.spec.mts 验副本、并发409、只读403。
- 当前实际分支 work/qa-actions-cy-1228，私有目录 .cache/actions-1228。Node 26.14.0，pnpm 11.21.0，FFmpeg 9.1。doctor、build 和最终各组退出0。旧失败日志不覆盖。仅 API/领域复核，不新增页面截图。按 verify-optisensus-formal 的单键与未知用量边界记账，本次无 MP-003 实现变化，未跑全仓 formal 或重复全套网页。
