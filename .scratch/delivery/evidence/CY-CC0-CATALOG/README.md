# CY-CC0-CATALOG 验收

基线 `d287e239`，本票独占文件见 [files.txt](files.txt)。验收用临时 PostgreSQL、合成音频、严格协议替身与 Chromium。未连接真实外站、生产或付费服务，未运行原版。

## 运行边界

- 默认关闭。授权后，服务端设置 `OPTISENSUS_CY_CC0_CATALOG_ENABLED=true`、`OPTISENSUS_CY_CC0_MODE=live`，为 `OPTISENSUS_BUNDLE_ROOT` 和 `OPTISENSUS_CY_CC0_CACHE_ROOT` 分别提供受控可写绝对路径。保持普通用户无法写入这两个目录。默认后台同步，可用 `OPTISENSUS_CY_CC0_AUTO_SYNC=false` 限定为显式刷新。
- 只从固定 HTTPS 来源获取三个动作词的筛选结果、规范来源页及音频。校验所有 DNS 应答，固定公网地址并验证原域名 TLS，禁重定向和压缩。连接 3 秒、单请求总时限 8 秒、并发上限 4、单响应 4 MiB、单轮留存音频 64 MiB。按出片解码器的 5 秒上限验证音频。
- 按页面及文件 URL 生成素材标识，按素材和字节摘要生成版本标识。授权、作者、摘要、内部版本和范围保存在批次报告。验证来源声明的大小和 SHA-256，缺少声明时本地计算后复核对象。无第三方签名保证。
- 查询默认缓存 7 天，瞬时故障 15 分钟后重试，复用仍在架的审核条目，明确撤权时清退。成片请求不外联。并发同步合并在单个 API 进程内，跨实例靠批次唯一约束防重复发布。
- 测试必须在 `NODE_ENV=test` 启用 `fixture` 并指定绝对路径 `OPTISENSUS_CY_CC0_FIXTURE_FILE`。见 [合成请求与授权样本](protocol-fixture.json)，实际验证只使用合成数据。

## 结果与复跑

[首次失败节选](first-failures.txt) 与 [修后日志](passed.txt) 均来自本工作树。原始日志位于工作树 `.cache/cy-cc0/`。pstack 用于行为、边界、幂等、根因、实证与验收，verify-optisensus 用于迁移及回归，impeccable 用于 Web 实页与双主题校验。

- 仅移出本票新增迁移后，在临时库运行 `cd infrastructure/database && node --test --test-timeout=180000 test/database.test.mts`，合法 cy-cc0/cy 触发旧约束 23514。应用单条 ALTER 后复跑 8/8。保留同名 ic、cy、jm 与 tutorial/ic，拒绝错配、未知来源与重复活跃批次。完整数据库套件及 `pnpm test:containers` 通过。
- 协议、并发及仓库 18 项，API 与导入 38 项，Web 3 项。覆盖伪造授权、错误域名、摘要不符、损坏音频、队列名额转交、超时、限速与撤权同轮、合并刷新、历史成片保留及权限撤销。浏览器回归曾因旧 cc0Preview 被关闭状态遮蔽而失败，已恢复旧入口并复测。
- 实页截图为 catalog-ready 系列的 390、820、1440 双主题、完整页面以及离线和只读两种状态。测试重跑输出至 `.cache/cy-cc0/screenshots/`。
- `pnpm migration:gate CY-014` 的 10 个已登记样例匹配，未回放原版。`pnpm migration:gate CY-CC0-CATALOG` 因无此编号阻断。严格验收仍需主线程登记本票，独立补做授权后的 OpenGameArt 筛选、页面结构、附件与授权核验，记录脱敏请求与真实回退证据。

## 主线程登记

登记 GET creation 的 soundCatalog 字段、POST `/v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books/:bookId/creation/sound-catalog/refresh` 和写权限、同步状态、浏览器覆盖及迁移编号。共享业务 API 客户端、coverage、正式索引、根依赖和锁文件未改。包内测试命令只追加本票测试。
