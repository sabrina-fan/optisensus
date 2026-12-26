# 离线验收入口

| 场景 | 驱动 | 证据 |
|---|---|---|
| [统一验证与复验](cli.md) | pnpm verify | .cache/verify/ 下的运行记录 |
| [筛选与检查行为对照](report.md) | pnpm migration:verify | .cache/migration/report.png |
| [本地媒体代理与下载截图](player.md) | pnpm test:media 和 pnpm migration:verify | .cache/migration/player.png |
| BASE-001 从网页检查服务、断开后重试 | 依次运行 `pnpm --filter @optisensus/api test`、`pnpm --filter @optisensus/web build`、`pnpm --filter @optisensus/web test` | [模拟与双仓本机验收](../../../../.scratch/delivery/evidence/BASE-001.md)，单仓测试仅使用中台替身 |
| CY-007 取帧基线 | `pnpm exec vitest run tools/dev/frame-` 单仓合成验证，双仓执行 `node tools/dev/frame-baseline-verify.mts --provider-platform ../tc-agent-runtime/platform` | `.cache/frame-baseline/report.md` 与 `report.json`，仅离线核验 |
| JM-005、JM-013 语速与语音复核 | 在口播任务中断后刷新、切换账号、重新登录，找回原单。分析明确失败后只补交分析 | `apps/web/test/qa-spjm-resume.spec.mts` 与 `apps/api/test/qa-spjm-recovery-http.test.mts` 核对按钮、版本、预留与单次结算。截图在 `.cache/qa51/` |

建图基于 dd7e9de1c670dca568751a732b61c2b693ef482c 上的未提交工作树。复核 tools/migration/browser.spec.mts、devices/media 和 tools/migration/contracts.mts 的最新差异。此处只登记可操作的离线入口。业务功能清单以 docs/to-do-list.md 为准。
