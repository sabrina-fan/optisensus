# MP-VAD · 人声分离、区间检测与复刻配音对齐

## 2026-12-27　异常计量复核与停顿实测（太平洋时间）

业务 `9d424897` 和中台 `2a2aa682` 的本机双仓回环中，`mp-vad-edges.test.mts` 的 15 个场景全部通过。取消等待或超时后，原单的迟到回执均可按原键恢复。并发重试、重复查询没有新增用量。总计 15 笔任务、15 个预留、15 个独立用量号、9 个成功回执，费用未知时结算 0 笔。提交丢响应、校验失败和供应商失败均未补发。仅模拟故障，未向真实供应商重投。

业务 `d7a37e0a` 首跑缺本机合成语音，29 项通过、1 项跳过。逐份校验归档中 7 份输入和轨道的 SHA-256，加入归档组复跑，32/32 通过，无跳过。命令为 `node --test --test-concurrency=1 --test-timeout=170000 apps/api/test/{popost-vad,popost-dub,mp-vad-mix-archive,mp-vad-mix-synthetic,mp-vad-quality}.test.mts`。

同源粉噪样片的干声按 10 ms 能量窗测得停顿 1220–3108 ms，供应商实际区间间隔 1440–3050 ms。兼容底轨从 1441 ms 起恢复，比干声停顿少 279 ms。两个分离轨起点零偏移，两句原声同相投影较兼容方案降低 26.56 和 26.40 dB，但重叠背景相对停顿仍损失约 3.15 dB。10 ms 只作为接口时间分辨率，不能保证边界误差小于 10 ms。保留兼容默认和原版 160/250/60 ms 的参数差异。下文真实合成样片已满足最小调用要求。真实供应商产物到期行为、多人叠声质量、主观听感和实扣仍待验。

## 2026-12-27　MP-VAD 双仓回环与真实音轨

版本　业务 `3fd45d21`、`1c2dbaab`、`2a72b383`，混音复放 `54a509a0`。中台分别为 `9057a581`（粉噪）与 `ea9f773e`（持续伴奏和环境音）。以下结论覆盖两段 6 秒原创合成输入。

复跑　先在根目录执行 `pnpm --filter @optisensus/api... build`。在 `apps/api` 执行 `OPTISENSUS_RUNTIME_ROOT=/Users/tongchong/Desktop/tc-agent-runtime node --test --test-concurrency=1 --test-timeout=235000 test/mp-vad-edges.test.mts test/qa-runtime-mediakit.test.mts`。本机混音用 `node --test --test-concurrency=1 --test-timeout=60000 test/mp-vad-mix-*.test.mts test/mp-vad-quality.test.mts`，旧归档组缺少 `.cache/real-vad` 时会跳过。真实双轨的数值对照在语音工作树用 `sh .cache/cloud-review/run.sh` 重新计算，需本地合成原件及归档。禁止用重发云单代替回放。

结果　统一网关接受、原单查询、双轨取回和正式混音可用。真实分离降低同相原声残留，语音内音效明显损失，暂不切换默认值。`apps/web/lib/ic-dub.ts` 仍默认 `compatible`。见[网关记录](mediakit-20261227/gateway.json)、[双声道测量](mediakit-20261227/audio-stats.json)、[同源时窗和波形](mediakit-20261227/audio-comparison.png)。

### 实际回执

- 首个 16 kHz 粉噪样片的 VAD 为 10–1,440 和 3,050–4,400 ms，耗时 32.703 秒。首次 Audio 0.510 秒返回 `MODEL_PROVIDER_REJECTED`，供应商原因未证。Narrate 204.182 秒后归档失败，下载域校验阻止取回，网关返回 `MODEL_PROVIDER_ERROR`。三轨诊断第二轨后一句的原声投影约 −19.84 dB，未计入成功。核对上传与下载来源后，独立 Audio 回执耗时 57.413 秒，两个单声道 WAV 各 529,278 字节，44.1 kHz，首包 0。两句的兼容底轨原声投影约 −34.07 dB，分离底轨约 −60.62 和 −60.46 dB。
- 第二个输入为 48 kHz 双声道。按原版两句时标合成 100–1,628 和 3,108–4,700 ms，叠加持续伴奏、环境声和两次同型短音效。一次上传，VAD 与 Audio 各一单，分别耗时 30.749 和 57.483 秒。VAD 报 10–1,760 和 3,050–4,880 ms，10 ms 粒度，起点提前 90 和 58 ms，终点延后 132 和 180 ms。覆盖全部 3,120 ms，额外覆盖 460 ms。旧参数不能原样配置，严禁把云窗当作固定时标。
- 人声和背景均为 44.1 kHz 双声道 WAV，各 1,058,478 字节，6 秒，摘要、完整读取和 Range 通过。两轨之和与输入相关 0.99982，重采样至 48 kHz 后参考波形互相关峰为零偏移。分别核对两句人声与纯背景。相对兼容混音，原声投影降低约 18.38–24.30 dB。80% 音量下，纯背景增益 0.7946，停顿短音效增益约 0.764。语音内相同音效只剩 0.1265–0.1293，约 84% 的幅度投影被分到人声轨。损失已在云返回中存在。
- 两次正式 VAD 与两个成功的 Audio 均记录 6,000 audio_ms。最新两单经独立第二实例及第一实例重启后按原键复查，调用与用量各保持两条。其他用户查不到原单，其他工作空间不能读取音轨。费用字段为空，未按零费用记账。临时实例、数据库、测试存储、连接和本地私钥均已回收，未切换线上服务。

### 9aee 真实分离与 VAD（release 9aee）

- **版本边界**：真实调用发生在 `9aee77e81c74`（commit `9aee77e81c7470132814efce773a32d39d555ba4`，`dirty=false`），是本次取证时部署版本 `14e58961` 的祖先；后续在模型目录内仅调整出站解析与相关测试，另有 COS、媒体执行器和 PostgreSQL 夹具等变更，未改 MediaKit provider。
- **人声分离**：invocation `314d0a33-f82a-45b3-9399-1f08f4804436`，provider request `amk-tool-separate-voice-2939219447554`，状态 `succeeded`。输入为 16 kHz 单声道 3 秒 WAV（96,078 字节，SHA-256 `68c23962…b62de7`）；输出 voice/background 均为 44.1 kHz、3 秒、264,678 字节（voice SHA-256 `4593ce75…1f802`，background `d1daff7e…015e0`）。重采样至 48 kHz 后，输入与 voice 相关 0.954663、与 background 相关 0.302575、voice 与 background 相关 0.005176、双轨和与输入相关 0.999984。
- **VAD**：invocation `25e9d0e5-18c8-41ab-a319-cf718c4e7ead`，provider request `amk-tool-detect-voice-activity-3013347264002`，状态 `succeeded`；输出 `410–2240 ms`，`durationMs=3000`、`precisionMs=10`。
- **计量与边界**：两条用量记录 `state=unknown`、`quantity=0`，`provider_fee_micros` 为 `null/unknown`，实际费用未知。该组只证明 3 秒合成音频的真实双轨取回、基本相关性和 10 ms 区间，不替代 6 秒原版样例、完整业务链路或主观音质验收。证据见[远端统计](mediakit-20261227/remote-9aee-verification.json)和[四条真实调用摘要](QA-AI/real-20261227/remote-successful-invocations-20261227.json)。

### 固定输入与故障回归

原来按浮点秒判断增益，2,450 ms 首帧延后了 48 个样本。统一 48 kHz、首 PTS 0，每帧 48 样本，按整数帧号判定，保留原版闭区间末端。44.1 kHz 与 48 kHz 的峰值误差均降至 0.501 PCM16 单位以内。原版 1 ms 窗与模拟 10 ms 窗分别保留，两者不可互换。

模拟供应商回环 17 项通过，含纯乐、噪声、静音、空文本、150/160/170 ms 短语音、240/250/260 ms 停顿、50/60/70 ms 补边和迟到恢复等。共 15 单、15 个预留、15 个独立用量，9 个成功回执，未对费用未知的回执发起结算。错单与断连保持原单待核对，不重复提交。此组不证明真实供应商分类召回。

待核对供应商产物的实际过期行为、费用、换音后重叠音效的可接受程度和授权边界。未使用私人人声，不据此推断全部素材的结果。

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

## 剩余阻塞（9aee 真实调用后的当前口径）

- **已部分关闭（历史）**：此前本机透明代理把 MediaKit 域名解析到特殊用途地址，出站守卫返回 `OUTBOUND_URL_BLOCKED special`，线上共享库又没有 MediaKit VAD 或分离档案，当时真实调用无法执行。该历史边界保留，但已由上方 `9aee` 的三秒真实分离与 VAD 调用部分关闭。
- **仍未验收**：3 秒真实调用已验证基本双轨身份、44.1 kHz 时长、输入相关性和 10 ms VAD 区间；6 秒原版样例的云端边界偏差、真实失败/取消/重试/重复回执、产物有效期、跨实例恢复与真实耗时仍未验证。
- **质量与费用**：真实背景分离质量、原人声残留、背景连续性、语音内音效损失、主观听感与音效验收、实际费用均未完成；四条 9aee 用量均为 `unknown`，不能推断免费。默认策略继续保留原版兼容混音路径，当时 MP-VAD 为 `in-progress`、不签收。

## 2026-12-28 双人叠声、短音效与故障恢复

`4f42358a` 经 `2ae0aa2d` 合入，只加[混音专测](../../../apps/api/test/mp-vad-mix-synthetic.test.mts)及辅助。与 popost-dub、popost-dub-media 单工 27/27，另用两种独立合成语音复跑 3/3。日志在 `cy-export-1228/.cache/vad-actions/`。保留兼容默认。

- 六秒 48 kHz 双声道，以 20 ms 窗和双方 RMS 超过 0.001 统计双人同时出声 860 ms。兼容路径语音窗、停顿窗的粉噪与瞬态增益约 0.028、0.60，相差 26.62 dB。已知真值分轨的背景增益约 0.80。人为互换轨道首帧即失败，恢复后通过。上游若连标签和摘要也一起错置，元数据不足以识别。
- 缺背景、重复人声、源片冒充背景及 100 ms 超时均无自动降级。撤权拒绝，复权只查原单，迟到无效回执未新增提交。各场只发一次分离请求。
- 历史同源单人实物回放中，真实分离较兼容混音的人声投影再降 26.55 和 26.39 dB，语音时背景较自身停顿低 3.15 dB。兼容恢复较干声停顿少 279 ms。VAD 与分离耗时 32.703、57.413 秒，均计 6000 audio_ms，费用未知。双人供应商分离与完整场景听测仍待验，本轮未新下单。

## 2026-12-28 定向回归

据 t17t 报告 `/Users/tongchong/Desktop/.optisensus-worktrees/20261227-real/mp-vad-1228/.cache/vad/report.md`，业务 `bf724a44`、中台 `ac12e01f`（回环构建 `51dd2866`）。首次回环缺 OpenCV 返回 503，离线补环境后 API 43/43、双人叠声与故障子集 7/7、双仓回环 17/17、中台 43/43（含非 VAD）、Web 5/5。日志同目录 media.log、talkers.log、loop-final.log、runtime.log、web.log。

复跑　在业务根运行 `node --test --test-concurrency=1 --test-timeout=170000 apps/api/test/{popost-vad,popost-dub,popost-dub-media,mp-vad-mix-archive,mp-vad-mix-synthetic,mp-vad-quality,mp-vad/offline}.test.mts`。历史 9aee 离线复算为 410–2240 ms、精度 10 ms。双人样例为合成，真实背景轨短音效衰减仍在，若上游同时错置角色与摘要，仅靠元数据无法识别。默认 `compatible`。

## 2026-12-28 背景质量复核

结果　可选分离混音的背景质量未通过。六秒历史实单中，语音内短音效目标增益约 0.8，上游背景轨仅保留 0.1581–0.1617，混音后为 0.1265–0.1293。纯背景约 0.7946，停顿瞬态约 0.764。上游分轨已损失音效，单独调整本地增益不能恢复被分走的内容。上述回归通过仅说明对应功能路径可用。MP-VAD 恢复 `in-progress`，待 t17t 处理。

依据为上文 t17t 报告及 t17x 的 `../qa-parity-delta-1228/.cache/qa-parity-delta-1228/report.md` 第 C 项（相对工作树根）。本次只核对既有记录，未重新调用供应商。

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　c3b6d94e 的同源质量复测。

复跑　按报告 commands 和 status 在离线环境执行 probe.mts 与 gate/control.py，保留质量门禁失败。

结果　全片 0/72，VAD 范围 5/72 达到双事件目标但保护检查全失败。干声负控 RMS 增至 1.045–2.221 倍。保留 compatible 默认，未引入候选增强。媒体 43/43 不能替代分离质量。

原始记录　../mp-vad-quality-1228/.cache/mp-vad-quality-1228/report.md 和同目录 control.log。

相邻工作树路径以业务仓工作树根目录为起点。

## 2026-12-28 · 6644368c × c337e501 独立复核

版本　业务 `6644368c`，中台 `c337e501`。t18j 只读核对锁版代码、既有实验日志和同源归档，未重跑实验、运行原版或调用供应商。独立核验树 `ic-dir-crowd-perf-1228` 的 `.cache/mp-vad-status-1228/` 下，`report.md` 记录判定依据，`evidence-check.json` 记录 47 项校验、四份同源文件摘要及倍率复算。

结果　六秒样片中，1120–1132 ms 语音内短音效相对原事件的振幅投影目标约为 0.8。供应商背景轨转为 48 kHz 后，左右声道仅为 0.15806、0.16166，混音后为 0.12646、0.12932。按语音内和停顿两个事件窗复算，混音与对应背景轨的投影比值为 0.79996–0.80008，符合设定的 80% 音量。短音效损失已出现在供应商分轨阶段。本轮未发现混音、VAD、缓存复用、授权、计量或恢复路径存在可复现的本地待修缺陷。

判定　默认保留 `compatible`。可选分离的短音效质量仍未通过，MP-VAD 维持 `in-progress`，仍为 QA-PARITY 签收前置。取得改进的同源回轨或经授权的独立无对白底轨后，沿原入口复验语音内、停顿和纯背景增益，核对成片短音效达到约 0.8 且未叠回原人声。保留首败与复测记录，人工听评不能替代技术复验。

## 2026-12-28 · 同源输入无法确定短音效归属

本轮只读复核独立实验目录 `/Users/tongchong/Desktop/.optisensus-worktrees/20261227-real/mp-video-price-ui-1228/.cache/mp-vad-sfx-1228/` 的 `collision.jsonl`、`gate/holdout.json` 与 `report.md`。三份文件 SHA-256 分别为 `aaec52d7cca6fdcd46a07452956b6133c3e5595784ac50480c45bbf429e9b2f8`、`3f0594ec1fd0aa010511e298ab9e76555b936830f63cf3d94657dd9c86e57106`、`7e2977d29e551e066a5645133e49a088d9b03de7f8dcee0c92ec1ab206798420`。

- 三组构造覆盖 9 ms、31 ms 单说话人与 18 ms 双说话人。每组中原片、上游 voice 轨、background 轨和 VAD 输出完全相同，却有六份不同的语音与背景真值轨。同一短促声音既可能是应删除的原始说话声，也可能是应保留的拟音。分离器只接收同一原片，无法看到后续编辑意图。
- 对同一观测固定输出时，仅一种音效归属的增益目标区间 `[0.18, 0.22]` 与 `[0.72, 0.88]` 的最小最大误差为 0.4。两种音效同时存在时最小最大误差为 0.3。两者均超过 0.1 的容差半宽，不能通过本地固定增益、时频掩码或同一确定性补偿同时满足。
- 冻结的五组参数在 Karen、Moira 与双人叠声的三组留出场景共 15 项全部未通过。完好事件增益 3.444 至 6.400，衰减事件 0.679 至 1.599，停顿事件固定 0.8，干声残留 RMS 比为基线的 1.036 至 3.397 倍。该结果不允许用回放样片调参后宣称普遍达标。

该构造限定在没有额外编辑意图或独立轨的最坏情形，不能排除统计模型改善平均效果，但当前接口只提供原片和分离器回轨，没有可证明归属可信的新信息。因此 MP-VAD 的解除条件只能是取得改进的同源回轨、可验证的独立 M&E 或经授权的无对白底轨，再在未参与调参的留出集复验。产品告警、人工听评或改写 0.8 目标都不能替代本项技术关闭。

## 2026-12-29 · Narrate 三轨本地混音补证

版本　业务 `26616b4b` 加上仅补测改动，中台 `bd1ab027`。本轮只改 `apps/api/test/popost-dub-media-fixtures.mts` 与 `apps/api/test/popost-dub-media.test.mts`，未改产品、契约、基线、工单或旧断言，未调用外部服务。

- 从正式 `planVoiceScenes` 入口运行 `Narrate` 三轨分离。模拟网关返回 `voice`、`music`、`sfx` 三轨，按平台版本、摘要、字节数、WAV 格式、时长与起点逐轨校验。`music` 与 `sfx` 两条背景轨均进入 `soundtrack`，再经 `mixAudio` 与新配音叠加。
- 最终六秒混音验证两个背景频率分别保持 `80%` 音量，实测振幅约 `3276.17`、`3276.25`，未被 `amix` 归一化衰减；新配音实测约 `2895.67`（单声道上混立体声的 `4095 / √2`），输出长度为 `288000` 个采样。首次测试因预期未计入上混增益而失败，修正断言后通过，无产品改动。
- 将 `sfx` 下载版本摘要改为不匹配时，整段准备拒绝并返回“分离背景轨不可用”，不生成 `soundtrack.wav`，未静默只混一条背景轨。
- 复跑 `popost-dub-media`、`popost-dub`、`popost-vad`、`mp-vad/offline`、`mp-vad-mix-synthetic`、`mp-vad-quality` 六份定向测试全部通过；`apps/api` 类型检查、`pnpm check` 与 `pnpm architecture --fitness`（37 项，新增债务 0）通过。

该补证只确认本地三轨接线、校验、混音电平与失败边界，不改变供应商真实三轨回执与语音内短音效质量尚未通过的结论。MP-VAD 与 QA-PARITY 的阻断状态不变。

## 2026-12-29 · 三轨成片与双轨历史回执复验

业务基线 `700a74ed`，中台 `bd1ab027`。本次仅更新测试与记录，产品代码仍与锁版一致。前次三轨夹具共用原人声与新配音，音效为连续音，摘要反例只覆盖音效。本轮将四类信号分开，令模拟回执按音效、原人声、音乐的顺序返回。

- 离线合成的 Narrate、Drama、Game 分别经配音规划、混音和工程包导出，核对六秒 180 帧、底轨与包内 MP4 一致性。分别解码 PCM 与成片 AAC 的左右声道，在 500、1121、2191、5000 ms 取 10 ms 窗，核对新配音、持续背景、语音内和停顿各一次 12 ms 音效及原人声隔离。AAC 的增益和残留容差仅用于本组合成信号。
- 旧夹具在 500 ms 检出本应不存在的连续音效。首次短窗计算忽略绝对相位，改按采样位置计算后通过。另将原人声混入背景作为负对照，在 500 ms 检出 400 Hz 振幅 3276.60，断言如期失败。两次独立篡改音乐轨和音效轨的版本摘要均拒绝，未生成底轨。
- 九份定向测试 52/52 通过，无跳过。复跑命令为 `node --test --test-concurrency=1 --test-timeout=120000 apps/api/test/{popost-dub-media,popost-dub,popost-vad,mp-vad/offline,mp-vad-mix-synthetic,mp-vad-quality,mp-vad-mix-archive,remake-plan-media,api-test-registry}.test.mts`。
- 复用真实双轨归档，校验同源四份摘要。两轮质量门禁均退出 1，输出逐字节一致。语音内短音效左、右增益为 0.12646、0.12932，停顿为 0.76381、0.76403。独立真值正控约 0.80001。历史 Narrate 诊断文件缺正式成功回执，未用于签收。

本机记录在 `.cache/vad-accept-700a74ed/`，含 `red.log`、`test.log`、`leak.log`、`suite-final.log` 与 `replay-final.json`。技术阻断保留，未新增外发或付费。

## 2026-12-29 · 本轮范围与复验

版本　业务 `6473e0f2`，中台 `bd1ab027`。按[确认范围](../ux-scope-decision.md)验整体背景。前文的逐事件门禁未通过，已转[后续优化](../follow-up/MP-VAD-SFX.md)。

复跑　在业务根执行 `.venv/bin/python .cache/vad-accept-700a74ed/continuous.py`，复用上述六秒同源归档，按 250 ms 不重叠窗口对干声、伴奏、环境声和短音效做最小二乘投影。另在 apps/web 执行 `node --test --test-timeout=60000 test/ic-dub.test.mts test/ic-dub-browser.test.mts test/popost-model.test.mts`。

结果　左右声道各 24 窗均保留伴奏和环境声。分离背景轨全段伴奏振幅系数 0.9844–0.9849、环境声 0.8886–0.8888，按样片 80% 音量混后分别约 0.788 和 0.711。原人声同相系数绝对值低于 0.003，不代表听感完全无残声。旧页缺提示先失败，修后 Web 11/11，两个入口兼容默认、切换、保存重开与拒绝回退路径按用例复验。记录见本机 `.cache/vad-accept-700a74ed/{continuous.json,web-red.log,web-green.log}` 和 `apps/web/.cache/mp-vad/ic-015.png`。未新增外部调用。
