# 全站界面整改验收

按 [UI-UX-ALL](../issues/UI-UX-ALL.md) 分批核对。确认稿为 `598d2f2a`。仅记录已操作场景，过往 QA-UX 的 260 项保留原适用范围。

## 审查范围

主树 `.cache/ui-owner/routes.tsv` 登记 46 个页面文件和根布局，`interactions.tsv` 登记 58 个含弹窗、菜单、折叠、标签等交互标记的文件。两表为静态检查线索，动态载入、同路由多工作台与角色分支另验。首批只覆盖导演台进入失败与离线恢复，未签全站。

## 导演台入口与离线恢复

- 开发树为 `qa-web-regression-1228`，提交 `8411905c`，主树合并 `30152549`。负责人 t16d，主线程独立复验。未改鉴权接口、草稿存储、原型或视觉基线。
- 业务应用基线 `6473e0f2` 的未登录与离线空态只有一行文字。390、820、1440 像素宽均无标题、无操作。实图见主树 `.cache/ui-owner/before/`，首败见 `red.log`。
- 第一轮真实浏览器断网后点击重试进入网络错误页。第二轮设备报告在线、实际服务不可达时反复重载，见 `review2-loop.log`。第三轮键盘跳转将草稿定位替换为正文定位。整改后重试保留工作空间、画布与草稿定位，键盘跳转只移动焦点，挂载不自动刷新。
- 开发树 `.cache/ui-ux-all/logs/director-tests.log` 6 项通过，`after/` 留存双主题三宽、真实浏览器离线及断服画面。未登录、缺参、核权失败、无草稿有图。有效登录后实际无权与会话过期分支需另核，不凭相似页面代签。
- 主树离线合成复验位置为 `.cache/ui-owner/`。运行 `node .cache/ui-owner/public.cjs batch1` 和 `python3 .cache/ui-owner/verify.py batch1`，6 页三宽共 18 个基本状态通过。用同一参数分别运行 `nav.cjs`、`key.cjs`、`offline.cjs`，仅一次文档请求、跳转后定位与焦点、离线原地重试通过。图见 `batch1/`。构建与 pnpm check 通过。
- 该合并版本的架构检查发现 4 项可维护性问题，详见 `batch1-pnpm---fitness.log`，待拆分复验。
- `90a09164` 拆分状态展示、操作与离线草稿生命周期，合入 `f3a7214c`。主树 `ARCH_BASE=6473e0f2 pnpm architecture --fitness` 37 项通过，新增问题 0。构建、pnpm check、18 个状态及三组交互复测通过，见 `.cache/ui-owner/batch1b*`。
- 追加本地合成 API 反例。工作台列表返回 401 时展示了与 403 一样的无权状态，缺重新登录入口。503 提供重试。命令为 `node .cache/ui-owner/access.cjs batch1b`，证据在 `.cache/ui-owner/access-red.log` 与 `batch1b/access-401.png`，已交回修复。

## 全站首轮采样

开发树 `.cache/ui-ux-all/audit/routes.ndjson` 和 `before/` 共 49 个场景，日志 `logs/audit-all.log`。采样含同一路由在不同工作台的实例。画布未打开、管理员估价目录失败、改片缺审批编号和口播空列表仅作相应状态证据。有效业务态、工作流多台展开、嵌套操作和窄屏审查仍进行中。
