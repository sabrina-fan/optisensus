# 迁移对照
## Sub-features
按状态和编号筛选，展开证据，核对严格验收。
## How to get to it (user POV)
打开 .cache/migration/index.html，选择待定，清空状态后搜索 jm-005，展开该行。
## Driving it with Playwright
执行 `pnpm migration:verify`。初始 78 行，待定 4 行，搜索定位一行且出现“整句分段”。清空后恢复全部。
## Gotchas
`pnpm migration:gate JM-005` 在缺少新版时须因缺少对照失败。工具缺失或浏览器崩溃不能算预期失败。
