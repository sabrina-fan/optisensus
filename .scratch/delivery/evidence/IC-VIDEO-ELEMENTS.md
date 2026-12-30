# IC-VIDEO-ELEMENTS · 元素

版本　`b769d89ad`，签名联验使用业务 `b769d89ad` 与中台 `08825c7e`。

复跑　`node --test apps/api/test/ic-video-elements.test.mts` 和 `pnpm --dir apps/web exec playwright test ic-video-elements.spec.mts`。仅使用本地隔离测试档案与合成素材。

结果　新旧两单保留各自角色和固定版本，仅传授权样片。断开、无权、超量、角色与类型不符均被拒绝。 先验证独立 HTML，再从正式画布的节点工具操作。[原票与来源](../issues/IC-VIDEO-ELEMENTS.md)

## 本机签名 HTTP 联验

首轮仅声明 `media.generate`，业务预检 422，未发单。第二轮专测档案增加 `generation.video` 后四项预检通过。实际 `ModelGatewayClient` 向本机中台发起签名请求，草稿使用 0.8，转正、分镜和元素使用 0.9，响应均为 0.9。首发 202，同键重放 200，按键和调用编号回读一致。错误角色和伪造摘要的报价与提交均为 422，查回 404。

四单分别结算 0.5、1、1、1.5 合成元，每单一份回执，八次账单核对后总计仍为四笔。项目素材与本地订单使用夹具。未运行生产渠道、原版或付费任务。临时凭据和隔离库已清理。联验原始记录位于 config 工作树 `.cache/config/signed-http/` 的 `first.log`、`second-before.log`、`second-after.log` 和 `matched.json`。

真实渠道的三项新增能力保持关闭。本次仅在隔离的 `video-test` 档案启用，未向默认环境注册。

旧业务严格读取 0.8，会拒绝 0.9 响应。先上线双读业务，再升级中台，最后按档案显式开启能力。回退时先停新单，按相反顺序操作。

![html](IC-VIDEO-ELEMENTS/html.png)

![react](IC-VIDEO-ELEMENTS/react.png)
