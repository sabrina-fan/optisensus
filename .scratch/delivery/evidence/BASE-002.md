# BASE-002 · 重建隔离的测试库

版本　Optisensus 基于 10b662e 的工作树，tc-agent-runtime 基于 1fc4e7be 的工作树。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Prisma 7.10.1、PostgreSQL 使用本机临时容器。仅使用合成账号和记录。

复跑　Optisensus 执行 `rtk pnpm verify`、`rtk proxy pnpm --filter @optisensus/database typecheck` 与 `rtk proxy pnpm --filter @optisensus/database test`。tc-agent-runtime 执行 `rtk proxy pnpm --filter @tongchong/platform-db typecheck` 与 `rtk proxy pnpm --filter @tongchong/platform-db test`。

结果　Optisensus 数据库 12 项测试全部通过，tc-agent-runtime 数据库 6 个测试文件共 45 项测试全部通过。两仓 Prisma 客户端生成与 TS7 类型检查均通过，Optisensus 全量 `pnpm verify` 通过。所有迁移、角色边界、隔离重建与越界访问验证都在临时本地 PostgreSQL 测试空间完成，未连接生产数据库。

## Optisensus 数据库

- 建立 `auth` 与 `business` 两套 Prisma schema、迁移和生成客户端，分别由 `auth_app`、`identity_app`、`project_app`、`assets_app` 运行时角色访问，迁移只接受两个迁移角色。
- 空库迁移后能读回 14 条合成记录，重复迁移返回无待应用迁移且数据量、表摘要不变。启动入口以运行时角色读回记录。
- 运行时配置拒绝迁移账号、错配模块角色、错误 schema 和非 PostgreSQL 连接串，也不读取迁移变量。运行时角色跨域或跨模块读写与建表被拒绝，迁移角色不能进入应用。
- 重建只作用于带测试前缀与测试标记的指定测试空间，另一测试库的同名记录数量与摘要保持不变。误指非测试库或缺少测试标记时拒绝执行且原数据不变。存在跨 schema 视图或外键依赖时拒绝重建并保留数据。

## tc-agent-runtime 数据库

- 中台数据库独立配置运行时连接、迁移连接和专用测试迁移连接。运行时服务只读取运行时连接，忽略迁移变量，迁移角色不能进入应用。
- 空库迁移、生成 Prisma 客户端并启动运行时服务通过，重复迁移无重复数据。运行时角色可以读写本域记录，跨平台域、业务域与 SCRM 的读写、建表和迁移表访问均被拒绝。
- 重建只修改指定测试空间，另一测试库同名表的数量与摘要保持不变。存在跨域视图或外键依赖时拒绝重建并保留原记录和迁移元数据。误指非测试库或缺少测试标记时拒绝重建且不改动数据。
- 记录摘要按记录键稳定排序后计算 SHA-256，与输入顺序无关。本地 Docker 选择只接受已确认的 `colima-optisensus` Unicode 套接字上下文，并剥离可能覆盖它的外部 Docker 环境变量。

## 首败与修复

Optisensus 首测先是数据库入口与 `batchRows` 导出缺失，随后双容器集成发现 `auth_migrator` 持有 8 张表，以及测试空间重建 SQL 中 `text || "char"` 运算符不唯一。修复角色边界、重建查询与导出后，12 项测试全部通过。全量验证首次因数据库 Prisma 配置未被 `knip` 识别而失败，随后在 `knip.json` 登记两套真实 Prisma 配置入口并移除未使用导出，`pnpm knip` 与全量 `pnpm verify` 通过。中台数据库最终复跑通过 `prisma generate`、`tsc --noEmit`、构建和 45 项 Vitest。生成客户端、`dist/` 与 `node_modules/` 均未纳入提交。

## 边界与回退

本票只验证两仓各自的测试数据库、角色隔离和测试空间重建。未部署中台数据库，未验证真实生产凭据、业务数据迁移、跨仓联调或 SCRM 运行库。回退时删除两仓数据库包、恢复工作区清单与锁文件即可，临时容器和测试空间随测试结束清理。
