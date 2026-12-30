# IC-VIDEO-FRAMES · 离线验收

[验收范围、首败与实测记录](../issues/IC-VIDEO-FRAMES.md)

复跑　`pnpm --dir apps/web exec playwright test ic-video-frames.spec.mts ic-008-canvas-frames.spec.mts ic-008-canvas-frame-ratios.spec.mts`

![frames-html](IC-VIDEO-FRAMES/frames-html.png)

![frames-react](IC-VIDEO-FRAMES/frames-react.png)

版本　2c928e0d1、98f2a28ea

结果　既有 13 项与跨入口 1 项通过。双帧交换后首帧 pv_ic_grid、尾帧 pv_ic_tail，清尾帧后仅首帧，均在确认后受理一次。

组合验收　`31f49e006` 的 `pnpm affected` 触发全量验证，通过记录 `c679290737d745dd95e7956d08b83132`。使用隔离环境和合成数据，未回放原版或联调生产渠道。
