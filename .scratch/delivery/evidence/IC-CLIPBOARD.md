# IC-CLIPBOARD 开发验收

版本　2b8298e5、bf724a44，收口基线 bc3db0d1。

复跑　apps/web 下 `node --test --test-timeout=120000 test/ui-004-canvas-browser.test.mts`。

结果　旧版不能连内部连线粘贴。整合记录 `/tmp/optisensus-qa-1228.MVebD5/cb8-w.log` 为 2/2，含框选、成组粘贴、撤销重做和重开。support/ic-clipboard.mts 还核对跨画布与降权拒绝。主树 `.cache/clipboard/{before.png,after.png,requests.json}` 留有操作记录，写请求只见一次文档 PUT。
