# ADR 0006　四角色逐台授权唯一模型与正式页归位

- 状态：已采纳
- 日期：2026-12-27
- 负责人：QA-UX 整改线程
- 关联功能：SH-ROLES、QA-UX、IC-010、UI-001、UI-002
- 替代：SH-ROLES 中保留旧空间角色与迁移预览的过渡方案

## 现有行为与问题

SH-ROLES 引入了逐工作台授权，但为兼容旧数据同时保留了空间级 `owner / admin / member / viewer`、旧空间创建、邀请、成员改角色、开通/撤销开通接口，以及 `/roles/preview`、`/roles/activate` 迁移预览。前端也保留“迁移预览”、旧角色标签和 `/workbench/admin` 管理后台。QA-UX 实测确认：

1. 新建的逐台授权空间之外，平台权限页仍展示“迁移预览”，与用户已确认的“旧角色彻底删除、系统从一开始就是四角色”冲突。
2. 工作台详情页仍渲染独立的“项目工具”区，与确认稿 `598d2f2a` 及 QA-UX 原则 3 冲突。
3. 普通用户首页暴露“连接诊断”并返回误导性的“无权访问该工作台”。
4. `/admin/bundles` 只校验登录，普通用户可直达管理页壳；返回链接指向旧 `/workbench/admin`。
5. `/ic-010/assistant-lab` 已作为正式用户的画布助手实验入口，但文案仍写“本页仅用于 IC-010 本机验收”“临时 PostgreSQL”“本机模拟”“合成画布”，且未使用统一工作台外壳。
6. UI-001 空态基线仍是旧提示文案。
7. 普通用户在新空间运行已发布工作流时命中 `BUDGET_ACCOUNT_MISSING`，需要确认是夹具缺口还是新授权空间未完成预算账户初始化。

## 决策

### 1. 只保留四角色逐台授权

- 角色只有平台管理员、工作台管理员、普通用户、只读用户。平台管理员是账号级平台身份；工作台管理员、普通用户、只读用户是某个工作台开通项上的个人授权。
- 删除空间级旧角色 `owner` 及旧空间角色 `admin / member / viewer` 的运行时含义。空间成员关系只保存按开通项 ID 索引的个人授权（`workbenchRoles`）。
- 删除旧空间创建、邀请、旧成员改角色/移除、旧开通/撤销开通接口及 `/roles/preview`、`/roles/activate` 迁移预览/切换接口和页面。平台管理员通过 `/v1/admin/role-spaces` 新建空间，通过 `/roles/opening` 开通工作台，通过 `/roles/assign` 按邮箱或用户 ID 逐台授权。
- 工作台管理员只能维护本台普通用户和只读用户；平台管理员可维护三台授权。最后一名有效平台管理员继续由数据库与接口共同保护。
- 系统尚未投入实际使用，因此不保留旧角色到新角色的运行时映射或迁移入口。新增数据库迁移删除旧列、旧约束和旧邀请表；历史迁移文件保留为审计记录，不再被产品代码读取。

### 2. 取消独立“项目工具”区并归位

- 工作台详情页不再渲染 `StudioTools` / “项目工具”区。
- 作品交付/归档进入各台导出与历史入口：IC 画布编辑器“交付归档”，CY 工程/历史成片与导出面板，JM 历史与导出区域。
- CY 风格图鉴进入 CY 风格与参考入口；IC 提示词库、个人素材保留在画布编辑器内；离线草稿进入保存状态与异常恢复入口。
- CY 编辑器顶部弹出菜单改名为“项目导航”，只作为项目内页面导航，不承载独立工具区语义；保留全部既有页面入口。

### 3. 普通用户界面只展示可用能力

- 隐藏无权访问的管理入口与底层连接诊断。`ConnectionDiagnostics` 仅平台管理员可见；普通用户不渲染探针按钮，也不出现“无权访问该工作台”的诊断文案。
- `/admin/bundles` 增加服务端平台管理员校验；非平台管理员重定向到 `/workbench`，管理页返回链接改为 `/admin/roles`。
- 对有权但暂时不可用的创作功能保留入口和原因，不把技术错误暴露为权限错误。

### 4. 画布助手实验入口按正式入口呈现

- `/ic-010/assistant-lab` 保留为 IC“工作空间与设置 → 画布助手”打开的正式实验入口，继续调用真实业务接口和真实画布数据，不降级为测试页。
- 页面使用统一工作台外壳与设计语言，明确标注“实验功能”，删除“本页仅用于 IC-010 本机验收”“临时 PostgreSQL”“本机模拟”“合成画布”等测试环境文案。新建画布沿用真实画布创建接口，入口不提供假数据或隔离沙箱。

### 5. 工作流与预算账户

- 普通用户运行已发布工作流前，服务端按其平台预算账户规则初始化/校验账户；新授权空间和夹具使用同一路径，不因“新授权方式”漏建预算账户。
- 单次运行参数只影响本次任务，不覆盖共享默认参数。

### 6. UI-001 空态基线

- 空空间提示改为面向用户的“请联系平台管理员分配工作台权限。”后，更新 UI-001 四张空态视觉基线并保留旧基线差异证据于 QA 缓存目录。

## 比较方案

- 保留旧接口但隐藏 UI：旧角色仍能通过接口读写，无法满足“彻底删除”，且继续产生双套权限语义，否决。
- 只改前端文案：服务端仍接受 `owner` 和旧迁移接口，越权面与数据语义仍混乱，否决。
- 引入兼容期双模型：系统尚未使用，没有真实旧数据需要兼容，增加测试与审计成本，否决。

## 模块职责与依赖方向

- `apps/api/src/access-policy.ts`：仅定义三种工作台个人角色与四角色文案；平台管理员仍由账号 `role` 判断。
- `apps/api/src/access-records.ts` / `access-store.ts`：成员记录只保存 `workbenchRoles` 授权表；空间记录只保留标识与名称。
- `apps/api/src/access-roles.ts` / `access-roles.controller.ts`：仅保留空间列表、新建空间、开通/关闭工作台、逐台授权读取与写入。
- `apps/api/src/access-role-scopes.ts` / `workbench-access.service.ts`：所有工作台请求都按开通项解析个人角色，不再有 legacy 分支。
- `apps/web/lib/workbench-model.ts` / `workbench-access.ts`：前端只解析逐台授权响应；无空间级角色字段。
- 数据库迁移只删除旧角色结构，不改变项目、素材、任务、用量与历史归属。

## 受影响调用方与契约

- 删除接口：`POST /v1/admin/workspaces`、`POST /v1/workspaces/:id/invitations`、`GET /v1/invitations`、`POST /v1/invitations/:id/accept`、`PATCH/DELETE /v1/workspaces/:id/members/:userId`、`POST /v1/workspaces/:id/entitlements`、`DELETE /v1/workspaces/:id/entitlements/:workbench`、`GET /v1/workspaces/:id/roles/preview`、`POST /v1/workspaces/:id/roles/activate`、`GET /v1/workspaces/:id`。
- 保留并统一：`GET /v1/admin/role-spaces`、`POST /v1/admin/role-spaces`、`POST /v1/admin/role-spaces/lookup`、`GET /v1/workspaces/:id/roles`、`POST /v1/workspaces/:id/roles/opening`、`POST /v1/workspaces/:id/roles/assign`。
- 列表响应不再包含空间级 `role` 与 `scopedRoles`；工作台条目始终包含 `role`、`entitlementId`、`canConfigure`、`canManageMembers`。
- 测试辅助函数保留原有调用形状，但内部改用新接口；旧角色专项测试改写为新模型的拒绝与边界断言。

## 验证与证据

- 单元/集成：`pnpm --filter @optisensus/database test`、`pnpm --filter @optisensus/api test` 相关权限测试、`pnpm --filter @optisensus/web test` 相关路由测试。
- 新建空间与逐台授权：`/v1/admin/role-spaces` 新建空间后，按 `/v1/workspaces/:id/roles/opening` 开通、`/roles/assign` 逐台授权；数据库测试确认空库迁移后的 `workbench_roles` 约束只接受 `admin / member / viewer` 与有效开通 ID。新库升级验证确认迁移完成后仍可写入新的逐台授权记录。
- 已有逐台授权数据升级：在旧 `20270101020000_sh_roles` 结构上预置既有逐台授权、旧空间角色成员和 pending 邀请后应用 `20270101030000_four_role_scoped_only`，既有的 `workbench_roles` 授权映射原样保留；旧空间角色成员行的 `workbench_roles` 被清空为 `{}`，不再继承任何权限；`business.invitations` 表及其中未决邀请被删除，升级后不存在待接受或待迁移邀请。验证脚本：`.cache/qa-ux-1228/verify-four-role-migration.mts`。
- 最后平台管理员保护：数据库触发器拒绝删除、封禁或将最后一名 `platform_admin` 降级为普通用户；认证服务与 API 同时拒绝撤销最后一名平台管理员，返回 `LAST_PLATFORM_ADMIN`，并继续拒绝普通用户获得平台管理员权限。
- 浏览器：SH-ROLES、权限、工作流、助手、UI-001 视觉基线。
- 失败反例：旧接口必须 404/不可达；旧角色字符串不得出现在角色模型与响应中；普通用户直达 `/admin/bundles` 必须被重定向；普通用户首页不得出现连接诊断；工作台详情不得出现“项目工具”；助手页不得出现测试环境文案。
- 通过证据保存在 `.cache/qa-ux-1228/`，最终复验另记。

## 回滚与复核

- 回滚需同时回退产品代码与数据库迁移，并恢复旧接口契约；因系统未使用，不提供旧角色运行时降级开关。
- 复核条件：任何新增权限入口若引入空间级角色、旧角色兼容分支或独立“项目工具”区，必须先更新本 ADR 并补充权限与视觉回归。
