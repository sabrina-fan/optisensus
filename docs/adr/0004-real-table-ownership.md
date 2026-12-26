# ADR 0004　真实表所有权登记与静态边界

- 状态　已采用（阶段 0–1，Route A）
- 日期　2026-12-24
- 负责人　平台工程
- 关联功能和替代的 ADR　SH-006 模板版本与 PostgreSQL 隔离、BASE-004 业务素材库及当前画布持久化基础表；沿用 [ADR 0001](0001-architecture-checks.md) 的架构检查约定，不替代其任何规则

## 现有行为、问题和证据

此前 `tools/dev/ownership.json` 仅为空数组，`tools/dev/ownership.mts` 只作为合成表示例校验：它按目录前缀把 `modules/cy-studio/*`、`modules/jimeng/*` 等文件归属给 owner，只识别 `prisma|db|tx|client` 固定接收者名称，按全局模型名去重，并且 `checkOwnership` 的扫描路径不含 `infrastructure/database/`。因此真实表治理存在以下问题：

- `templateClient`、`businessClient`、`assetsClient`、`transaction`、`transactionClient`、`deps.client` 等真实 Prisma 接收者不会被识别，跨模块直接访问表可以绕过检查。
- auth 与 business 两个 schema 都有 `Invitation` 模型，旧校验把不同 schema 的同名访问名当成重复登记。
- 中央 schema 和迁移位于 `infrastructure/database/prisma/{auth,business}/`，旧扫描不会按真实路径和 schema 域核对，也缺少 schema、迁移建表、运行角色与 `GRANT` 的一致性测试。
- 文件归属只能靠目录前缀推断，无法显式区分普通生产源码与管理员/测试基础设施，容易把 `fixture.mts`、`summary.mts`、`support/` 等动态工具误计入生产访问，或让普通目录越权。
- 中括号委托访问、客户端委托解构和模板字符串动态 SQL 没有明确阻断或边界说明。

阶段 0–1 开始时的审计还发现 `roles.mts` 登记了 20 张表；工作期间工作树出现并发画布持久化改动，`roles.mts`、`business/schema.prisma` 与新增迁移 `20261224070000_canvas_projects` 登记了第 21 张表 `business.canvas_projects` 和 `platform/canvas` / `canvas_app`。本 ADR 与登记按当前工作树如实纳入该表，不回退也不修改 schema、迁移或 `roles.mts`。

## 比较方案及同口径成本、性能、风险

- **Route A：逻辑所有权登记与源码映射（选定）**。保留现有文件位置，在 `tools/dev/ownership.json` 登记真实表、源码归属和显式边界，升级静态扫描和一致性测试。成本集中在工程工具、测试和文档；不改变业务运行路径，风险是静态正则仍有明确列出的盲区，需要持续补反例和回归。
- **Route B：把源码物理搬到 `platform/{auth,identity,project,assets,templates,canvas}` 等目录（未采用）**。能直接复用目录所有权规则，但会牵动 API、数据库包、导入路径、测试和并发中的画布改动，属于大搬家；当前阶段只做治理修正，不改业务架构或功能。

## 选定方案、模块职责、依赖方向和数据归属

采用 Route A。逻辑 owner 最初为 `platform/auth`、`platform/identity`、`platform/project`、`platform/assets`、`platform/templates`、`platform/canvas`，后续接入的功能继续沿用同一登记规则。每张表登记 `owner`、`schema`、`table`、`model`（Prisma 客户端 delegate，对应 `roles.mts` 的 `delegate`）和 `role`；本 ADR 初次实施时为 21 张真实表，截至 2026-12-26 已扩展至 139 张（auth 8 张、business 131 张），当前数量与归属以 `tools/dev/ownership.json`、`roles.mts` 和中央 schema 的一致性测试为准。

`tools/dev/ownership.json` 是三段式对象：

- `tables`：真实表登记且不能为空，唯一键为 `schema.table` 与 `schema.model`；同一访问名可跨 schema 登记，同 schema 重复仍失败；角色不能跨 owner 共享。
- `sources`：每个有表的 owner 显式列出源码文件或目录前缀，不同 owner 映射不得重复或重叠；文件访问归属由映射决定，未映射文件不能访问真实表。
- `boundaries`：显式分离 `admin`（仅 `infrastructure/database/src/` 下的 `bootstrap.mts`、`fixture*.mts`、`summary.mts`、`test-space.mts` 等）与 `test`（仅 `infrastructure/database/support/` 或 `infrastructure/database/test/`）工具边界；边界的类别和路径均须匹配，不得覆盖中央 `prisma/` 或源码映射。

`tools/dev/ownership.mts` 保留对外入口，由实现模块分别负责登记校验/权限 SQL、源码访问扫描和真实表一致性校验：

- 中央 schema/迁移支持根目录 `prisma/`、`migrations/` 及 `infrastructure/database/prisma/<schema>/{schema.prisma,migrations/**/*.sql}`；真实路径按 schema 只允许该域已登记表，跨 schema 引用或建表失败。
- Prisma 检测按已登记 delegate 识别任意接收者，不再依赖固定接收者名称；未登记 delegate 在接收者为客户端风格名称时拒绝。
- 字面量和动态中括号委托、客户端风格接收者解构、模板字符串动态 SQL 和 `$queryRawUnsafe`/`$executeRawUnsafe` 显式阻断；普通类型下标访问不误判。
- SQL 扫描先剔除 SQL 注释，再核对表名；`checkOwnership` 增加 `infrastructure/database/` 扫描范围（排除 generated），保留相对当前工作目录读取 `tools/dev/ownership.json` 以兼容暂存区检查。
- 一致性校验 `validateRealTableRegistry` 核对 `roles.mts`（owner/schema/table/model/delegate/role）、两个 Prisma schema（模型名、`@@map`、`@@schema`）、中央迁移建表与引用、以及每张表的 `GRANT SELECT, INSERT, UPDATE, DELETE ... TO <role>`；未登记真实模型、迁移表、跨域引用、缺失/错误角色、缺少 DML 或超出最小 DML 的授权都会失败，并已纳入 `@optisensus/database` 默认 `test`。

### 明确未覆盖的边界

以下内容没有被静态工具证明，不能视为治理完成：

- `infrastructure/database/src/prisma.mts` 的动态角色计数、`roles.mts` 的映射声明、`fixture*.mts`/`summary.mts`/`test-space.mts` 等显式 admin 边界，以及 `infrastructure/database/support/`、`infrastructure/database/test/` 测试边界文件跳过访问扫描；边界扩大须经评审和反例验证。
- Better Auth 内部适配器的动态表访问不具固定 delegate 调用形态，静态扫描不可见；依赖数据库角色授权和隔离测试补充。
- 非常量中括号键、非客户端风格接收者访问未登记 delegate、解构别名再转交、间接包装/延迟调用、字符串拼接 SQL、注释与复杂 SQL 的正则误判；字面量中括号、解构和模板字符串动态 SQL 仅为已阻断的子集。
- 同 schema 不同访问名、跨 schema 同名 delegate 时，静态扫描按源码 owner 和 delegate 名核对，无法证明运行时传入的是哪个客户端实例。
- 静态登记不改变 PostgreSQL 实际授权；`pnpm test:containers` 仍使用合成表/角色，数据库测试使用测试账号与真实迁移授权，均不替代真实服务端入口集成验收。

## 受影响调用方、契约迁移与兼容期

- `tools/dev/quality.mts`、`tools/dev/architecture.mts` 通过既有 `checkOwnership` 接口自动使用新登记和真实边界，无需改动调用方。
- `tools/dev/containers.mts` / `tools/dev/ownership-probe.mts` 继续使用 `permissions`，仅受登记校验增强（同 schema 模型冲突、跨 schema 允许）影响。
- `tools/dev/ownership.test.mts` 增加任意接收者、中括号/解构/动态 SQL、中央真实路径、跨 schema 同名 delegate、源码映射与边界正反例；新增 `infrastructure/database/test/ownership-registry.test.mts` 核对真实表、schema、迁移和授权。
- `tools/dev/README.md` 与 `docs/Optisensus.md` 当前工程治理缺口段同步更新。登记文件从旧空数组变为对象格式，属于工程工具内部格式调整，无外部 API 兼容期。

## 验证命令、失败反例、通过证据和未覆盖范围

验证命令：

```sh
node node_modules/vitest/vitest.mjs run tools/dev/ownership.test.mts
node --test infrastructure/database/test/ownership-registry.test.mts
pnpm check
pnpm architecture --fitness
node node_modules/oxfmt/bin/oxfmt --check tools/dev/ownership.mts tools/dev/ownership-registry.mts tools/dev/ownership-scan.mts tools/dev/ownership-evidence.mts tools/dev/ownership.test.mts infrastructure/database/test/ownership-registry.test.mts tools/dev/ownership.json
pnpm --filter @optisensus/database test
```

首败证据（实现前运行 ownership vitest，6 failed / 5 passed）：任意接收者未阻断、中括号/解构/动态 SQL 未阻断、真实 `infrastructure/database/prisma/business/schema.prisma` 被误判无权、跨 schema 同名 `invitation` 被误报重复、源码映射文件被目录规则误判、`validateRegistry` 尚未实现。实现后通过证据（2026-12-24 本机）：`ownership.test.mts` 11/11 通过；`pnpm --filter @optisensus/database test` 19/19 通过，其中 `ownership-registry.test.mts` 3/3 核对未登记真实表、幽灵 Prisma 模型、幽灵迁移表、缺失/错误/超出最小 DML 的 `GRANT` 和 `roles.mts` 漂移；`pnpm check` 通过（JS/TS 396、Python 10、TS 7.0.2）；`pnpm architecture --fitness` 通过（6 个套件、27 个测试，`newDebt: 0`，可维护性提醒 0，新增重复率 0.00%）；Oxfmt 与 Oxlint `--type-aware --deny-warnings` 检查变更文件通过。治理提交本身不修改 schema、迁移或 `roles.mts`；当时的通过证据按 IC-001 提交后的 21 张真实表核对，后续新增表由当前一致性测试继续覆盖。

## 回滚步骤与复核条件

回滚时需同时恢复旧版 `tools/dev/ownership.mts`、旧空数组 `tools/dev/ownership.json` 与 `tools/dev/ownership.test.mts`，删除新增的 `tools/dev/ownership-{registry,scan,evidence}.mts` 和 `infrastructure/database/test/ownership-registry.test.mts`，并回退数据库包测试脚本、README、`docs/Optisensus.md`、待办与 ADR。治理方案未修改 schema、迁移、`roles.mts` 或数据库授权，无需数据库回滚。若未来引入类型感知/AST 检查、Route B 物理搬迁，或关键边界（Better Auth、动态 SQL、别名解构、管理员/测试边界）发生变化，应重新评审本 ADR 并补正反例；任何放宽边界、放宽校验或扩大登记范围都需说明依据。
