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

## 一次隔离演练

选用已授权导出的只读副本。先记录逐件字节数和 SHA-256，再在独立测试空间准备现有项目。原数据库应为已关闭且完整的快照。发现非空的 `-wal` 或 `-journal` 时停止，取得一致性快照后重做。不得丢弃旁存文件或就地改写原件。

同一批命令使用相同的来源、账号、空间、三台命名域、映射文件和目标参数。离线计划不能查询授权，显式传入三台真实命名域才能和联机批次对齐。下例使用 Bash，变量由隔离测试环境提供。来源、私有映射、缓存和报告各用独立路径。

```bash
set -eu
umask 077
pnpm --filter @optisensus/api build
cli=(node tools/original-data-migration/cli.mts)
scope=(--source "${SOURCE:?}" --cache-dir "${CACHE:?}"
  --workspace-id "${SPACE:?}" --user-id "${ACTOR:?}" --owner-namespace "${IC_NS:?}"
  --workbench-namespace "ic=$IC_NS" --workbench-namespace "cy=${CY_NS:?}"
  --workbench-namespace "jm=${JM_NS:?}")
mkdir -p "${REPORTS:?}"
"${cli[@]}" plan "${scope[@]}" --output "$REPORTS/inventory.json"
```

从计划的 `units[]` 读取每项的 `kind`、`id` 和 `sourceDigest`，逐项确认要写入的已有项目。项目映射的摘要取自计划单元，IC 来源账号映射使用 SQLite 文件本身的摘要。不要混用两者。

- 含 IC SQLite 时，`--ic-owner-map` 指向不含链接、至多 1 MiB 的私有 JSON 数组。每行只有 `sourceDigest`、`ownerDigest`、`workspaceId`、`ownerNamespace`、`userId` 五个字符串。用构建产物 `apps/api/dist/original-migration/ic-binding-file.js` 的 `icOwnerDigest(sourceDigest, sourceOwnerId)` 在本地计算旧账号绑定，目标填已授权的 IC 命名域和用户。重复或相互矛盾的绑定不接受。不要把原账号、文件正文或凭据写入共享报告。
- 项目参数可重复，每项格式为 `--project-target kind:unit_id:64位小写摘要=projectId`。类型取 `jm-task`、`script-video`、`cy-studio-project`、`cy-job`、`popost-zip`、`popost-media`、`remake-zip` 或 `remake-media`。CY 每个导入版本需要独立的授权项目，同一目标冲突会在写入前拒绝。无唯一依据的文件保留原件，不猜映射。
- 联机命令核验三台工作台的写角色。隔离库需有 identity、project、canvas、assets、books、jm、workflows 七个运行时地址。workflows 仍执行库环境检查，迁移不打开工作流写入接口。使用 CY 历史或 Popost、Remake 项目映射时还需 imports 运行时地址。JM 和脚本视频映射可独立执行。

下例演示一个 JM 单元和已核对的 IC 映射。按实际清单增加项目参数，无对应来源时省略该项。先检查第二份计划，确认归属和来源没有变化再执行其余命令。

```bash
bindings=(--ic-owner-map "${PRIVATE_MAP:?}"
  --project-target "jm-task:${UNIT_ID:?}:${UNIT_DIGEST:?}=${JM_PROJECT:?}")
args=("${scope[@]}" "${bindings[@]}")
"${cli[@]}" plan "${args[@]}" --output "$REPORTS/plan.json"
```

```bash
"${cli[@]}" apply "${args[@]}" --output "$REPORTS/first.json"
"${cli[@]}" verify "${args[@]}" --output "$REPORTS/verified.json"
"${cli[@]}" apply "${args[@]}" --output "$REPORTS/repeated.json"
"${cli[@]}" report "${args[@]}" --output "$REPORTS/summary.json" --markdown "$REPORTS/summary.md"
```

`--json` 可打印报告。单独指定 `--batch-id` 时仍校验来源和作用域。未绑定的盘点计划与绑定后的计划是不同批次。用 `plan` 和 `report` 查看本地账本时，业务目标检查标为跳过，需用 `verify` 验收。

## 如何判定结果

1. 先核 `files` 的总件数、逐件摘要、处置和原因，再对 `units`、`mappings`、`retainedOriginals`、`failures` 和 `checks`。来源、隔离副本和归档应逐件吻合。禁止因目标格式不支持而漏报。
2. `summary` 是本批累计。只有业务目标实际创建才计 `targetsCreated`。`targetsRetained` 含复用、候选和保留等非创建映射，需按状态和种类拆分。私有档案不能作为可编辑或可执行目标签收。
3. `thisRun` 只统计本次操作。重入要求新增为零、原业务行与用户后改不变。失败恢复只补缺失项。即使 `apply` 返回零也要检查失败明细。`verify` 有失败项或检查失败时先输出报告再以非零退出。业务目标按编号去重回读，覆盖本批新建与复用项。还需核对实际授权入口、缺件和保留范围。
4. 在隔离副本中验证故障恢复。例如损坏归档副本后验证必须失败，恢复原字节后再验。回滚演练前另存当前业务行、资源持有、用户改名、默认库和任务引用。仅在本次演练的隔离库运行下面的命令。

```bash
"${cli[@]}" rollback "${args[@]}" --output "$REPORTS/rollback.json"
"${cli[@]}" rollback "${args[@]}" --output "$REPORTS/rollback-again.json"
```

回滚只撤销能证明由本批创建、未改且满足安全删除条件的业务目标。核清两份报告的移除、保留、原因、持有和业务行。保留的 JM 素材库需逐条核对默认设置、任务关联和媒体。已回滚批次不再接受 `apply`。该命令不会恢复历史上已经删除的记录，也不替代数据库备份。

## 各来源的去向

| 来源 | 业务目标和保留规则 |
| --- | --- |
| IC v3 标准包和大包 | 按正式限制处理完整画布、节点、连线和媒体。超限、缺件或不能转换的部分独立说明。 |
| IC SQLite | 只取绑定用户。可落地的画布和提示词按权限回读，缺媒体的画布保留候选。旧工作流按 `ic_workflow_history` 私有留存，核验来源和逐条内容，不创建可执行工作流。旧批次若含无法证明可用的工作流写入，需重新核对。 |
| IC 个人包和 SQLite 个人资料 | 逐件检查授权、引用和现行单件 512 KiB 限制。保留超限文件和缺件原因，不切分单件媒体。 |
| CY 图书和历史工程 | 完整图书回读书页。授权映射的工程和 job 保存为只读历史快照，按摘要核私人归档媒体。缺件留痕，不发起创作。 |
| JM 任务、素材库、草稿和成片 | 任务显式绑定已有 JM 项目。核对任务段、适用草稿、素材库和关联。历史金额以 `jm_history_cost` 独立保存，保留原单位与未知状态，不入当前预算。旧派单不重发。素材库回滚一律保留。 |
| 脚本视频 | 绑定 IC 项目，核对副本和首版摘要，保留用户另存版本。仅归档的附件单列。 |
| Popost 和 Remake | 有明确来源、授权目标及唯一可用入口时创建受限项目或副本。无法唯一匹配的包和媒体保留原件与原因，不自动渲染。 |

## 代码与回归

`apps/api/src/original-migration/engine-batch.ts` 负责默认路由，正式 CLI 通过 `MigrationRunOptions.adapters` 注入账号与项目适配器。业务写入只使用 `MigrationDeps` 暴露的 Store。授权后使用 `readIcWorkflowHistory`、`readCyStudioImport`、`readCyStudioMedia` 和 `readJmHistoryCost` 做本地明细复核，正文不得进入公开报告。

`apps/api/test/original-migration.test.mts` 聚合自动化专测，只用合成数据和临时 PostgreSQL。授权原件演练和自动化结果分开记录。
