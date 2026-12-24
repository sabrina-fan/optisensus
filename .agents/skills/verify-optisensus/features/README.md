# 离线验收入口

| 场景 | 驱动 | 证据 |
|---|---|---|
| [统一验证与复验](cli.md) | pnpm verify | .cache/verify/ 下的运行记录 |
| [筛选与检查行为对照](report.md) | pnpm migration:verify | .cache/migration/report.png |
| [本地媒体代理与下载截图](player.md) | pnpm test:media 和 pnpm migration:verify | .cache/migration/player.png |
| BASE-001 从网页检查服务、断开后重试 | 依次运行 `pnpm --filter @optisensus/api test`、`pnpm --filter @optisensus/web build`、`pnpm --filter @optisensus/web test` | [模拟与双仓本机验收](../../../../.scratch/delivery/evidence/BASE-001.md)，单仓测试仅使用中台替身 |
| CY-007 取帧基线 | `pnpm exec vitest run tools/dev/frame-` 单仓合成验证，双仓执行 `node tools/dev/frame-baseline-verify.mts --provider-platform ../tc-agent-runtime/platform` | `.cache/frame-baseline/report.md` 与 `report.json`，仅离线核验 |

建图基于 dd7e9de1c670dca568751a732b61c2b693ef482c 上的未提交工作树。复核 tools/migration/browser.spec.mts、devices/media 和 tools/migration/contracts.mts 的最新差异。此处只登记可操作的离线入口。业务功能清单以 docs/to-do-list.md 为准。
