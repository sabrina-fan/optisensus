# JM-CNY 即梦预算与账单核对

版本　业务 API b72a3dba、8dff9164，Web 77e3527e、79cd88b0，双仓测试 66427050。业务整合 f5eaca11、d5fb38d6，中台 e818e38d。三类样例的报价和确认金额分别记录。

复跑　在隔离的本机 Docker 上下文中构建两仓，设置 OPTISENSUS_RUNTIME_ROOT 指向中台根目录。业务根运行 `pnpm build:business`、`pnpm --dir apps/web exec playwright test -c playwright.config.mts jm-cny.spec.mts --workers=1 --global-timeout=194000 --update-snapshots=none`、`pnpm contract:compare "$OPTISENSUS_RUNTIME_ROOT/platform"`、`pnpm formal`、`pnpm migration:gate JM-009` 和 `pnpm migration:gate JM-010`。在 apps/api 下执行 `node --test --test-concurrency=1 --test-timeout=190000 test/qa-model-cost-runtime.test.mts test/qa-jm-cny-runtime.test.mts`。

结果　正式 Web、业务 API、临时 PostgreSQL 与模拟中台的浏览器测试 4/4。两仓服务与模拟供应商的回环测试 2/2。十份契约一致。确认稿 598d2f2a 的网页渠道沿用 600 积分，API 渠道遵循[人民币决定](../cny-decision.md)。未登录真实网页账号，未向真实模型或供应商发单。

## 首次失败和复验

- 旧接口拒绝 budget_cny，旧页面只提交微元，新建、编辑、费用面板及重开现使用元。初始值明确显示 100 元，清空、零、指数及 1.0000000000000001 被拒。重开保留 3.2568 元，0.000001 元不会显示成免费。旧部署显式选用 legacy 协议。
- 撤权后页面曾能预留，已有成片时没有原单查询入口。修复后撤权阻止预留，改时长重新报价，5.01 元上限仅允许先预留 5 元，3 元第二段暂停。取消释放后额度恢复。不同项目任务预算独立，同一账户共享占额。网页积分规划不发起 API 生成。
- 模拟中台曾按用量数值结算，现分别显示计算、实扣、预留、待核和确认零。100 元预算预留 5 元后可用 95 元，计算 3.25 元时仍保留 5 元。错版不结算。确认 3.25 元后可用 96.75 元，重开后仍仅派单一次。用户明确重做后可用 93.50 元。无币种的历史重做记录保留旧单位。

| 360 像素宽浏览器实测 | 浅色 | 深色 |
| --- | --- | --- |
| 原单待核 | [浅色待核](jm-cny/pending-row-light.png) | [深色待核](jm-cny/pending-row-dark.png) |
| 确认结算 | [浅色结算](jm-cny/confirmed-row-light.png) | [深色结算](jm-cny/confirmed-row-dark.png) |

## 两仓按原订单核对

真实业务服务与中台通过签名请求通信。合成 Seedance 单价为每百万 Token 65 元，5 秒样例按每秒整数 Token 报价 5.000125 元。5 元上限拒绝且零派单。100 元上限预留后可用 94.999875 元。用量 50000 Token 计算 3.25 元，错单拒绝。并发导入同一笔 3.10 元凭证后可用 96.90 元，预留、待核、结算各一条。换价后使用原报价重做失败，供应商模拟入口总计一次。批次 qaload-261228-afbfb8 清理完成。

业务独立树曾缺少 BillResult.reconciliation。整合 cdd96dfe 后 MP-COST 版本 0.8.0 与中台摘要一致。账单凭证与冲突处理见 [MP-COST](MP-COST.md)。
