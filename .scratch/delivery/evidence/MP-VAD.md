# MP-VAD · 人声分离、区间检测与复刻配音对齐

版本　Optisensus 工作树 `/Users/tongchong/Desktop/.optisensus-worktrees/20261227-1217/mp-vad`（分支 `work/mp-vad-close-1227`，基线提交 `367a2c7c`，业务实现提交 `a76cd516`，未推送、未部署）。tc-agent-runtime 只读核对本机 `/Users/tongchong/Desktop/tc-agent-runtime`（HEAD `9057a581`，含 MediaKit 提交 `d8ab2bdf`，本线程未修改该仓）。Node.js 26.14.0、pnpm 11.21.0、FFmpeg 9.1。验证仅使用本机合成音频、FFmpeg、进程内模拟模型网关、本机中台模拟回环与拦截外联的离线 Chromium，未调用真实供应商、付费任务、生产凭据、远端服务器、Tailscale 或 SCRM，`references/` 全程只读且未导入、复制、格式化、构建或运行。

复跑　在 Optisensus 工作树执行 `pnpm --dir apps/api run typecheck` 与 `pnpm --dir apps/api run build`，在 `apps/api` 执行 `node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 test/popost-vad.test.mts test/popost-dub.test.mts test/popost-dub-media.test.mts test/remake-plan-media.test.mts test/api-test-registry.test.mts` 与 `node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=60000 test/jm-segment-review-domain.test.mts test/qa-speech-boundaries.test.mts`，执行 `pnpm exec oxfmt --check apps/api/package.json apps/api/test/popost-vad.test.mts`、`pnpm exec oxlint --type-aware --deny-warnings apps/api/test/popost-vad.test.mts`、`pnpm contract:compare /Users/tongchong/Desktop/tc-agent-runtime/platform`。在 `apps/web` 执行 `node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=30000 test/ic-dub.test.mts` 与 `node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=150000 test/ic-dub-browser.test.mts`。以 `uv sync --locked --offline` 补齐本仓 `.venv` 后，执行 `OPTISENSUS_RUNTIME_ROOT=/Users/tongchong/Desktop/tc-agent-runtime OPTISENSUS_DEPTH_PYTHON=<本工作树>/.venv/bin/python node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=300000 test/qa-runtime-mediakit.test.mts`（`apps/api`，命令外层限时 360 秒）。所有命令均设置超时，未进行定时轮询。

结果　类型检查、API 构建、Oxfmt、Oxlint 与跨仓契约比较通过，MP-005 `0.8.0` 两仓 SHA-256 一致（`559fe8dd8522071f550a34063ea601f20311b3724355d39d6e9de2a9e21ed5a4`）。MP-VAD 定向 API 测试 27/27 通过，JM-013 独立边界测试 10/10 通过，Web 计费与场景模型 4/4 通过，离线浏览器验收 1/1 通过并产出 `apps/web/.cache/mp-vad/ic-015.png`、`ic-015-review.png`。本机中台回环 1/1 通过，已实际执行 MP-VAD 的分离、VAD、重启后缓存命中、用量与产物读取断言，并继续通过同用例的 MP-DEPTH 下游部分。真实凭据、真实供应商权限、真实分离效果、真实分类效果及默认策略切换尚未验证，MP-VAD 保持 `in-progress`。

## 提交与复用核对

- 业务实现 `a76cd516` 已包含场景路由、MP-005 统一网关调用、授权复核、同键并发合并、换轨和跨项目缓存隔离、VAD 原始区间与覆盖并集、分离轨身份验收、FFmpeg 0.035/0.75 衰减与总体音量。本轮未修改这些生产实现。
- 中台 `d8ab2bdf` 已包含 `volcengine-mediakit` 分离与 VAD 适配、秒到毫秒及 10 ms 精度校验、按起点排序、允许原始区间重叠且不补边、分离轨和 WAV 校验、异步幂等与产物隔离。该提交之后至本机 HEAD `9057a581` 未再修改相关 MediaKit VAD/分离路径。
- 原版 `references/InfiniteCanvas/portable/desktop/popost/analyze.py`、`render.mjs` 仅用于只读核对 160/250/60 ms、0.035/0.75 振幅及混音条件，未导入或运行原版源码。
- 独立 VAD 未暴露原版 160/250/60 ms 参数，业务侧按 `unsupported: ['minSpeechMs','minSilenceMs','paddingMs']` 明示，保留中台返回的原始 10 ms 区间，不做二次过滤或补边。

## 验收覆盖

- **场景调用表与跳过条件。** `popost-dub.test.mts` 逐行覆盖兼容混音、背景音量 0、仅对齐、仅分离、二者兼需、无原音轨和只用新配音，断言付费用途调用次数。`ic-dub.test.mts` 覆盖界面预计调用和无音轨跳过，`remake-plan-media.test.mts` 覆盖全实录且原声音量为 0 时不触达网关。核对 `renderer.service.ts` 的公开渲染路径，`sound !== 'dub'` 在调用 `planVoiceScenes` 前直接返回，因此保留原声不触达两项音频工具。
- **并发、换轨、撤权与跨项目隔离。** 同请求并发与重复渲染复用同一订单，不新增供应商调用。换轨、跨项目、撤销授权与未知状态均禁止命中旧结果或静默补发。缓存键同时绑定授权范围、项目、素材版本、音轨版本、能力、参数和模型配置版本。
- **VAD 边界与 6 秒样例。** 新用例在 160、250、60 ms 及相邻 50 ms 输入上断言原始区间原样保留。`0.25–1.12` 与 `1.05–2.88` 秒重叠 70 ms 的样例保留两段原始区间，覆盖并集为 `0.25–2.88` 秒。`popost-dub-media.test.mts` 覆盖原版 6 秒两段时间窗、跨镜首末边界、被覆盖停顿、疑似漏检短句与实录原速。
- **取整、重采样、合并、越界与原片偏移。** 本机中台回环断言供应商秒值经过平台转换后得到 250、1120、1050、2880 ms。新用例以 44.1 kHz 单声道真实 FFmpeg 输入验证输出为 48 kHz 双声道，并验证 250、1120、1050、2880 ms 边界重叠只合并覆盖一次。非 10 ms、乱序、零长度、越过时长、精度字段不符、缺字段、超过 5000 段和夹带多余 URL 均被拒绝。`popost-dub-media.test.mts` 构造音轨晚 0.25 秒偏移的原片并拒绝起点不一致。
- **原版振幅与 FFmpeg 混音。** 真实 FFmpeg 合成音验证人声覆盖段振幅相对原声为 0.035，其他段为 0.75，先应用原版衰减再乘原声总音量 70%，重叠窗口不重复衰减。分离方案只混入背景轨与新配音，兼容方案压低原混音，整段音量 0 时不使用原声背景轨。
- **空数组、失败与真实分类分开。** 成功的空 `segments` 数组保留为有效静音结果。任务失败、取消、未知、缺字段、非法形状、精度或越界均返回明确错误，不当作空数组。异步查单核验输入摘要和身份，迟到或冲突回执不写回，失败不重新付费。纯音乐、噪声、短语音、叠乐和真实边界停顿时供应商是否返回空或非空区间，仍有待真实授权样片验收。
- **独立业务规则未被 VAD 阈值替代。** `popost-dub.test.mts` 验证 IC-015 只标记被覆盖停顿与疑似漏检短句而不改检测时间。`jm-segment-review-domain.test.mts` 与 `qa-speech-boundaries.test.mts` 复验 JM-013 1.49 秒通过、1.50 秒复核及漏字复核状态。
- **验收入口截图。** 离线 Chromium 拦截所有非本机地址并断言外联列表为空。`ic-015.png` 展示声音模式、背景音量、分离与 VAD 配置、对齐节奏和预计计费，`ic-015-review.png` 展示“已分离背景 · 检测 2 段，合并后 1 段”、实录原速与旁白延迟 250 毫秒。

## 首次失败与处理

1. 新增 `popost-vad.test.mts` 首跑时，测试夹具展开请求后未显式展开 `expectedModel`，被夹具保护性断言拒绝。补齐夹具展开后 3/3 通过，生产代码未改动。
2. 首次中台回环因工作树尚无 Prisma 生成客户端报 `infrastructure/database/generated/auth/client.ts` 缺失。执行本仓既有 `pnpm --dir infrastructure/database run generate` 后，又因数据库包 `dist` 尚未构建而无法启动业务服务。执行 `pnpm --dir infrastructure/database run build` 后继续运行。两项均为本机验证环境准备，未放宽断言。
3. 完成准备后的中台回环进入业务与平台服务。MP-VAD 段完成两次调用并验证重启命中、轨道读取、用量和 0.25/1.12/1.05/2.88 秒毫秒结果，随后 MP-DEPTH 画布入口返回 503 `DEPTH_ARTIFACT_RENDER_FAILED`。本机系统 `python3 -c 'import cv2'` 返回 `ModuleNotFoundError: No module named 'cv2'`，确认是下游深度验证缺少 OpenCV。执行锁文件约束的离线 `uv sync --locked --offline` 后，将回环指向本工作树 `.venv/bin/python` 复跑，双段完整通过。
4. 首次本地提交预钩子运行到 Python 质量阶段时，因系统未准备项目 `.venv` 报缺少 Python 检查工具。离线同步本工作树 `.venv` 后重新提交，未跳过钩子或放宽检查。直接执行 Oxfmt 与类型感知 Oxlint 也已通过。

## 缺口与阻塞

- 火山 MediaKit 真实测试凭据、服务权限、配额与实际计费未获准且不可读取。本线程未访问真实供应商，未执行任何付费或真实联调调用。
- 人声背景音分离尚未真实测试。原人声残留、背景连续性与音效损失、停顿同步、耗时、费用以及“验收通过后切换默认”均未验收，继续保留原版兼容混音默认路径。
- 真实 VAD 对纯音乐、环境噪声、静音、短语音、叠乐、边界停顿和处理失败的实际分类效果未验证。本地空数组与失败区分只证明回执处理，不能替代真实供应商效果。
- 火山接口未暴露原版 160/250/60 ms 参数，无法声称与 Silero 原参数等价。当前实现保留供应商原始 10 ms 区间并明示三项不支持，真实样片边界偏差仍需获准后记录。
- 6 秒原版样例已用本机合成音频验证两窗混音，但云端边界偏差、真实背景损失、真实分离轨道起点与有效期仍需真实授权验证。
