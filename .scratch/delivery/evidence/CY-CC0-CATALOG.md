# CY-CC0-CATALOG · 动作音效 CC0 联网检索与目录同步

版本　Optisensus 候选 `4d9b4313b5e71f8d1550c9d6f7c595f08dcfef64`；实现提交 `18111e549`、`20eaa20c4`、`eedff6b8d`，迁移登记 `12ac27ddd`、`4d9b4313b`；中台契约基线 `707b4a71`。未推送、未部署、未连接生产数据库或付费服务，未运行原版。

复跑　`pnpm verify full`（57 个测试文件、483 项通过，迁移自测 22 项、浏览器 4 项）、`pnpm test:behavior`（74 项、816 条）、`pnpm formal`、`ARCH_BASE=a9251ccfa pnpm architecture --fitness`、`pnpm migration:gate CY-CC0-CATALOG`、`cd apps/api && node --test --test-timeout=60000 test/cy-cc0-{catalog,control,repository}.test.mts`、`node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=240000 apps/web/test/cy-cc0-catalog-browser.test.mts`；日志保留在 `.cache/final-integrate/`、`.cache/verify/bf59ff22ef694d58af6a281d0c1a15d0/run.log` 与本目录。

结果　受控目录同步、缓存与幂等、授权撤除回退、独立目录指纹以及离线回归均通过；6 个严格迁移门禁中的 `CY-CC0-CATALOG` 以 71/78 一致、3 项未授权原版回放、4 项待定通过。默认系统 DNS 仍解析到保留网段 `198.18.2.125` 并被正确拒绝；受控真实联调通过在验证进程注入 Cloudflare DoH 返回的 `199.180.155.30` 完成，31 次 HTTP 200、21 页解析、6 个 WAV 经沙箱解码。生产若要自动同步，仍须先具备可返回公网地址的系统 DNS；未将其伪装为默认网络已通过。

## 范围与实现

- 保留 [CY-014](CY-014.md) 的自动、轻柔、关闭、单镜开关、动作时点匹配、配音保护和离线回退；开启才检索，关闭或渲染请求零外联。
- 新目录只接受固定动作词和 OpenGameArt 规范来源，记录页面、作者、唯一 CC0 声明、下载声明、类型、长度和 SHA-256，再按本机沙箱实际解码后发布。非 CC0、混合授权、缺作者、伪造域名、摘要不符、损坏或超限音频均拒绝，零素材、零修订、零成片引用。
- 对外请求经受控 HTTPS 客户端：域名白名单、重定向禁止、DNS 公网校验与地址固定、3 秒连接/8 秒总时限、并发 4、单响应 4 MiB，仅发送固定词，不携带正文、Cookie、账号、地址或费用配置。
- 目录与音频按内容寻址写入 `objects/<sha256>` 和 `manifests/<sha256>.json`；批次发布使用 `bundle_batches` 的 `source=cy-cc0`、`workbench=cy`，新增迁移 `20270101170000_bundle_cc0_source` 仅放宽约束，不改表列。
- 缓存 7 天，瞬时故障 15 分钟重试；活跃同步合并、权限撤除后同轮产物不复活，保留既有成片和账单。

## 首次失败与修复

1. [首次失败节选](CY-CC0-CATALOG/first-failures.txt) 记录：缺少协议实现模块；合法 `cy-cc0/cy` 触发 `bundle_batches_check` `23514`；队列超时；注释/`data-*` 伪装的 CC0 筛选被错误接受；架构新增债务与未使用类型；迁移门禁尚未登记编号。
2. 修正约束迁移、可见筛选解析、超时和依赖拆分后，数据库 8/8、协议与仓库 18/18、API 38/38、Web 3/3、维护性新增债务 0。
3. 真实页面缓存联调先只得到 0 个文件，因为 OpenGameArt 附件以 `application/octet-stream` 返回，且部分页面存在混合授权；改为逐页核对唯一 CC0 与二进制魔数/长度后，缓存复跑 21 页得到 6 个 WAV。详情见 [真实复跑](CY-CC0-CATALOG/opengameart-replay.txt)。
4. 默认生产 DNS 三次均在建立 HTTPS 前被 `address_not_public` 拒绝，未绕过校验；[真实 DNS 记录](CY-CC0-CATALOG/opengameart-live.json) 与零传输回归均保留。

## 业务验收与证据

- [离线完整验收](CY-CC0-CATALOG/README.md)、[修后日志](CY-CC0-CATALOG/passed.txt)、[受控真实同步记录](CY-CC0-CATALOG/opengameart-sync.json) 与 [协议替换样本](CY-CC0-CATALOG/protocol-fixture.json)。
- 受控 DoH 真实联调：`mouse`、`swish`、`interface` 共 21 个页面，4 页 5 个 WAV 入选，另核验 `beep.wav`，共 6 个文件通过 Docker 沙箱解码；目录指纹 `930d76cd85b5906d5532f205473f95005edc1b705d4f8160e341130efa69b455`。第二次 7 天内读取新增请求为 0。
- 正式页覆盖 390、820、1440 与浅/深主题、离线、只读、显式刷新和重开：[390 浅色](CY-CC0-CATALOG/catalog-ready-390-light.png)、[820 浅色](CY-CC0-CATALOG/catalog-ready-820-light.png)、[1440 浅色](CY-CC0-CATALOG/catalog-ready-1440-light.png)、[1440 深色](CY-CC0-CATALOG/catalog-ready-1440-dark.png)、[离线](CY-CC0-CATALOG/catalog-offline-1440-dark.png)、[只读](CY-CC0-CATALOG/catalog-viewer-readonly-1440-light.png)。

## 未决与边界

- 该环境默认 DNS 返回保留地址，生产外站同步依赖部署环境提供公网 DNS；本轮真实同步使用验证进程的受控 DNS 注入，默认限制未放宽。
- 真实抓取核验的是 WAV；MP3 仅由合成协议与魔数测试覆盖。未接真实中台生成任务、未做真实扣费或生产迁移。
- `pnpm migration:gate CY-CC0-CATALOG` 只覆盖登记样例与 4 项浏览器回归，不含原版源码回放；全局仍保留 IC-006、CY-011、JM-005 三项未授权回放与 4 项待定。
