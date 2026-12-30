# CY-HISTORY-REOPEN · 图书和动画任务关闭重开

版本　Optisensus 候选 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`；实现提交 `948347034`、`49bce269f`、`fe1edbe52`，迁移 `20270101170000_cy_history_reopen`，登记 `12ac27ddd`。未推送、未部署、未操作生产或付费服务。

复跑　`pnpm verify full`（483 项、迁移 22 项、浏览器 4 项）、`pnpm test:behavior`（74 项、816 条）、`pnpm formal`、`pnpm test:containers`、`pnpm migration:gate CY-HISTORY-REOPEN`、`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=180000 apps/api/test/project-history-http.test.mts`（8/8）及 `pnpm --dir apps/web exec playwright test -c playwright.config.mts cy-history-reopen-fulltext.spec.mts`（4/4，含本票 3 个场景）。

结果　空闲任务的关闭、最近 20 条、重开原阶段/原检查点、忙时 409、确认删除仅移除任务关系以及保留素材/成片/历史/账单均通过；撤权、切换账号/空间/项目、库存失效和并发关闭均无越权、无重复任务、无额外派单或费用。严格迁移门禁 `CY-HISTORY-REOPEN` 通过，全局 71/78 一致。

## 范围与实现

- 新增最近任务查询与关闭、重开、删除关系，覆盖动画审批/续作和图书创作任务；关闭和重开沿用原任务 ID、版本链与检查点，不创建第二份任务。
- 关闭前校验运行状态和独占租约；忙时返回 409 且不改变状态。最近任务默认 20 条，按授权账号、空间、工作台、项目过滤。
- 删除只解除活动/历史列表关联，不物理删除素材、成片、历史版本、账单、用量和审计；保护引用不误删，错误重试和旧回执不覆盖新状态。
- 迁移仅增加兼容字段/状态与索引，旧数据保留；API 与 Web 复用现有项目权限和领域校验。

## 首次失败与修复

- [首次关闭路由失败](CY-HISTORY-REOPEN/red1.txt)：公开 `POST .../history/tasks/{id}/close` 返回 404，属于缺失增量路由；补齐后复测关闭、重开、检查点恢复与删除语义。
- 修复后的外部回归记录 7/7，本轮最终 `project-history-http` 8/8、Playwright 4/4 通过，覆盖动画、图书、忙时、20 条边界和删除保留成片。
- 实页验证通过 `getByTestId` 与真实响应断言严格区分：确认框取消不发 POST，确认后仅一次 POST；关闭忙任务显示 409 并允许原审批继续。

## 验收覆盖

- 动画：关闭后最近任务刷新可见，重开恢复原阶段与暂停 Banner，再次关闭并确认删除后任务消失，历史仍可读。
- 图书：完成的制作记录关闭后重开仍为同一 `data-run-id`，删除后活动列表为空但导出入口仍可访问原成片。
- 忙时与并发：持有执行锁时关闭返回 409，放行后审批完成；重复关闭/重开/删除和迟到响应不产生重复任务或重复计费。
- 权限：跨账号、跨空间、跨项目、撤权与伪造任务 ID 均拒绝；库表权限仅授予运行时所需操作。

## 证据

- 实页截图：[动画关闭](CY-HISTORY-REOPEN/edit-closed.png)、[动画重开](CY-HISTORY-REOPEN/edit-opened.png)、[图书关闭](CY-HISTORY-REOPEN/book-closed.png)、[图书重开](CY-HISTORY-REOPEN/book-opened.png)、[忙时 409](CY-HISTORY-REOPEN/busy.png)。
- 日志：`.cache/final-integrate/targeted-web.log`、`gates.log`、`.cache/verify/bf59ff22ef694d58af6a281d0c1a15d0/run.log`；历史外部首败与修后日志位于 `/Users/tongchong/Desktop/.optisensus-worktrees/20261227-real/cy-history-complete-1230/.cache/cyhist1230/evidence/{red1,regfinal,guards}`。
- 只在临时 PostgreSQL、合成任务与 Chromium 中验证；未在真实生产库上执行迁移，未执行付费生成。
