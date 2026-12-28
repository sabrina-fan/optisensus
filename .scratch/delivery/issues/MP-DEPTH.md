# MP-DEPTH · 【无限画布＋中台】逐帧深度云适配与原片时间轴回写

**What to build:** 在已有 [MP-005-D](MP-005-D.md) 通用协议和 [IC-016](IC-016.md) 轨迹处理之间补一条可配置的实际供应商路径。先做离线协议夹具与结果解析，真实接入只在获准后启用。

**Blocked by:** MP-005-D、IC-016

**Status:** done

**验收证据**　evidence/MP-DEPTH.md

**人工验收**　未完成，见[人工验收清单](../human-acceptance.md#mp-depth)。

**负责人**　本机 Codex 6.3 Astra（MP-DEPTH 收口）

**复用核对**　已核对业务提交 `2e535863`、`69e71e85` 与中台提交 `d8ab2bdf`、`9057a581`。复用现有深度服务、逐帧时间轴和统一网关；本轮只补单帧校准、单帧轨迹和 `applied=false` 恢复保护。

**写入文件**　Optisensus/apps/api/src/depth-calibration.ts、Optisensus/apps/api/src/depth-media.ts、Optisensus/apps/api/src/depth-request.ts、Optisensus/apps/api/src/depth-timeline.ts、Optisensus/apps/web/app/depth/DepthCalibration.tsx、Optisensus/apps/web/app/depth/depth-calibration.ts、Optisensus/apps/api/test/depth-mediakit.test.mts、Optisensus/apps/api/test/depth-video-work.test.mts、Optisensus/apps/api/test/remake-plan-domain.test.mts、Optisensus/apps/api/test/support/qa-runtime-mediakit-depth.mts、Optisensus/apps/web/test/depth-calibration.spec.mts、Optisensus/apps/web/test/depth-mediakit.test.mts、Optisensus/.scratch/delivery/issues/MP-DEPTH.md、Optisensus/.scratch/delivery/evidence/MP-DEPTH.md

**本轮增量**　公共复刻分析恢复校验与轨迹有效性。写入 apps/api/src/remake-plan/analysis.service.ts、apps/api/src/remake-plan/controls.ts、apps/api/test/remake-plan-domain.test.mts 及本票与证据。

**验收状态**　两段原创合成视频经统一网关归档。无纹理样例拒绝复刻，吊箱 89/89 帧对跟踪成功。导出复核误报已修复，供应商条件和实际费用待独立验收。见[证据](../evidence/MP-DEPTH.md)。

**原任务归属**　MP-DEPTH

**执行范围**　双仓 · [工单规则](../guide.md) · 交接 [QA-RUNTIME](QA-RUNTIME.md) 与 [QA-AI](QA-AI.md)

## 差异与选型

原版 `references/InfiniteCanvas/portable/desktop/popost/depth.py` 使用 Video Depth Anything ViT-S，按 30 fps 工作时间线计算相对深度及近景轨迹。中台已有能力声明、通用 HTTP 和模拟适配，百炼未声明该能力时返回 422。见[原验收边界](../evidence/MP-005-D.md)。新增工作限供应商数据转换和对应业务回归。

1. 首选 [火山 AI MediaKit 深度动作捕捉](https://docs.volcengine.com/docs/intelligent-processing/deep-motion-capture?lang=zh)。按[开通指南](../../../docs/ai-mediakit.md)准备测试凭据。解码 HEVC 灰度视频并归一化，保留量化精度说明。不得将解码值标注为原始 FP32。
2. 火山实测未达标时，逐项报请确认后再评估 [fal VDA-Small](https://fal.ai/models/fal-ai/depth-anything-video/api)。显式请求 `include_raw_depths=true`，验证 MP4、NPZ 形状、精度、方向和帧率。按供应商当期帧数上限验证长片分段与接缝。禁止自动切换或重复计费。

**锁版复核**　[查看 c80d5e44 判定与原始记录](../evidence/MP-DEPTH.md#close-1228)

## 验收标准

- [x] 按原版 `popost/depth.py`、`replica.mjs` 及业务库 `depth_jobs_frame_check`，两入口均按 30 fps 工作时间轴限制 1～5400 帧。覆盖 0、1、5399、5400、5401 帧，检查合法帧数不被上限误拒，越界零送单、零扣费。禁止扩至 18000 帧、截断或拆单规避。供应商 10 分钟边界仅在适配器层独立核对。
- [x] 显式要求深度复刻时，若所有分镜均无可用前景轨迹，返回明确失败并阻止普通复刻。另验部分镜头无轨迹时的原版分镜回退，区分未要求深度的普通复刻。

合成三色切镜片实测输入输出均为 480×270、3 秒、30 fps、90 帧，逐帧 PTS 一致。该样片只验证传输和时间戳，缺少空间层次，不能验证灰度方向、逐帧内容和轨迹。与下述 1280×720 原版基线分开记录。

- [x] 按[官方限制与交接记录](../../../docs/ai-mediakit.md)验证单视频、10 分钟和 2K 边界，避免重复添加上传协议前缀。服务器用 FFmpeg 解码相对深度，业务侧用 OpenCV 计算前景光流和相机运动补偿。对照中台每帧像素上限与时间精度，避免把整段全分辨率浮点数组一次塞进网关响应。

- [x] 从 IC-016 和 IC-015 深度复刻分别发起，校验项目、素材版本、预算、有效授权。通过中台配置选择模型与能力，业务层不直连。拒绝视频描述、单帧和缺帧结果，显式要求深度时不静默切普通复刻。
- [x] 画布输出用 FFmpeg 预处理到 30 fps，保存原片 PTS 映射。逐帧核对返回顺序、内容对应、分辨率和时长。用已知远近关系的合成样片验证近白远黑，仅在确认整体方向相反时统一反相。方向不明、错序或缺帧时报告差异，禁止插帧冒充原帧。
- [x] 深度复刻用原片与对应深度帧验证前景遮罩、光流及去相机运动轨迹。对照原版 cuts.mp4（3 秒、1280×720、90 帧，切点 30 和 60），核查三镜跟踪计数 29/29/0、轨迹漂移和末镜按原分镜回退。增加可变帧率、遮挡、前景移动、移动镜头与分段接缝。仅通过灰度视频不能签收复刻。
- [x] 核对版本回写、重复帧、非有限数值及内存上限。若启用 NPZ，仅按安全数组格式解包，拒绝对象反序列化及超限解压。
- [x] 记录提交、轮询、失联查单、取消后迟到、结果链接过期、跨项目访问和并发结算结果。供应商下载地址按白名单校验，结果归档只引用受控版本。通用接口变化时两仓契约同时核对。
- [x] 核对合成短片真实网关回执、归档字节与本地回放，按工作片实际帧数校验多帧校准，拒绝单点绕过。
