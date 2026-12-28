# QA-AI / QA-PARITY · IC 动作与计量复核

业务基线 3d2afb61，分支 work/qa-actions-ic-1228。仅 IC-013 Web 在 8cd1bea4 修改。2026-12-28，本机 Node + 临时 PostgreSQL、正式业务 HTTP、签名中台及回环百炼替身。中台只读已有 dist 所在仓 HEAD f330ec60，未单独证明产物可重现到同一提交。未运行原版，未访问真实模型、COS 或账单。结论不代签两票。

本轮独立复验日志位于 `ic011-canvas/.cache/actions-1228/`，文中未链接的文件名相对此目录。历史记录按各自注明的版本读取。

## 逐项索引

U 为 references/InfiniteCanvas/upstream 7db82413，页面相对 web/src/app/(user)。便携版为 references/InfiniteCanvas/portable 0.8.5，私有提交未知。确认稿 598d2f2a 对照 docs/prototypes/redesign 的 HTML、tests/canvas.spec.ts 和 scripts/ic.js，只证明交互。P 代表项目路径。各编号链接到后端入口和专测，未注明本轮的结果均为历史记录。无调用只限定表中操作，指未派模型单，不排除鉴权、文件、配置等请求。参数为已验样本，未知默认值不从样本倒推。

|编号和动作|原版定位与确认稿|新版入口及依据|分支、输入、出口与结果|尚缺|
|---|---|---|---|---|
|<a id="ic-001"></a>[IC-001](QA-PARITY.md#ic-001) · [三方表](../../../docs/baseline/three-way-parity.md#L26) · [实测](../../../docs/baseline/original-behavior.md#L40) 画布项目管理|`canvas/page.tsx:24、50`，`canvas/utils/canvas-export.ts:11` · `index.html`（library） · 画布库、导入导出与多画布|/ic-001/canvas 新建、改名，重登回访并回导 ZIP · apps/api/src/canvas-http.controller.ts|画布库新建改名删除、重载及 ZIP 导入导出只走工程与媒体。5 节点 2 连线 3 媒体往返|跨机失效链接|
|<a id="ic-002"></a>[IC-002](QA-PARITY.md#ic-002) · [三方表](../../../docs/baseline/three-way-parity.md#L27) · [实测](../../../docs/baseline/original-behavior.md#L41) 画布视图与编辑|`canvas/[id]/canvas-client-page.tsx:1748、1756、2231、2276、5013` · `index.html` · 节点、连线、缩放与平移|/ic-001/canvas 双击编辑正文并保存刷新 · apps/api/src/canvas/document.ts|拖动缩放、粘贴两行、分组撤销重做均为文档操作。5→6→5→6，刷新保留组、清空撤销栈|跨画布剪贴板|
|<a id="ic-003"></a>[IC-003](QA-PARITY.md#ic-003) · [三方表](../../../docs/baseline/three-way-parity.md#L28) · [实测](../../../docs/baseline/original-behavior.md#L42) 媒体节点与连线|`canvas/utils/canvas-video-frame.ts:8`，`canvas/[id]/canvas-client-page.tsx:2681、5021`，`canvas/components/canvas-audio-waveform.tsx:69`，`canvas/components/canvas-node-audio-trim-dialog.tsx:28`，`canvas/components/canvas-node-video-trim-dialog.tsx:299、330` · `index.html`（elements） · 文本、图片、视频、音频、全景、导演台、生成配置|/ic-001/canvas 导图、连线，重登下载 PNG 字节一致 · apps/api/src/canvas/graph.ts|截图裁剪连线不发模型。主动节点生成按连线序取文本，可排除上游。text.generate 单 user 空参数，图/视频 media.generate 按序参考，音频见下|节点到供应商的逐模型实参|
|<a id="ic-004"></a>[IC-004](QA-PARITY.md#ic-004) · [三方表](../../../docs/baseline/three-way-parity.md#L29) · [实测](../../../docs/baseline/original-behavior.md#L43) 摄像机与全景图|`canvas/components/canvas-camera-control.tsx:39`，`canvas/components/canvas-panorama-viewer.tsx:149` · `index.html`（camera） · 焦距、光圈、水平转向与全景缩放|全景与相机（待复验） · apps/api/src/canvas/validate.ts|镜头默认关 50 mm f/4，调至 65 mm f/5.6 后回导。浏览全景不发单，生图才加有图或无图提示词|镜头响应及角度恢复|
|<a id="ic-005"></a>[IC-005](QA-PARITY.md#ic-005) · [三方表](../../../docs/baseline/three-way-parity.md#L30) · [实测](../../../docs/baseline/original-behavior.md#L44) 三维导演台|`canvas/[id]/canvas-client-page.tsx:2500、2526、2573` · `ic.html#director` · 机位、角色与截图回写|三维取景加载、键盘循环与回写已离线复验 · apps/api/src/canvas/director-project.ts|导入角色、机位、批量取景经渲染回写 PNG 和连线，无推理。原版第 3 机位 1908×802，历史定向 47/47|外部材质逐像素|
|<a id="ic-006"></a>[IC-006](QA-PARITY.md#ic-006) · [三方表](../../../docs/baseline/three-way-parity.md#L31) · [实测](../../../docs/baseline/original-behavior.md#L45) 图片工作流|`web/src/components/workflows/creative-workflow-workspace.tsx:325、460` · `ic.html#flows` · 模板、批量执行与任务记录|P/image-workflows 普通用户按发布映射执行，重开核对共享配置不变 · apps/api/src/image-workflow.service.ts|模板保存不派单。设计助手、系列规划、绑定执行分别见下。成功逐图回填，取消保留已完成项|免审核分支及异步取消竞态|
|<a id="ic-007"></a>[IC-007](QA-PARITY.md#ic-007) · [三方表](../../../docs/baseline/three-way-parity.md#L32) · [实测](../../../docs/baseline/original-behavior.md#L46) AI 图片创作|`image/page.tsx:336、396、1057` · `ic.html#image` · 提示词、参考、比例与数量|/ic-007/image（待复验） · apps/api/src/model-gateway-generation.ts|输入参考图只登记引用，提交才将提示词、质量、比例、格式、数量送 media.generate。原版 1～10 张，可按原单恢复|真实张数和质量|
|<a id="ic-008"></a>[IC-008](QA-PARITY.md#ic-008) · [三方表](../../../docs/baseline/three-way-parity.md#L33) · [实测](../../../docs/baseline/original-behavior.md#L47) AI 视频创作|`video/page.tsx:178、351、475、555` · `ic.html#video` · 时长、比例与视频参考|P/video（待复验） · apps/api/src/model-gateway-generation.ts|图、视频、音频各一，选竖屏 720×1280、6 秒、1 任务。提交 media.generate，参考按序，负词单列，首尾帧另支|逐供应商声音、下载和归档|
|<a id="ic-009"></a>[IC-009](QA-PARITY.md#ic-009) · [三方表](../../../docs/baseline/three-way-parity.md#L34) · [实测](../../../docs/baseline/original-behavior.md#L48) 提示词库|`prompts/page.tsx:17`，`web/src/app/(admin)/admin/prompts/page.tsx` · `ic.html#prompts` · 分类、引用到生图与素材|工作台提示词（待复验） · apps/api/src/prompt-http.controller.ts|新建检索标签、加入素材、引用冻结正文只读写库。后续由生成入口发单，空间默认无覆盖|外部同步冲突|
|<a id="ic-010"></a>[IC-010](QA-PARITY.md#ic-010) · [三方表](../../../docs/baseline/three-way-parity.md#L35) · [实测](../../../docs/baseline/original-behavior.md#L49) 画布助手与工具调用|`canvas/components/canvas-assistant-panel.tsx`，`canvas/agent/use-codex-agent.ts:32` · `index.html`（assistant） · 上下文、引用素材与 MCP 授权|/ic-001/canvas 助手侧栏授权、草稿撤权与回执前重开已离线复验 · apps/api/src/canvas-assistant-prompt.ts|画布授权后对话和读工具见下。写工具先提案再确认，授权和打开 MCP 说明本身不发模型单|默认回退、手册、工具文案|
|<a id="ic-011"></a>[IC-011](QA-PARITY.md#ic-011) · [三方表](../../../docs/baseline/three-way-parity.md#L36) · [实测](../../../docs/baseline/original-behavior.md#L50) 我的素材与素材库|`assets/page.tsx:23、94、97、103、105`，`assets/asset-transfer.ts:23、45`，`web/src/stores/use-asset-store.ts:78、95、129、137` · `ic.html#assets` · 上传、分类、素材包与放入画布|个人素材插入和重放已离线复验，随包目录另核 · apps/api/src/asset.service.ts|素材包 4 项两次导入为 8 ID，删除一个共享文件条目后另一份仍可导出。四类插入为节点与资产操作|跨设备、原版播放刷新时序|
|<a id="ic-012"></a>[IC-012](QA-PARITY.md#ic-012) · [三方表](../../../docs/baseline/three-way-parity.md#L37) · [实测](../../../docs/baseline/original-behavior.md#L51) 账号与管理后台|`web/src/app/(admin)/admin/users/use-admin-users.ts`，`web/src/app/(admin)/admin/settings/page.tsx`，`portable/runtime/desktop/resources/app/main.cjs:129、142` · `workspace.html#admin` · 登录、审核、成员与日志|/workbench/admin（待复验） · apps/api/src/admin-console.service.ts|登录审核成员、查看日志、设置模型和系统词属于权限与配置。配置保存本身不推理|原生管理员初始化后真实审计|
|<a id="ic-013"></a>[IC-013](QA-PARITY.md#ic-013) · [三方表](../../../docs/baseline/three-way-parity.md#L38) · [实测](../../../docs/baseline/original-behavior.md#L52) Hypit 创作入口|`/hypit`，`portable/runtime/hypit/bin/hypit.mjs` · `ic.html#hypit` · 媒体检查与开始复刻|P/hypit（待复验） · apps/api/src/hypit|导入检查和本地计划不推理。分析按采样、可选转写、视觉、导演，另确认视频。默认转写本轮修复见下|授权链接及真实画质|
|<a id="ic-014"></a>[IC-014](QA-PARITY.md#ic-014) · [三方表](../../../docs/baseline/three-way-parity.md#L39) · [实测](../../../docs/baseline/original-behavior.md#L53) Popost 视频创作|`/popost`，`portable/desktop/popost/render.mjs:171、271、274`，`portable/desktop/popost/voice.ps1:6` · `ic.html#popost` · 工程、分镜与导出|P/popost（待复验） · apps/api/src/popost/controller.ts|图文不配音，视频按镜上传优先、开启且缺失才合成，否则静音。原版两镜 10 秒 300 帧，自动延长第二镜至 8.5 秒|跨系统音色听感|
|<a id="ic-015"></a>[IC-015](QA-PARITY.md#ic-015) · [三方表](../../../docs/baseline/three-way-parity.md#L40) · [实测](../../../docs/baseline/original-behavior.md#L54) 视频复刻|`/popost-remake`，`portable/desktop/popost/replica.mjs:50、67、213` · `ic.html#remake` · 参考片、逐镜复刻与声音|/ic-015/remake（待复验） · apps/api/src/remake-plan/voice-audit.ts|复刻三镜，OCR 为 vision.ocr、ocr-default、PNG 毫秒定位、空参数，无提示词。原声检测独立，深度可选。历史 90 帧含原声|RapidOCR 替代精度与运动|
|<a id="ic-016"></a>[IC-016](QA-PARITY.md#ic-016) · [三方表](../../../docs/baseline/three-way-parity.md#L41) · [实测](../../../docs/baseline/original-behavior.md#L55) 视频深度捕捉|`portable/desktop/popost/depth.py:37、117、145、192`，`portable/desktop/popost/render.mjs:145` · `ic.html#depth` · 帧数、进度与轨迹|深度任务（待复验） · apps/api/src/depth.service.ts|原版 ViT-S、30fps。新版 vision.depth 单视频空参数，旧分片按边界键。吊箱 89/89，5400 帧通过、5401 拒绝|许可、删除留存、地域与费用|
|<a id="ic-017"></a>[IC-017](QA-PARITY.md#ic-017) · [三方表](../../../docs/baseline/three-way-parity.md#L42) · [实测](../../../docs/baseline/original-behavior.md#L56) 脚本视频与示例工程|`/script-video`，`/api/script-example/[file]` · `ic.html#script` · 文案成片与示例工程|P/script-video（待复验） · apps/api/src/script-video/controller.ts|关闭 AI 与自动生成时两段仅建 6 节点 4 连线。分镜 script.storyboard 空参数 system→user JSON。直连以双换行串联指令、原稿、拍摄要求。见历史 2+4 单|异步和真实成片|

## 供应商出口与分支

下面的日志和脚本相对 ic011-canvas/.cache/actions-1228。历史材料 E 根为 .scratch/delivery/evidence。原版定位、来源及用例补充见 E/QA-AI/prompt-parity-audit-20261227.md:47–59。职责边界为 U 和便携版只读静态比对、598d2f2a 交互、业务网关替身、双仓到供应商替身四层。

### IC-006 创意工作流

- U service/settings.go:127、workflow_agent.go:51–64,212–229，creative-workflow-workspace.tsx:591–609,1864–1912。新版 apps/api/src/image-workflows/{assistant,planning,generation}.ts。草拟 POST image-workflows/drafts 走 text.generate → POST /chat/completions。image.mts 直接从原版静态文本取指纹。工作空间非空优先于专用词，未传用 1607 字节默认词，显式空用 103 字节短词。用户输入两端各两个空格在业务拼接时去除，内部换行和空格保留。四个请求分别为专用、显式空、缺省、空间覆盖。compare.mts 按静态词、合成输入和指定模型 qa-ic006-chat 独立重构，按捕获的 JSON 字段顺序核 SHA-256，system→user、temperature 0.2，无输出上限、工具或 stream 字段。四个完整请求匹配，见 image.log:2、compare.log:3–6、evidence.json。比较时不再次 trim。未声明温度 400，零出站，释放预留。成功样例输入 4 输出 2 token、回执 1 份，费用未知。首败 image-preflight.log 为旧探针未带本次开通号，补夹具后通过。
- 模板普通变量替换和布尔转文字、字面负词，系列 1～20 张双换行拼段、先规划再逐图，见 ic-006-parity-http.test.mts:21,123,246,271 和 qa-ictext-{batch,series}。本轮只对固定模板绑定画布 config-node 后 POST runs 的单图走到上游。202 pending → /items/{itemId}/check → 归档校验。百炼 POST /api/v1/services/aigc/image-generation/generation，异步头 enable，模型 qwen-image-3.0，user content 仅一项 text「水彩风格的海风」，n=1、size=1024*1024，完整对象断言 image.mts:941–947，摘要 8e92107de36013c658308db4ec88aa4dbc173df2d7a08f37bdcb2dc455826198。GET /api/v1/tasks/{id} 再取 PNG，摘要一致。撤销模型授权后允许原单查回，新单不占用。历史 cfc1dfd9/e818e38d 见 E/QA-AI.md:594–600。
- 图片替身核对当前适配器，原版同模型请求未取得。未证明免审核自动派发、系列逐张所有参数或生成质量。

### IC-010 画布侧栏

- U canvas/agent/{canvas-agent.ts:285–299,372,659–686,canvas-agent-context.ts:75–98,canvas-agent-skills.ts:80,skills/core.ts,canvas-agent-tools.ts:123}。新版 canvas-assistant-{prompt,run,gateway}.ts。按授权节点及工具、意图与轮次拼装。正文及提示词各 4000 UTF-16 单元边界见 qa-ictext-context，本轮未从上游重测截断。
- chat.mts 经画布授权和 /run → POST /chat/completions，合成模型 qa-ic-ai-bailian-runtime，顶层仅 model、tool_choice=auto、messages、tools，无采样值、stream、输出上限或内部历史标记。首轮 system/user，读节点后 system/user/assistant(null + get_node 调用)/tool(name + tool_call_id + JSON)，续轮保留历史并追加回复与新问题。按 apps/api/test/qa-ic-ai-runtime-tool-history.mts:66–135 比对工具、顺序、实际角色和内容，首轮两步加续轮共三单。chat.log:1–3 记录完整 JSON、工具及各消息对象的摘要和内容字节数。动态画布 ID 使摘要仅适用于当次运行。
- **原版差异未决**。compare.mts 先将当前专测的 system 与 get_node 定义绑定到捕获摘要，再比 U 静态原文。compare.log:1–2 记录两端 SHA-256。核心手册 16871 字节对当前整条 system 8472 字节，零基首差 2134，原第 3 节与现第 7 节。get_node 描述 34 对 36 字节，首差 0，由按真实 ID 读取改为授权范围内读取，nodeId 限 1～128。原手册只是完整系统词的一部分。编辑工具历史首差另见 E/QA-AI/recheck-offline-20261227.md:10。保留授权和提案约束，需负责人裁定文案、手册裁剪及默认模式。不能用新版断言覆盖原版。
- native 默认拒绝原生回退信号。显式 auto 仅在有工具且无错误和调用的完整信号后重验授权与预算，再派结构化单，两笔独立计量。历史 b124abae/2a2aa682 见 E/QA-AI.md:610–615，命令 node --test --test-concurrency=1 --test-timeout=205000 apps/api/test/{qa-ic-ai-runtime,ic-010-tool-json}.test.mts。更早 0465566f 六种意图及撤权 403 无新增预留见同文件:566–573。手册差异未影响受控请求送达，但原版默认自动回退仍有区别。

### 失败、重启和回执

|路径与证据|断流与超时|业务进程重启、重复回读|出站与业务账本|
|---|---|---|---|
|IC-006 草拟 flow-fault.log|200 响应 JSON 截断并断开、6200 ms 延迟超过档案 5000 ms，各返回 400 INVALID_IMAGE_WORKFLOW_INPUT|两场景分别在首响后重启，再同键并发两次，均为相同 400|每键仅上游一次、reserve 与 review 各一，总计与计数不变。错误分类偏笼统，未确认须改协议|
|IC-006 图 image.log、image-restart.log|未测图片上游超时或断传|pending 后重启查回，终态再重启并发两次均 200 replayed。另轮顺序重查及原键回放|提交、查厂商、取图各 1，登记 1，单回执，reserve/review 各 1，结算 0|
|IC-010 fault.log、chat.log:4–7|同上截断、超时，另测纯空白、HTTP 500，各 422 ASSISTANT_INVOCATION_FAILED，正常对照 200|截断和超时各重启后并发两次。另三种不重启也各并发两次，均同首响|每键仅上游一次，reserve/review 各 1，总计及计数不变|
|IC-014 旁白 voice.log、历史双仓|网关受理失联实测。未测供应商音频断流和超时|重启换模、撤权 403、复权只 lookup 原单。历史同键和 GET 同号|历史三单各一次预留待核，详下|

断流为同步 HTTP 半截 JSON，不覆盖 SSE、WS。重启只停本批业务服务，未杀中台或模拟事务中途崩溃。并发读取同一终态与上游重复推送不同，未注入上游重复账单或相互矛盾的回执。无重复出站或新增预留只证明这些请求的业务幂等，不能证明供应商不重复扣费。未验证真实实扣、错误定价和跨实例取消。保留原票异常与真实授权项。

### IC 语音与旁白

- IC-003 U canvas/components/canvas-node-generation.ts:36–133,212。语音节点经 canvas-node-request → /v1/speech/syntheses。voice.log 和 qa-ictext-nodes.test.mts:140 起，合成繁简、标点、重复句、引号、反斜线、双换行和末字到网关替身，音色 B、rate 0.75、parameters {}，按 synthesisId 回读同一音频版本，单 POST。图文和视频节点同轮核了原文、排除上游、逆序引用、重复引用和首尾帧。此处未过真实中台。
- IC-010 助手生成音频另经 canvas-assistant/generation-audio.ts 的 speech.synthesize，用户 prompt、voice 取指定或档案默认、rate 1、可选 instructions，恢复走 lookup/get 并验原单。qa-ica-generation-graph.test.mts:213 仅参数路径。本轮未对该工具做 TTS 全链。
- IC-014 便携 desktop/popost/render.mjs:171,271,274 与 voice.ps1:6 为 Windows 系统音色。新版 popost/voice-plan.ts、speech.service.ts 用授权档案。标题正文拼接、标点去重、上传优先和变速延长见 popost-domain.test.mts:52–86，30fps 帧对齐。合成中最多 40 次、间隔 100ms 查单，超时 POPOST_TIMEOUT，音色不可用不转系统语音。voice.log 本轮重启恢复及授权边界见 ic-014-speech-lookup.test.mts:88。IC-015 的语音分析单失联重启不重复下载或签发授权，明确查无且停用时拒绝，复权仅同键补一次，固定毫秒回执重开不重发，见 ic-015-speech-lookup 与 qa-ictext-voice。分析与 TTS 分开。
- 复用本树 .cache/qa-cyvoice-wire-1228/{report.md,probe.test.mts:352,451–470,684起,evidence.json#icSpeechSynthesis,run-pass.log}，业务 e62e258c/中台 2a2aa682，当时命令 bash .cache/qa-cyvoice-wire-1228/rerun.sh。只引用其中 IC 结果。百炼替身 POST /api/v1/services/audio/tts/SpeechSynthesizer，合成 tts-cyvoice-v1，input.text、voice A/B、rate 1、format wav、sample_rate 24000。直连 7 字同键和 GET 不增单，Popost A 同 requestKey 复用，换 B 新编号和源版本，撤权新渲染 403 无产物。三份各 7 字符，三笔 reserve 和 review，预留共 300，费用未知。未核真人听感、原系统音色等效及相同音频的逐字声学对照。
- IC-013 便携 web/.next/static/chunks/app/(user)/hypit/page-18a02eff571b8f3d.js 零基字符 16571、20890 初始语言空，23949 按语言转写，24641 空为关闭。确认稿 scripts/ic.js:1583–1605 未指定默认中文。旧新建页面实际 zh，可能额外送 speech.transcribe。8cd1bea4 改新建显式空值，关闭时不传 speech、speechVersion。保留已存显式语言与旧 API 省略字段默认 zh。apps/api/src/hypit-remake/{controller.ts:37–51,148,gateway.ts:226–244} 空语言跳过。normal/detailed/original 窗与步长毫秒 4000/1000、4000/500、250/250，每批至多 90 帧，视觉按时间码和图、补查、导演后另确认视频。红测 red.log 实收 zh，green.log 5/5，transcription-off.png。浏览器真实登录、项目、页面，分析请求由路由替身捕获，不能据此证明上游语音效果。

voice.log 7/7，hypit.log 29 个通过标记，green.log Chromium 5/5。screens.mjs 将两张旧集成截图改存私有目录。doctor、构建、Web typecheck、类型感知 Oxlint、格式、test:registry、architecture --fitness 37 项 newDebt=0、暂存区检查与正式提交钩子通过，见 results、arch.log、commit.log。chat.log、fault.log、evidence.json、flow-fault.json、image-restart.json 清理成功。仅定向验证，未跑全仓 verify、原版或真实付费流程。采用 pstack 实证、边界与行为测试、Matt TDD 和 verify-optisensus。未变更 MP-003 状态或授权规则。

历史复查按 E/QA-PARITY.md:25–78,158–169 的文件清单与命令，392d59aa 146/146、1018ea6b 148/148，后轮覆盖前轮。E/QA-IC.md:29–65 查素材、旁白、OCR。IC-017 1032d1a7/e818e38d 同步回环见 E/QA-AI.md:588–593，2 分镜 4 视频，重启重放无新增，336 token，六笔待核。历史真实边界见 E/QA-FINAL.md:237–240，九笔最小授权记录与 Seedance 拒绝、深度样本按原记录区分，未重发，不能替代本轮 IC 逐动作证据。

### 请求指纹与页面复验

|静态对照项|原版 SHA-256|本次捕获 SHA-256|首差字节（从零起）|
|---|---|---|---|
|core|`d813ed9d9255cff2096c720aba995df243a30271d6623081480c0795112f8368`|`e1f50b0f7e0354a70c3972750e06764678544f9124389f6fbedfcea171e01cad`|2134|
|get_node|`ee02c4b8adbc97698158b87cfd222933387b209dc24ab973248c86898b5e69c8`|`241a04bb330d09fda20968f758f40bcad09b2ca6f679b7352e0ec96bc1e9e670`|0|

[IC-013 新草稿转写默认关闭](QA-AI/ic-013-transcription-off.png)经 142d7853 整合后 Chromium 5/5。对照仅覆盖默认选项，未发起付费转写。
