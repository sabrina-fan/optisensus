---
name: verify-optisensus-formal
description: MP-003 幂等受理、撤权、取消结算、迁移放行和验证模型漂移检查。在相关协议或实现变动时使用。
---

1. 从仓库根目录阅读 docs/pstack.md。按 pstack maintain-formal-verification-skill 比对上次 .cache/formal/report/passed.json 的 inputs 和当前文件 SHA-256。无记录时全量核查。首轮通过后以该报告的 inputs 为基准，离线页面地图另行维护。新服务还需人工查找新增调用方、持久化和授权边界。
2. 将事件映射到 tools/formal/Frame.tla 和 tools/dev/execution.machine.mts。前者描述单键协议，后者只有契约公开状态。对照 Frame.cfg 的不变量和终止假设。核对 Gate.lean 的布尔抽象与过滤后的 gate，核对 Quota.smt2 的额度单位与结算条件。发现漂移先保存最小失败，再修规格或实现并补真实入口测试。
3. 执行 `pnpm formal`，限时 300 秒。要求退出 0、最新 passed.json、frame/report.md 全部规则成立、gate/report.md 无未证明项、z3.txt 依次 sat unsat sat。用 pstack statechart 读取 frame/chart.mmd 和 gate 下两张图。检查 negative/report.md 的两次 Send 和 revocation/report.md 的预检、撤权、签发反例。故障注入只在临时目录执行。
4. 将反例逐步翻成业务回归。模拟回执丢失且远端已受理，重启后查询原单，断言受理与结算各一次。服务未接入前仅记录为待测。记录实际覆盖、模型限制和样例种子，禁止凭图宣称已验证线上行为。

## MP-003 0.3.2 复核

从 `c2a47acc` 接入时间裁剪，`7c4c6b6d` 统一任务与客户端的最短区间。改动时核对 0.3.1/0.3.2 查单、续签、取消、最终回执和用量身份。运行 `apps/api/test/{mp003-v32-trim,mp-003-simulator-derive,task-canvas-derive}.test.mts`，验证 499 毫秒拒绝且没有预留，500 毫秒受理，同意图并发、重连和缺失用量的状态可追溯。

TLC 的成功扣费分支表示已取得结算依据。Z3 单独验证成功但缺实耗时保留预留额度。两者均未覆盖真实计价、数据库锁或存储持有。另在正式 HTTP 路径验证进程重启、持有中撤权、回执丢失和并发恢复，逐单核对写入、结算与撤销副作用。
