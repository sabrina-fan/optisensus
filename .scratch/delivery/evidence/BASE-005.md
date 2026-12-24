# BASE-005 · 对象授权、素材版本与引用保护

版本　Optisensus 实施提交 `3a2f68e`，契约门禁与签收见后续本地提交。tc-agent-runtime 实施提交 `32f946fd`，契约字节保护见后续本地提交。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、NestJS 12.3.2、Fastify 5.12.7、Prisma 7.10.1，使用本机文件系统模拟对象存储、临时 PostgreSQL 容器与合成账号。未连接真实 COS、生产数据库、远端中台或付费任务。

复跑　Optisensus 执行 `pnpm check`、`pnpm architecture --fitness`、`pnpm --filter @optisensus/database test`、`pnpm --filter @optisensus/api test`、`pnpm exec vitest run tools/dev/checks.test.mts`、`pnpm contract:compare` 与 `python3 -B docs/check.py`。tc-agent-runtime 执行 `pnpm --filter @tongchong/platform-db test`、`pnpm --filter @tongchong/platform-api test`、`pnpm --filter @tongchong/platform-api build`、`node platform/scripts/verify.mjs` 与 `node --test platform/scripts/boundary.test.mjs`。两仓均执行 `git diff --check`。

结果　Optisensus 工作区检查通过，JS/TS 396 个、Python 10 个，TS 7.0.2 干净。架构门禁 6 个套件 27 项全部通过，`newDebt=0`、可维护性提醒 0、新增重复率 0.00%。数据库测试 19/19、业务 API 测试 78/78、契约门禁测试 7/7 通过。tc-agent-runtime 平台数据库测试 45/45、平台 API 测试 104/104、构建、平台验证 10/10 与边界测试 9/9 全部通过。MP-002、MP-003、MP-003-v2 两仓契约版本和 SHA-256 一致。

## 验收覆盖

- 上传与版本。合成文件按固定分片上传，上传授权过期后续签同一上传会话，保留下来的分片可继续续传。重复完成只登记一个不可变版本，大小、版本号与 SHA-256 均可读回。相同内容复用最终对象但生成独立 `versionId`，同名异内容生成新版本且旧引用继续指向旧版本。
- 授权与读取。ReadGrant 支持完整读取、单段 HTTP Range 与不可满足范围拒绝，WriteGrant 限定内容类型、最大字节数和 PUT。错误对象、错误操作、篡改签名、过期授权、缺失 scope、跨命名空间和过期续签均被拒绝。续签保持对象不变，预览授权族总寿命不超过 60 秒。
- 引用与替换。业务端先用稳定持有者编号登记持有，再发布或替换引用。未授权候选、未登记版本或摘要、离线待确认引用和已进入待删除流程的候选均不会覆盖旧引用。替换失败按同一持有者编号补偿释放新引用，原引用和原对象保持可读。
- 清理与故障。复制成功但登记失败保留待补偿状态，宽限期和清理期间不会误删。并发持有登记与清理标记串行互斥。只有临时对象在没有持有、保留期和宽限期均满足时才进入 `pending_delete` 并最终删除，原片、正式结果、未知文件和共享对象的其他有效版本均保留。
- 工作台关闭与只读边界。关闭一个工作台不会释放平台持有，其他工作台及其引用保持完好。viewer 可发现和读取已开通工作台的素材，但上传、替换和删除返回 403。拒绝响应不泄露命名空间、版本 ID、摘要、文件名或内部对象键。
- 断网恢复。离线补登遇到对象已待删除时返回 `REFERENCE_NEEDS_RESELECT`，引用明确进入 `needs_reselect`，不能发布或派发依赖任务。恢复连通后可按原持有者编号幂等补登，业务提交失败时可通过 Outbox 对账补偿。

## 首败与修复

1. 中台实施提交 `32f946fd` 的全局格式化顺带改写了 MP-003 两份 OpenAPI JSON 的空白，语义未变但固定 SHA-256 漂移。将 `platform/contracts/**/openapi.json` 加入 `.oxfmtrc.json` 忽略项，恢复两份契约的已锁定字节，避免版本化契约再次被格式化器改写。
2. 初版跨仓契约比较器只覆盖 MP-003。为 MP-002 增加消费端 `pin.json`、契约布局映射和摘要校验，并把 MP-002、MP-003、MP-003-v2 全部纳入 `pnpm contract:compare`。隔离测试夹具补齐 MP-002 的消费端和提供方独立副本后 7/7 通过。
3. 首次 Optisensus 业务 API 类型检查与初版联调曾暴露错误映射和场景夹具隔离问题，完成后端代码和合成夹具调整并全量复跑通过。

## 缺口与边界

本票只验证本机文件系统模拟对象存储与临时 PostgreSQL。模拟结果不能证明真实腾讯云 COS 的预签名、CORS、限流、跨域网络、多区域一致性或生产 IAM 行为。未连接远端中台服务器，也未覆盖多机网络分区、主从故障转移和生产连接池压力。真实 COS 与跨机联调由 ENG-ENV 与后续双仓集成验收覆盖。

本票为后端 API、数据库与存储链路改动，没有新增网页入口，因此无法提供页面截图，验证结果以上述命令输出与测试覆盖为准。
