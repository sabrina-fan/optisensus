# ENG-API-INTEGRATION · 工作树成果合入与四域共享业务 API 全量核查修复

**What to build:** 将已验收且属于当前交付范围的工作树成果分批合入本地 `feature/sunwentong`。逐条核对 IC、CY、JM、Shared 的后端路由、共享业务客户端和页面，修复缺失接入、重复封装、错误映射和页面绕行。正式 React 与独立 HTML 执行相同业务操作时，使用同一套请求、授权、错误处理及重试规则。

**Blocked by:** 无

**Status:** in-progress

**负责人**　t1gf 负责本票核查和实施，t192 负责主线合入、架构门禁与最终复核。

**复用核对**　沿用第三批正式入口和 t1cy 历史差异核查，已交代码路径见 [changes.tsv](../evidence/ENG-API-INTEGRATION/changes.tsv)。本批仅写工单及独立证据。

**写入文件**　Optisensus/.scratch/delivery/issues/ENG-API-INTEGRATION.md、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/README.md、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/actor.png、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/behavior.tsv、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/cases.tsv、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/changes.tsv、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/identity.png、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/receipt-11.png、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/receipt-15.png、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/red-image.png、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/remaining.tsv、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/requests.tsv、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/review.tsv、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/routes.tsv、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/staticOnly.tsv、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/task-preview.png、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/trees.tsv、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/vision.png、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/voice-preview.png、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/wire-confirm.png、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/wire-recovered.png、Optisensus/.scratch/delivery/evidence/ENG-API-INTEGRATION/wire-stopped.png

**原任务归属**　ENG-API-INTEGRATION

**范围决定**　按用户要求由一张工程票统筹合入、核查、修复和复测。可先盘点，最终由主线程核准合入。复用[第三批工单](../third-increment.md)和[增量验收规范](../increment-acceptance.md)，原负责人继续交付在途功能，本票负责组合版本复验和未归属的共享层修复。保留已确认不做、暂缓及仅复核的范围。

## 逐树核对和分批合入

1. 记录盘点和签收时的主线 SHA、全部工作树路径、分支或分离头、提交、暂存及未提交文件、所属工单与负责人。基于提交祖先、补丁等价性和最终代码行为，识别变基、拣选、压缩合并及后续修复。逐项标明已合入、等价已合入、待合入、在途、阻塞或明确排除，附证据。
2. 重点核实 CY-REMOTION 的许可和渲染验收、跨画布剪贴板旧暂存副本、性能优化及第三批交付。不得重复合入等价改动，不覆盖在途文件，不清理他人工作树。未提交成果由原负责人完成交接。存在许可、测试或归属阻塞时记录原因、责任人和解除条件，不妨碍无依赖批次。
3. 在独立集成树按真实依赖组合已具备条件的增量。逐批核对冲突、行为差异、迁移顺序和回退办法，复测后由主线程合入。主线前进时重比差异，最终核对实际合入 SHA 和工作区状态。本票不包含推送、部署或删除分支。

## 双向核查并实施修复

- 从后端实际挂载的路由、方法、版本及 Web 代理开始，映射到共享客户端、导出、调用页面和测试。反向从 React、独立 HTML、公共组件及请求包装器追踪到最终路由。纳入动态路径、直接网络调用、事件流、上传、下载、授权签发和媒体消费。按操作核对参数、返回值、错误和副作用，区分多个入口复用一个操作与多步请求。
- 对每项浏览器业务调用，都经所属域的共享业务 API 层。缺客户端则补齐，有重复实现则合并并迁移全部调用方。修复页面自行拼接业务路径、重复解析、授权遗漏、错版请求及不安全重试。不得仅修改登记表消除报错。同步更新域导出、功能映射、操作清单、测试和必要的防回归检查。
- 服务端内部调用、身份守卫、代理转发、纯本地操作及已授权的浏览器原生传输逐项说明边界和验证依据。不得为覆盖数字公开内部结算等接口。授权申请仍走共享客户端，实际传输核对目的、版本、过期、撤权和错误恢复。禁止以代理或原生传输为由绕开业务客户端。
- 复用现有工作空间及项目权限、版本、任务、预算、计费和幂等规则。工作台不互引内部实现，公共层不反向导入工作台。不得放宽校验、屏蔽审计、抬高基线或增加平行 SDK。已登记但缺页面的操作按范围交原票补齐并复验。

## 验收标准

- [ ] 提交逐树处置表和实际合入记录。每项应合入成果可追溯到主线提交或等价证据。未交接、未放行及新出现的变更逐项复核，仍在范围内的阻塞不得签为完成。
- [ ] 提交四域双向对照表，至少列出功能号、入口、客户端、方法与路径、服务端处理、测试、结论和修复提交。全部适用业务请求通过共享层，未解释的缺口、页面绕行和重复业务实现均为零。
- [ ] 在基线和最终组合版本分别执行 `node tools/dev/business-api.mts && node tools/dev/business-api-report.mts`。核对当次报告的 `errors`、`gaps`、`remaining`、`staticOnly` 与 `review`，逐项附动态证据、已有等价测试或合理例外。不得凭旧报告、静态登记或条目总数签收。
- [ ] 对每个修复先记录原失败，再从公开入口复跑。覆盖正常操作、无权和撤权、切换账号或工作空间、超时回查、重复提交与版本冲突。涉及计费的验证不重复派单或扣费。双端适用时以相同输入核对结果和副作用。
- [ ] 在最终合入版本执行 `pnpm affected --plan`、`pnpm affected` 和 `pnpm verify`，回归受影响工作台、架构边界与操作登记。按实际变化追加契约、容器权限、迁移或形式化验证。自动化限测试环境和合成数据，拦截外联，真实外联及付费另行授权。
- [ ] 在本票留存版本、文件清单、首次失败、修复前后差异、运行编号、日志、页面截图或无法截图原因、例外依据和回退步骤。分列离线验证、真实联调、业务签收和未验范围，交 [QA-FINAL](QA-FINAL.md) 核对。

## 2026-12-30 独立交付

t1gf 在 work/api-integration-1230 交 [核查记录与回退](../evidence/ENG-API-INTEGRATION/README.md)、[逐树处置](../evidence/ENG-API-INTEGRATION/trees.tsv)、[操作矩阵](../evidence/ENG-API-INTEGRATION/matrix.tsv)、[挂载路由](../evidence/ENG-API-INTEGRATION/routes.tsv)、[原 21 项及新 17 项去向](../evidence/ENG-API-INTEGRATION/gaps.tsv)和[实测索引](../evidence/ENG-API-INTEGRATION/cases.tsv)。t192 已合代码 ed77d913c 至 b52e2b2e9。三台操作前身份、IC-003 正文与分张回执、JM-002 任务副本预览、JM-003 服务端拒绝见 REG-033～037。

组合双向检查 62 功能、118 命名空间、1236 操作、15 项缺口、0 错误。保留 27 文件及 36 条扫描表达式、547 个静态方法和 147 个复核项。操作级证据强度见各表，未取得完整行为凭证的条目尚未签收。真实取件、真人模型与成片对照由 t192 的 QA-REAL-ACCEPTANCE 分工。CY 图书开工后停止、JM 库组语速、识别前时长和备份下载四项待用户确认，未扩接口。

同版 affected 全量 8a6ce466bfbe42799db2cfeaca6c879a 通过，独立 verify 6337be1009fa470da39799b3aeec030c 在架构诊断 JSON 空输出失败。t192 负责门禁修复与组合复核。保留 Remotion、在途增量及 QA-FINAL 阻塞，验收框未勾选。
