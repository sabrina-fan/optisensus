# JM-WATERMARK 开发验收

版本　45fb84fa、2a2ed621、2f41f0f2，收口基线 bc3db0d1。

复跑　apps/api 下 `node --test --test-concurrency=1 test/jm-final-composition-http.test.mts test/jm-happywan-profile.test.mts`，apps/web 下 `pnpm exec playwright test jm-014-final-composition`。

结果　原先强制无水印许可。整合日志 `/tmp/optisensus-qa-1228.MVebD5/sun6-jm-w.log` 4/4，含口播、带看、重开、预览下载、只读及历史版本。同期 sun6-jm-a.log 混合套件 35/35，含素材授权、重启、模拟换档、旧单原渠道及失败不跨档。真实渠道及许可见[人工验收清单](../human-acceptance.md#jm-watermark)。
