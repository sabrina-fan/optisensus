# 02 · BASE-002 · 重建隔离的测试库

**What to build:** 从空库迁移并读回本仓合成记录，验证越界读写失败。

**Blocked by:** BASE-001

**Status:** ready-for-agent

**执行状态**　未开工，待授权。对应 PL-001、MP-001 的取帧前置范围。见[依赖和验收记录](../ticket-plan.md)。

## 两仓交付

- Optisensus 为 Better Auth 和业务分别配置 PostgreSQL schema、账号和迁移。业务模块通过归属模块访问数据。
- tc-agent-runtime 独立测试库或独立 schema 与角色，仅维护中台迁移，禁止访问业务和 SCRM 数据。

## 验收标准

- [ ] 空库迁移、生成 Prisma 客户端、TS7 检查并启动。重复执行迁移无重复数据。
- [ ] 用运行时角色实际测试跨域读写和建表被拒，迁移角色不进入应用。
- [ ] 仅重建指定测试空间，另一批同名记录的数量与摘要不变。误指非测试库时拒绝执行。

## 基线准备提示词

```text
/tdd 只读核对 .scratch/foundation/issues/02-database.md，对照两仓现状，列出本票公开入口、合成输入、预期、副作用、依赖和缺口。只回复，不改文件、不运行服务、不派发。
```
