# Pstack 工具与验收路线

2026-12-23 本机核查。Matt 负责规格、拆票、实现与行为测试。开发先读全局 pstack/SKILL.md，按风险选技能。项目路由脚本仅读取本机技能并返回候选路径，无常驻进程、自动派发、写入或发布。非默认安装可用 PSTACK_SKILLS_DIR 指定含 statechart 等技能的目录。全局配置不随仓库同步，升级后复核。

```sh
node .agents/skills/verify-optisensus/scripts/verify-route.mjs '重构并发重试状态机'
pnpm run doctor
pnpm test:properties
pnpm formal
```

## 什么时候运行

| 改动 | 检查 | 结论范围 |
|---|---|---|
| 报告、播放器、代理 | [离线验收技能](../.agents/skills/verify-optisensus/SKILL.md) | 操作、下载、像素和本地文件，不能推断线上结果 |
| 输入筛选、导入规则 | fast-check 5.0.1 和 Hypothesis 6.177.3 | 300 组真实 gate 输入、24 个 Python 合成例，常规测试也执行 |
| MP-003 公开状态 | XState 5.33.5 和 fast-check | 250 组事件，核对契约枚举与终态，cancel 表示确认取消 |
| 受理、并发、撤权和计量 | [形式化验证技能](../.agents/skills/verify-optisensus-formal/SKILL.md) | 相关改动单独执行 pnpm formal，日常 verify 无需 Java 和 Lean |
| 业务服务接入后 | 真实网页操作与后台核对 | 补查单、重启、取消、撤权后旧链接时效、原片版本、输出和用量 |

statechart 读取已写好的 TLA+ 或 Lean 文件。先从用户规则提取状态、动作、失败路径和不变量，再人工对照实现。它无法从 TS 自动推导完整规格。Mermaid 13.0.0 生成图，压缩图省略不改变展示状态的步骤。

- TLC 1.7.4 检查单键、一个预留单位、两个执行者，假设公平调度和远端最终可查询。模型最多一次确认未收到后补交，仅为限制搜索规模。此次 96 个可达状态、230 步，核对单一持有者、单次受理、守恒、终态一致、取消后不扣费、撤权后不再签发、无死锁及最终结束。临时放宽未收到判据，7 步出现重复受理。临时移除撤权检查，9 步出现撤权后签发。真实队列、存储锁和鉴权未覆盖。
- Lean 4.34.1 证明任意长度布尔列表放行等价于非空且全真。列表代表筛选后的结果，TS 筛选由性质测试补充。statechart 审计证明依赖，含 sorry 的对照被拒绝。
- Z3 5.5.0.0 对正整数总量、非负持有与已结算额度检查一次结算守恒。先验证前提有解，再检查违反约束无解，最后验证错误的二次扣款有解。数据库事务与多租户隔离仍需联调。

## 复现与维护

按 [环境说明](../tools/dev/README.md) 安装锁定依赖，运行 pnpm install --frozen-lockfile 与 uv sync --locked。完整验证另需本机 Pstack 的 ~/.local/share/pstack/skills/statechart/scripts/statechart.ts、PATH 上的 lean 与 lake，以及 mise install java@temurin-25 或环境变量 JAVA 指向 Java 可执行文件。

将 [TLC 官方 jar](https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar) 的绝对路径赋给 TLA2TOOLS，默认 ~/.local/share/pstack-toolchains/tla2tools-1.7.4.jar。运行器验证 SHA-256 为 936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88。[Lean 官方发行版](https://github.com/leanprover/lean4/releases/tag/v4.34.1) 选择对应平台并核对发行摘要。本机 macOS arm64 的 zip 摘要为 9019fcd34e93fddf0ecf9d40d28f05a86ba563ac3b701a9c5116ce1c96379360。其他平台需独立核验。

报告位于 .cache/formal/report，先确认命令成功和 passed.json 中的输入摘要，再看 frame、gate、negative、revocation 和 z3.txt。旧图可能来自前次运行。变更后按 maintain-formal-verification-skill 复查事件映射及假设，按 maintain-verification-skill 核对用户入口。增加调用方时人工补覆盖清单。回退时可单独停用重型命令并记录缺口，保留业务严格验收。长任务按 show-me-your-work 在本地留 decisions.tsv，避免记录凭据和用户素材。

## 配套技能

Cursor Team Kit 的 `control-ui`、`control-cli`、`deslop` 独立安装在 Codex 用户技能目录，来源为 [Cursor 官方仓库](https://github.com/cursor/plugins/tree/ac52f05bf9c7b9f52c27d0955ce3b79f4ca5cd97/cursor-team-kit/skills)。优先复用本仓 Playwright 和验证 CLI，再按需审查冗余改动。Bun、gh、glab 仅供本机辅助流程使用，不加入工程依赖或自动登录。Matt [深模块评审](../tools/dev/README.md#深模块评审)显式触发。

## 本机 60 项清单

已逐项读 SKILL.md，未批量执行。“脚本”表示自带 scripts 目录。访问历史、操作外部系统、派发或改配置前核对授权。

| 技能 | 类别 | 适用场景 |
|---|---|---|
| `architect` | 流程 | 接口与模块边界 |
| `arena` | 流程 | 多候选并行需授权 |
| `automate-me` | 流程 | 提炼偏好 |
| `benchmark-checklist` | 流程 | 性能复测 |
| `blast-radius` | 流程 | 变更影响 |
| `bro` | 流程 | 白话复述 |
| `correct` | 流程 | 重复失误转检查 |
| `create-formal-verification-skill` | 流程 | 建立关键性质模型 |
| `create-verification-skill` | 流程 | 建立验收地图 |
| `figure-it-out` | 流程 | 迁移步骤 |
| `how` | 流程 | 追踪入口 |
| `in-your-own-words` | 流程 | 核对目标 |
| `interrogate` | 流程 | 多模型质询需授权 |
| `ketchup` | 流程 | 汇总变更 |
| `ketchup-video` | 流程 | 视频说明 |
| `maintain-formal-verification-skill` | 流程 | 更新模型复查反例 |
| `maintain-verification-skill` | 流程 | 同步地图与断言 |
| `make-bot-ui` | 流程 | 授权的Bot界面 |
| `no-comments` | 流程 | 授权后审查注释 |
| `no-prose` | 流程 | 规则转工具 |
| `poteto-help` | 流程 | 技能选择 |
| `poteto-mode` | 脚本 | 工作风格 |
| `principle-attack-the-premise` | 原则 | 检查前提 |
| `principle-boundary-discipline` | 原则 | 校验外部输入 |
| `principle-build-the-lever` | 原则 | 复用命令 |
| `principle-encode-lessons-in-structure` | 原则 | 重复规则转约束 |
| `principle-exhaust-the-design-space` | 原则 | 比较架构方案 |
| `principle-experience-first` | 原则 | 核对用户体验 |
| `principle-explain-the-number` | 原则 | 说明测量口径 |
| `principle-fix-root-causes` | 原则 | 定位首次错误 |
| `principle-foundational-thinking` | 原则 | 基础数据结构 |
| `principle-guard-the-context-window` | 原则 | 压缩日志 |
| `principle-laziness-protocol` | 原则 | 避免冗余抽象 |
| `principle-make-operations-idempotent` | 原则 | 重复投递只结算一次 |
| `principle-migrate-callers-then-delete-legacy-apis` | 原则 | 迁移后移除旧接口 |
| `principle-minimize-reader-load` | 原则 | 缩短阅读路径 |
| `principle-model-the-domain` | 原则 | 表示领域状态 |
| `principle-never-block-on-the-human` | 原则 | 授权内先做可逆步骤 |
| `principle-outcome-oriented-execution` | 原则 | 按结果推进迁移 |
| `principle-prove-it-works` | 原则 | 实操核对产物 |
| `principle-redesign-from-first-principles` | 原则 | 复核设计 |
| `principle-separate-before-serializing-shared-state` | 原则 | 隔离并发写入 |
| `principle-sequence-verifiable-units` | 原则 | 拆成可复测任务 |
| `principle-subtract-before-you-add` | 原则 | 先清理冗余 |
| `principle-test-behavior-not-implementation` | 原则 | 断言外部行为 |
| `principle-type-system-discipline` | 原则 | 限制类型逃逸 |
| `recall` | 流程 | 授权内恢复上下文 |
| `reflect` | 流程 | 提取经验 |
| `reframe` | 流程 | 澄清术语 |
| `setup-pstack` | 流程 | 显式配置技能 |
| `sharpen` | 流程 | 收紧提示范围 |
| `show-me-your-work` | 脚本 | 本地TSV决策记录 |
| `statechart` | 脚本 | TLC检查和Lean审计及出图 |
| `swarm` | 流程 | 授权后分工与收口 |
| `tdd` | 流程 | 同名优先Matt行为测试 |
| `teach` | 流程 | 同名优先Matt讲解 |
| `technical-writing` | 流程 | 组织教程与参考 |
| `typescript-best-practices` | 流程 | TS接口与类型设计 |
| `unslop` | 流程 | 删去空话 |
| `why` | 流程 | 回溯设计理由 |
