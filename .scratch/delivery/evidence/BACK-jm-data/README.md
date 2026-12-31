# JM-002、004、005 后端与必要界面适配

基线 b2924c4ae，work/back-jm-data-1230。先核对 AGENTS、架构和待办、对应三票及其历史证据、QA-actions-jm、QA-AI、validation-policy。使用 pstack 的 principle-test-behavior-not-implementation、principle-boundary-discipline 和 principle-prove-it-works，按 Matt tdd 从 HTTP 结果、重开和下载文件核验。按 verify-optisensus 只做授权的定向复验。

## 主线验收范围

主线仅接入 5f9a834e1 的业务后端、SQL 迁移、共享客户端类型和解析、后端测试。schema.prisma 两个可空字段已同步，schema.patch 仅作历史对照。数据库和 API 构建通过，组合版语速 3 项、对标顺序与并发 4 项通过。未迁移生产数据库。

下文浏览器结果、截图、下载按钮和页面交互均来自原独立分支 5f9a834e1，保留给前端负责人参考。页面和浏览器夹具未随本批集成。主线可读取已有备份数据，前端自行决定如何提供下载。

## 结果与原版依据

- JM-002/005 只读核对 asset_library.py 第 87 行、server.py 第 39 至 40、175 行。首次另存返回 undefined，缺少实测档案。模拟 15 字、3.3 秒给出 4.55 字/秒，另存模板后详情和列表均回读 pace_profile。套用保留目标 4.2、预算 123、文案和手动分段，不移植源任务计量或分析证据。换人物保留，换音色清库档案，已有副本仍可回读。另测两个模板共用同一音色版本，首轮读到 null，修正为按切换模板或音色复用。套用和换素材没有新增模型 POST。浏览器单独测量后任务仍为 6.3，另存刷新后库内显示 4.55。见 [素材库](library.png)。
- JM-004/005 首次上传 11 秒 MP4 返回 undefined。复用流式下载摘要校验、沙箱和 FFprobe，登记时保存 durationSeconds，原有规划优先级不变。读取对标、无识别记录的转写状态均与完成回执一致。换 10 秒片不沿用 11 秒，损坏时显示未知且规划拒绝，不误发分析。存量文件没有回填时长，规划时仍会探测。浏览器合成 MP4 上传后时长 10 秒，识别前 0 单。见 [对标时长](duration.png)。
- JM-004 原备份记录、正文回读、失败保护和复制已具备，沿用 backups[].text 与 fileName，复用本地 Blob 下载。浏览器仅一次模拟识别，刷新重开下载 UTF-8 文本，文件名与两行中文及换行逐字相符，无额外请求。见 [备份](backup.png)。

## 定向复验

限时运行。首次失败及通过日志位于本树 .cache/back-jm-data 下的 red.log、same-red.log、web-red.log、green.log、retest.log、web-unit.log、web.log。API 五文件 51 项通过。补同音色不同模板后复测三项通过，含未应用测量、换音色清除。Web 首次解析缺时长和旧值归一，修复后 25 项通过。Next 构建、Chromium 两场景通过，拦截外联，截图均为实际页面。最终版本浏览器复测 2/2，见 web-final.log。下载后的页内截图曾因回滚位置错拍，视口断言复现比例 0。改走「从对标视频提取」抽屉，备份完整可见后截图并下载，单项 1/1，见 drawer.log。提交钩子发现证据里的包构建命令缺包名、同毫秒换片夹具缺新字段，修正后增加断言 11.125 秒换 10.5 秒，登记顺序与并发测试 4/4，见 order.log。一次测试命令重复指定 reporter，改用原生 node --test 后执行成功。

```sh
cd apps/api
node ../../tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 test/jm-005-segmentation-http.test.mts test/jm-transcription-http.test.mts test/jm-http.test.mts test/jm-015-draft-round-http.test.mts test/jm-domain-apply.test.mts
node --test --test-concurrency=1 --test-timeout=180000 --test-name-pattern='实测语速|换音色后|任务使用音色' test/jm-005-segmentation-http.test.mts test/jm-005-parity-http.test.mts
node --test --test-timeout=180000 test/jm-004-benchmark-order.test.mts
cd ../web
node --test --test-timeout=15000 test/jm-transcription-model.test.mts
NEXT_TELEMETRY_DISABLED=1 pnpm --filter @optisensus/web build
pnpm exec playwright test test/jm-library-transcription.spec.mts --workers=1 --reporter=list --output=../../.cache/back-jm-data/pw --global-timeout=170000 --timeout=70000
```

## 边界

历史 [文件 ASR 原单](../QA-AI/real-20261227/file-asr.json) 已核为 succeeded，历史摘要为单句八词，费用未知，不能签收本任务的真实校速或重复末句识别。本次缺口均属保存、读取、探测和下载，不需新模型验证。无新增外联或付费单，无真人材料、原版回放、生产、推送或部署，未跑全仓 verify。真实多音色误差、云识别质量和真实扣费未覆盖。
