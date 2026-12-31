# PL-HISTORY-IMPORT · 三台历史工程导入

版本　独立实现 `e1dd59e66`，画布列表入口 `b997962fe`，三台点击联验 `63e4c4efb`。

复跑　仓库根目录运行 `pnpm build:business`。在 apps/api 运行 `node ../../tools/dev/node-test.mts test/imports-http.test.mts`。在 apps/web 运行 `pnpm exec playwright test --workers=1 --global-timeout=265000 history-import.spec.mts ui-studio-detail.spec.mts ui-ux-studio-entries.spec.mts`。

结果　合成 HTTP 12 项通过。独立 HTML 和正式页面用同一账号、同一归档，IC、CY、JM 各自回查到相同项目和导入记录，分别核对 2、3、6 份媒体引用。确认前无项目，丢回执后重复确认没有新增上传或持有。缺件、危险归档、错台、跨空间和预检后撤权均有拒绝断言。

约 1.2 MB 的合成请求首测返回 413。调整历史导入代理后预检返回 201，相邻项目请求仍返回 413。独立页首测缺标题，三个工作台首测缺入口。现在从 IC 画布列表、CY 和 JM 项目快捷入口选择「导入历史工程」。独立页为 `/history-import/index.html`，正式页为 `/history-import`，均传入 workspaceId、workbench。共享客户端 `shared.historyImport` 通过工作台 imports 下的 POST preflight、POST confirm 和 GET {importId} 操作。

独立树组合 21/22，JM 空态缺脚本控件。测试 `58955d1d7` 分别验证空态和选择已存任务后的只读状态。集成树首次复跑时测试数据库端口 60346 已占用，三台联验尚未启动。原断言串行复跑 22/22。重开覆盖项目名称、归属与媒体引用，旧编辑器全部状态还原仍待验证。仅本地合成，浏览器拦截外联，原版只读，真实中台与付费渠道未联调。

![html-ic](pl-history-import/html-ic.png)

![html-cy](pl-history-import/html-cy.png)

![html-jm](pl-history-import/html-jm.png)

![html-missing](pl-history-import/html-missing.png)

![react-ic](pl-history-import/react-ic.png)

![react-cy](pl-history-import/react-cy.png)

![react-jm](pl-history-import/react-jm.png)

![react-missing](pl-history-import/react-missing.png)
