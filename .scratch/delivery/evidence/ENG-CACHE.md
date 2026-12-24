# ENG-CACHE · 【平台新增】执行节点只读缓存

版本　Optisensus 工作树基于 `d1b3025`、tc-agent-runtime 工作树基于 `51af6469` 完成本票，按要求仅保留本地未提交改动，未推送、未部署、未创建 PR 或派发子线程。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Vitest 4.1.12、NestJS/Fastify 平台 API、Prisma 7.10.1、临时 PostgreSQL 容器。仅使用合成内容、临时目录、本机模拟对象存储与临时数据库；未连接真实 COS、真实模型、付费任务、生产环境，`references/` 全程只读。

集成复验　本票已合入双仓 `feature/sunwentong`。合并后 Optisensus JS/TS 1243 个、Python 10 个，存储驱动 18/18、根测试 143/143、架构适应度 27/27、`newDebt=0`、文档检查通过；tc-agent-runtime 平台 API 146/146、媒体 Worker 58/58、平台数据库 45/45、类型检查与双服务构建通过。仍未推送、未部署、未创建 PR。

复跑　在 `/Users/tongchong/Desktop/worktrees/optisensus/eng-cache` 执行 `pnpm --filter @optisensus/storage-driver typecheck`、`pnpm --filter @optisensus/storage-driver test`、`pnpm check`、`pnpm test`、`pnpm architecture --fitness`、`pnpm exec knip --workspace packages/storage-driver`、`pnpm exec knip`、`UV_OFFLINE=1 pnpm verify`、`python3 -B docs/check.py` 与 `git diff --check`。在 `/Users/tongchong/Desktop/worktrees/tc-agent-runtime/eng-cache` 执行 `pnpm exec tsc --noEmit -p platform/tsconfig.json`、`pnpm --filter @tongchong/platform-api typecheck`、`pnpm --filter @tongchong/platform-media-worker typecheck`、`pnpm --filter @tongchong/platform-api test`、`pnpm --filter @tongchong/platform-media-worker test`、`pnpm --filter @tongchong/platform-db test`、`pnpm --filter @tongchong/platform-api build`、`pnpm --filter @tongchong/platform-media-worker build`、`pnpm exec oxlint --type-aware`（改动文件）、`pnpm exec oxfmt --check`（改动文件）、`node --test platform/scripts/boundary.test.mjs platform/scripts/write-release.test.mjs`、`node platform/scripts/verify.mjs`、`node scripts/check-core-imports.ts` 与 `git diff --check`。

结果　Optisensus `@optisensus/storage-driver` 类型检查通过，行为与故障测试 18/18 通过；`pnpm check` 通过（JS/TS 1005 个文件、Python 10 个文件，TS 7.0.2）；根测试组 `pnpm test` 通过（契约检查 2 项任务成功、根 Vitest 16 个文件 108/108、媒体预览 3/3、Python 22/22）；`pnpm architecture --fitness` 6 个套件 27/27 通过、`newDebt=0`、可维护性提醒 0、重复片段对 388、新增重复率 3.75%（仅为建议值提示）；`knip --workspace packages/storage-driver` 为 0 告警，完整 `pnpm knip` 的 15 条值导出与 75 条类型导出均在未改动模块（`apps/api`、`packages/extensions`），`pnpm verify` 因此在该既有 Knip 阶段阻断；`git diff --check` 无输出。`python3 -B docs/check.py` 通过（143 项归属唯一、104 张工单、18 批、78 个编号、66 个功能编号、12 项后端能力）。tc-agent-runtime 平台根与包类型检查、平台 API 与媒体 Worker 构建均通过；平台 API 17 个文件 138/138 通过（含新增渲染膨胀系数预留集成场景）、媒体 Worker 7 个文件 58/58 通过、平台数据库 6 个文件 45/45 通过；静态边界与发布元数据测试 14/14、`platform/scripts/verify.mjs` 10/10 通过；改动文件 Oxlint 与 Oxfmt 检查通过；`git diff --check` 无输出。两仓实现均未新增跨仓契约或数据库迁移。

## 验收覆盖

- **按摘要落盘并只读硬链映射。** `@optisensus/storage-driver` 按 `scopeDigest/sha256` 写入独立对象，对象与作业目标均为只读（`mode & 0o222 === 0`），硬链校验同 `dev/ino` 且 `nlink >= 2`；跨设备或硬链不可用时回退只读复制。中台媒体 Worker 复用 MP-003 的 `downloadGrant`、授权到期/大小/摘要校验与 `assertTempSpace`，从临时目录校验后原子落盘，命中时只做硬链映射，不重复请求对象存储。
- **同名异内容不命中与损坏保护。** 两个摘要不同但同名内容分别保存、互不命中；摘要不匹配返回 `CACHE_DIGEST_MISMATCH`，大小不匹配返回 `CACHE_SIZE_MISMATCH`，失败目标与临时文件被清理且不污染已有对象；缓存对象权限被改写为可写时按损坏重下并恢复只读。
- **LRU 配额、占用保护与部分不足不误删。** 超出 `maxBytes` 时按最久未用顺序淘汰，跳过 `nlink > 1` 的使用中对象并记录 `skippedInUse`；释放使用中硬链后按 LRU 淘汰。淘汰采用两阶段规划：空间仍不足时不删除任何已有缓存对象，交付回退到作业目录并保留已缓存原件与目标原件，避免部分删除。
- **盘满保留原件与故障回退。** 注入写故障、提交故障、缓存临时下载 `ENOSPC`、部分写入失败与二次下载仍盘满场景：缓存临时目录清理完毕，临时/目标文件不残留半成品，已有缓存对象及其硬链目标保持不变；首次空间不足回退直接落盘（校验摘要/大小并设为只读），两次均空间不足返回 `CACHE_SPACE_INSUFFICIENT`/`TEMP_STORAGE_INSUFFICIENT`。缓存对象先落盘再执行配额淘汰，避免盘满时提前删除旧对象。
- **项目访问与策略隔离。** Optisensus 作用域包含 `ownerNamespace`、`workspaceId`、`workbench`、`projectId` 与可选 `policyFingerprint`，生成独立作用域摘要与对象路径；授权回调拒绝未授权项目（`CACHE_ACCESS_DENIED`），不同项目/策略指纹同摘要不命中且物理对象 inode 不同；路径遍历标识经摘要后仍位于缓存根内，非法标签、非法摘要、非法字节数及缓存根内目标被拒绝，已取消信号返回 `CACHE_CANCELLED` 并清理临时文件。中台 Worker 按 `clientId`、`environment`、`tenantId`、`ownerNamespace` 生成 `cacheScope` 并在 API 执行/探测请求中传递，跨作用域缓存不复用。
- **MP-009 临时盘预留与渲染膨胀系数。** 容量策略新增 `tempDiskExpansion`（默认 1，范围 `(0, 10]`），提交时按 `ceil(输入源字节 × 膨胀系数) + 写入上限` 持久化临时盘需求；集成测试中以 8192 字节输入与系数 2 验证需求为 20480 字节。首任务领取占用后，次任务领取返回 429 `RESOURCE_EXHAUSTED`、保持 `queued` 且预留为 0；取消释放后次任务以 `attemptNumber: 1` 领取成功，完成后预留与队列占用清零。复用既有 MP-009 队列、容量与回收表，不新增存储层。
- **Worker 配置与行为集成。** 新增 `PLATFORM_WORKER_CACHE_MAX_BYTES`（缺省等于 `PLATFORM_WORKER_MAX_TEMP_BYTES`，范围校验 1024～8 GiB），Worker 以 `workDir/.platform-cas-cache` 启动只读缓存；引擎集成测试验证项目 A 两次相同执行只新增 1 次对象存储读取，项目 B 同摘要新增独立读取并生成不同缓存对象与硬链 inode，作业临时目录清理且缓存对象只读。

## 首败与修复

1. Optisensus `storage-driver` 首次类型检查报 TS7060（`.mts` 泛型箭头语法需尾逗号）与 TS2367（`AbortSignal.aborted` 在跨 `await` 后被收窄）：改为 `withLock<T,>` 并用独立 `assertNotAborted` 辅助函数在下载前后检查，类型检查通过。
2. 首次 `pnpm architecture --fitness` 新增可维护性问题 12 项：`driver.mts` 与 `cache-index.mts` 超过函数 60 行/复杂度 10，`mappedResult` 参数超过 5 个，测试文件超过 400 行且有 4 个测试函数超过 60 行。将驱动逻辑拆为命中、下载、提交、回退等辅助函数，缓存索引拆为规划/执行淘汰与扫描函数，测试拆分到 3 个文件与共享 `support.mts`；中途曾出现 `evictFor` 初次拆分后仍有 5 项测试长度问题，继续拆分测试回调后最终 `newDebt=0`、可维护性提醒 0。
3. 首次 `pnpm fix`/`pnpm check` 报 `no-control-regex` 与 `unbound-method`：以逐码点检查替代控制字符正则，并将 `index.prepare` 改为箭头包装后通过；移除导出后 `files.mts` 格式差异经 Oxfmt 修正，`pnpm check` 通过。
4. `pnpm exec knip --workspace packages/storage-driver` 首次报告 3 个仅内部使用的导出 `isAbortError`、`isNotFound`、`hashFile`；去掉 `export` 后本包 Knip 告警清零；完整 `pnpm knip` 与 `pnpm verify` 仍被未改动模块的既有导出阻断，未越界修改。
5. tc-agent-runtime 首次完整 API 测试有 13 项失败，原因为 `cacheScopeOf` 初版以控制字符连接字段，被 Worker 作用域校验拒绝；改为 base64url JSON 编码后通过，并在 `capacity.test.ts` 固定跨作用域隔离断言。
6. 首次媒体 Worker 测试中，缓存测试目标目录误放在缓存根内被新增安全校验拒绝；将测试夹具拆分为 `base` 与 `base/cache`，并修正摘要不符夹具长度与 ENOSPC 重试次数预期后全部通过。新增 `bootstrap.test.ts` 配置缺失字段导致类型检查失败，补齐 `cacheMaxBytes` 后通过。
7. 首轮中台代码审查发现初版淘汰会在配额不足时先删除部分旧对象；改为两阶段规划并在测试中新增“部分可淘汰但总空间仍不足时不删除已有对象”场景，随后补齐提交顺序与临时文件失败清理。最终 API 集成测试首次因测试辅助只返回 `{ attemptId, fencingToken }` 而访问 `attemptNumber` 失败，改为断言原始领取响应 `attemptNumber: 1`。
8. 首次运行 `pnpm architecture --fitness` 与 `pnpm check` 因工作树缺少 `.venv` 无法执行 Python 检查；使用本机缓存离线执行 `uv sync --locked --offline` 后通过。`pnpm verify` 随后在既有 Knip 阶段首次失败，未放宽门禁或修改无关模块。

## 缺口与边界

本票验证仅覆盖合成数据、临时目录、本机模拟对象存储、模拟授权/容量请求与临时 PostgreSQL 容器；未连接真实 COS、真实模型、付费任务、生产环境或真实渲染进程，不代表真实 COS 限流/带宽、线上磁盘压力、30 条图书批渲染或 P95 性能已验收；相关压测归 QA-LOAD。

Optisensus 的 `@optisensus/storage-driver` 以独立包导出完整 API 并通过包级行为/故障测试，尚未接入尚不存在的渲染 Worker 进程；中台媒体 Worker 已实际复用 MP-003/MP-009 接入摘要缓存、作用域传递与临时盘预留。只读映射采用硬链并保留跨设备/权限失败的只读复制回退，未实现 bind mount；缓存串行化锁为单进程内锁，未承诺多个 Worker 进程共享同一缓存目录时的跨进程锁。

`pnpm knip` 与 `pnpm verify` 仍因未改动模块的 15 条值导出与 75 条类型导出阻断，本票新增包 Knip 为 0；本票未新增数据库迁移，未修改 `references/`，不需要迁移样例或契约变更。改动仅涉及后端包、锁文件与 Worker 执行逻辑，没有新增或修改网页入口，无法提供页面截图；验证以上述两仓命令、测试与检查输出为准。按用户要求未提交、未推送、未部署、未创建 PR，也未继续派发子线程。
