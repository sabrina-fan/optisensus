# 迁移对照
## Sub-features
按状态和编号筛选，展开证据，核对严格验收。
## How to get to it (user POV)
打开 .cache/migration/index.html，选择待确认，清空状态后搜索 jm-005，展开该行。
## Driving it with Playwright
执行 `pnpm migration:verify`（默认不回放原版）。初始 74 行，待确认 0 行。按 `blocked` 筛选显示“未回放，待授权”，搜索定位 `jm-005` 且出现“整句分段”。清空后恢复全部。
CY-007 已登记样例通过但缺少取帧、批注或改片时，选择“部分通过”核对缺项。合成用例截图保存在本轮证据的 migration/partial.png。
## Gotchas
`pnpm migration:gate JM-005` 未授权原版回放时须因待授权阻断；取得单项授权后，缺少新版时须因缺少对照失败。工具缺失或浏览器崩溃不能算预期失败。
