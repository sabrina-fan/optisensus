# MP-VAD · 【无限画布＋中台】人声分离、区间检测与复刻配音对齐

**What to build:** 复用 [MP-006](MP-006.md) 时间基准和 [IC-015](IC-015.md) 复刻审计。中台 MP-005 提供独立的人声分离、端点检测配置，业务仓按[场景表](../../../docs/Optisensus.md#无限画布换配音与节奏对齐)选择调用。服务器用 TypeScript 编排、FFmpeg 混音，自动旁白沿用百炼 TTS。

**Blocked by:** MP-006、IC-014、IC-015

**Status:** in-progress

**负责人**　本机 Codex 6.3 Astra（MP-VAD 收口，仅当前 `mp-vad` 工作树）

**验收证据**　evidence/MP-VAD.md

**复用核对**　已核对业务提交 `a76cd516`、补测 `08a15fec`（当前工作树 `mp-vad-real-1227`，本轮基线 `b1cccf38`）与锁定中台 `9057a5818b2f`（与已部署版本一致，本轮在独立运行时 worktree 固定构建并回环）。场景表、独立 VAD、分离轨校验、授权与幂等缓存、10 ms 区间校验及 FFmpeg 混音均已实现。本轮未重复实现生产代码，未修改中台主树、其他 worktree、线上共享配置或 `references/`。已在当前工作树复跑定向测试、离线浏览器和锁定中台模拟回环，并记录真实 MediaKit 调用阻塞。真实供应商付费 VAD 与分离任务为 0，未取得真实分离轨，工单继续保持 `in-progress`。

**写入文件**　Optisensus/apps/api/package.json、Optisensus/apps/api/test/popost-vad.test.mts、Optisensus/.scratch/delivery/issues/MP-VAD.md、Optisensus/.scratch/delivery/evidence/MP-VAD.md

**原任务归属**　MP-VAD

**执行范围**　双仓 · [工单规则](../guide.md) · 交接 [QA-AI](QA-AI.md) 与 [QA-RUNTIME](QA-RUNTIME.md)

## 差异与选型

原版 `references/InfiniteCanvas/portable/desktop/popost/analyze.py` 从 16 kHz 单声道音频直接检测人声，最短语音 160 ms、最短静音 250 ms、两侧补边 60 ms。现有中台 `platform/api/src/speech/analysis.ts` 比较输入的模型人声区间和本地能量区间，业务 `apps/api/src/remake-plan/voice-audit.ts` 提示风险。比较器不能证明独立检测器已接入。

- 首选 [火山 AI MediaKit 语音端点识别 API](https://docs.volcengine.com/docs/intelligent-processing/detect-voice-activity?lang=zh)，按[开通指南](../../../docs/ai-mediakit.md)与深度工具共用测试凭据。异步读取 `result.voice_segments`，将秒换算为毫秒，保留 0.01 秒的来源精度。原版三项参数能否逐项配置仍待验证。若不达标，单列差异，再确认是否试用 [fal Silero VAD](https://fal.ai/models/fal-ai/silero-vad)。
- [百炼录音文件识别](https://help.aliyun.com/zh/model-studio/paraformer-recorded-speech-recognition-restful-api) 的句子时间戳和[实时断句](https://help.aliyun.com/zh/model-studio/qwen-asr-realtime-interaction-process) 可复用作对照。未核实百炼独立文件 VAD 接口。只在复用现有结果符合对应场景时免二次调用。

## 验收标准

### 分离与时间对齐

- [ ] 按[火山人声背景音分离 API](https://docs.volcengine.com/docs/intelligent-processing/separate-voice?lang=zh) 接入 `POST /api/v1/tools/separate-voice`。验证现有测试凭据权限、异步查单、轨道身份、有效期、时长和起点。将背景轨与新配音混合，禁止叠回原混音或原人声。缺轨、错轨、超时须提示，用户可选原版兼容方案。
- [x] 按场景表逐行断言付费调用次数。保留原声、静音、只用上传配音均不调用这两项工具。无原音轨跳过分析，背景音量为零跳过分离。仅对齐节奏调用 VAD，仅替换并保留背景调用分离，二者兼需时各一次。兼容混音按原版条件调用 VAD。
- [x] 固定分镜与区间，按镜头内首末人声边界验证自动旁白延迟、变速和超长提示。上传实录保持原速。端点直连样例返回 0.25–1.12 秒、1.05–2.88 秒，重叠 70 ms。保留原始区间，混音取并集，避免重复衰减。单测跨镜、真实停顿被覆盖与短句漏检。FFmpeg 能量区间只作对照。
- [x] 按授权范围、素材版本、音轨版本、能力、模型版本与参数隔离缓存。测试同一请求并发、重复渲染、换轨、撤权和跨项目访问。复用前复核授权与结果有效性，成功命中不新增供应商用量。
- [ ] 同源样片对照分离混音与原版兼容混音，覆盖持续音乐、环境音、短促音效、叠声、纯音乐。记录残留人声、背景损失、停顿、同步、耗时和费用，验收通过后才切换默认，保留兼容路径。现有 VAD 直连成功不能证明分离已通过。

### 原版兼容与异常

- [x] 先追踪现有 voiceIntervals 的实际生产者。已具备独立检测路径则复用并补缺失测试。配置按能力路由，保留来源、算法版本、音轨版本、区间精度与未支持参数，不能冒称等价或重复补边。
- [ ] 通过业务请求与中台回环验证纯音乐、噪声、静音、短语音、叠乐、边界停顿及识别文字为空但有人声。对照 160、250、60 ms 及相邻边界，核查取整、重采样、合并、重叠、越界、原片偏移和分段拼接。无声空数组、未启用和失败分别处理。
- [x] 按原版 `popost/render.mjs` 对照换配音。原片有声、原声音量非零且有检测区间时，人声段原混音振幅乘 0.035，其他时段乘 0.75，再乘原声总音量并叠加新配音。3.5% 指振幅比例。整段静音会同时去掉背景声。保留原声或只用新配音时不强制依赖检测结果。
- [ ] 用合成音频复现原包 6 秒案例的两段时间窗（0.100–1.628 秒、3.108–4.700 秒）。固定区间验证混音，再独立记录云端边界偏差。另测含持续背景声的样片。失败不能按无人声处理。
- [x] 在 IC-014、IC-015 核对输出区间、旁白与复刻的实际使用。CY 缩停顿和 JM-013 复核保留独立规则，复测 1.49 与 1.50 秒静音、漏字及复核状态，不用同一阈值替代各业务规则。
- [ ] 模拟超时、取消、重试、迟到与重复回执，核查仅记一次用量。获准后以合成音频做最小真实验证。记录与旧参数的差距、可接受时间精度及未授权项，不能以转写成功代替检测验收。
