# CY-BOOK-SETTINGS · 书架编辑图书资料与每日设置

**What to build:** 在正式书架编辑书名、封面页、关键词、每日启用状态和时间，保存后刷新仍显示对应图书的设置。

**Blocked by:** CY-010

**Status:** done

**原任务归属**　CY-BOOK-SETTINGS

**增量覆盖**　CY-010

**产品追溯**　[第三批决定](../third-increment.md) · C

**复用核对**　共享客户端 cy.bookStudio.configureStudioBook 已在 6c90b40ab 合入。复用按版本更新与错误处理，封面沿用 PDF 页码，不另建调度服务。

## 验收标准

- [x] 选中指定书籍更新全部设置，再单独修改书名，未编辑项和其他书籍保持不变。关闭每日设置后重读状态一致。
- [x] 封面越界、无效时间及无效书名给出字段提示。取消编辑不发更新，切书不串数据。
- [x] 双窗口基于旧版本保存时阻止覆盖并提供重新加载方式。撤权后拒绝保存，不显示虚假成功。
- [x] 按[实施验收](../third-increment.md#实施验收)附页面、共享 API、服务端与回归证据，列出复跑命令和未验范围。

## 交付记录

**负责人**　t1g6 · work/third-books-1230 · CY-010

**写入文件**　apps/web/app/workbench/[workbench]/projects/[projectId]/books/{BookStudioWorkspace.tsx,StudioShelfPanel.tsx,StudioBookSettings.tsx,useBookStudioShelf.ts,shelf.module.css}，apps/web/test/{cy-book-settings.test.mts,support/cy-book-settings.html,support/cy-batch-browser.mts}，t1fx 交接的 apps/web/{package.json,lib/business-api/coverage/cy.json}、本票和专属证据。

**验收证据**　evidence/CY-BOOK-SETTINGS.md

从“书页摘录”进入“编辑图书资料”。双窗口冲突与重载、仅提交更改字段、切书、只读和异常回执均通过。见[复跑与截图](../evidence/CY-BOOK-SETTINGS.md)。
