# ENG-CACHE · 【平台新增】执行节点只读缓存

**What to build:** 按摘要落盘并只读映射，验证硬链、LRU、预留和不同项目访问隔离。

**Blocked by:** MP-003、MP-009

**Status:** done

**负责人**　Claude Code（本工作树 `work/eng-cache`）

**验收证据**　evidence/ENG-CACHE.md

**复用核对**　已核对 MP-003 的媒体执行、摘要/大小/过期/取消校验与临时工作区、MP-009 的执行队列容量、预留与回收、BASE-006/执行器既有资源池测试夹具，以及 Optisensus 现有 packages 结构与授权作用域字段。中台媒体 Worker 复用既有 `downloadGrant`、`assertTempSpace`、操作与上传链路，新增按摘要只读缓存并在执行/探测路径透传授权域 `cacheScope`；中台容量策略复用既有持久队列，补充输入字节×渲染膨胀系数的临时盘需求；Optisensus 新增 `packages/storage-driver` 只读 CAS 驱动包，复用项目作用域字段实现授权域/摘要/策略指纹隔离。两仓不互相导入源码、不新增跨仓契约、不重复造存储层或数据库表。

**写入文件**　Optisensus/packages/storage-driver/package.json、Optisensus/packages/storage-driver/tsconfig.json、Optisensus/packages/storage-driver/src/errors.mts、Optisensus/packages/storage-driver/src/scope.mts、Optisensus/packages/storage-driver/src/files.mts、Optisensus/packages/storage-driver/src/cache-index.mts、Optisensus/packages/storage-driver/src/driver.mts、Optisensus/packages/storage-driver/src/index.mts、Optisensus/packages/storage-driver/test/support.mts、Optisensus/packages/storage-driver/test/storage-driver.test.mts、Optisensus/packages/storage-driver/test/storage-driver-faults.test.mts、Optisensus/packages/storage-driver/test/storage-driver-isolation.test.mts、Optisensus/pnpm-lock.yaml、tc-agent-runtime/platform/workers/media/src/engine/read-cache.ts、tc-agent-runtime/platform/workers/media/src/engine/read-cache.test.ts、tc-agent-runtime/platform/workers/media/src/engine/execute.ts、tc-agent-runtime/platform/workers/media/src/engine/types.ts、tc-agent-runtime/platform/workers/media/src/engine/validate-job.ts、tc-agent-runtime/platform/workers/media/src/engine/engine.test.ts、tc-agent-runtime/platform/workers/media/src/config.ts、tc-agent-runtime/platform/workers/media/src/config.test.ts、tc-agent-runtime/platform/workers/media/src/bootstrap.test.ts、tc-agent-runtime/platform/workers/media/src/main.ts、tc-agent-runtime/platform/api/src/execution/capacity.ts、tc-agent-runtime/platform/api/src/execution/capacity.test.ts、tc-agent-runtime/platform/api/src/execution/worker-client.ts、tc-agent-runtime/platform/api/src/execution/runner.ts、tc-agent-runtime/platform/api/src/execution/service.ts、tc-agent-runtime/platform/api/src/execution.test.ts、Optisensus/.scratch/delivery/issues/ENG-CACHE.md、Optisensus/.scratch/delivery/evidence/ENG-CACHE.md

**原任务归属**　ENG-CACHE

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**工程依据**　[联调准备](../../../docs/to-do-list.md#两仓并行与联调准备)和[上线验证](../../../docs/to-do-list.md#上线与放量前验证)。

## 验收标准

- [x] 同名异内容不命中，清理跳过使用中对象，盘满保留原件。
