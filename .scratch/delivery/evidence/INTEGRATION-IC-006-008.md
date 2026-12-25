# IC-006 / IC-007 / IC-008 集成复验

版本　Optisensus 集成工作树 `/Users/tongchong/Desktop/worktrees/optisensus/integration-ic-006-008`（分支 `work/integration-ic-006-008`，基于主干 `7acb364e`）。集成提交来自 `d819d845`（IC-006）、`eb2eb212`（IC-007）、`11617135`（IC-008），并在当前主干上解决模型目录、数据库夹具和测试支撑的交叠。Node 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Next.js 16.5.3。仅使用仓库合成数据、临时 PostgreSQL、本机模型模拟器、平台存储 stub 和离线 Chromium；未连接真实模型、COS、付费任务或生产数据库。

## 集成冲突处理

- 保留主干已有测试清单，并追加 IC-006 图片工作流、IC-007 收集校验、IC-008 视频创作对应测试。
- `business/schema.prisma` 同时保留主干既有 `ProjectScriptVideo` 等模型与 IC-006 的 `image_workflow_bindings`、`image_workflow_runs`、`image_workflow_items`。
- 数据库夹具沿用主干的 `NULL_FIELDS_BY_TABLE` 机制，将 `image_workflow_items` 的可空 JSON 字段并入同一映射。
- 合成夹具总数由主干 112 增加 IC-006 的 4 条记录至 116，登记表总数由 90 增加 3 张至 93。
- `web-platform-combined.mts` 同时保留 IC-007 的 `av_sim_*` 版本 hold 路由与 IC-008 的显式 hold 开关路由，抽取 `routesToModelSimulator` 保持圈复杂度在阈值内。
- 主干加入 Seedance 后，IC-007 与 IC-008 的合成模型配置补上必填 `resolutions` 字段，未放宽类型。
- 工作台入口抽取 `projectLinks` 数据列表，数据库夹具抽取 `imageWorkflowBatchRows`，均保持既有链接顺序、URL、testid 与数据映射。

## 验证结果

- `pnpm check`：通过，JS/TS 2282 个、Python 10 个、TS 7.0.2，Oxlint 类型感知、Oxfmt、Ruff/ty/Import Linter 与导入契约全部通过。
- `pnpm architecture --fitness`：通过，6 个套件 27/27、`newDebt=0`、可维护性提醒 0。
- `pnpm --filter @optisensus/database test`：19/19 通过，含空库迁移、重复迁移幂等、运行时角色边界、真实表登记、93 张表/116 条合成记录读回。
- API 定向测试：23/23 通过（IC-006 15 项、IC-007 1 项、IC-008 7 项），使用临时 PostgreSQL 与本机模拟器。
- Web 模型单测：16/16 通过（IC-007 6 项 + IC-008 10 项）。
- `pnpm --filter @optisensus/api build` 与 `pnpm --filter @optisensus/web build`：通过，Web 生产构建包含 `/ic-007/image`、图片工作流与视频创作动态路由。
- Playwright 离线浏览器：IC-006 4/4、IC-007 11/11、IC-008 7/7，共 22/22 通过；外联请求均被拦截。截图已按集成后的最终模型目录与页面更新到对应 `ic-006/`、`ic-007/`、`ic-008/` 目录。

## 首败与修复

1. 主干后续提交为 `SimGenerationConfig` 新增必填 `resolutions`；首次提交钩子类型检查报告 IC-007 两处夹具缺少字段。按模型能力补上 `resolutions: []`，IO 行为保持不变，复跑通过；IC-008 同类夹具亦同步补齐。
2. 三者叠加后架构 fitness 首轮报告 `newDebt=3`：`ProjectLinks` 67 行、`primaryBatchRows` 61 行、组合测试回调复杂度 11。按职责抽取 `projectLinks`、`imageWorkflowBatchRows`、`routesToModelSimulator` 后复跑 `newDebt=0`，未修改基线或阈值。
3. 直接执行 API 定向测试首轮因新集成工作树尚未构建而找不到 `apps/api/dist/main.js`；先运行 `pnpm --filter @optisensus/api build` 后 23/23 通过。
4. 集成后的视频页默认模型变为主干新增的 `seedance-broad`，该模型未声明画面比例；原只读验收固定查找比例下拉框而失败。页面正确显示“当前模型未声明画面比例选项”且全部现有写入控件禁用。只读验收改为按当前模型能力校验：有比例控件则必须禁用，无控件则必须显示未声明提示并核对模型信息；复跑 IC-008 7/7 通过，未放宽只读或提交前拦截断言。

## 缺口

- 仅模拟与离线验收，未执行真实模型供应商、真实 COS、真实计费或生产凭据联调。
- 仅本地提交，未推送远端、未触发远端 CI。
