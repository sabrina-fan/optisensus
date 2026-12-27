# IC-013 合并复核解决记录

对应 [双仓合并复核](../INTEGRATION-REVIEW-20261227.md) 三项。feature/sunwentong 当前工作树，依据本次授权的 Web 恢复与隔离行为修正。使用 Matt tdd、pstack 的 blast-radius、principle-make-operations-idempotent 和 principle-test-behavior-not-implementation，以及 verify-optisensus。按公开入口先复现再复跑。

## P1 转写推进

首次用明确的 normalizing → succeeded 场景，第二次分析仍为 HTTP 202，预期 200。单独复现档案升级后旧运行收到 202，预期 409。

apps/api/src/hypit-remake/gateway.ts:235 在查回非终态时带原转写参数调用 getTranscription。apps/api/src/platform-gateway.service.ts:295 和 speech-progress.ts:20 复核写权限、原预留和回执后推进。首单归一化、临时撤权、恢复授权、同单成功、重复读取合计一次转写提交和一次执行权限 GET。重发档案后旧运行返回 HYPIT_SPEECH_CHANGED，未触发新执行。Web 刷新保留运行、转写档案及版本。旧客户端缺少版本时仅有服务进程内最近 1024 个运行的兼容保护，重启或淘汰后无法从旧草稿还原原版本。

## P2 采样幂等与恢复

首次重复操作发生两次提交，预期一次。执行号暂时无法查询时也曾错误返回 MEDIA_INVALID。apps/api/src/hypit-remake/inspect.ts:93、:117、:168 按调用主体、项目、运行、片源及采样参数派生稳定键。查单未知或 404 保留 202，仅权威 204 且允许时发起同键提交。MP-002 返回的 writeId 由中台持久化在回执 objectVersion，恢复按实际写入授权完成归档。

apps/api/test/hypit-http.test.mts 模拟写入后提交响应 503，紧接查单 503，分析返回 202。重启业务 API 后同一运行找回原执行，完成原帧包，三个分析运行共三次采样。apps/api/test/hypit-sampling.test.mts 另测换 trace、清缓存、原授权归档和 204 同键补交。修复前由随机写授权派生且已丢失的历史键无法倒推。

## P2 Popost 交接隔离

首次 B 从同一存储读取到了 A 的脚本、文件名和版本。apps/web/lib/hypit-popost-handoff.ts:25 及 Popost page.tsx:68 按当前会话摘要、工作空间、项目、随机交接号隔离。使用当前标签页的 sessionStorage。旧的无归属交接记录不自动载入。共享存储单测验证 B 无法通过交接接口读取、覆盖或消费 A 的记录。正式页模拟验证普通链接保留待交接记录，指定链接正确带入且一次消费，工程写入为零。跨账号使用合成会话单测，浏览器覆盖单账号导航。

[交接状态](integration-handoff.png) · [刷新后恢复](integration-recovery.png)。恢复截图中原片仍有加载指示，画面仅作流程证据。

## 最终验证

- apps/api 下 node --test --test-concurrency=1 --test-timeout=90000 test/{hypit-http,hypit-sampling,hypit-production,jm-004-lookup-http,mp003-v31-client,mp003-v31-contract}.test.mts 通过 45/45。
- apps/web 下 node --test --test-timeout=45000 test/{ic-013-hypit,ic-013-hypit-studio}.test.mts 通过 13/13。pnpm exec playwright test -c playwright.config.mts ic-013-hypit.spec.mts --global-timeout=260000 --output=../../.cache/ic-013-integration-playwright 通过 3/3，外联拦截断言通过。
- pnpm run doctor、API 与 Web 构建、分包 typecheck、全仓 pnpm typecheck 和 pnpm exec tsc --noEmit -p tsconfig.json --incremental false 退出 0。首次全仓检查出现范围外 FrameJobView 类型错误，最终两次检查通过。本轮未编辑该文件。
- 本轮 20 个源码及测试文件定向 Oxlint --type-aware --deny-warnings、Oxfmt --check 和 git diff --check HEAD 通过。仅合成回环与本机浏览器。未运行 formal、生产联调、真实 COS 或付费任务。未提交推送。
