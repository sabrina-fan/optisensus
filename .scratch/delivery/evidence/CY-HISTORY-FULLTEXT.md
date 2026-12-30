# CY-HISTORY-FULLTEXT · 成片历史指定版本全文展开

版本　Optisensus 候选 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`；实现提交 `411403fee`、`49bce269f`、`fe1edbe52`，迁移 `20270101171000_cy_history_fulltext`，登记 `12ac27ddd`。未推送、未部署、未操作生产或付费服务。

复跑　`pnpm verify full`（483 项、迁移 22 项、浏览器 4 项）、`pnpm test:behavior`（74 项、816 条）、`pnpm formal`、`pnpm test:containers`、`pnpm migration:gate CY-HISTORY-FULLTEXT`、`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/project-history-http.test.mts`（8/8）及 `pnpm --dir apps/web exec playwright test -c playwright.config.mts cy-history-reopen-fulltext.spec.mts`（4/4）。

结果　同一记录的两个成片版本可分别读取各自的不可变全文，120,000 字符分段完整返回、120,001 字符明确拒绝；列表不带全文，权限、撤权、删除、摘要损坏、乱序和迟到响应覆盖通过，未触发模型、渲染或计费。严格迁移门禁 `CY-HISTORY-FULLTEXT` 通过，全局 71/78 一致。

## 范围与实现

- 历史全文以成片版本归档，不读取当前工程稿；接口按版本读取并支持 `part` 分段。未保存正文的旧历史返回明确不可恢复状态，不用当前草稿推断。
- 列表保持摘要和长度，只有展开时才读取；超出上限明确报错，不静默截断。正文作为纯文本显示，保留换行但不执行 HTML、脚本或外链。
- 沿用账号、空间、工作台、项目权限和撤权；读取不改写历史、不下载成片、不创建授权或模型任务。
- Web 历史详情面板按版本追踪请求与取消旧响应，切换项目、版本或撤权时清理旧显示；长文在 390/820/1440 和双主题下可读。

## 首次失败与修复

- [首次全文路由失败](CY-HISTORY-FULLTEXT/red2.txt)：缺失正文版本返回 404，未区分“历史存在但正文不可恢复”；修后返回明确错误状态并由页面提示。
- 后续用例验证了：同一记录 V1/V2 不串文；`120000` 分段逐段摘要校验；`120001` 超限；`part` 回包篡改时清空显示；迟到响应不覆盖新选择；`/auth` 撤权后 403。
- 实页回归与历史复跑均通过，原历史模型、摘要、60 天回收和访问链接测试保持通过。

## 证据

- 页面截图：[390 浅色](CY-HISTORY-FULLTEXT/full-390-light.png)、[390 深色](CY-HISTORY-FULLTEXT/full-390-dark.png)、[820 浅色](CY-HISTORY-FULLTEXT/full-820-light.png)、[820 深色](CY-HISTORY-FULLTEXT/full-820-dark.png)、[1440 浅色](CY-HISTORY-FULLTEXT/full-1440-light.png)、[1440 深色](CY-HISTORY-FULLTEXT/full-1440-dark.png)、[撤权后清空](CY-HISTORY-FULLTEXT/revoked.png)。
- 日志：`.cache/final-integrate/targeted-web.log`、`gates.log`、`.cache/verify/bf59ff22ef694d58af6a281d0c1a15d0/run.log`；完整首败与修后证据见 `/Users/tongchong/Desktop/.optisensus-worktrees/20261227-real/cy-history-complete-1230/.cache/cyhist1230/evidence/`。
- 仅验证合成历史数据、临时 PostgreSQL 与 Chromium；未连接生产库或调用真实模型。
