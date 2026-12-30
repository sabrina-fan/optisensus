# IC-VIDEO-ELEMENTS · 元素

版本　`b769d89ad`，签名联验使用业务 `b769d89ad` 与中台 `08825c7e`。

复跑　`node --test apps/api/test/ic-video-elements.test.mts` 和 `pnpm --dir apps/web exec playwright test ic-video-elements.spec.mts`。仅使用本地隔离测试档案与合成素材。

结果　新旧两单保留各自角色和固定版本，仅传授权样片。断开、无权、超量、角色与类型不符均被拒绝。 先验证独立 HTML，再从正式画布的节点工具操作。[原票与来源](../issues/IC-VIDEO-ELEMENTS.md)

## 早期单路径签名联验

首轮仅声明 `media.generate`，业务预检 422，未发单。第二轮专测档案增加 `generation.video` 后四项预检通过。实际 `ModelGatewayClient` 向本机中台发起签名请求，草稿使用 0.8，转正、分镜和元素使用 0.9，响应均为 0.9。首发 202，同键重放 200，按键和调用编号回读一致。错误角色和伪造摘要的报价与提交均为 422，查回 404。

四单分别结算 0.5、1、1、1.5 合成元，每单一份回执，八次账单核对后总计仍为四笔。项目素材与本地订单使用夹具。未运行生产渠道、原版或付费任务。临时凭据和隔离库已清理。联验原始记录位于 config 工作树 `.cache/config/signed-http/` 的 `first.log`、`second-before.log`、`second-after.log` 和 `matched.json`。

真实渠道的三项新增能力保持关闭。本次仅在隔离的 `video-test` 档案启用，未向默认环境注册。

## 双版签名联验与启用条件

早期方案会让旧业务拒读。相对 `e16fe146e` 的跨版检查报 60 项错误和 2 项警告，记录在集成树 `.cache/verify/eb9dc1bf34ee4e6a81a380f0c1599245/run.log`。保留 0.8 OpenAPI 与 pin 原字节，独立增加 0.9 镜像后，原基线检查和 11 份双仓比对通过。

业务 `4eb98f605` 与中台 `13cf8c574` 在本机隔离环境核对 115 次签名 HTTP 请求。默认旧路径严格回 0.8。显式新版路径的普通草稿请求体为 0.8，转正、分镜和元素为 0.9，响应均为 0.9。双版按原键和 ID 回查相同产物与用量，旧版隐藏新控制及转正回执。六组旧路由夹带控制的报价和提交返回 400，查键 404。路径与签名声明错配返回 400，非法声明返回 401。错误角色和摘要返回 422，查键 404。八次账单登记后，调用、用量、成本和账单各四条，四笔各一份回执，合计 4 合成元。

脱敏记录见 config 工作树 `.cache/config/signed-dual/{before.log,after.log,matched.json,check.log}` 和中台 `/Users/tongchong/Library/Caches/ic-video-evidence.ghIcETup/check.log`。业务项目存储使用合成夹具，SSE 错版由离线用例覆盖。监听、临时密钥及隔离库已清理。

真实渠道保持关闭。中台提供双版后，业务设置 `TC_PLATFORM_MP005_VERSION=0.9.0` 才会同时使用 `/v1/models/v0.9/` 与签名声明 `mp005Version="0.9.0"`，能力仍需档案授权。失败时禁止自动降级。回退先停新单，核清在途订单后再恢复默认版本。

## 组合写回复验

首次联跑 8/11。首尾帧、分镜和元素在写回增版后丢失表单及回执。修复 `59bff3286` 后三项通过，相邻浏览器用例 19/19。元素绑定写回到 v5，查询原单仍为 v5，实收两单。继续解绑并保存到 v6，重开后旧单保留原角色和固定版本。分镜查单时切换账号，迟到的旧回执未恢复私有面板。双输出视频首次写回仅增一版，重开无新增版本。集成树日志见 `.cache/parity-video/{interaction,writeback-group,adjacent-ui,api-combined}.log`。

![写回后查回原单](IC-VIDEO-ELEMENTS/written.png)

![html](IC-VIDEO-ELEMENTS/html.png)

![react](IC-VIDEO-ELEMENTS/react.png)
