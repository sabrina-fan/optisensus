# FRAME-02 · 【CY·Studio】播放器定位与所见帧

版本　Optisensus 基于 10b662e 的工作树，对照 tc-agent-runtime 1fc4e7be。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Next.js 16.5.3。仅使用合成 WebM 样片、本地 Chromium 和固定注入测试替身。

复跑　`rtk pnpm verify`、`rtk pnpm check`、`rtk pnpm typecheck`、`rtk pnpm architecture`、`rtk proxy pnpm --filter @optisensus/web typecheck`、`rtk proxy pnpm --filter @optisensus/web build`、`node --test --test-timeout=90000 apps/web/test/frame-pixels.test.mts apps/web/test/frame-player-math.test.mts apps/web/test/frame-player-position.test.mts apps/web/test/frame-player-evidence.test.mts`、`node --test --test-timeout=120000 apps/web/test/frame-player-preview.test.mts`、`node --test --test-timeout=120000 apps/web/test/frame-player-preview-interaction.test.mts`。

结果　19 项单元测试、7 项预览浏览器测试、5 项交互浏览器测试共 31 项通过，0 失败，全量 `pnpm verify` 通过。TS7 类型检查、架构边界与 Web 生产构建通过。架构检查可维护性提醒为 0，新增重复率为 2.08%，未改动 `debt.json`。生产构建生成动态页面 `/cy-007/frame-player/preview`。本票只覆盖像素条码视频与全量帧表合成夹具、浏览器画面像素解码和固定注入替身，不代表生产播放器已适配任意无条码视频；真实无条码视频的浏览器定位、服务端 FFmpeg 精确取帧、结果回显、COS 上传、用量对账与模型调用未覆盖，由 FRAME-03 及后续联调验收。

## 验收覆盖

- 24 fps 边界的请求 `1/24 s`、回读 `20833/500000 s`、呈现帧 0 时取帧 0，数学边界命中帧 1 的算例取帧 1。越界、空隙、倒退、末帧时长未知与契约无法无损表达时均拒绝，不吸附、不换源、不改取尾帧。
- 主入口优先当前阶段匹配的样片或成片，未匹配时取详情最后一个播放器。输出列表取点击的历史输出自身。同屏四类版本的帧标记互不相同，始终不回落最初上传视频。
- 未加载、无有效尺寸、忙碌、修订过期、图片输入不可用、任务暂停、发送中或显示帧无法证实时禁用附图，并显示未执行依据。拖动或暂停后重新读取实际回读值核对当前版本与画面。
- 异步画面解码迟到时保留较新的同版本定位结果，也不会用旧版本观测覆盖切换后的版本。
- 附件副本与定位结果分开保存。播放器显示保留三位小数，附件标签保留两位小数并附版本文件名，不把 41.67 ms 截断为 41 ms。
- 附图记录分别列素材版本、实际帧时间、观测来源、图片、用量、结果和未知项。模拟记录、固定注入替身、未涉及项与未知项均显式标注。

## 首败与复跑

初测因模块解析缺失报 `ERR_MODULE_NOT_FOUND`。浏览器测试首轮 8 项等待页面目标状态超时，重跑仍有 2 项超时。随后统一 Next/Turbopack 下的显式 `.ts` 与 `.tsx` 导入，开启 `allowImportingTsExtensions`，修复版本切换、异步解码迟到和核对状态更新。最终拆分为 7 项预览与 5 项交互测试，全部通过。历史失败日志留在忽略目录 `apps/web/test-artifacts/frame-02/`，不进入提交。

## 截图

![主入口核对与附图记录](frame-02/ready-evidence.png)

![拖动后的实际回读与帧 19](frame-02/realtime.png)

![输出列表选择历史输出](frame-02/output-history.png)

## 缺口与移交

独立预览页没有调用真实服务端精确取帧或提交以下游任务，也未上传图片、调用模型或记账。真实逐单核对、后台记录、授权版本读取与用量处理留给 QA-FRAME 和后续集成工单。回退时撤回 `apps/web/app/cy-007/frame-player`、对应测试、合成样片与预览入口即可，不涉及数据库或外部服务迁移。
