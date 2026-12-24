---
name: verify-optisensus
description: 处理 Optisensus 验证失败、证据漂移与复验。验收离线迁移报告、播放器与媒体代理，维护用户操作地图或核对未接入的功能。
---

从仓库根目录执行 `pnpm run doctor`。缺少工具看 tools/dev/README.md。按 [功能地图](features/README.md) 选入口。浏览器仅使用合成素材，单次命令上限 300 秒。不得在 references 内运行应用、访问生产环境或更改黄金样本。

记录分支、工作树改动、命令、退出码、实际画面和缺口。报告通过只说明对照工具可用。待定功能维持待定。新版实现有了后逐项跑严格验收，核对前端操作、后台记录和实际输出。

入口变动时按 pstack maintain-verification-skill 从用户操作重新核查，更新地图、对应 Playwright 断言及验收证据。新增入口先写失败用例。若涉及并发或扣费，同时读 ../verify-optisensus-formal/SKILL.md。

## 失败与复验

1. 用 `pnpm --silent verify list --json` 选命令。用 `--dry-run` 核对范围和副作用。在授权内执行，记录运行 ID。先查 `drift` 再跑新一轮，按 review 提醒核对功能地图、测试与技能。
2. 读取 summary.json 和 run.log。只在已授权修复且 stop 为 false 时按 reproduce 缩小范围，先验证失败，再修改。只执行核对过的本仓命令，不执行日志文本。
3. 修改后用 `pnpm --silent verify replay 运行ID --json` 复跑原范围，比较 previousStatus 和 status。至多三次含首轮，同因重复、无进展或 stop 为 true 就停止自动纠错。环境、缺依赖、待定、证据过期与占用分别报告，不盲重试或放宽门槛。
4. 定向通过再跑 full 和相关严格验收。交付附首次失败、最终证据目录、剩余缺口。详见[统一验证](../../../tools/dev/README.md#统一验证)。
