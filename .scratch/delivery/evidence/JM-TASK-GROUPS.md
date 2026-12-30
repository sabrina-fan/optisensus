# JM-TASK-GROUPS · 口播任务日期分组

版本　基线 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`，本票提交见 `git log -1 --format=%H -- .scratch/delivery/evidence/JM-TASK-GROUPS.md`。

复跑　根目录运行 `pnpm build:business`，再运行 `pnpm --dir apps/web exec playwright test -c playwright.config.mts jm-task-groups-html jm-task-groups-react ui-ux-jm-task-list`。使用隔离测试容器和合成数据，浏览器禁止外联。

结果　两端首测均未找到预期的两个日期组。先验独立 HTML，再验正式页。最终 8/8 通过，折叠不额外请求，草稿未丢，账号、项目、空间隔离。串行检查、架构、测试通过。全量扫描首轮超时，组合验证由集成人执行。

- 截图在执行工作树 `.cache/jm/groups-html.png`、`.cache/jm/groups-react.png`。复跑定向用例会重新生成。
- [逐项验收与边界](../issues/JM-TASK-GROUPS.md#jm-001-增量验收)记录客户端路径、权限、失败恢复、无分页参数时的分批样例及未验范围。无原版运行或真实付费渠道联调。
