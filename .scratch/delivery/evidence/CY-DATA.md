# CY-DATA · 【CY·Studio】发布风格图鉴、模板与声音资源

版本　Optisensus 起点 `367a2c7c`，独立复核 `DATA-001` 的随包归属与发布入口（`1b880a64`、`a9a988ae`）及 `CY-DATA` 既有实现（`32cbf97a`）。本次只修改 `tools/bundle_release/cy.py`、`tools/bundle_release/test_cy.py`、CY-DATA 工单证据和 5 张合成浏览器截图，未改旧预期、`DATA-001`、QA-FINAL 或其他工单。

复跑　原包只在仓库外 0700 临时目录生成清单，不调用暂存或发布。静态回归、API/Web 构建、临时 PostgreSQL 浏览器全流程和外联拦截分别复跑，详见下方命令和结果。

结果　原包数据已逐项核对，修复 5 个基础 HUB 的说明未保留原版 `planner.py` 原文的真实缺口，并排除把来源说明中的否定句、界面词和创意示例误判为许可/个人风险的误拦截。排除决定前的清单为 `shared 1468`、`personal 0`、`hold 11`、`excluded 0`。原包仍未正式发布到受控生产环境，当时 CY-DATA 未签收。

<a id="cy-omit-11"></a>
## 当前范围与原包复核

2026-12-28，按负责人决定，锁定的 CY·Studio 1.3.0 分享包只保留 **1,468 项共享候选**。11 个原待审声音全部排除，待审 0，个人 0。共享项中有 60 个声音，分别是 library 的 53 个 WAV 和 samples 的 7 个 MP3。排除文件保留来源记录，无业务内容、媒体引用或待写对象。

|范围|排除数|理由|
|---|---:|---|
|library|4|未列入声音索引|
|samples|6|缺少署名依据|
|cat-walk.mp3|1|授权范围未核清|

`05da5294` 和 `217334b4` 已整合至 `40e2e91a`。[排除规则](../../../tools/bundle_release/cy_sounds.py)限定归档摘要、成员、路径和原审核原因。[专测](../../../tools/bundle_release/test_cy_sounds.py)首败为仍返回 hold，修后 3/3，其他归档、未知或更换的文件沿用审核流程。主树执行 `.venv/bin/python -B -m pytest -q tools/bundle_scan tools/bundle_release`，60 项与 65 个子例通过。

主树使用下列原包的 `scan`、`cy.items` 和 `plan(version=1)` 在内存复核 19,512 个外层文件。1,479 条记录中有 2,025 个唯一媒体对象，共 356,379,497 字节。清单 SHA-256 为 `70b0a69e1f10f6dfe766d72b25e667dc2cddd5914ba5bd7aa481da7d24e62cd2`。仅在内存将这 11 条改回 hold 及原理由，重新编码后精确匹配下列历史清单摘要。未写入原包、导出媒体、暂存或发布。以下清单计数与待审分类是调整前的历史记录。

## 原包与清单

- 只读输入为 `CY·Studio_1.3.0_2026-12-19_分享版.zip`，字节数 `1,169,088,807`，SHA-256 `e79668e57bd6aa5a2f55f6022f0d88879d19847e066484b25fa2f93bdee5e2cf`，与 `docs/baseline/release-sha256.txt` 一致。未复制、暂存或提交原包媒体。
- 扫描器核对 19,512 个外层文件、18,619 个唯一内容和 893 个重复。清单只选取 CY 业务资源，不把程序依赖、运行时提示音或其他工作台资料发布到 CY 目录。
- 仓库外临时清单 `manifest-v1.json` 由 `tools.bundle_scan.scan`、`tools.bundle_release.cy.items` 和 `prepare.plan` 生成。清单 SHA-256 为 `ba8021ef2035a3693a41aa2bb053f7ec81722d0d03b57fb29f441c51c3ebc864`，共 1,479 个逻辑条目、2,025 个媒体引用和 2,025 个唯一媒体对象，共 `356,379,497` 字节。临时清单在验证后删除，媒体从未写入仓库或 bundle root。
- 原清单计数为 `shared 1468`、`personal 0`、`hold 11`、`excluded 0`。运行时提示音 `CY-Studio/runtime/render-runtime/node_modules/@remotion/studio-server/web/beep.wav` 归依赖并排除，不冒充第 72 个业务声音。程序、日志、依赖和其他非业务原件由扫描器排除，不进入本清单。

## 风格、模板与声音对账

| 范围 | 必须保留 | 本次结果 |
|---|---|---|
| 原目录 | 10 组 1,390 条 | 全部存在且无重复。分组为 code 5、hat9 191、hyperframes 456、juzu 1、local 17、opus 88、prompts 341、shotcraft 216、showreel 43、studio 32 |
| HUB | 5 个基础风格与 12 个方向，共 17 个独立标识 | `HUB-ROUTE`、`HUB-CONSOLE`、`HUB-ARCHIVE`、`HUB-WARM-PAPER`、`HUB-PAPER-STAGE` 及 12 个方向均在清单中。标题、配色、说明、可编辑标志和参考标志逐项核对 |
| LibraryStyles | 188 个标识不重复 | 源文件 188 项、188 个唯一目标，全部在目录内并出现在 188 个可发布条目 |
| 片段特效 | 11 个标识不重复 | `SHOTCRAFT-CursorFlyover`、`SHOTCRAFT-Basic3DScene`、`SHOTCRAFT-CrashZoomReal`、`SHOTCRAFT-ScanBracketSweep`、`SHOTCRAFT-LineCarryTransition`、`SHOTCRAFT-MarkerUnderlineTitle`、`SHOTCRAFT-OutlineWordFill`、`SHOTCRAFT-DocumentTypewriterReveal`、`SHOTCRAFT-DrawSvgTrace`、`HAT9-FX-typewriter`、`HAT9-FX-scanline` 全部补入效果名、时长范围和 planner 标识 |
| 补充四类 | 803 条 | prompts 341 条 `reference`、hyperframes 456 条 `effect`、code 5 条 `engine`、juzu 1 条 `engine`，全部可发布 |
| 最长说明 | 524 字 | `HYPERFRAMES-camera-dolly-zoom` 的 524 字说明原样保留，长度上限测试通过 |
| 封面 | 1,390 张封面映射 | 全部解析到包内成员并进入可发布条目。来源分别为 illustration 431、source 509、catalog 450 |
| 样片 | 575 个 MP4 与引用一一对应 | 包内风格库 575 个 MP4 与目录 575 个 preview 完全对应，无缺失、无多余，全部进入可发布条目。来源为 native 218、official 164、source 113、adapted 74、catalog 5、hub-example 1 |
| 参考与模板 | 不得把全部样片当可套用模板 | 17 个 HUB 标记可编辑，1,390 个源目录条目不标可编辑。`adapted` 与 `hub-example` 的样片不可作参考。可发布风格中 500 项允许参考，907 项不允许 |
| JUZU 与说明 | 静态源码和精确本地说明映射 | `JUZU-study-set` 附 52 个源文件标识，仅作静态溯源且不执行。15 个 `LOCAL-*` 条目映射到哈希锁定的 `style-library.md`，`LOCAL-PET-HOOK` 使用其包内引导文件，`LOCAL-ROUTE` 的 TSX 仅静态核对 |

### 风格授权与待审

- 459 个 `asset.json` 中，40 条记录声明许可、50 条记录声明作者。显式许可分布为 `Apache-2.0 AND MIT` 36、`Apache-2.0` 1、`MIT` 1、`MIT AND OFL-1.1` 1、`OFL-1.1` 1。40 个许可项和 50 个作者项位于随包 `asset.json` 的顶层 `license` / `author` 来源字段，没有逐张封面或逐条样片的独立授权书。
- 按 `DATA-001` 的批次规则，随包业务资料默认共享，只有身份或许可存疑才暂缓。本轮未把这些公开随包资料声称为外部法务逐项核准，也没有执行源码、字体、模型或付费任务。
- 来源说明只作溯源 ID，不作为可见 payload 或媒体发布。实际对账确认 `PROMPTS-L1`、`PROMPTS-L7`、`PROMPTS-L8` 的 `unclear licences` 位于“不使用”的否定规则中，`PROMPTS-L44` 的 `voiceprint` 描述字幕柱条动画，`SHOWREEL-shadow-puppet` 的“来源不明”是创意示例，均不是实际素材授权或个人身份存疑。若用扫描器候选标签直接拦截这些来源说明，会错误下架 5 条原版可用功能。
- 发布门禁只检查目录条目自身 payload、真实封面/样片成员及明确的目标准入门禁。来源说明中的普通文本风险继续留在扫描报告中供人工审计，不自动扩散为可见条目的停用决定；目录里真正写明 `许可存疑` 的 payload 仍会被拦为待审。

### 声音与署名

| 范围 | 结果 |
|---|---|
| 业务总量 | 63 个 WAV 与 8 个 MP3，共 71 项。60 项可发布，11 项待审 |
| library | 57 个 WAV，`index.json` 53 条唯一记录且摘要全部匹配，53 项均带 CC0-1.0、作者和来源并可播放。索引外 4 个 WAV 为 `circle-5573dd33be87d15.wav`、`cross-6ed7418e75aecb7.wav`、`cross-c5e4450191ad089.wav`、`publish-d3c2a3ea37b6754.wav`，均以 `index_unverified` 待审，无媒体 |
| samples | 7 个 MP3 与 `FREESOUND-CREDITS.md` 的作者、页面、CC0 记录一致，7 项可发布。6 个 WAV 无充分署名，均以 `sample_rights` 待审，无媒体 |
| 文档缺件 | Freesound 署名列出 10 个 MP3，包内仅 7 个，`fs-470710.mp3`、`fs-489968.mp3`、`fs-687127.mp3` 只在文档出现，未补造条目 |
| cat-walk 与 BGM | `cat-walk.mp3` 来自 Mixkit Stock Music Free License，非 CC0，以 `mixkit_scope` 待审且无媒体。`ATTRIBUTION.md` 的 5 条 BGM 记录中只有 `cat-walk.mp3` 真实存在，其余 4 条仅列文档 |
| 私有任务与提示音 | 全包无 `jobs/` 目录或 `jobs.json`。自动选镜目录只有 `如何放素材.txt`，生成 1 条分类说明，不生成虚构任务。运行时 `beep.wav` 排除 |

## 合成验收与截图

浏览器用例启动临时 PostgreSQL、真实业务 API、Web 和仓库外受控 bundle root。两位 `@example.test` 合成用户分别检索同一 HYPERFRAMES 风格、预览、另存图鉴模板、创建动画快照、加入图书视觉参考、试听并替换动作音效。测试同时保存配置、导出混音修订、重开工程并检查另一用户的模板与工程不变。发布 v2 后，v1 的模板和项目引用仍可读。撤权后目录、新建模板和媒体直链返回 403。下架后目录与直链对新请求返回 404，既有动画快照仍保留。浏览器外联拦截最终为 `blocked=[]`，未调用模型或付费服务。

首次失败与修复记录如下。

1. 新增基础 HUB 测试在 5 个子例失败，观察到 5 段说明是改写文本，预期为原版 planner 文本。修正静态元数据后 5 个子例全部通过。
2. 初次尝试把来源附件的扫描候选标签传播到发布决定，合成替身测试曾通过，但对真实原包运行后错误挂起 5 个正常条目。只读核对这些来源文档后确认命中的是否定规则、创意示例和界面词，并非真实许可或个人数据风险；根因是把扫描器的候选标签当作发布结论。最终恢复“附件仅做溯源、可见内容独立校验”的边界，并新增否定句、创意示例和界面词三个回归子例。
3. 修复前音频与许可指纹的首次测试曾因直接 `uv run` 缺少仓库模块路径失败，切换项目约定的 `.venv/bin/python -B -m pytest` 后通过。该失败是调用入口问题，不是业务断言放宽。

实际截图来自本次合成环境，不含原包媒体。

![随包风格检索、预览与另存模板](CY-DATA/gallery.png)

![随包 CC0 声音试听与替换动作音效](CY-DATA/sound.png)

![独立 HUB 排版快照](CY-DATA/hub.png)

图书视觉参考和混音截图分别为 [books.png](CY-DATA/books.png) 与 [animation.png](CY-DATA/animation.png)。

## 复跑命令与结果

```sh
.venv/bin/python -B -m pytest -q tools/bundle_scan tools/bundle_release
# 49 passed, 55 subtests passed

.venv/bin/python -B -m pytest -q
# 71 passed, 55 subtests passed

pnpm check
# 工作区检查通过，JS/TS 4423 个，Python 33 个，TS 7.0.2

pnpm build:business
# database、API、Web/Next 生产构建全部通过

cd apps/api && node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 test/cy-data.test.mts
# 2 passed

cd apps/web && pnpm exec playwright test -c playwright.config.mts test/cy-data.spec.mts --reporter=line
# 1 passed (20.2s)，blocked=[]

pnpm verify
# 未通过：knip 报告 3 个未使用导出，所在文件与当前 HEAD 完全一致
# apps/api/src/jm/reference-policy-base.ts: JM_REFERENCE_ROLES
# apps/api/src/books/creation-types.ts: CreationRankingEntry
# apps/web/lib/popost-types.ts: PopostDub

pnpm test
# 未通过：uv run pytest 入口未把仓库根加入模块路径，六组 Python 测试收集失败
# 未改动基线 tools/dev/budget-architecture.test.mts 对预算代码的既有结构断言失败
# Vitest 为 302 passed、1 failed，契约检查通过

git diff --check
# 通过
```

全量 Python 测试通过 `.venv/bin/python -B -m pytest -q` 实际运行。`pnpm verify` 和 `pnpm test` 的失败均位于本工单未修改文件或命令入口，本轮没有修改这些基线文件，也没有放宽既有断言。本工单改动已经由定向 Python、API 与浏览器测试覆盖。本轮仅本地提交，未推送、未部署、未访问远端服务或 SCRM，也未创建或提交原包媒体的存储对象。

## 依据与未签收原因

本次实际使用 pstack 的“行为测试不绑定内部实现”“修复根因”“边界纪律”和“完成前验证实际产物”原则，并采用 Matt 的 TDD 先失败后修复顺序。验证对象优先使用公开清单和浏览器行为，未依赖内部调用顺序。

当时 CY-DATA 为 `ready-for-human`，不签收为 `done`。本地实现、原包对账和合成验收已完成，剩余阻塞如下。

- 原包尚未正式发布。本轮禁止访问远端和部署，没有生产或共享环境的受控 bundle root、管理员发布身份和发布授权，因此 1,468 个共享候选只完成清单验证，未成为员工可见数据。
- [11 个声音已排除](#cy-omit-11)，不再作为发布前置。
- 上述发布和人工复核完成前，不能把本地合成验收写成真实联调或正式上线。

## 四角色迁移后复验

2026-12-28 UTC，整合树 `2e594dc2`。四个 API 文件 12/12。正式 Chromium 资料回归首轮 6/7，CY 两人流程仍从工作台首页查找随包风格而超时。改从所选项目的参考方案页打开风格图鉴，使用已有的 openCyGalleryPanel，保留原断言。单工复测 cy-data.spec.mts 1/1，核对两人独立检索、图鉴另存、动画快照、图书参考、声音、重开、撤权与下架。仅用合成资料及临时库，未发布原包，未确认声音许可。

## 两套持久库发布

2026-12-28，与 [IC 资料](IC-DATA.md#两套持久库发布)共用相同的两套隔离方式。清单 `70b0a69e1f10f6dfe766d72b25e667dc2cddd5914ba5bd7aa481da7d24e62cd2` 预检 1,479 项，1,468 共享、11 排除、0 待审、0 失败。两次发布均为 201。两套库内各两个普通成员授权前拒绝，授权后全量键与共享集合一致，分段读取 206 且字节匹配。Chromium 首次截图只看到加载提示，改为等待列表实际出现后，两套网页均能看到 1,407 项随包风格。目录条目与声音、说明分开统计。未发布至公司内部正式环境。

## 2026-12-28 开发验收

两套持久库各核对 1,468 项共享内容，11 个声音排除且无媒体。两库共用媒体对象的长度及摘要已复核。正式站未发布。

开发范围通过。历史阶段的未签收记录保留，外部及人工项目见[人工验收清单](../human-acceptance.md#cy-data)。

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　bf724a44 独立复核、c6281b90 归档。

复跑　按报告在隔离库复核 local/uat check、普通成员可见键和媒体摘要。

结果　两库预检 1479 项，共享 1468、排除声音 11、待审及失败为零。正式站确认仍未完成。

原始记录　归档 data-close-1228/data-close-1228/report.md。

归档根目录为 `/Users/tongchong/Desktop/optisensus/.cache/archived-worktrees/20261227-real/`。
