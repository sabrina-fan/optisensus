# JM-EXEC-CAPABILITY · 预留用户本机执行能力契约

**What to build:** 用离线替身验证未来本机执行能力的接入点，未配置时现有模型渠道照常工作。

**Blocked by:** JM-001、MP-005、BASE-006

**Status:** done

**验收证据**　evidence/JM-EXEC-CAPABILITY.md

**负责人**　t1g9

**写入文件**　Optisensus/apps/api/src/jm/execution-capability.ts、Optisensus/apps/api/test/jm-exec-capability.test.mts、Optisensus/apps/api/package.json、Optisensus/.scratch/delivery/issues/JM-EXEC-CAPABILITY.md

**原任务归属**　JM-EXEC-CAPABILITY

**增量覆盖**　SH-003、MP-005

**产品追溯**　M · [产品决定与原版验收](../asset-library-decision.md) · [分票索引 21](../follow-up/asset-library/README.md)

**复用核对**　按[即梦适配规划](../../jimeng-adapter/spec.md)核对已有的受管 jimeng-hub、模型 API 和 MP-005 契约。受管节点与用户自有电脑分别识别。

**改动边界**　先证明现有能力能否表达目标。仅补缺失的契约与测试，不实现本机客户端、登录、安装、真实任务或不可用按钮。

## 验收标准

- [x] 验证能力发现、任务关联、提交、查询、取消、结果回传和断线恢复。对不支持取消的渠道返回真实能力。
- [x] 同键重放和状态不明时查回原单，不自动跨渠道重投或重复计费。现有供应商档案不变，跨仓只经已核对的 SDK。
- [x] 依照[共同验收约定](../follow-up/asset-library/README.md#共同验收约定)记录原有行为、复验结果和剩余差异。功能已经等价时附证据收口，保留既有实现。

## 交付记录

- 基线 `e7cec629f9ebdb7b1c5c8152bc36f15e1ffbfd29`，工作树 `work/parity-exec`。JM-001、MP-005、BASE-006 均已登记完成。测试入口补丁由 t1fx 提供。交付提交以本票在该分支的 Git 记录为准。
- 只读核对 `references/即梦自动生成工作台/app/browser_worker.py` 第 148、435、476 行。原版浏览器按分段识别已提交及不确定状态。产品决定 M 只预留用户设备接入。未回放原版、未运行 CLI。
- 受管 jimeng-hub 经 MP-005 发布，沿用 `scopedVideoCatalog`、`submitGenerationWithLookup`、JM `generation-reconcile` 和 `generation-apply`。既有档案不表达用户设备归属。新增内部契约仅接受显式授权的设备，复用 JM 原始身份、尝试与预算键及 MP-005 固定模型输入和产物类型。没有生产调用方、外部接口、共享客户端、供应商档案或数据库变化。
- 离线合成验证用 Node 26.14.0 和 pnpm 11.21.0。首次缺模块，继而授权发现返回空、取消缺失及同键改参未拒绝分别失败。运行 `node --test --test-timeout=15000 apps/api/test/{jm-exec-capability,api-test-registry}.test.mts`，8 项通过。正常并发重放只受理一次，其他任务不能认领。错用户、项目、命名空间或设备均不绑定，错键不受理。断线后重开仅查原单，读回 version-1 和 usage-1，重放受理与模拟计量各一次。无取消能力时保持未知，可取消时原单取消且计量为零。
- 受管渠道经原有 JM 任务 `generation` 读取及 `submit`、`refresh`、`stop` 操作验证。首轮四文件共用 300 秒限时触发超时，改用逐项日志并保留每项 120 秒限时。根目录 `pnpm --filter @optisensus/api... build` 后在 `apps/api` 运行 `node --test --test-reporter=spec --test-concurrency=1 --test-timeout=120000 test/{jm-010-generation-http,jm-happywan-profile,ic-008-video,models-cancel}.test.mts`，49 项全部通过。覆盖授权拒绝、并发查回、缺用量、撤销、档案变更不跨渠道补投、成片与结算。合成样例和本地模拟服务，未访问真实供应商。
- `pnpm run doctor` 初缺原型和 Python 环境，离线补齐后通过。`pnpm architecture` 通过，新增重复率 0.00%。`pnpm affected --plan` 选择全量验证，按 t1fx 分工由集成批次执行 `pnpm verify`。
- 本票无 HTML、React 或可截图入口。未开放本机执行、登录或安装。设备端仅验证内存替身，未验真实设备、持久化、授权签发、真实计费或跨仓联调。完整验证及集成提交由 t1fx 合批核对。回退时撤销本票提交及相应测试登记。
