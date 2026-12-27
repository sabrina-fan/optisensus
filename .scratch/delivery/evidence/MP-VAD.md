# MP-VAD · 人声分离、区间检测与复刻配音对齐

## 离线补验 · 基线 11a48da6

本轮仅在当前工作树新增 `apps/api/test/mp-vad/` 下的独立测试及辅助文件，更新本证据。未读取凭据、联网或发起真实调用。下方上一轮记录的探测和线上状态不计入本轮。

### 盘点与新增结果

- 既有 `popost-dub-media` 在第 1、2、4 秒抽样。新增 `soundtrack` 六秒 WAV 验证 288000 个采样点的输出长度，在 100、1628、3108、4700 ms 各取切点前 1 ms 和切点后第 1 至 2 ms，逐样本核对 0.035/0.75 振幅，允许 2 个 PCM 量化单位误差。切点所在的 1 ms 帧未作开闭区间断言。原版两窗仅传给混音入口，未将非 10 ms 端点伪装成云端回执。
- 既有空数组与错误、44.1 kHz 重采样、重叠衰减沿用原测。新增 `prepareDub` 分别输入合成和弦、固定种子噪声、带音轨静音，按 WAV 摘要校验送单，每例一次。固定成功空回执后，六秒输出解码为单声道 PCM 与输入逐样本一致。
- 无转写叠乐使用持续 440 Hz 背景和间歇谐波模拟有声段。固定回执覆盖 150/160/170 ms、50/60/70 ms 短段，相接及重叠合并。240/250/260 ms 三段真实脉冲间歇均保留背景增益，`compareDubTiming` 未误报停顿被覆盖。60 ms 补边参数仍不支持，验证范围是业务侧不再扩边。以上不评估供应商分类能力。
- 既有 `popost-dub` 覆盖查单挂起、丢回执与多等待方。新增 `analyzeDub` 在网关已受理、提交响应仍挂起时分别取消和超时。先按原键取回成功订单，再释放迟到响应并重复读取同一成功回执。两例均只提交一次，未请求取消平台原单。只核对业务端送单与结果，未向中台注入重复计费回调，无法据此签收供应商计量。

### 失败与复跑

- 首跑缺少本票辅助模块，补齐后执行。ES2023 定向类型检查初报两处 TS2550，改用既有 `deferred` 后通过。临时负对照分别把 1628、3108 移到 1630、3110 ms，最大 PCM 误差 2071、2070.64 均触发失败。重复读取改为跨项目后，两例均检测到提交次数 2 而非 1。临时文件已移除。
- 在 `apps/api` 执行 `node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=45000 test/mp-vad/offline.test.mts test/popost-vad.test.mts test/popost-dub.test.mts test/popost-dub-media.test.mts test/api-test-registry.test.mts test/remake-plan-media.test.mts`。禁网沙箱复跑退出 0，新增 7 项、既有 27 项全过。独立套件须显式传入路径，本轮未获授权编辑共享 `package.json`，未加入默认测试清单。
- `pnpm run doctor`、ES2023 严格定向类型检查、Oxfmt 和类型感知 Oxlint 均退出 0。禁网离线 `pnpm verify` 退出 1，运行 `41d232255f8f45f2bd101329e93e1373` 工作区质量检查通过，`python:types` 仍报 381 个错误。未修改门禁，未发现需上报的产品缺陷。

## 上一轮验证 · 基线 b1cccf38

版本　Optisensus 工作树 `/Users/tongchong/Desktop/.optisensus-worktrees/20261227-real/mp-vad`（分支 `work/mp-vad-real-1227`，本轮基线 `b1cccf382975b07b41fafd6a6dac53ae16b740a4`，业务实现 `a76cd5163a4c61f8ed9da4a4f812ead16e040790`，补测 `08a15fecfae2c99d4c8d498004247c2037efbca7`，本轮仅更新证据与工单并本地提交，不推送、不部署）。中台优先核对已部署版本 `9057a5818b2f` 与锁定提交 `9057a5818b2fabd29e3d7cea545d5cd83997cf7b`，为避免其他线程推进共享 worktree，本轮新建独立运行时 worktree `/Users/tongchong/Desktop/.tc-agent-runtime-worktrees/20261227-real-mp-vad` 固定到该提交后构建。构建产物 `platform/api/dist/release.json` 记录 `commit=9057a5818b2fabd29e3d7cea545d5cd83997cf7b`、`releaseId=9057a5818b2f`、`dirty=false`。Node.js 26.14.0、pnpm 11.21.0、FFmpeg 9.1。`references/` 全程只读，未复制、导入、格式化、构建或运行其中源码，未修改 `tc-agent-runtime` 主树、其他 worktree、共享库、SCRM 或线上共享配置。

复跑　在 Optisensus 工作树执行 `pnpm --dir apps/api run typecheck`、`pnpm --dir apps/api run build`、`pnpm contract:compare /Users/tongchong/Desktop/.optisensus-worktrees/20261227-1217/qa-runtime-platform/platform`（只读取其中 `platform` 契约文件，不写入）。在 `apps/api` 执行 `node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 test/popost-vad.test.mts test/popost-dub.test.mts test/popost-dub-media.test.mts test/remake-plan-media.test.mts test/api-test-registry.test.mts`、`node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=60000 test/jm-segment-review-domain.test.mts test/qa-speech-boundaries.test.mts`。在 `apps/web` 执行 `node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=30000 test/ic-dub.test.mts` 与 `node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=150000 test/ic-dub-browser.test.mts`。以 `uv sync --locked --offline` 补齐本工作树 `.venv` 后，在 `apps/api` 执行 `OPTISENSUS_RUNTIME_ROOT=/Users/tongchong/Desktop/.tc-agent-runtime-worktrees/20261227-real-mp-vad OPTISENSUS_DEPTH_PYTHON=<本工作树>/.venv/bin/python node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=300000 test/qa-runtime-mediakit.test.mts`。另执行 `pnpm exec oxfmt --check apps/api/test/popost-vad.test.mts apps/api/test/popost-dub.test.mts apps/api/test/popost-dub-media.test.mts apps/api/test/remake-plan-media.test.mts apps/web/test/ic-dub.test.mts apps/web/test/ic-dub-browser.test.mts .scratch/delivery/evidence/MP-VAD.md .scratch/delivery/issues/MP-VAD.md`、`pnpm exec oxlint --type-aware --deny-warnings apps/api/test/popost-vad.test.mts` 与 `pnpm verify`。所有命令均设置外层限时，按事件等待，未定时轮询。

结果　类型检查、API 构建与跨仓契约比较通过，MP-005 `0.8.0` 两仓 SHA-256 一致（`559fe8dd8522071f550a34063ea601f20311b3724355d39d6e9de2a9e21ed5a4`）。MP-VAD 定向 API 测试 27/27 通过，JM-013 独立边界测试 10/10 通过，Web 计费与场景模型 4/4 通过，离线浏览器验收 1/1 通过并生成当前工作树截图，Oxfmt、类型感知 Oxlint 与 `pnpm verify` 的 JS/TS 质量段通过。独立锁定中台回环 1/1 通过，已实际执行 MP-VAD 的分离、VAD、重启后缓存命中、用量和产物读取断言。真实供应商付费 VAD 与分离任务用量为 0，真实 VAD 分类效果、真实分离效果、真实计费与默认策略切换均未验证，MP-VAD 继续保持 `in-progress` 与未签收。`pnpm verify` 整体最终在既有 `python:types` 失败，共 381 个错误，样本位于本轮未修改的 `tools/bundle_release`、`tools/bundle_scan` 等 Python 文件，未放宽门禁。

## 提交与复用核对

- 业务实现 `a76cd516` 已包含场景路由、MP-005 统一网关调用、授权复核、同键并发合并、换轨和跨项目缓存隔离、VAD 原始区间与覆盖并集、分离轨身份验收、FFmpeg 0.035/0.75 衰减与总体音量。本轮核对后未发现需要重复实现的生产代码缺口。
- 中台 `d8ab2bdf` 已包含 `volcengine-mediakit` 分离与 VAD 适配、秒到毫秒及 10 ms 精度校验、按起点排序、允许原始区间重叠且不补边、分离轨和 WAV 校验、异步幂等与产物隔离。`9057a5818b2f` 保留这些实现，本轮未修改中台源码。
- 原版 `references/InfiniteCanvas/portable/desktop/popost/analyze.py`、`render.mjs` 仅用于只读核对 160/250/60 ms、0.035/0.75 振幅及混音条件，未导入或运行原版源码。
- 独立 VAD 未暴露原版 160/250/60 ms 参数，业务侧以 `unsupported: ['minSpeechMs','minSilenceMs','paddingMs']` 明示，保留中台返回的原始 10 ms 区间，不二次过滤或补边。

## 验收覆盖

- **场景调用表与跳过条件。** `popost-dub.test.mts` 逐行覆盖兼容混音、背景音量 0、仅对齐、仅分离、二者兼需、无原音轨和只用新配音，断言付费用途调用次数。`ic-dub.test.mts` 覆盖界面预计调用和无音轨跳过，`remake-plan-media.test.mts` 覆盖全实录且原声音量为 0 时不触达网关。核对 `renderer.service.ts` 的公开渲染路径，`sound !== 'dub'` 在调用 `planVoiceScenes` 前直接返回，因此保留原声不触达两项音频工具。
- **并发、换轨、撤权与跨项目隔离。** 同请求并发与重复渲染复用同一订单，不新增供应商调用。换轨、跨项目、撤销授权与未知状态均禁止命中旧结果或静默补发。缓存键同时绑定授权范围、项目、素材版本、音轨版本、能力、参数和模型配置版本。
- **VAD 边界与 6 秒样例。** `popost-vad.test.mts` 覆盖 150/160 ms 短段、240 ms 间隔与 50/60 ms 短段，断言原始区间原样保留。`0.25–1.12` 与 `1.05–2.88` 秒重叠 70 ms 的样例保留两段原始区间，覆盖并集为 `0.25–2.88` 秒。`popost-dub-media.test.mts` 覆盖原版 6 秒两段时间窗、跨镜首末边界、被覆盖停顿、疑似漏检短句与实录原速。
- **取整、重采样、合并、越界与原片偏移。** 本机中台回环断言供应商秒值经过平台转换后得到 250、1120、1050、2880 ms。新用例以 44.1 kHz 单声道真实 FFmpeg 输入验证输出为 48 kHz 双声道，并验证 250、1120、1050、2880 ms 边界重叠只合并覆盖一次。非 10 ms、乱序、零长度、越过时长、精度字段不符、缺字段、超过 5000 段和夹带多余 URL 均被拒绝。`popost-dub-media.test.mts` 构造音轨晚 0.25 秒偏移的原片并拒绝起点不一致。
- **原版振幅与 FFmpeg 混音。** 真实 FFmpeg 合成音验证人声覆盖段振幅相对原声为 0.035，其他段为 0.75，先应用原版衰减再乘原声总音量 70%，重叠窗口不重复衰减。分离方案只混入背景轨与新配音，兼容方案压低原混音，整段音量 0 时不使用原声背景轨。
- **空数组、失败与真实分类分开。** 成功的空 `segments` 数组保留为有效静音结果。任务失败、取消、未知、缺字段、非法形状、精度或越界均返回明确错误，不当作空数组。异步查单核验输入摘要和身份，迟到或冲突回执不写回，失败不重新付费。纯音乐、噪声、短语音、叠乐和真实边界停顿时供应商是否返回空或非空区间，仍有待真实授权样片验收。
- **独立业务规则未被 VAD 阈值替代。** `popost-dub.test.mts` 验证 IC-015 只标记被覆盖停顿与疑似漏检短句而不改检测时间。`jm-segment-review-domain.test.mts` 与 `qa-speech-boundaries.test.mts` 复验 JM-013 1.49 秒通过、1.50 秒复核及漏字复核状态。
- **验收入口截图。** 离线 Chromium 拦截所有非本机地址并断言外联列表为空。当前工作树生成 `apps/web/.cache/mp-vad/ic-015.png`，展示声音模式、背景音量、分离与 VAD 配置、对齐节奏和预计计费。`ic-015-review.png` 展示“已分离背景 · 检测 2 段，合并后 1 段”、实录原速与旁白延迟 250 毫秒。

## 隔离回环、用量与清理

- 回环在本机临时数据库和回环地址上运行，业务经 MP-005 统一网关调用本机模拟 MediaKit 供应商。分离返回 `voice`、`background` 两轨并按角色核对字节摘要，时长断言为 3000 ms。VAD 返回 `250–1120` 与 `1050–2880` ms，覆盖并集为 `250–2880` ms，精度断言为 10 ms。
- 同键重放和平台重启后命中同一结果，模拟供应商任务数保持 MP-VAD 两项各 1 笔，未新增调用。回环全流程总计 4 笔任务，其中 MP-VAD 的 `separate-voice` 与 `detect-voice-activity` 共 2 笔，MP-DEPTH 下游 2 笔。预算预留与用量回执按 4 个唯一订单各记 1 条，费用单位为 `provider_fee_micros` 且状态 `unknown`，未发生重复计费或重复结算。
- 错误、取消、查单超时、重试与迟到回执由 `popost-dub.test.mts` 覆盖，失败或未知均停止并保留原键，不盲目重提，不按空数组放行，不静默降级。
- 回环结束后核对 `.cache/mk` 已清理、无 `mkloop` 临时容器、无残留的 `platform/api/dist/main.js` 或 `apps/api/dist/main.js` 服务进程与回环网关进程，独立运行时 worktree 的 `git status` 干净且 `release.json` 仍为锁定版本。

## 首次失败与脱敏回执

1. 首次真实 MediaKit 路径核对时，本机透明代理将 `mediakit.cn-beijing.volces.com` 与 `tob-upload-y-d.volcvod.com` 解析到 `198.18.0.0/15`。使用锁定 `9057a581` 的 `resolveOutboundAddresses` 复现，两个域名均返回 `OUTBOUND_URL_BLOCKED special`。按授权要求未放宽默认出站守卫，未修改主树或线上配置。
2. 已部署中台 `124.221.89.232` 的 `/version` 返回 `commit=9057a5818b2f`、`releaseId=9057a5818b2f`、`dirty=false`，`/ready` 返回 `status=ready`、`workerReady=true`。只读核对线上共享数据库 `platform.model_profiles`，没有 `volcengine-mediakit`、`speech.vad` 或 `audio.separation` 档案，且禁止修改线上共享配置，因此没有可执行的线上隔离调用路径。
3. 凭据仅在进程内从 `/Users/tongchong/Desktop/tc-agent-runtime/.secrets/platform-mediakit.env` 读取，未输出或提交任何密钥值。执行 1 次不计费的申请上传地址同步接口探测，脱敏回执为 HTTP 200、`success=true`、上传域名 `https://tob-upload-y-d.volcvod.com`、方法 `PUT`，未记录密钥、签名、完整 URL 或 `file_id`。未提交任何真实付费 VAD 或人声背景音分离任务，真实供应商付费用量为 0，未取得真实分离轨。
4. 当前工作树首次执行模拟回环时缺少 Prisma 生成客户端 `infrastructure/database/generated/auth/client.ts`。执行本仓既有 `pnpm --dir infrastructure/database run generate` 与 `pnpm --dir infrastructure/database run build` 后，锁定中台回环通过。该失败属于本机验证环境准备问题，未放宽断言。
5. 首次运行 `pnpm verify` 时，工作区 JS/TS 质量段通过，最终在 `python:types` 失败并报告 381 个错误，样本均位于本轮未修改的 `tools/` Python 文件，例如 `tools/bundle_scan/test_scan.py` 的 Python 3.9 联合类型提示。本票未修改这些文件，未跳过或放宽门禁，定向类型检查、构建、定向测试与 `pnpm verify` 中通过的 JS/TS 检查仍独立有效。

## 剩余阻塞

- 本机默认出站守卫阻断 MediaKit 固定域名，线上共享库又没有 MediaKit VAD 或分离档案，且禁止修改共享配置，因此真实 VAD 与真实人声背景音分离仍未执行。
- 真实供应商侧的人声与背景轨身份、轨道有效期、真实时长与起点、云端 10 ms 边界偏差、错误、取消、重试、幂等和重复回执行为均未验证。现有结果仅证明本机业务代码、MP-005 约定和模拟供应商回环符合预期。
- 真实背景分离质量、原人声残留、背景连续性、音效损失、6 秒原版样例的云端边界偏差、真实耗时与真实费用均未验收，默认策略继续保留原版兼容混音路径。
