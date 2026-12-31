# CY 停止代码组合维护复查

工作树 work/back-cy-stop-1230，基线 6627f91d2。来源 t192 的组合报告 cfb0354e8 对 55000cf65，原日志 .cache/t192-reconcile/api-final/back-arch.log。只处理该日志 CY 七个新增债务，不改门槛、共享架构规则、页面或浏览器夹具。正常钩子后 SHA 用 git log -1 -- .scratch/delivery/evidence/back-cy-stop-maintainability-20261230 定位。

pstack principle-subtract-before-you-add。实读 Matt pstack，本轮先移除重复分支、重复解析与操作样板，再按原公开入口复验。读取第 13、14 章与迁移行为规则，固定既有断言。未新增功能、表、外呼、计费或用户数据。

## 七项

- book-studio-gateway-text：从单次原调用等待循环拆出下一回执与停止的调用，保留已受理原单只取消、不限回执未知与未更新，不重投。
- book-studio-production-operations：三项相同授权和加载入口共用操作外壳，保留各自 action、可写权限与参数校验。
- book-studio-renderer、book-creation-free-execute：撤回新增冗余错误分支/包装；未准出渲染在沙箱、持有与落库边界仍被拒绝，不能当作进程终止。
- book-creation-batch-runner：从恢复提取已有成片查找，保留停止条目先归 cancelled，不重开。
- 两份 API 专测：仅提取夹具和流程，完整保留 12 与 22 处断言（assert 或 assertError），循环覆盖的输入、公开请求和副作用顺序不变。

## 命令和结果

先 node node_modules/oxlint/bin/oxlint -c tools/dev/maintainability.json 对以下七文件；组合日志七项复现，修复后诊断 0，JSON 见 debt-lint.json。限制依赖版本、锁文件、规则文件及阈值均未改。未跑全仓检查或浏览器。

```sh
export OPTISENSUS_CREATION_CAS_ROOT="$PWD/.cache/back-cy-stop/cas"
export OPTISENSUS_CREATION_WORK_ROOT="$PWD/.cache/back-cy-stop/work"
pnpm --dir apps/api build
(cd apps/api && node --test --test-concurrency=1 --test-timeout=150000 test/cy-book-stop.test.mts test/cy-book-stop-free.test.mts test/qa71-bookclaim.test.mts test/book-creation-batch-retry-reconcile.test.mts test/book-studio-creation-render.test.mts)
(cd apps/api && node --test --test-concurrency=1 --test-timeout=150000 test/book-studio-http.test.mts test/book-studio-creation-single-http.test.mts)
```

- 两组均限时 240 秒、单次数据库组；启动前按本树 Compose 工作目录标签确认无遗留容器。第一组 26/26、18913 ms，第二组 5/5、170692 ms。见 debt-tests、debt-http。
- 第二组覆盖真实合成媒体渲染的版式预览、分步锁定审批、一键出片、差异/权限拦截，以及自由创作单条渲染与原单确认，证明撤冗未改变行为。
- 正常提交钩子复验暂存完整快照和受影响测试。未推送，未纳入保全页面/夹具。
