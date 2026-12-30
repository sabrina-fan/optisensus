# JM-TASK-GROUPS · 口播任务日期分组

版本　基线 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`，本票提交见 `git log -1 --format=%H -- .scratch/delivery/evidence/JM-TASK-GROUPS.md`。

复跑　根目录运行 `pnpm build:business`，再运行 `pnpm --dir apps/web exec playwright test -c playwright.config.mts jm-task-groups-html jm-task-groups-react ui-ux-jm-task-list`。使用隔离测试容器和合成数据，浏览器禁止外联。

结果　两端首测均未找到预期的两个日期组。先验独立 HTML，再验正式页。最终 8/8 通过，折叠不额外请求，草稿未丢，账号、项目、空间隔离。串行检查、架构、测试通过。全量扫描首轮超时，组合验证由集成人执行。

- 截图在执行工作树 `.cache/jm/groups-html.png`、`.cache/jm/groups-react.png`。复跑定向用例会重新生成。
- [逐项验收与边界](../issues/JM-TASK-GROUPS.md#jm-001-增量验收)记录客户端路径、权限、失败恢复、无分页参数时的分批样例及未验范围。无原版运行或真实付费渠道联调。

## 同源 HTML 共享客户端增量联验

正式页复用 `a2f3014d1` 的验收结果。新增用例与正式页共用测试服务、所有者账号、项目和三条合成任务。首测只挂载静态原型，预期的两次 GET 均未发生，见 `.cache/jm/host-red`。

同源测试宿主 `/jm-task-groups.html` 加载由 `apps/web/lib/business-api/jm.ts` 打包的 `/business-api/jm.js`，用所有者指纹绑定 `openNarrationSession`，调用 `narration.createNarrationApi(workspaceId, projectId).list()`。列表经正式代理和隔离 API 回读，仅替换响应中的创建日期。宿主将返回的任务摘要写入同标签页的原型输入，再打开 `/jm-prototype/jm.html`。此路径仅用于测试，直接打开静态原型仍使用离线样例。

- 复跑 `pnpm --dir apps/web exec playwright test -c playwright.config.mts --reporter=line jm-task-groups-react -g '同源 HTML'`，1/1 通过。
- 加载时 `GET /api/workbench/workspaces/{workspaceId}/workbenches/jm/projects/{projectId}/jm/tasks` 和 `GET /api/workbench` 各一次，无写请求。4 月 10 日按服务端顺序展示夜色、黄昏，4 月 9 日展示清晨。单组展开、单组折叠、全部折叠和全部展开期间新增请求 0，外联 0。
- 工作树内日志 `.cache/jm/host-green`，实测截图 `.cache/jm/groups-html-host.png`。
