# 原版数据迁移 CLI

该工具只读扫描来源目录，将每个来源文件写入私有内容寻址归档，再把可转换数据写入 Optisensus 公开 Store。报告只包含来源键、摘要、计数和字段名，不输出正文、凭据值或绝对用户路径。

## 环境与隔离护栏

- `plan` 和 `report` 不连接任何业务数据库。
- `apply`、`verify` 和 `rollback` 在连接前统一校验全部 `OPTISENSUS_*_DATABASE_URL`。只接受本机回环地址、`optisensus_test_*` 测试库名、对应运行时角色、同一主机端口和数据库名。连接后再核对 `current_database()`、`current_user`、服务器地址端口和数据库测试标记。
- 来源路径只读。输出、账本、私有归档、本地对象库和报告路径不得与来源或彼此交叉。报告文件拒绝符号链接和回源硬链接。账本、私有归档和本地对象库拒绝回源硬链接。
- 只使用本地模拟对象存储。不连接真实 COS、供应商、生产库或真实模型。
- 凭据字段和凭据文件进入私有 `quarantine` 归档，不写入业务数据库、对象存储、报告或标准输出。
- ZIP 读取拒绝加密、ZIP64、路径穿越、重复成员、符号链接、特殊文件和 CRC 错误。
- 不执行来源中的 JS、TSX、Python、DLL、Remotion 或 Codex，不自动续跑旧 job。

## 使用

先构建 API，再在隔离测试环境中设置七个运行时数据库 URL。

```bash
pnpm --filter @optisensus/api build

node tools/original-data-migration/cli.mts plan \
  --source /path/to/isolated-copy \
  --workspace-id test-workspace \
  --owner-namespace test-owner \
  --user-id test-user \
  --cache-dir .cache/original-data-migration-1229/run \
  --output .cache/original-data-migration-1229/report-plan.json \
  --markdown .cache/original-data-migration-1229/report-plan.md

node tools/original-data-migration/cli.mts apply \
  --source /path/to/isolated-copy \
  --workspace-id test-workspace \
  --owner-namespace test-owner \
  --user-id test-user \
  --cache-dir .cache/original-data-migration-1229/run \
  --output .cache/original-data-migration-1229/report-apply.json \
  --markdown .cache/original-data-migration-1229/report-apply.md

node tools/original-data-migration/cli.mts verify --source /path/to/isolated-copy \
  --workspace-id test-workspace --owner-namespace test-owner --user-id test-user \
  --cache-dir .cache/original-data-migration-1229/run

node tools/original-data-migration/cli.mts rollback --source /path/to/isolated-copy \
  --workspace-id test-workspace --owner-namespace test-owner --user-id test-user \
  --cache-dir .cache/original-data-migration-1229/run

node tools/original-data-migration/cli.mts report --source /path/to/isolated-copy \
  --workspace-id test-workspace --owner-namespace test-owner --user-id test-user \
  --cache-dir .cache/original-data-migration-1229/run
```

支持命令：`plan`、`apply`、`verify`、`rollback`、`report`。可用 `--batch-id` 固定批次号，用 `--json` 输出完整报告。

## 报告语义

- `summary` 是当前批次的历史累计，包含来源文件、转换结果、历史创建目标数和缺失引用数。
- `thisRun` 是本次调用的真实写入。`apply` 记录本次创建、复用和候选目标，重复执行时 `targetsCreated` 必须为 0。`verify`、`plan`、`report` 不写业务数据，`thisRun.targetsCreated` 为 0。
- `rollback` 分别记录移除、保留、释放的对象持有和保留的对象持有。存在保留目标或用户修改后的目标时，保留其批次对象持有，不删除用户进度。
- `retainedOriginals` 和 `files` 列出未转换字段、候选产物和原样归档。报告不包含正文、绝对路径或凭据值。

## 当前覆盖

| 来源                       | 当前落地                                       | 说明                                         |
| -------------------------- | ---------------------------------------------- | -------------------------------------------- |
| IC 标准 v3 画布 ZIP        | 画布、节点、连线、媒体                         | 完整归档导入为业务画布                       |
| IC SQLite                  | 工作流、提示词、完整无媒体画布、候选画布       | 有媒体引用的画布只生成候选，不伪装成完整画布 |
| JM task.json、素材库、草稿 | 任务、素材库、素材资产、编辑草稿、历史快照候选 | 当前为 Store 级写入                          |
| CY `.book-studio` 图书     | 图书和书页                                     | 已验证书数和页数                             |
| CY `.studio-projects`、job | 候选归档                                       | 只保留候选，不计为已落业务                   |
| ScriptVideo                | Store 级副本                                   | 正式项目授权映射待接入                       |
| Popost、Remake             | 候选归档和原样媒体                             | 不计为已落业务                               |

## 已知边界

- 本切片验证公开 Store 与隔离 PostgreSQL，不等同于正式 HTTP 入口可用性。JM 任务当前使用由来源任务派生的项目编号，正式 `JmAccess.withProjectScope` 仍要求 `business.projects` 中存在对应可授权项目。后续需要增加现有项目映射参数并用 `AccessStore.projectFor` 校验。
- 独立 IC SQLite 媒体目前只记录引用摘要和候选，尚不能通过业务媒体 API 重新打开。
- CY job、CY studio project、Popost 和 Remake 目前保留候选归档，后续需要分别补齐业务目标适配器。
- ScriptVideo 副本需要接入正式项目授权后再宣称可从项目路由打开。

## 适配器接口与并行交接

- 来源适配器统一实现 `Adapter = (context: AdapterContext) => Promise<AdapterResult>`，类型由 `apps/api/src/original-migration/adapter-types.ts` 导出，并从 `apps/api/src/original-migration/index.ts` 公开。
- `CatalogUnit.kind` 决定适配器路由。独立模块只新增 `apps/api/src/original-migration/<source>-adapter.ts` 并导出 `Adapter` 函数；接入默认路由时在 `engine.ts` 的 `adapterOf` 注册一行，或由调用方通过 `MigrationRunOptions.adapters` 注入，不直接改其他适配器。
- `AdapterContext` 提供只读 `unit`、`sourceFiles`、`scope`、`paths`、`now`，以及 `deps` 和私有 `artifacts`。业务写入只能通过 `deps` 暴露的公开 Store；原始文件归档、批次账本、幂等、失败保留、回滚和报告由引擎统一处理。
- 当前 `legacy-adapter.ts` 只输出 CY studio/job、Popost、Remake 候选，不计为业务落地。接手线程可替换对应导出函数或注入新适配器，保留候选不落业务与来源映射契约。
