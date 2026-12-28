# SH-ROLES 四角色授权与迁移验收

版本　业务 de6cd406 上的归属扫描 1b5143f4、迁移 c0fae335 和服务端 c1d8a2e6。首轮整合 e0c42797，前端及后续审计修复见下文。QA-UX 单独验收。

复跑　本机隔离 Docker 上下文执行 `pnpm --filter @optisensus/database generate`、`pnpm --filter @optisensus/api... build` 和 `node --test --test-timeout=150000 --test-concurrency=1 infrastructure/database/test/sh-roles.test.mts apps/api/test/sh-roles-http.test.mts`。

结果　迁移预览最初返回 404，数据库夹具将空值传为 JSON null，归属扫描误认 UPDATE OF。已修复三处且保留约束触发器原语法。后端独立树三台工作流及授权回归 32/32，相关入口 28/28，数据库两组各 11/11。整合树重新生成客户端后正式 HTTP 与临时 PostgreSQL 专测 2/2，归属扫描 16/16。未接触生产库。

## 2026-12-28 逐台授权升级

升级前在旧版为每个空间完成预览并确认，空空间也要确认。升级后移除空间角色、旧邀请和预览切换接口。业务 `3846bfc4` 最初会把未确认的授权清空。`2957f81a` 在同一事务中锁定并校验，未确认或空值报 `SH_ROLES_CONFIRMATION_REQUIRED`，失效或跨空间开通报 `SH_ROLES_INVALID_OPENING`。明确撤销留下的空授权表继续保留。临时库回归 66/66，包含升级中断回滚。未迁移生产数据。

工作台列表现在只按每台的 `entitlementId`、`role` 和能力判断权限，不再返回空间级 `scopedRoles` 或 `role`。预算写入 `5d854a8b` 和 `e536c53b` 绑定初始开通号，写入前后校验管理人和目标。旧页不能改新开通的账户，撤权后排队写入返回 403。合成开户夹具 `7570f8eb` 必填开通号，双仓种子 `3411d23d` 仅分配本人本批开通。整合 `e3d4af40` 对中台 `51dd2866` 执行三份 qa-cny-runtime、qa-jm-cny-runtime 和 qa-model-cost-runtime 专测 9/9，供应商与账单为模拟数据。

首次整合回放 `3cbd643066d04084b6449fe4d268afeb` 在另一空间缺少合成成员，随后旧的 owner 样例在三角色表中查找失败。`5cb7fe21` 让两空间都有本台成员，再核对跨项目拒绝。PL-001 任免矩阵用独立平台账号验证最高管理职责，实际执行平台任命和台内分配。单台样例按确认后的日常职责将原所有者与管理员归入台管理员。两种样例均不授予原所有者平台权限，未改黄金样例。

伪造 actorId 的请求原先拒绝但缺少原因，修复后审计记录真实会话主体和 identity_tampering，不记伪造值。正式临时库 HTTP 两项通过。`pnpm migration:gate PL-001` 和全量复验 `9ee5bc62a9ad4e75bb11455b96f6810e` 通过，原版 16 条、新版 74/78，CY-017 至 020 待定。架构 37 项、双仓十份契约、形式检查通过。`9a772339` 移除预算页对旧空间标记的依赖，七个合成判断场景通过，容器三模块拒绝 30 次越权。

以下保留分阶段记录，旧接口和列表样例仅用于升级前核对。

## 同一账号在同一空间

| 范围 | 授权 | 允许 | 拒绝 |
| --- | --- | --- | --- |
| IC | admin | 创作、工作流定义和版本、调整本台已有普通或只读成员 | 其他工作台、任免管理员、全局凭据 |
| CY | member | 创作、已发布工作流运行、单次参数 | 工作流定义、成员与共享配置 |
| JM | viewer | 已授权项目预览和下载 | 创作、运行和修改配置 |
| 另一空间 | 无 | 无 | 列表不可见，直达拒绝 |
| 平台管理员 | platform_admin | 开通、分配角色、维护指定目标的工作流定义 | 未获资源授权的项目列表与个人素材 |

## 升级前的迁移和鉴权接口

先用平台会话 GET `/v1/workspaces/{workspaceId}/roles/preview` 核对成员、开通、前后角色、排除项和失效邀请。原 owner 与 admin 映射到已开通工作台的 admin，member 与 viewer 保持，账号缺失不授权。确认后向同一前缀的 `/activate` 提交 revision。预览后成员变动返回 409 ROLE_STATE_CHANGED。失败整笔回滚，成功后重复调用返回 changed=false。旧邀请不能恢复已撤销权限。

以 `GET /v1/workbench/workbenches` 返回的各台 role、entitlementId、canWrite、canConfigure、canManageMembers 判断权限。已切换空间的 role 为空。平台开通或撤回使用 `/roles/opening`，授撤使用 `/roles/assign`，包含本次开通编号。重开不继承授权。越权管理返回 403。临时库验证最后一名有效平台管理员保护和并发变更。合成账号随专测生成并清理。

旧账号迁移后，个人授权随开通编号读取。完整前端合入后复核了导航、成员管理、旧会话降级及三台创作。独立体验审查另行取证。

## 降级查单和账本保护

验收树 `ea7e5088` 合入 `9445dddb`。同一合成账号在 IC 为管理员，在 CY 为普通用户，在 JM 为只读用户。CY 用户下单后降为只读，首次复现查询模型原单时两笔预留被结算，查询语音原单时额外读取了用量详情。两条路径现都校验原单号，按本次授权决定是否对账。只读查单时九张业务表保持不变，恢复写权限后正常结算。只读提交、流式调用和取消均拒绝。普通用户能为单次请求设置温度 0.8，共享值仍为 0.3。

本机临时 PostgreSQL、正式业务 HTTP、模拟中台。执行 `pnpm --filter @optisensus/api... build` 后运行 `node --test --test-concurrency=1 --test-timeout=140000 apps/api/test/sh-roles-http.test.mts apps/api/test/sh-roles-config-http.test.mts`，5 项通过，含共享图鉴、节点映射和成员名单。随后 `pnpm formal`、`pnpm knip` 通过。独立树的首败日志是 `.cache/sh-roles-effects/red.log` 和 `.cache/sh-roles-effects/red-speech.log`。

## 四角色页面与操作

业务提交 699a888e、dd2f1b35、59c3f16e 分别接入按台授权、平台开通与迁移、工作流配置与运行。326cd909 和 ef704b6a 让有权的管理员同时看到成员姓名和完整编号。账号没有姓名时只显示编号。1ca0b78e 将预览中的旧角色代码改为中文。仅平台管理员能开通、任免、查找账号和管理全局模型。平台维护项目定义时须给出目标空间、工作台和项目编号，无项目授权时不能浏览项目或查看运行记录。

| 实际入口 | 首次发现及复验 | 390px Chromium |
| --- | --- | --- |
| 平台权限管理 → 工作空间 → 迁移预览 | 初版缺少姓名，两台中同一成员的预期两行均未出现。补姓名后仍显示英文角色。新增断言先失败，修复后“所有者 → 工作台管理员”和“成员 → 普通用户”各两行。预览后新增开通会拒绝旧版本，刷新确认才生效 | [浅色](sh-roles/preview-light.png) · [深色](sh-roles/preview-dark.png) |
| 平台权限管理 → 开通与分配 | 原页面缺少平台维护定义入口。已复验按指定项目发布版本、禁止越权读取项目和运行、保护最后管理员、旧邀请失效、关闭后重开无授权继承 | [浅色](sh-roles/platform-light.png) · [深色](sh-roles/platform-dark.png) |
| 工作台 → 成员管理 | 本台管理员可在已授权普通与只读成员间变更角色，撤销后原行消失。长姓名换行，成员列表无邮箱。不能任免管理员、开通或添加外部用户 | [浅色](sh-roles/members-light.png) · [深色](sh-roles/members-dark.png) |

旧页面降权后原先可继续提交共享配置，指定未授权空间也曾回落到其他空间。现在服务端按当前授权拒绝写入，页面刷新权限，针对指定空间拒绝回落。普通用户可使用已发布的配置和单次参数，重新读取的共享映射不变。图鉴业务拒绝仍显示原提示。

使用项目工作区的临时 PostgreSQL、合成账号和模拟平台，执行 `pnpm build:business` 与 `pnpm --dir apps/web exec playwright test -c playwright.config.mts sh-roles --workers=1 --global-timeout=224000 --update-snapshots=none --trace=off`。整合树 5ac47e09 通过 10 项。中文预览单项先红后绿。全量运行 73aa9d35911940069c479e2717dbf612 报测试文件 401 行。fabd7ca4 将迁移准备移入独立夹具，保留全部断言，原范围复跑 0edc8d5807bf4af7870e30408c42dc47 和 10 项浏览器复跑通过。干净树 3f94cf0d 再跑 `pnpm affected --plan && pnpm affected`，全量 305aa56254ab44418ba9f3bf379605b0 通过。

## 普通用户切换后回访

4f532fd5 与 5ac47e09 的 Git 树均为 `fa87c88bae6fb11074715b3a833754bed29641e1`。使用三个独立空间，分别预览并启用逐台角色。从登录开始，重登后在列表与详情核对唯一开通编号、空间角色为空、个人角色为 member、可写、不可配置及不可管理成员。浏览器没有外联或页面异常，六件下载重新核验字节数和 SHA-256。两部合成成片经 FFmpeg 全解码。

- [IC 操作记录](sh-roles/ic-journey.json)覆盖空白画布、改名、双击编辑、导图连线、保存刷新、重登下载原图、导出及回导 ZIP。
- [CY 操作记录](sh-roles/cy-journey.json)覆盖工程创建、图书 PDF、改稿、配音、批准排版、渲染与重登，从图书出片历史下载字幕、工程包和 1080 × 1920、252 帧、8.4 秒的 MP4。
- [JM 操作记录](sh-roles/jm-journey.json)覆盖口播创建、100 元与 600 积分分别保留、编辑、重登、均衡分段、合成片段复核、授权后合成和重登下载。成片 720 × 1280、96 帧、4 秒，无真实视频生成。

以上复验仅覆盖本机授权行为。UI-001 空空间文案差异及完整四角色体验由 [QA-UX](QA-UX.md) 另记，真实服务、付费和生产迁移未执行。

## 审计与管理保护

e873c54b 限定迁移日志字段。预览新增姓名后，首次从正式 HTTP 迁移四名用户、每人三台，12 条成功审计事件带入姓名。修复后这 12 条均保留编号、操作人、工作空间、工作台、开通编号、切换前后角色和结果，均不含姓名、邮箱。重放没有重复迁移事件。另验普通成员与只读成员切换、拒绝记录及日志不含口令或会话。管理员会话无权通过平台角色查看项目列表。

独立临时库禁止删除、停用或降级最后一名有效平台管理员。先任命第二人，再由两人并发撤销自己的管理权限，只有一次成功，另一次 409。重开前端展示保护提示。复跑前述 API 两个文件并加入 `infrastructure/database/test/sh-roles.test.mts`，6 项通过。使用 `DOCKER_CONTEXT=colima-optisensus`，正式 HTTP 夹具创建合成管理员、普通成员、只读成员及另一空间用户，结束后销毁。

## 专项结论

干净复验树 `e873c54bf93c3544fa5b79b838c935eee0730f24`。运行 `pnpm architecture --fitness`，新增债务 0。`pnpm --silent verify full --json` 运行 d5426a3e6ea64b00b3410880f31fbbbb 通过，原版登记回放 16 条，新版 74/78，四个 CY 暂缓编号依旧未纳入。随后重跑上面的角色浏览器命令，10/10 通过。此前 12670096 上的 `pnpm test:containers` 验证三个模块独立读写、拒绝 30 次越权和事务队列，后续未改数据库。SH-ROLES 专项通过。UI-001 的空空间文案和 QA-SHARED 的审批自动刷新与测试重载竞争各自保留，不能据本结论签收 QA-FINAL。

旧版开通后的列表简例取自同账号三台用例的授权组合。平台角色独立核对，以下省略各台项目列表和开通编号。

```json
{
  "scopedRoles": true,
  "role": null,
  "workbenches": [
    {"workbench":"ic","role":"admin","canWrite":true,"canConfigure":true,"canManageMembers":true},
    {"workbench":"cy","role":"member","canWrite":true,"canConfigure":false,"canManageMembers":false},
    {"workbench":"jm","role":"viewer","canWrite":false,"canConfigure":false,"canManageMembers":false}
  ]
}
```

平台复核开通后，以当前开通编号和目标用户编号提交授权。普通成员调整自己的单次温度请求允许，修改同一共享模型拒绝 403。过期预览或沿用上次开通编号的写请求拒绝 409。
