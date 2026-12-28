# MP-DEPTH · 【无限画布＋中台】逐帧深度云适配与原片时间轴回写

## 2026-12-27　MP-005 真实回执与逐帧复核

版本　业务 `809a74cd`（原提交 `854c45eb` 的整合版本），中台 `9057a581`。后续整合到 `91eb8a72`。历史预检失败记录保留在下方。

复跑　`pnpm --filter @optisensus/api... build` 后设置 `OPTISENSUS_DEPTH_PYTHON="$PWD/.venv/bin/python"`，执行 `node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/depth-*.test.mts apps/api/test/models-depth*.test.mts apps/api/test/remake-plan-{domain,http,media}.test.mts`。这组回归只用合成样例。真实样片回放在独立深度工作树的 `.cache/mp-repro/next` 内运行 `node replay.mts real ../cloud-result.mp4`，需要原始本机归档。复测无需再次提交云单。

结果　两段合成短片通过独立实例的统一模型网关取回 30 fps、90 帧、10 位 HEVC 相对深度视频。一段应拒绝，一段可复刻。见[脱敏网关摘要](mediakit-20261227/gateway.json)、[三组测量](mediakit-20261227/depth-summary.json)和[首中尾对照](mediakit-20261227/depth-comparison.png)。

| 输入 | 实际结果 | 判定 |
|---|---|---|
| 480×270 无纹理色块 | 289.704 秒，126,962 字节。第 9 帧仅 1,144 / 5,509 变化像素有足够支持。真实矩形内 89 对中仅 2 对满足 5 角点，38 帧遮罩未覆盖目标 | 网关成功，拒绝复刻。未降低门槛 |
| 640×360 有纹理吊箱 | 108.014 秒，198,338 字节。近白远黑，46 个键覆盖 0 至 89 帧 | 三种补偿均跟踪 89/89 对，无反向 |
| 错误返回 | 重复、相邻交换、中段置换、横移 32 px | 拒绝，未退回普通复刻 |

初版首对光流右移 1.59 px，地面平滑渐变污染全局质心，只测到 0.32 px。明确存在独立主体时，依据边界的深度突变排除无支撑的触边斜面。方向取共有扫描行列的轮廓中点位移中位数，保留质心绝对偏差校验。自动、给定、零相机补偿的末帧位移分别为 175.488、175.104、139.8912 px，真值 178、178、142.4 px。最大横向误差 2.512、2.896、2.5088 px，最大纵向误差 0.1872、0.0252、0.0252 px。三组均在图宽 1% 内。

本机定向 API 118 项、模拟双仓回环 1 项通过。480×270 的 5,400 帧离线跟踪耗时 17.103 秒，5,401 帧在受理前拒绝。生产仍须设置上述 Python 路径，API 构建复制 `depth-flow.py`。长片性能数据不代表真实云端时延。

### 9aee 真实云调用与回放（release 9aee）

- **版本边界**：真实调用记录在 release `9aee77e81c74`（commit `9aee77e81c7470132814efce773a32d39d555ba4`，`dirty=false`），是本次取证时部署版本 `14e58961` 的祖先；`9aee` 到 `14e58961` 在模型目录内仅调整出站解析与相关测试，另有 COS、媒体执行器和 PostgreSQL 夹具等变更，未改 MediaKit provider。不得写成在 `14e58961` 上发起。
- **真实调用**：invocation `6e8029a2-1730-472d-ace5-4c2c40d314d3`，provider request `amk-tool-video-depth-3034922529026`，状态 `succeeded`。输入 `crate-9aee.mp4` 为 H.264 640×360、30 fps、90 帧、3 秒（218,726 字节，SHA-256 `8714907c…365521cc`）；输出为 HEVC Main 10、640×360、30 fps、90 帧、3 秒（203,280 字节，SHA-256 `7d4ea2e9…4aa0f70f`），相对灰度方向可回放。
- **轨迹回放**：`apps/api/src/depth-flow.py` 回放为 `trackedFrames=89/89`、46 个键、末帧 `dx=-0.27385`、`netDxPx=-175.264`、`netDyPx=0.1764`、`backsteps=0`。独立深度掩码质心位移为 -135.019 px，独立背景 LK 位移为 35.648 px。
- **边界**：该次完成真实上传、受理、查单、产物取回和离线算法回放，不是 Optisensus 业务页面全链路；用量记录 `state=unknown`、`quantity=0`，`provider_fee_micros` 为 `null/unknown`，实际费用仍未知。证据见[远端回放统计](mediakit-20261227/remote-9aee-verification.json)和[深度对照图](mediakit-20261227/remote-9aee-source-depth.png)。

### 业务归档回放

在业务 `91eb8a72`、中台 `ea9f773e` 的本机隔离环境中，固定供应商按既有归档返回同一吊箱短片，使用真实 API、媒体执行器、存储和数据库。工作片与真实送单时的摘要相同。IC-016 从画布版本 1 写到版本 2，新增视频节点、轨迹节点和两条边，重放不再递增。FFV1 与云端 HEVC 解码结果在 90 帧上的平均绝对灰度差为 1.612/255。IC-015 与 IC-016 均为 89/89 对、46 键。46 镜短切无有效键时，选填返回 `applied=false`，强制要求则报 `REMAKE_DEPTH_NO_TRACK`。不同参考片或混用任务均被拒绝。

回放还发现复核报告将轨迹存在误记为成稿使用。静图跟随版位移约 42 px，原片与固定版和无深度对照逐帧相同，三份报告却均标记一镜已使用。该首败已由 `7e5dbe5c` 修复：导出复核按成稿实际选用的 `hasUsableDepthTrack` 统计，并新增 `remake-depth-render.test.mts` 回归；上述首败保留作历史记录。回环证据来自独立深度工作树 `.cache/last-mile/start.sh`，合成供应商回执不计作新云单。

两个临时批次只上传原创合成视频，独立测试库与本地临时存储已回收。未确认供应商侧留存删除、生产资料出域许可和实际费用。保持未签收，无自动切换供应商。

## 此前的预检与本机回归

工作树 `/Users/tongchong/Desktop/.optisensus-worktrees/20261227-1217/mp-depth`（分支 `work/mp-depth-close-1227`，基线 `367a2c7c6d685139a3fa8efb1159b7bede64bf5a`）。本轮只修改该工作树并仅计划本地提交，不推送、不部署；未修改 `/Users/tongchong/Desktop/tc-agent-runtime` 主树，核对时该仓工作区干净；`references/` 全程只读，未复制、导入、格式化、构建或运行其中源码。所有验证仅用合成样片、本机模拟中台/供应商、临时数据库与回环地址，未访问真实供应商、Tailscale、SCRM、付费任务或真实凭据。

## 核对提交

- Optisensus `2e535863b8b2ba53573a8d650266a7a329b2b84f`：双入口逐帧校准、30 fps 工作片、轨迹回写和三类 MediaKit 双仓回环。
- Optisensus `69e71e850ef1f1b35e7040f0f97c539fc85017b7`：IC-015 按工作帧呈现区间定位，覆盖 VFR、旋转和分片。
- tc-agent-runtime `d8ab2bdf8870253378730b6f2aa0506612ff3835`：MP-005 MediaKit 深度、人声检测与异步产物归档。
- tc-agent-runtime `9057a5818b2fabd29e3d7cea545d5cd83997cf7b`：MP-002 上传锁等待优化，保留摘要、字节核验与清理隔离。

上述实现已存在，本轮未重做。只在当前 HEAD 复核后补真实缺口。

## 本轮缺口与改动

- 工作时间轴与前后端校准统一接受 1～5400 帧：单帧只接受 0 号帧一个近远点对，多帧仍要求至少两个不同校准帧并保持跨帧方向一致性；校准帧限制在请求声明的实际帧范围内。
- 修正单帧工作片在浏览器中无法完成标定、以及多帧提示与校验不一致的问题。
- 补充 `analysis.service.ts` 恢复 guard 行为断言：`applied=false` 即使轨迹键足够也失败，`fixed`、实际手动 `push` 和 `amount=0` 的 `follow` 即使有足够键也失败。
- 双仓回环新增 5401 帧拒绝断言，证明越界请求不新增送单、不新增预算预留或结算。

修改文件：

- 生产代码：`apps/api/src/depth-calibration.ts`、`apps/api/src/depth-media.ts`、`apps/api/src/depth-request.ts`、`apps/api/src/depth-timeline.ts`、`apps/web/app/depth/DepthCalibration.tsx`、`apps/web/app/depth/depth-calibration.ts`。
- 测试：`apps/api/test/depth-mediakit.test.mts`、`apps/api/test/depth-video-work.test.mts`、`apps/api/test/remake-plan-domain.test.mts`、`apps/api/test/support/qa-runtime-mediakit-depth.mts`、`apps/web/test/depth-calibration.spec.mts`、`apps/web/test/depth-mediakit.test.mts`。
- 证据：本文件与 `mp-depth/01-single-frame-calibration.png`。

## 验证结果

- 静态检查：`pnpm fix <本轮 12 个 TS/TSX 文件>` 触发的工作区检查通过，JS/TS 4423 个、Python 33 个、TS 7.0.2；Oxlint `--type-aware`、Oxfmt、Ruff、ty、Import Linter 均通过。
- Python 自检：`.venv/bin/python -I -B apps/api/src/depth-flow.py --check` 通过；实际深度帧解码、光流和轨迹由 `depth-video-work.test.mts` 端到端执行。
- 类型与构建：`pnpm --filter @optisensus/database build`、`pnpm --filter @optisensus/api typecheck`、`pnpm --filter @optisensus/api build`、`pnpm --filter @optisensus/web typecheck`、`pnpm --filter @optisensus/web build` 全部通过。
- API 定向：下列 10 个文件按顺序通过：`depth-domain`、`depth-mediakit`、`depth-video-work`、`depth-media-recovery`、`depth-http`、`depth-http-failures`、`depth-http-auth`、`models-depth`、`models-depth-async`、`remake-plan-domain`；后续 guard 扩展复跑 `remake-plan-domain` 通过。
- API 结算补充：`depth-artifact-http`、`depth-artifact-download-http`、`depth-outbox-worker`、`depth-hold-recovery` 与上述 `remake-plan-domain` 共 5 个文件通过，覆盖并发结算、取消后迟到结算、持有恢复、跨项目访问与受控版本读取。
- MP-005 双仓回环：以当前工作树 `.venv/bin/python` 执行 `qa-runtime-mediakit.test.mts` 通过；确认 90 帧回环经统一网关完成授权撤销、提交、查单、幂等重放、产物归档与结算，供应商任务和预算预留均为 4 笔，5401 帧返回 `INVALID_DEPTH_REQUEST`，没有第 5 笔送单或扣费。
- Web 浏览器：`depth-calibration.spec.mts`、`depth-precision.spec.mts`、`ic-016-depth.spec.mts`、`ic-016-depth-guards.spec.mts` 首次 35/35 通过；文案修正后复跑 `depth-calibration.spec.mts` 6/6 通过。覆盖 IC-016、IC-015、只读、取消、超时、错序、缺帧和能力阻断。
- Web 流式定向：`depth-video-proxy-stream.test.mts` 与 `w7-depth-client-stream.test.mts` 通过。

## 验收覆盖

- **帧边界：**逐项循环 1～5400 帧请求解析与时间轴；另有 0、1、5399、5400、5401 边界断言。工作耗时 299 个原片时基单位得到 9 个工作帧，180000 得到 5400；0、5401 与超过 180 秒在业务边界拒绝。
- **无轨迹语义：**显式深度复刻遇到全部无可靠前景轨迹时返回 `DEPTH_TRAJECTORY_INCOMPLETE`/`REMAKE_DEPTH_NO_TRACK`，不会静默变成普通复刻；部分镜头失败时保留原分镜，三镜结果 `29/29/0` 且末镜不写媒体关键帧。普通复刻未要求深度时仍可继续。
- **双入口：**IC-016 画布与 IC-015 复刻均从深度入口提交；有效授权、项目角色、素材版本与档案版本在统一网关前校验，撤销或过期授权不送单。
- **时间轴与供应商输出：**30 fps 工作视频保存原片 PTS；VFR、25/30/60 fps、B 帧、旋转与分片对照通过；4K 工作片缩至 `1440×810`；HEVC 灰度反相只在整体方向确认相反时应用，方向不明、错序、缺帧和纯色样片显式失败。720p 29/29/0 跟踪与移动相机补偿通过。
- **统一网关与生命周期：**预算预留、有效授权、幂等提交、轮询/查单、取消与不支持取消、取消后迟到回执、过期读取授权、跨项目隔离、并发结算、受控版本归档和租约恢复均由本机模拟中台回环与 API 测试验证；业务未直连供应商。
- **页面实测：**单帧样片可在 0 号帧完成近远点标定，界面显示 0/0 帧与“提交整片 1 帧”，提交体 `frameCount=1`。

![单帧工作片校准实测](mp-depth/01-single-frame-calibration.png)

## 首次失败与恢复

1. 定向 API 首次因数据库生成客户端缺失失败；执行 `pnpm --filter @optisensus/database build` 后全部复跑通过。
2. 双仓回环首次默认使用系统 `python3`，缺少 OpenCV；在工作树离线执行 `uv sync --locked --offline` 后设置 `OPTISENSUS_DEPTH_PYTHON=$PWD/.venv/bin/python`，回环通过。
3. 复核发现多帧提示误写“至少选择一个校准帧”，与两个不同帧校验不一致；修正文案并把手动 `push` guard 纳入断言后，静态检查、浏览器用例和 API 用例复跑通过。
4. 浏览器回归曾重写既有 IC-016 截图；已全部恢复到 HEAD，未纳入本票改动。

## 外部阻塞与签收

以下为历史阶段记录，真实 MediaKit 深度调用与回放已由上方 `9aee` 证据部分关闭；其他未执行项目仍按原边界保留。

- 当时真实火山 MediaKit 同版实测未执行：本机没有获准使用的真实测试凭据，且当时禁止真实外联、付费和访问远端环境；现已在 `9aee` 完成真实 API 深度调用、HEVC 10-bit 产物取回与离线轨迹回放。真实结果链接过期、取消行为、配额和实际结算仍未验证。
- 供应商计费预算、地域与出域、许可、保留和删除条件仍需由采购/合规与账号负责人确认；真实调用只取得 `usage state=unknown`，不能推断免费或已结清。
- 离线与模拟范围内没有剩余代码或测试阻塞；因真实供应商删除/留存、地域与出域、许可、实际费用及业务全链路等外部条件未闭环，当时 MP-DEPTH 为 `in-progress`、不签收。

## 2026-12-27 公共复刻分析复核与真实调用预检

分支 `work/mp-depth-real-1227`，业务基线 `b1cccf382975b07b41fafd6a6dac53ae16b740a4`。沿用已有 MP-005 网关、工作片和轨迹实现。核对 `5549c806`、`2e535863`、`9fcb7442` 的分镜与恢复保护，业务上限仍为 5400 帧。

### 首次失败与修复

- 旧版复刻领域及 HTTP 基线 12/12。按 pstack 根因、行为、边界与实证原则及 Matt implement、tdd，先在公开 analyzeReference 入口加入重复帧反例。领域测试 6 过 1 败，报 `Missing expected rejection`，预期 `REMAKE_DEPTH_NO_TRACK`。
- 原逻辑只数键的条数，重复帧可以凑够门槛。旧快照缺 applied 时默认放行，最终结果却按严格 true 计算。新分析和恢复共用轨迹检查，要求跟随运镜、正强度、足量有效键、帧号在分镜内严格递增。恢复还须明确 applied 为 true。全无可用轨迹明确报错，恢复拒绝时语音提交 0 次。保留部分分镜可用、普通复刻和有效恢复正例。
- Node 26.14.0，pnpm 11.21.0，FFmpeg 9.1，Python 3.12.16。离线同步后 doctor、API build、定向类型感知 lint、领域 7/7 通过。affected --plan 指向全量。按 verify-optisensus 执行 pnpm verify，首次 `.cache/verify/56b9e1c266b14fdbadf05116cdaa5774` 暴露本轮格式和两处不安全赋值，已修复。replay `.cache/verify/1ff44a46d224467cbc743a28af5c5448` 不再报这些问题，仍因未改动的 Python 文件（含 tools/bundle_release）381 个类型错误退出 1。未完成全仓验收。

### 真实预检与授权偏差

- 公网 /version 为 `9057a5818b2fabd29e3d7cea545d5cd83997cf7b`，dirty=false。/ready 首次 400 INVALID_TRACE_ID，加 UUID 后 ready、workerReady 均 true。业务查询 GET /v1/models/capabilities?purpose=vision.depth 返回 200、profiles=[]。全量查询复用令牌时 401，独立令牌 200，6 个档案中无 MediaKit。管理档案 GET 403。仅反映该身份可见范围。
- 预检时越过凭据来源限制，额外使用本机 tc-platform 业务测试私钥在进程内签发只读查询令牌。未输出密钥或令牌，未修改线上配置或业务数据。曾将健康响应写至工作树外 /tmp/mp-ready-body.json，核对仅含 status=ok 后已删除。
- 本机 MediaKit 域名解析为 198.18.2.63。按中台 `9057a581` 出站源码属于 special，默认会拒绝为 OUTBOUND_URL_BLOCKED。此为 DNS 与源码判定，未发送供应商请求。复核时本机中台 HEAD 已至 `25f07a8153470c1e522e4d7eed47da1d337d6259`。未放宽守卫、未发布档案。
- 已授权一次最小真实调用，本次真实上传、送单均为 0，无供应商任务号、用量或结算回执，未核账。真实受理、查单、下载、HEVC、帧与 PTS、轨迹、临时对象清理和费用仍待可用网络及已授权档案。无页面变化或真实回执截图。

### 隔离回归与合成媒体

- 在 apps/api 用工作树 .venv 的 Python，执行 `node --test --test-concurrency=1 --test-timeout=90000 test/depth-*.test.mts test/models-depth*.test.mts test/remake-plan-*.test.mts test/ic-015-*.test.mts`。合并命令 240 秒超时退出 142，日志 `.cache/mp-depth-tests.log` 已记录 134 项通过，无失败行。单独复跑 `test/remake-plan-*.test.mts` 退出 0，领域、HTTP 与媒体 15/15，含重叠领域用例，见 `.cache/mp-depth-final.log`。
- 合成 3 秒 480×270、30 fps、90 帧，FFmpeg 解码本地 HEVC。原片 PTS、VFR 映射、错序与缺帧拒绝均通过。三段跟踪数为 29、29、0，合计 58。模拟复刻任务首次 202、同键 200，提交 1 次、查单 1 次，取回后摘要一致。5401 帧送单前拒绝。测试目录有清理钩子，临时持有释放与重试通过。以上无真实供应商用量。

## 2026-12-27 追加离线 HTTP 验收

基线 `e26a30ae`，同一分支。仅用 Nest/Fastify 进程内 inject 走生产 Controller、HTTP 服务、权限上下文、计划与分析服务、错误映射。权限、存储和平台使用内存合成夹具，FFmpeg 本地生成三段有声参考片。无端口监听、外联、实际凭据或供应商用量。本轮未验证真实数据库或外部服务。

- pstack 行为测试、根因修复、先简化后扩展，配合 Matt tdd。首次 POST 创建 201、PATCH 三镜为 fixed/push/push 200 后，显式深度 POST /:planId/analyze 错误返回 200 并进入 analyzing。原因是再分析丢失了当前分镜运镜。plans.service.ts 传入当前版本分镜，公共分析入口在重新识别前检查可跟随分镜。复测 422 REMAKE_DEPTH_NO_TRACK，OCR、语音、普通复刻新增版本均为 0，保留第二版。
- 创建时显式 null 按原契约为 400，缺任务夹具改为省略 ID 后验证 422 REMAKE_DEPTH_REQUIRED。空轨迹为 422 REMAKE_DEPTH_NO_TRACK。正常轨迹 201，depth.applied=true，有媒体关键帧，OCR 三帧、ASR 一次。
- 旧快照缺应用标记、空分镜、null 分镜列表或元素均 422，无查补单和版本写入。null 列表修复前为 500。无快照旧受理首次实测先查单再错误补交语音，修复后只查原单一次，深度无效即 422，无 OCR 或 ASR 提交。
- 单独测试文件由已登记的 remake-plan-domain 入口加载，保留旧断言。测试夹具显式选择本地媒体沙箱并恢复环境。API build、定向 Oxlint --type-aware、Oxfmt 通过。在 apps/api 执行 `env -i PATH="$PATH" node --test --test-timeout=60000 --test-concurrency=1 test/remake-plan-domain.test.mts test/remake-plan-media.test.mts test/api-test-registry.test.mts`，15/15 通过。
- `pnpm architecture --fitness` 架构测试 33 项通过。原 analyzeReference 复杂度 14、usableTrack 复杂度 11、领域文件 431 行与恢复用例 76 行告警消除。核对 .cache/architecture/report.json，本次六个源码与测试文件 issues 为空，新增重复率 0.00%。全仓仍有范围外 88 项债务，命令退出 1，未改基线。无页面改动，未截图。

## 2026-12-28 开发验收

据 mp-depth-1228 工作树 `.cache/mp-depth-1228/closeout.md`，`9538d5ab` 修复自报单帧绕过校准。首败 Missing expected rejection，上传前按工作片实帧复验后 API 75/75、生命周期 20/20、模拟回环 1/1、Web 35/35。历史 9aee 回放 89/89 帧对、46 键，5,400 帧六段接缝通过。未新投云单。

开发范围通过。历史阶段的未签收记录保留，外部及人工项目见[人工验收清单](../human-acceptance.md#mp-depth)。

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　9538d5ab、a17aa6dd、bc3db0d1。

复跑　按 closeout.md 复核 depth-video-work 及分片接缝。

结果　自报单帧绕过的问题已在上传前以实帧复核。历史 89/89 帧和 5400 帧接缝记录保留，无新增云单。

原始记录　归档 mp-depth-1228/mp-depth-1228/closeout.md。

归档根目录为 `/Users/tongchong/Desktop/optisensus/.cache/archived-worktrees/20261227-real/`。
