# MP-VIDEO-PRICE 验收证据

<a id="close-1228"></a>

## 2026-12-28 · c80d5e44 证据复核

版本　5f420f56、83a97497、dd7dd343、c04c4371。

复跑　按报告 commands 使用临时 PostgreSQL 和签名模拟中台复跑 test-7、restart4、guard3，再验证 IC/CY 正式提交和重开。

结果　无预留丢报价版本、负余额摘要 500 已复测。内部方法 5 场景通过，三个进程查同单仅一次 POST，迟扣 12 元及累计退款仅入两笔。JM 已有计价路径。IC/CY 网关、确认、提交、恢复、费用展示与补核仍需接线。报价契约树 298fc184 未计入本版。

原始记录　../mp-video-price-iccy-1228/.cache/mp-video-price-iccy/report.md、../mp005-price-contract-1228/.cache/mp005-price-contract-1228/report.md。

相邻工作树路径以业务仓工作树根目录为起点。

基线之后主线 c3ac6be7 补充预计报价版本契约。该变更不证明业务接线和正式页恢复已经完成。

<a id="development-close-1228"></a>

## 2026-12-28 · MP-VIDEO-PRICE 开发签收

版本　业务主线 6644368c，合入复验 397904f6（与 9163dc57 补丁等价），中台 c337e501。对照 `git diff --name-only 397904f6 6644368c`，后续产品变更限 CY 参考片研究，另有 IC/CY 测试变更。以下计价结果来自 397904f6 与注明的同路径记录，未将历史回执计作主线新实单。

复跑　按下列目录的命令文件离线执行 `pnpm build:business`。使用隔离 PG 16.9、合成中台与账单，在业务根执行 `node --test --test-concurrency=1 --test-timeout=180000 apps/api/test/models-admin-http.test.mts apps/api/test/budgeted-call-http.test.mts apps/api/test/ic-008-video.test.mts`。按 web-repeat.cmd 运行 `pnpm --filter @optisensus/web exec playwright test test/mp-video-price-project.spec.mts test/mp-video-price-jm-budget.spec.mts test/mp-video-price.spec.mts test/jm-video-price.spec.mts --workers=1`。探针与辅助入口见 public.cmd、strict.cmd、other.cmd，签名双仓重启见 [QA-JM](QA-JM.md#development-close-1228)。

结果　公开 API 33/33，补充公开入口探针 2/2、严格核对 3/3。Web 首轮 13/14，带看单跑 1/1，新库完整复跑 14/14，辅助入口 4/4。单例复跑不累加。构建、check、typecheck、contract:compare、architecture --fitness 和 formal 均退出 0。仅签以下开发范围。

1. 渠道优先于同规格管理员估价。IC/CY 正式页面确认并重开核到 0.12 元渠道价、0.20 元管理员价及明确零价。管理员按版本发布 0.18 元、更新为 0.25 元再停用，重启保留三条历史，渠道零价只读。普通用户越权及伪造来源被拒。跨凭据选价复用中台内存事务探针，第三方 Seedance 不沿用直连价。
2. 确认缺价后无估价仍可提交。预览、分段、确认、查单、重开与重做区分未知和明确零价，未知无预留号，提示可能超预算。JM 已确认实扣后保留提交时未知的说明，实扣、冲正与净额分列。
3. IC/CY 断链、403、503、畸形报价与换档均未降级为缺价，此组故障注入不外推到 JM。三台缺账户、余额不足和旧价均 409，拒绝不新增派单、预留或流水。JM 未知价变为 2.50 元时须刷新再确认，受理后重开核到模拟实扣 2 元。
4. 取消或失败后按原单迟扣 3.25 元，累计退款从 1 元到 2 元，净额 1.25 元。重复回执不重复结算，1 元预算超支如实显示。双仓另核同键重启、跨渠道隔离和旧摘要保留。
5. 覆盖 IC/CY 项目视频、JM 口播与带看、720p/480p 混价及单段重做。IC-010 静音视频、IC-013 超时恢复与拒绝重提、IC-017 普通脚本视频为辅助回归。按[费用决定](../cny-decision.md)，草稿、上传分析、普通模型、独立工作流、本地剪辑导出与网页积分不适用 API 视频缺价放行，未签真实网页积分。6644368c 的 IC-017 具名工作流换版提示丢失及提示词测试顺序波动另见 `mp-vad-decision-1228/.cache/ic017-shared-close-1228/report.md`，本票不关闭这些问题。

**首败与复验**　保留历史 HappyWan 询价 409、版本丢失和负余额异常。源树预算 HTTP 组合首轮 32/33，首次报价 500，单组 10/10、原组合 33/33，合入后再次单例 1/1，原因未定。Web 首轮带看建库 502 人脸检测不可用，保留 trace，不据后续通过推断根因。全量 verify 涉及原版回放，仅预演。

**真实与人工**　以上金额均为模拟。渠道及财务负责人按[视频费用人工清单](../human-acceptance.md#mp-video-price)核同主体、账户、渠道、档案与价格版本、规格、币种及订单的真实报价、估价、取消费、实扣、退款和业务流水。缺账保持待核，明确零价另列。本轮未发起真实付费或退款。

原始记录　从同级工作树父目录查阅以下私有证据。

- `ic010-close-1228/.cache/mp-video-price-close-1228/` 的 report.md、matrix.tsv、api.log、api3.log、pw-lock 与 contracts.log。中台选价依据见同树 `.cache/mp-video-price-accept-1228/` 的 platform.log、channel.log。
- `mp-video-price-ui-1228/.cache/verify-mp-video-price-merge-1228/` 的 report.md、status.tsv、各组 cmd/log/exit、pw 首败记录、pw-repeat 中的 ledger.json、lookup.json 及重开截图。管理与退款画面见 prices.png、ic-refund.png、jm-refund.png。
