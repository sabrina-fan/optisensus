# SH-ROLES 四角色授权阶段记录

版本　业务 de6cd406 上的归属扫描 1b5143f4、迁移 c0fae335 和服务端 c1d8a2e6。验收树 e0c42797。正式前端及 QA-UX 待复验。

复跑　本机隔离 Docker 上下文执行 `pnpm --filter @optisensus/database generate`、`pnpm --filter @optisensus/api... build` 和 `node --test --test-timeout=150000 --test-concurrency=1 infrastructure/database/test/sh-roles.test.mts apps/api/test/sh-roles-http.test.mts`。

结果　迁移预览最初返回 404，数据库夹具将空值传为 JSON null，归属扫描误认 UPDATE OF。已修复三处且保留约束触发器原语法。后端独立树三台工作流及授权回归 32/32，相关入口 28/28，数据库两组各 11/11。整合树重新生成客户端后正式 HTTP 与临时 PostgreSQL 专测 2/2，归属扫描 16/16。未接触生产库。

## 同一账号在同一空间

| 范围 | 授权 | 允许 | 拒绝 |
| --- | --- | --- | --- |
| IC | admin | 创作、工作流定义和版本、调整本台已有普通或只读成员 | 其他工作台、任免管理员、全局凭据 |
| CY | member | 创作、已发布工作流运行、单次参数 | 工作流定义、成员与共享配置 |
| JM | viewer | 已授权项目预览和下载 | 创作、运行和修改配置 |
| 另一空间 | 无 | 无 | 列表不可见，直达拒绝 |
| 平台管理员 | platform_admin | 开通、分配角色、维护指定目标的工作流定义 | 未获资源授权的项目列表与个人素材 |

## 迁移和鉴权接口

先用平台会话 GET `/v1/workspaces/{workspaceId}/roles/preview` 核对成员、开通、前后角色、排除项和失效邀请。原 owner 与 admin 映射到已开通工作台的 admin，member 与 viewer 保持，账号缺失不授权。确认后向同一前缀的 `/activate` 提交 revision。预览后成员变动返回 409 ROLE_STATE_CHANGED。失败整笔回滚，成功后重复调用返回 changed=false。旧邀请不能恢复已撤销权限。

以 `GET /v1/workbench/workbenches` 返回的各台 role、entitlementId、canWrite、canConfigure、canManageMembers 判断权限。已切换空间的 role 为空。平台开通或撤回使用 `/roles/opening`，授撤使用 `/roles/assign`，包含本次开通编号。重开不继承授权。越权管理返回 403。临时库验证最后一名有效平台管理员保护和并发变更。合成账号随专测生成并清理。

待复验正式导航和管理操作、旧会话降级、三台创作闭环及视觉交互。QA-UX 以完整前端合入后的版本重新取证。

## 降级查单和账本保护

验收树 `ea7e5088` 合入 `9445dddb`。同一合成账号在 IC 为管理员，在 CY 为普通用户，在 JM 为只读用户。CY 用户下单后降为只读，首次复现查询模型原单时两笔预留被结算，查询语音原单时额外读取了用量详情。两条路径现都校验原单号，按本次授权决定是否对账。只读查单时九张业务表保持不变，恢复写权限后正常结算。只读提交、流式调用和取消均拒绝。普通用户能为单次请求设置温度 0.8，共享值仍为 0.3。

本机临时 PostgreSQL、正式业务 HTTP、模拟中台。执行 `pnpm --filter @optisensus/api... build` 后运行 `node --test --test-concurrency=1 --test-timeout=140000 apps/api/test/sh-roles-http.test.mts apps/api/test/sh-roles-config-http.test.mts`，5 项通过，含共享图鉴、节点映射和成员名单。随后 `pnpm formal`、`pnpm knip` 通过。独立树的首败日志是 `.cache/sh-roles-effects/red.log` 和 `.cache/sh-roles-effects/red-speech.log`。
