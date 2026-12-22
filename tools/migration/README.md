# 本地迁移与样例验收

从仓库根目录运行。使用 Node 26、pnpm 11.21.0、Python 3、Git 和带 libvpx 的 FFmpeg。项目类型检查使用 TS 7.0.2。依赖分析单独绑定 TS 6.0.3，以便 Dependency Cruiser 18.9 能读取 TypeScript。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install --only-shell chromium
pnpm migration:plan JM-005
pnpm migration:verify
```

| 命令 | 结果 |
|---|---|
| `pnpm migration:plan [编号]` | 核对设计、待办、CSV、快照和导入边界。输出全部任务与静态依赖图，指定编号时另打印单项的验收条件、样例和引用位置。不会运行原版或新版。 |
| `pnpm migration:verify` | 生成计划，运行类型检查、机制自测、原版回放、已接入的新版对照和离线 Chromium 测试。允许缺少样例和新版，遇到差异或执行错误就失败。 |
| `pnpm migration:gate [编号]` | 先执行完整 verify，再要求指定项的所有样例与新版输出一致。省略编号时检查全部 78 项。未接入、待补样例和待定均返回非零退出码。 |
| `pnpm migration:preview 旧模块 新模块 文件...` | 仅在临时副本中用 Codemod 批量改写指定 TS 文件的静态导入和再导出。标准输出为经过 `git apply --check` 验证的补丁，原文件不变。 |

例子只演示补丁预览，替换后的路径为示例值。补丁能应用只说明文本上下文匹配，仍需验证目标模块与类型。

```sh
pnpm --silent migration:preview ./contracts.mts ./example.mts tools/migration/preview.mts tools/migration/run.mts
```

## 结果与范围

验收核对仓库锁定的 TS 7 版本，并逐张校验 7 个时间点的 PNG 画面。

在 `.cache/migration/` 查看本地生成物。`plan.json` 含 66 项功能和 12 项后端能力。`dependencies.json` 记录自有 JS/TS 导入。`references.json` 记录无限画布公开版 `web/src`、CY·Studio 和即梦各自 `app` 的应用内 JS/TS 引用和 Python 同目录静态导入。动态拼接、其他语言、构建产物及系统依赖仍需单独核对。

`verify` 和 `gate` 刷新 `index.html` 和 `results.json`。前者可以按编号和状态筛选，后者记录差异。浏览器测试检查报告和已有播放器，生成 `report.png`、`player.png`。命令退出码才反映本轮执行是否成功。`plan` 不刷新上次验收结果。

| 编号 | 原版回放范围 |
|---|---|
| IC-006 | 原版 ComfyUI API 格式的节点、连线和无效输入，仅作离线对照，不接入服务 |
| CY-011 | 旧版图书对标来源选择、默认值和非法来源。三个来源已暂缓，现有样例仅反映原版行为，不能作为图书剪辑与一键出片的验收依据 |
| JM-005 | 文案、语速、时长边界和整句分段 |

**CY-011 验收差异**　当前严格检查仍会比对旧版来源样例。接入新版前需将图书剪辑与一键出片的样例和旧版来源回放分开，覆盖无需外部账号即可选镜、配字幕、保留配音和导出的场景。无需为匹配旧版样例开发外部对标接入。

`CY-017` 至 `CY-020` 按当前设计保留待定，范围变动时同步修改 `catalog` 和对应测试。样例通过只覆盖表中的局部行为。完整交付仍按[第 13 章](../../docs/Optisensus.html#s13)核验，工具不自动勾选待办、提交或发布。

## 黄金样本与交付判断

按[架构手册第 13 章](../../docs/Optisensus.html#s13)先给每条行为分类，在[工单](../../docs/to-do-list.md#工单验收模板)记录版本、输入、独立预期、证据和适用边界。样例文件仍使用下文的现有格式。规范化字段、误差单位和容差须在看新版结果之前约定。当前适配器做精确比较，视觉、音频及模型质量另行测试，不能用恒定返回值代替真实执行。

以 JM-005 为例，先用 `pnpm migration:plan JM-005` 查看样例，再运行 `pnpm migration:verify` 确认旧结果可复现。用新版公开入口逐条完成失败测试和实现，再运行 `pnpm migration:gate JM-005`。缺适配器、环境异常和实际行为错误分别报告。工具级阻断不能替代行为测试的首次预期失败。

当前严格检查按编号比较，尚未支持单条行为分类。旧版留档、已批准变更和待定范围需要分开判定，见开发待办。保留失败记录，不修改探针或预期来绕过失败。

## 新增对照

适配器目录只放与已确认样例编号匹配的 .mts 文件。

1. 在 [cases.json](cases.json) 按编号添加具名样例，每条含 `name`、`input`、`expected`。使用合成数据，避免敏感信息。除原版探针外也可为没有旧实现的能力登记独立契约样例。
2. 需要回放原版时，在 [contracts.mts](contracts.mts) 的 `probes` 登记已核对的独立纯函数、路径和 SHA-256。先核对原始输出，再写入期望值。工具不会自动重录。快照树、工作区状态或探针摘要变化时停止，先查明原因。
3. 新版就绪后，在 `tools/migration/targets/<编号>.mts` 添加测试适配器。Node 子进程从标准输入读取按样例顺序排列的 JSON 输入数组，在标准输出写一个等长的 JSON 结果数组。原版探针的结果格式为 `{"value":...}` 或 `{"error":"..."}`。只传入输入，比较时检查值、类型、顺序和数量。单次适配器超时 10 秒。
4. 运行 `pnpm migration:gate JM-005` 等单项检查。输出不一致时查看 `results.json` 中的 `differences`。适配器失败或输出无效时检查终端错误，修复后重跑。

快照仅用于需求和回归对照。已核对的原版模块在独立进程回放，Python 隔离模式和子进程超时不提供完整沙箱。仅运行可信的本地适配器和经过审阅的探针。静态导入检查不能识别手工复制或运行时拼接的所有路径。
