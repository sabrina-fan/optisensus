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

核对锁定的 TS 7 版本及 7 个时间点的 PNG 画面。输出位于 `.cache/migration/`。

- `plan.json` 含 66 项功能和 12 项后端能力。`dependencies.json` 列自有 JS/TS 导入。`references.json` 列无限画布公开版 `web/src`、CY·Studio 和即梦 `app` 内的 JS/TS 引用及 Python 同目录静态导入。动态路径、其他语言、构建产物和系统依赖另查。

- `verify` 和 `gate` 刷新可按编号和状态筛选的 `index.html` 及差异记录 `results.json`。浏览器测试生成报告和播放器截图 `report.png`、`player.png`。以退出码判定本轮成败，`plan` 不刷新验收结果。

| 编号 | 原版回放范围 |
|---|---|
| IC-006 | 原版 ComfyUI API 格式的节点、连线和无效输入，仅作离线对照，不接入服务 |
| CY-011 | 旧版图书对标来源选择、默认值和非法来源。三个来源已暂缓，现有样例仅反映原版行为，不能作为图书剪辑与一键出片的验收依据 |
| JM-005 | 文案、语速、时长边界和整句分段 |

三项共 16 条原版回放。IC-006 和 CY-011 的旧格式与旧来源只作历史留档。新版分别验证图片模型参数和批量执行、图书配音与字幕等当前行为。JM-005 的 6 条保留样例同时参加回放与新版对照，两列数量不能相加为独立样例数。

`CY-017` 至 `CY-020` 按当前设计保留待定，范围变动时同步修改 `catalog` 和对应测试。样例通过只覆盖表中的局部行为。完整交付仍按[第 13 章](../../docs/Optisensus.html#s13)核验，工具不自动勾选待办、提交或发布。

## 黄金样本与交付判断

1. 按编号追溯对应工作台原版入口、处理、输出和副作用，记录版本、源码路径、符号或行号。共用能力逐台核对调用和差异。仅见适配器、说明或占位时标证据缺口。
2. 按[第 13 章](../../docs/Optisensus.html#s13)区分保留、调整、暂缓、取消与新增。待定项不变。单列已确认的 Web 适配与范围变更，保留各台流程、参数与结果格式。只改已确认缺陷，按[工单模板](../../docs/to-do-list.md#工单验收模板)记录触发条件、原结果、预期依据和回归用例。证据不足保留原行为并询问。
3. 先定公开入口和可观察结果。保留项先录原版特征与黄金样本，按下文格式注明来源、版本、输入、独立预期、证据和适用边界。预先约定规范化字段、误差单位与容差。禁止用新版重录预期。新增和调整按确认规格验收，变更保留旧证据、差异和确认依据。
4. 逐条测试和实现，勿一次写完所有模块的测试。适配器精确比较，视觉、音频和模型质量另测。非确定性结果按预定质量指标和人工复核判定，禁止以恒定返回值代替真实执行。

以 JM-005 为例，先用 `pnpm migration:plan JM-005` 查看样例，再运行 `pnpm migration:verify` 确认旧结果可复现。用新版公开入口逐条完成失败测试和实现，再运行 `pnpm migration:gate JM-005`。缺适配器、环境异常和实际行为错误分别报告。工具级阻断不能替代行为测试的首次预期失败。

同一编号可同时含历史回放、保留、已调整和新增行为。历史数据独立复核，已暂缓的能力不要求新版实现。当前行为必须提供可定位的验收依据和独立期望。历史漂移、未分类、缺少必验组或新版差异都会阻断。按编号查看结果时保留首次失败记录。

## 新增对照

CY-007 每条样例用 `scope` 标记取帧（frame）、批注（annotation）或改片（revision）。QA-FRAME 先登记取帧，CY-007 补其余两类，QA-CY 复核。只通过部分子项时显示缺项，严格验收仍阻断。

适配器目录只放与已确认样例编号匹配的 .mts 文件。

1. 在 [required.json](required.json) 登记编号与必验行为名。在 `scenarios/<编号>.json` 的数组里逐组填写 `behavior`、`kind`（retained、adjusted、added）、`basis` 和非空的 `samples`。每个合成样例有唯一名称 `name`、输入 `input` 与独立预期 `expected`。已有 37 条 [cases.json](cases.json) 按原值保留，由 [scenarios.mts](scenarios.mts) 标注回放范围、分类与依据。
2. 需要回放原版时，在 [contracts.mts](contracts.mts) 的 `probes` 登记已核对的独立纯函数、路径和 SHA-256。先核对原始输出，再写入期望值。工具不会自动重录。快照树、工作区状态或探针摘要变化时停止，先查明原因。
3. 新版就绪后，在 `tools/migration/targets/<编号>.mts` 添加测试适配器。Node 子进程从标准输入读取按样例顺序排列的 JSON 输入数组，在标准输出写一个等长的 JSON 结果数组。原版探针的结果格式为 `{"value":...}` 或 `{"error":"..."}`。只传入输入，比较时检查值、类型、顺序和数量。单次适配器超时 10 秒。需要装饰器的模块通过 `useCompiledApi()` 使用当次 TS7 临时构建产物。
4. 运行 `pnpm migration:gate JM-005` 等单项检查。输出不一致时查看 `results.json` 中的 `differences`。适配器失败或输出无效时检查终端错误，修复后重跑。

快照仅用于需求和回归对照。已核对的原版模块在独立进程回放，Python 隔离模式和子进程超时不提供完整沙箱。仅运行可信的本地适配器和经过审阅的探针。静态导入检查不能识别手工复制或运行时拼接的所有路径。
