# ENG-API-INTEGRATION 四域核查

本地代码锁版 ed77d913cc2fede1f9650a5f0327b00a6476a36f，已由 t192 合到 b52e2b2e916b6e1be9987d35561108369cc54822。两者仅相差 2f1b8b394 的五件 QA 文档。当前可复核代码批次和合成回归。尚不能签收全部业务或发布。

## 版本与口径

|快照|功能|命名空间|操作|缺口|staticOnly|review|
|---|---:|---:|---:|---:|---:|---:|
|a49a20538 初盘|66|117|1235|24|543|147|
|6ff855bcd 含第三批|66|118|1238|21|546|147|
|8fb5598c4|66|118|1239|21|546|147|
|91d199859 主线口径，父线程提供|62|118|1235|17|沿用原表复核|沿用原表复核|
|ed77d913c 本树组合|62|118|1236|15|547|147|

本树各次双向执行 errors 均为 0。remaining 是 27 个文件，requests 是其中 36 条扫描表达式，包括会话包装器引用、赋值和清理。不是 36 次实际网络请求。先在 a49a20538 建独立树，离线准备锁版依赖，实跑基线后快进到 6ff855bcd。24→21 对应 IC 清单导入、CY 书架设置、PL 历史预检。d2fb80130 的 CY-017～020 移出当前范围，原决定保留。JM-002 从服务端缺口转为浏览器任务预览并增列音频消费，JM-003 为已有服务端身份组件补上拒绝分支实测。17→15 的具体去向见 [逐项表](gaps.tsv)。其中内部接口 5、等价实现 4、明确不做 3、待真实联调 3。等价判断只限表中所述操作。

## 已交付代码与红绿

[逐批文件](changes.tsv)使用完整提交号，按父提交列受影响文件。本票没有改中台、数据库结构、权限策略、迁移放行或跨仓契约。

1. SH-001，ad6c69f77。CY 选稿先把空白编号当作账号，JM 对标上传前跟随跳转。八处调用统一读取身份，保留旧错误语义，空白与撤权不上传，不泄露会话。business-actor、business-session、business-guard 覆盖账号重绑、可见切换、排队写入和迟到响应。重开复核当前账号。旧协议与缺陷登记见 3036caf74。
2. IC-003，8fb5598c4。字段回归 18 过 2 败。夹具只给 node-orders 的 resume 动作准确空响应后，正文保存仍会丢失选中节点。保存时传回同画布写入版本，主动切走不抢回。21 项通过。旧值清空和重开、项目和空间切换及撤权后不写见 [正文](vision.png)、fields5 与 isolation3。
3. IC-003，895bb4dd1。原扩大回归 97/98，刷新后实际 0 条，预期 11 条。首次恢复多次写回跨过中间版本，面板重挂。等待首轮恢复，按本批任务号、输出和逐笔连续版本保留表单，画布整体状态与节点回执分开。qa-icwire-count.mts:14–46 原断言未改。11、15 两批共 26 个独立键，每笔 1 张，刷新逐条比原回执且派单数不增。16 张拦截，第二笔拒绝即停，失回执和异步订单只查已尝试部分。见[首败](red-image.png)、[第 11 张](receipt-11.png)、[第 15 张](receipt-15.png)及[部分拒绝](wire-stopped.png)。截图左侧是回执。右侧缩略图显示预览失败。mp-005-simulator-generation.mts:252–280 给该模型返回模拟版本、参数摘要和声明尺寸，未提供对应 PNG 字节。此用例未验证真实生成图片解码。
4. JM-002，7423436f6。删库后原任务人物按钮消失，音色另测缺少试听入口。既有音色夹具使用文字字节，增加可选 WAV 且默认不变。分镜按旧稿角色、库来源、修订和摘要识别快照，服务端 media.ops.ts 按任务持有版本签发 preview，挂载前回读任务核对版本、摘要和有效期。无依据不回退现库或公开地址。删除旧库并建同名组，核初始与新签发版本相同，人物 3 秒，旧音色 2 秒，同名新库为 4 秒。两个角色分别 403 后无播放器，无模型派单。原片段与素材库播放器仍单独验收。首次合并音视频状态导致媒体审计同时追到片段与音频，拆开各自的授权来源后原门禁通过。见[人物](task-preview.png)和[音色](voice-preview.png)。403 在签发时模拟，不证明已下载字节可远程撤回。
5. JM-003，acd4d0c2b。直接渲染 NarrationWorkspace，空白账号错误进入编辑器。只修改公共 parseUser，拒绝空白编号。隔离 Cookie、传输与编辑器边界，实跑服务端组件、读取与解析。401、403、坏响应、断网及空白身份只呈现[安全重试](identity.png)，恢复后仅透传指纹，切号更换指纹。11 项会话和身份、9 项导航和测试登记通过。1623f50d4 追加 REG-035～037。ed77d913c 拆出播放器控件和测试准备函数，保留断言，末轮播放器与身份 5/5。

## 按请求查证

- [正向矩阵](matrix.tsv)保留本版连续序号。[反向表](routes.tsv)按 Nest 实际控制器和继承方法枚举 609 个挂载，按方法、完整路径及处理器区分。467 条直接匹配，另有 ProjectHistoryController.access 经历史授权地址消费。未匹配端点的关联入口仅用于解释职责和差异。旧稿 52 条通用待核逐方法给出对应动作，项目原件覆盖、通用模板生命周期等仅有相邻入口的动作没有当作已接入。未经业务定界不开放。
- AssetCatalogController.read/write 的 9 条路由分行，矩阵 1120–1124、1129–1132。分别核本人跨台、显式另存、选定版本、撤回与旧页拒绝。1117–1119 对标双端登记、断线按原单查、切号清空。589 普通分片经 frame-jobs-proxy.ts:232、276 先申请 grant 再 PUT，不把浏览器 POST 当作存储 PUT。639–641 经 HistoryAccessPanel 和 project-history-proxy 消费授权。227、230、231 使用同服务 POST 别名。
- 第三批复用原证据 [IC 首屏](../IC-PROMPT-START.md)、[清单](../IC-MANIFEST-IMPORT.md)、[书架](../CY-BOOK-SETTINGS.md)、[历史](../PL-HISTORY-IMPORT.md)、[助手下载](../IC-HYPIT-DOWNLOAD.md)。矩阵原 10、15、658 不变，原 1236–1238 对应现 1233–1235。旧 338 的仅回环说明由 3036caf74 修正。263–264 的非回环 HTTPS 受控响应和正式页面重取各自通过。
- [文件](remaining.tsv)、[扫描表达式](requests.tsv)、[需复核方法](review.tsv)逐项列调用与边界。121 个调用方路径、10 个动态调用、12 个委托和 4 个工具例外分别追到发送端、具体被委托方法或本地来源。原生读取不承担签发。
- [静态方法](staticOnly.tsv)保留原工具口径，[逐操作证据](behavior.tsv)展开至 951 行。[实际请求索引](requests-observed.tsv)有 221 行，来自本机 Chromium trace 或离线传输观察。同一测试文件、方法、路径模板匹配后记录用例行与状态，含中断和重试。-1 表示没有完成响应。只匹配路径部分，不据此证明查询值、请求体或幂等。相同请求可能关联多行，禁止累加为派单数。138 个静态方法取得这种绑定。另有 329 行仅有其他入口同径线索，397 行尚缺独立运行或完整行为凭证。其余含原票证据、特殊回归和工具探针，逐项看结论。没有把候选标题、静态调用或整文件通过当成每项业务签收。

## 明确待确认的操作差异

1. CY 图书开工后停止。原 CY-Studio/app/web/app.js 第 634 行、app/server.py 第 266–285、331、905–911 行区分排队、已开工和保留素材。当前 book-creation-batch-queue.ts:54 与 book-studio-creation-batch-client.ts:301 仅取消 pending 且无 runId 项。停止后续、空闲移除和中止正在制作的任务分别定界。
2. JM 从任务存库并带入实测语速。已有 TaskRoundParts、task-round-actions 保存模板及矩阵 985–986。原即梦 app/index.html 第 374、382 行与 asset_library.py 第 87 行含库组语速。当前 jm/views.ts:176–195 的库组展示无此档案，校速另走任务。单条详情复用列表和库卡带入语速是两件事。
3. JM 对标识别前文件时长。原 index.html 第 143 行与现 TranscriptionUploadField.tsx:59 的文件摘要有差异。规划使用时长不能证明识别前显示时长。
4. JM 备份下载。原 transcription-ui.js 第 13 行有下载，当前 TranscriptionDetails.tsx:45 支持复制及备份列表，未见独立文件下载。

以上差异依据 t1cy 只读交接与本树代码复核，未运行原版，未增加接口。CY 两专项由 t192 决定。真实验收由 t192 在 2f1b8b394 的 QA-REAL-ACCEPTANCE.md 统筹。IC-013 实桶交 QA-STORAGE，JM-003 真人与生产模型交 QA-CHANNEL 和 QA-PROD-ACCESS，JM-013 真实漏词对照交 QA-FLOW。三项均未验。

## 工作树与交接

[逐树表](trees.tsv)记录原 161 条，业务已清理 121、现存 32，中台已清理 6、现存 2。交付时另采新增树，保留初盘与复核列，不把提交作者当执行终端。来源为主树 .cache/t192-reconcile/confirmed.log、原归档 ~/Optisensus-Worktree-Archive/20261230-zwm5401v 与只读 Git 状态。空 XY 表示没有记录到文件差异，归档缺项另注。patch-id 只证明末补丁相等。

t1cy 复核 15 行共 14 个历史末提交。按首父差异路径比 blob，62、72、89、107 四行与 9a2ec4b0b 全同，94 仅与后继 5505b6dda 的三件一致。另核五类回执、切号、建项互斥、媒体复用和提示词。旧 lookupSplitTask 已由 lookupImageTask 的 split 或 lookupOnly 路径收口。无独立功能需重摘。剪贴板暂存补丁与 e9a0098fb 稳定 patch-id 相同，保留原树。性能线归 t1ch，第三批归 t1fx。中台未写入。

CY-REMOTION 由 t1ft 保留 0f4c5bb5b 和 012495804。ENG-RIGHTS#04 未放行，原树 .cache/cy-remotion/report.md 第 7、20 行所述跨进程幂等、成片登记事务与发布链路未验。与 6ff855bcd 的三个渲染文件仍冲突。许可、冲突和渲染验收解除前不摘取。

回退由主线程另行决定。按 changes.tsv 逆序在独立树逐批 revert 本票非合流提交，同步回退对应缺陷登记及媒体行号。保留其他工作与交付证据，重复相应专测、双向命令和全量。无生产变更和数据库回退。禁止用本次离线回执替代 QA-FINAL。

## 复跑与例外

独立树为 /Users/tongchong/Desktop/.optisensus-worktrees/api-integration-1230。原始本地日志保存在 .cache/eng-api/，浏览器网络明细仅保存在本机。随票提供[脱敏用例索引](cases.tsv)，其中 priority、observed、more、play、receipts、proxies、jmhttp 和 http2 是日志文件名。原始 trace、签名地址、账号和 Cookie 不随票提交。使用 pstack 边界、行为、根因和举证分项，按 Matt TDD 逐个复现，用 verify-optisensus 核对入口、前后状态和副作用。

|本机命令或日志|执行结果|
|---|---|
|node tools/dev/business-api.mts && node tools/dev/business-api-report.mts|base/run.log、main/run.log、locked/dual.log、combined/dual2.log。当前版输出另存 combined/coverage.json 和 combined/evidence.json，路由实扫 combined/routes.json|
|priority.log|53/53。Chromium 拦截外联，覆盖目录、对标、个人素材、工作流、画布写回、第三批、Hypit|
|combined/observed.log|216/216。复用离线请求夹具，在本树仅观察替身请求方法、路径及调用位置，无线上调用|
|combined/more.log|40/40。含 CY 源片代理与换版、IC 正文、JM 预览和订单、共享授权|
|combined/play.log、receipts.log|5/5 与 1/1。保留原 11/15 断言，截图只在逐条匹配后采集|
|combined/proxies.log|144/144。历史撤销与过期、分片、范围、身份、模型和提示词快照|
|combined/http2.log|84/84，8 个原始文件，隔离 PostgreSQL、模拟中台，TAP 不跳过。含素材目录权限、库替换、副本与持有、转写、语速、预算和幂等、漏词确认、提示词原文|
|t1cy/tasksHTTP|1623f50d4 只读交接 16/16。任务状态乱序、重连、取消竞态、过期、限流。至 ed77d913c 的 apps/api 无变更。t1cy/staticWeb、history、more 为 895bb4dd1 独立交接|
|pnpm affected --plan、UV_OFFLINE=1 pnpm affected|ed77d913c 选择 full，8a6ce466bfbe42799db2cfeaca6c879a 通过，59 文件 546 项。前批 27053a65c38944cf9206787e027eb7e7、617ece74f6e84dff8c76a28e1539699a、3fee896faf584a329a0e7b2b29287c93 通过|
|ARCH_BASE=a49a20538 pnpm architecture|可维护性提醒 0，全库重复片段对 2517，增量重复 23/4246 行，0.54%。出向依赖增长见 combined/arch.log，含第三批和支持夹具|
|ARCH_BASE=1623f50d4 pnpm architecture|拆分后增量重复 0/97，提醒 0。原六条建议来自两项测试过长、StudioDesk、SegmentScreen、Clip 复杂度与 Clip 长度。未改阈值或基线|

保留的失败与限制如下。

- 三台首败见 red-ic、red-cy、red-jm，IC 夹具与真实首败见 final/red-node、final/offline、diagnose，人物和音色见 red-snapshot、redvoice。JM-003 先修复 SSR 测试环境 JSX 和请求上下文，再在 identity-red3 捕获空白账号仍进入 studio 的产品首败。
- 1623f50d4 首轮 affected 运行 2ce6732435c34807bcf9da673857ec37 在 architecture.mts:88 读取第 3 个诊断进程空 JSON 时失败。单跑 Python 得到有效空数组，未能确定首次空输出根因。未改门禁。上述两个基准及锁版全量随后通过。
- 额外观测批 combined/biz.log 在 210 秒达到自设总时限，28 项通过、220 项未执行。拆分后按 observed、more 和 play 各自列明，不把未执行项算作通过。该批 CY-011 图书、历史片和 CY-008 历史授权的三项已有通过记录。未单独补齐其余 CY 全部媒体组合。
- 首次八文件结合运行 combined/http.log 中，jm-http.test.mts 第一项 4.9 秒后失败，随后 12 项均不足 1 毫秒。共享 before 初始化是排查线索。480 秒限时在打印失败栈之前结束，无法确定首次失败根因。原文件单跑 13/13，原八文件同序改用实时 TAP 报告 84/84。未更换业务夹具、过滤测试或放宽断言。
- 自动化只用合成样本和受控本地服务。原版仅只读比对，无本票原版运行。未推送、部署、生产联调或付费。静态映射完整度和全量门禁均不能替代操作级验收。

**末次门禁状态**　独立执行 UV_OFFLINE=1 pnpm verify 的 6337be1009fa470da39799b3aeec030c 再现 architecture.mts:88 第 3 个诊断进程 JSON 空输出。此时 546 项测试已通过，样例 71/74，IC-006、CY-011、JM-005 本线程没有执行原版回放。与同锁版全量 8a6ce466bfbe42799db2cfeaca6c879a 的通过记录并存，不能据历史绿灯关闭阻塞。93974353cadb4fdcba88c248d34710da 复跑按 t192 指示中断，不计结果。门禁根因与组合重验由 t192 独占。未调整门禁、架构脚本或限时。

交付时原 161 棵之外新增 t192 的 qa-api-t192、t1gg 接口类型、t1gh 代理收敛和 t1gj 调用检查共 4 棵，表计 165 行。新增在途分支由各原线交付。本票不含上述三条并行增量。
