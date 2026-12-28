# Optisensus

中文简答。用当前工作树，保留他人改动。Shell 优先 RTK，原始输出用 `rtk proxy`，搜索用 `rg`。推送、部署、发 PR 或改共享文档前展示 diff 或命令。文档和技能不扩大授权。

经授权派发剩余工单时，用本机 Codex，模型 `codex-ubuntu/codex/gpt-6.3-astra`，思考 Medium。每张工单只实现一次。已完成工单由 sunwentong MacBook 的 Grok Build（Grok 4.7，XHigh，完全访问）分范围查业务错误，复现后修复根因并交主线程复核、测试和本地提交。

每条开发、测试或审查线程均可用 pstack。派发前核实目标机技能，按 `~/AGENT-RUNBOOK.md` 的「投递和等待」发送纯正文，派发和回报均不加前后标签。本机 Codex 启动参数以 `/pstack ` 开头，已打开的交互框用 `$pstack `，随后写父终端、任务和范围。先读取 `~/.agents/skills/pstack/SKILL.md`，再按风险选读分项全文。交付时回报实际使用的技能、场景与验证结果。主线程分别核对送达、入口和分项读取记录，缺失时明确记录，不改原始技能。

全仓代码分析、架构与文档/代码一致性分析、后续工单建议，以及新系统与原始三个项目的功能一致性审计，交给 Claude Code 的 `opencode-go/subq-savant-1.5`（Max）。这类线程先读实际代码和 `references/` 原版依据，再核对文档与工单，默认只读并回传带证据的结论、优先级和建议工单；未明确授权时不直接修改共享代码或文档。

sunwentong MacBook 的 agy（Gemini Helium XHigh，完全访问，禁用 Plan）只做架构和底层审查。双仓修复验收并本地提交后，锁定版本终审，采纳项修复复测再复审。BASE-004～007、MP-003、MP-005、MP-006 系列（含 R/T/V）、MP-007、MP-009、MP-012、SH-004 按工单证据签收。

## 开工

- 先看[架构](docs/Optisensus.md)和[待办](docs/to-do-list.md)。功能任务注明 IC/CY/JM/SH/PL/MP 编号、场景与验收结果，工具维护免编号。CY-017～020 待定。UI 任务见[原型与验收](docs/prototypes/README.md)。
- `references/` 只读，仅核对需求、交互与回归。洁净室实现，禁止复制、导入快照代码或在其中安装、格式化、构建、运行。
- 工作台独立，通过约定接口共用能力。`platform/` 不反向导入工作台。两仓只用已核对版本的契约与 SDK，不互引源码。中台新服务与 SCRM 隔离。
- 自动化仅用测试环境和合成样例。禁用私人素材、生产凭据和付费任务。浏览器测试拦截外联，真实外联或付费另行授权。
- 评测和后台任务限时、按事件等待。Herdr 派发、核验、盘点或关闭前读 `~/AGENT-RUNBOOK.md` 对应小节。同一范围仅一个写入方。

## 按改动执行

- 迁移、重写或重构先读[第 13、14 章](docs/Optisensus.html#s13)、[行为规则](tools/migration/README.md#黄金样本与交付判断)和[工单模板](docs/to-do-list.md#工单验收模板)。逐项追溯原版，保留差异，证据不足先保留并询问。
- 复用已有材料，按需用 Matt 的 `to-spec`、`to-tickets`、`implement`、`tdd`。按 pstack 逐条从公开入口验证预期失败、实现、复跑，断言结果与副作用，不绑定内部调用顺序。
- 架构调整或新增包先读 [ADR 0001](docs/adr/0001-architecture-checks.md)，按清单登记回归，接口设计见[深模块评审](tools/dev/README.md#深模块评审)。禁止改预期、关闭类型检查、放宽边界或抬高基线消除失败。
- 验证失败、离线验收或页面入口变化按[项目验收技能](.agents/skills/verify-optisensus/SKILL.md)复测，新入口补断言。MP-003 状态、受理、取消、计量、授权或迁移放行规则变化按[形式化技能](.agents/skills/verify-optisensus-formal/SKILL.md)核对模型和实现，再跑 `pnpm formal`。

## 验证与交付

- [安装](tools/dev/README.md)按 `.node-version` 和 `package.json` 锁定版本。日常 `pnpm check`，定向修复 `pnpm fix 文件...`，行为变化跑 `pnpm test`。
- `pnpm affected --plan` 查范围，`pnpm affected` 验工作区。公共模块回归受影响工作台，跨仓或契约变化跑 `pnpm contract:compare`，数据库权限跑 `pnpm test:containers`。
- 提交前核对暂存区，交付前跑 `pnpm verify`（允许缺新版）。迁移另跑 `pnpm migration:gate 编号`，未接入须阻断，严格通过仅覆盖登记样例。
- 分报模拟、原版回放、离线、业务验收和真实联调，附首次失败、通过证据、缺口与阻断原因。修复或完成功能后嵌入实测截图，无法截图说明原因和结果。区分本地提交、已推送、远端 CI 通过。
