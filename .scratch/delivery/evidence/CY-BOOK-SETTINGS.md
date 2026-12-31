# CY-BOOK-SETTINGS · 书架编辑与每日设置

版本　2026-12-30，work/third-books-1230，基线 2a9ce232ebc98443e68555f868d026a27ec81da0，含 6c90b40ab。用 git log -1 -- .scratch/delivery/evidence/CY-BOOK-SETTINGS.md 定位同票提交，回退用 git revert 对应提交。

复跑　在隔离树用 pnpm run doctor、pnpm build:business 准备本地服务。以下命令按仓库根目录执行，重项通过 t1fx 的 gate.py 排队。

- (cd apps/web && node --test --test-timeout=270000 test/cy-book-settings.test.mts)
- (cd apps/api && node --test --test-concurrency=1 --test-timeout=180000 test/book-http.test.mts test/qa-bookpage-pages.test.mts)
- pnpm --dir apps/web exec playwright test business-cy-book-settings --global-timeout=250000
- (cd apps/web && node --test --test-timeout=285000 --test-concurrency=1 test/web-test-registry.test.mts test/cy-batch-queue-browser.test.mts)
- pnpm --dir apps/web build、pnpm --dir apps/web typecheck、pnpm typecheck、pnpm architecture、node tools/dev/business-api.mts、pnpm affected --plan

结果　第三批决定 C。只读核对 references/CY-Studio/app/book_studio.py 116–128、161、189–203 和 app/web/book-studio.js 350。沿用 PDF 页码。基线已可按版本保存，导入合成书生成稿件后展开书页摘录，浏览器首败找不到“编辑图书资料”。先在独立页保存并刷新，再于正式页复现缺失，接入后同会话联验 1/1。

- [独立 HTML](cy-book-settings/html.png) 由 apps/web/test/support/cy-book-settings.html 绑定同源账号与项目。正式页 /workbench/cy/projects/{projectId}/books?workspaceId={workspaceId} 见[编辑](cy-book-settings/react.png)、[保存后](cy-book-settings/saved.png)、[390 像素窄屏](cy-book-settings/mobile.png)。用同一本书同版本提交山海之间、第 5 页、山川与河流、每日开启、18:09。两端请求体一致，HTML 成功后旧 React 返回 412。重载后仅改书名为潮汐手记，旧 HTML 同样 412，重新加载读到新值。
- 复用 cy.bookStudio.configureStudioBook 和 openStudioBook，PATCH 与 GET 共用 /api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}。expectedVersion 取开始编辑时的版本。单改书名保留未提交稿件，只关每日后刷新仍为关闭，保留时间。空白书名、第 7 页、空时间与空关键词提示且禁存，取消无更新。第二本同源 PDF 独立保存五项，切书丢弃未提交输入，原书不变。
- 在实际写入后模拟版本回执不符，页面未报成功，重读显示新值，未自动重发。账号降为 viewer 后正式页保存返回 403，重开核对书名未变且无编辑入口。撤销工作台后 HTML 清空表单。服务端 8/8 覆盖版本、封面图、重启、越权与失败补偿。客户端 5/5 含模拟和隔离 HTTP，核对版本、错误、每日锚点与 JPEG。架构、类型和操作登记通过，coverage/cy.json 对应项已收录，仓库总缺口 23。
- 使用 pstack 边界和行为分项、Matt implement/tdd、finesse-ui、verify-optisensus。frame-smith 仅参考动效，本票未添加动画。仅合成 PDF、音频、本地数据库与模拟依赖，Chromium 拦外联。未运行原版、生产或付费任务，未验证真实定时触发。无后端、调度、跨仓契约、数据库权限或迁移变更。affected 计划回退全量，由 t1fx 在组合版执行 verify。
- 复用宿主的批次队列、批次限额与测试登记 4/4。保持原 HTML 默认入口，支持格式化后的上下文换行。
