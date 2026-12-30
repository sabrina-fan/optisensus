# JM-TASK-GROUPS · 按日期浏览任务并记住折叠状态

**What to build:** 按原版日期规则分组，支持单组及全部展开折叠，重开保留偏好。

**Blocked by:** JM-001

**Status:** done

**负责人**　t1fy

**验收证据**　evidence/JM-TASK-GROUPS.md

**原任务归属**　JM-TASK-GROUPS

**增量覆盖**　JM-001

**产品追溯**　21 22 23 · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 20](../follow-up/asset-library/README.md)

**复用核对**　原版任务侧栏 task-sidebar.js。正式页现有更多按钮与分组状态分开处理。

**改动边界**　口播任务列表和本地偏好。保留现有任务身份、分页及任务操作，不改计费。

## 验收标准

- [x] 用跨日、同日和分页样例核对分组、排序、当前任务高亮与定位。全部折叠不卸载未保存草稿。
- [x] 单组切换、全部展开与刷新一致。切换账号、工作空间或项目不串用状态。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## JM-001 增量验收

2026-12-30，t1fy，work/parity-jm，基线 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`。交付版本用 `git log -1 --format=%H -- .scratch/delivery/issues/JM-TASK-GROUPS.md` 核对。前置 JM-001 已完成。按产品决定 21～23，仅改口播任务列表和浏览器偏好。

- 只读核对 `references/即梦自动生成工作台/app/task-sidebar.js` 第 1～21 行。按创建时间、更新时间、其他任务依次取值，截原字符串前十位，日期倒序，组内保留输入顺序。未记忆时只展开首组。原 HTML 只隐藏所有任务，React 平铺。两端首测预期两组均得到零组，日志见 `.cache/jm/html-red`、`.cache/jm/react-red`。
- 先验 `docs/prototypes/redesign/jm.html`，再验 `/workbench/jm?workspaceId=…&projectId=…` 与 `/workbench/jm/projects/…/narration?kind=tour&workspaceId=…`。两端用清晨、黄昏、夜色合成任务验证 4 月 9～10 日分组、同日顺序、当前任务、单组和全组切换、刷新和未保存文案。截图在工作树 `.cache/jm/groups-html.png`、`.cache/jm/groups-react.png`。
- HTML 仍用固定离线演示身份和本地样例，独立保存偏好，无业务请求。React 复用 `createNarrationApi`、`fetchNarrationTasks` 和原任务操作。列表为 `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks`，原接口一次返回数组，无分页参数。以追加下一批并重新读取验证同日归并和旧组偏好，未模拟不存在的分页协议。保留“更多”和侧栏开关。
- 正式页使用隔离 PostgreSQL、测试 API、模拟中台，列表仅替换合成创建日期。先等文案备份及身份核验完成，再断言分组操作零 API 调用。文案仍为“未保存 777”，服务端正式稿仍为“清晨原稿”、版本 1、花费 0。验证存储拒写后可切换、刷新恢复写入、同空间跨项目、跨空间、所有者与只读账号切换、撤权及同名任务删除。无新增服务、契约、计费或权限变动。未执行原版、生产联调或付费生成。
- 构建业务端后从 `apps/web` 运行 `pnpm exec playwright test -c playwright.config.mts jm-task-groups-html jm-task-groups-react ui-ux-jm-task-list`。外联拦截，拆分分组组件后 8/8 通过，含 390、820、1440 宽度及明暗主题，见 `.cache/jm/final-suite`。
- 使用 Matt implement、tdd 和 pstack 的 foundational-thinking、test-behavior-not-implementation、prove-it-works，按公开入口先失败再复测。finesse-ui 沿用侧栏视觉，frame-smith 仅参考动效，verify-optisensus 核对离线证据。按 t1fx 指令保留钩子本地提交，回退时撤销本票提交即可。
- 单票开发验收通过。`pnpm typecheck`、`pnpm check`、`pnpm architecture`、`pnpm test` 通过，架构提醒 0，新增重复率 0.00%。首次架构检查发现侧栏超长，拆分组件后串行复验通过。日志见 `.cache/jm/{types,check-final,gate-architecture,gate-test}`。`pnpm affected --plan` 选择全量，`pnpm affected` 首轮依赖扫描超时（运行 e65c110d9d5943d498761b7fab99d855），完整 `pnpm verify` 按 t1fx 指令由组合批次统一执行，未计为本票通过项。
