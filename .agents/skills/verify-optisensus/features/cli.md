# 统一验证

## Sub-features
预演、工程检查、严格验收、证据归档、漂移与复验。

## How to get to it (user POV)
从根目录运行 `pnpm verify --help`，选择工作台或功能编号。

## Driving it with Node
先用 `pnpm --silent verify workspace CY --dry-run --json` 查看 20 个编号，确认不生成运行记录。再用 `pnpm verify full` 核对日志与截图。用 `pnpm verify feature JM-005` 核对严格门槛。复验流程见上级技能。

## Gotchas
工程通过允许新版缺失。JM-005 在新版接入前应返回 5。证据漂移返回 7，过期结果不能用于验收。重放使用当前工作树。
