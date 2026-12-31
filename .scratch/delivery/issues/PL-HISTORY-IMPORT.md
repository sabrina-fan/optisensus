# PL-HISTORY-IMPORT · 从三个工作台预检并导入历史工程

**What to build:** 用户在已开通的 IC、CY、JM 工作台选择对应旧工程，查看预检和缺失媒体报告，确认导入后可重开工程和查看导入记录。

**Blocked by:** PL-006

**Status:** done

**验收证据**　evidence/PL-HISTORY-IMPORT.md

**原任务归属**　PL-HISTORY-IMPORT

**增量覆盖**　PL-006

**产品追溯**　[第三批决定](../third-increment.md) · B

**复用核对**　复用 PL-006 现有预检、确认及报告接口。统一共享客户端和报告展示，各台仅适配入口与格式。与画布 v3 清单、普通素材上传分开。

## 验收标准

- [x] 每台用一份合法合成旧工程验证预检、确认、导入结果与重开，核对媒体引用和项目归属。未确认不创建正式工程。
- [x] 缺失媒体或不支持的格式显示具体原因，按服务端判定限制确认。拒绝危险归档、跨空间及错工作台导入。
- [x] 预检后撤权、重复确认、响应丢失均不多建工程。失败不覆盖原件，回查同一导入记录并说明恢复方式。
- [x] 按[实施验收](../third-increment.md#实施验收)附页面、共享 API、服务端与回归证据，列出复跑命令和未验范围。

## 2026-12-30 历史工程导入联验

基线 2a9ce232e，work/third-history-1230，t1g3。PL-006 属平台新增。只读对照 IC canvas-export.ts:30、CY book_render.py:135、JM core.py:38 的工程文件。沿用 imports 服务和工作台权限。1.2 MB 合成请求首败 413，修复后预检 201，相邻项目请求仍为 413。独立页面首败缺标题，正式入口首败缺链接。

同源 /history-import/index.html 注入可信宿主上下文后先验，正式 /history-import 携 workspaceId、workbench 后验。共用 shared.historyImport 的 preflight、confirm、getImport。工作台 imports 下 POST preflight、POST confirm、GET {importId}。三台同账号与相同归档核对工程、回执及 2/3/6 份媒体。未确认不建工程，拒绝危险包、缺件、错台、跨空间和预检后撤权。丢回执后重新确认找回原工程，重复导入不新增上传和持有。

运行 apps/api 下 node ../../tools/dev/node-test.mts test/imports-http.test.mts 和 apps/web 下 pnpm exec playwright test test/history-import.spec.mts。截图 .cache/history/{html,react}-{ic,cy,jm,missing}.png。组合时使用 IC-MANIFEST-IMPORT 的入口补丁实测点击，独立票直达 IC 正式页。仅合成离线，未运行原版、生产或付费服务。重开验证现有工程入口、项目归属及媒体引用，未验证旧编辑器所有编辑状态还原。集成版本 `63e4c4efb` 三台均从正式入口点击复验。
