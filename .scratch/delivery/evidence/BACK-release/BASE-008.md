# BASE-008 对账续核

业务 b2924c4ae，工作树 work/back-release-1230，父 t192。复用 [BASE-008](../BASE-008.md) 的 external 租约修复、[双仓合成记录](../qa-final-1228/integration-a09.json) 和已合入的 380dfbc99 / 0747794bb。原轮首超时、后两次通过来自交接。本树未取得该轮首败跟踪，未复现相同超时，无法认定同因。

## 复现与修正

在正式联调页先结算，再令重复对账 POST 成功、随后页面读同单账本 GET 503。页面已有四条记录并明确显示错误，原 repeatReconcile 却通过。它只等任意 reconcile 后缀的响应和可沿用的成功状态，没有拒绝重复对账页面错误。独立读取账本恢复 200 掩盖此次失败。两轮 usageId 也均在最后一次对账后才读。

现按项目、任务精确匹配 POST 与随后同单 GET，拒绝失败刷新，在各轮分别保存页面用量号。用任务号、执行号、用量号绑定两单位预占与流水，重复对账逐条比对原流水，容许乱序。已有成功后只读重查逻辑不变，未加长超时、重发任务或改变结算实现。补充失败状态、忙碌和条数诊断。未改两仓业务、前端、公共配置或工单。

## 本树证据

专属目录 .cache/back-release，以下为其相对路径。使用 pstack 的 fix-root-causes、make-operations-idempotent、test-behavior-not-implementation、prove-it-works。Node 26.14.0，离线构建缓存副本，正式 API、Web、临时 PostgreSQL、MP-003 本机模拟器，浏览器拦外联。未调用真实供应商、生产或付费。未重跑双仓全流程和全仓门禁。

- settle-web.log：缓存 apps/web 执行 playwright test base-008-integration-settlement.spec.mts -g ' BASE-008 ' --workers=1 --repeat-each=2 --global-timeout=240000。三项两轮 6/6。首次返回旧预占后自动读回、持续待核后停止并手动重查、首次读取失败后恢复。只读刷新不增加提交。
- probe-red.log、probe-first.log：两次建库前地址池耗尽。第二次副本仍引用默认 Compose。probe-second.log：改用缓存 probe-support/compose.test.yaml，仅加独占 10.242.197.192/28，保留回环、随机批次、临时卷与集群身份核验，复现 503 accepted 为 true。未清理其他网络。收到串行要求后等旧组回收，核本树工作目录无遗留，再用默认配置单组复验。
- probe-green.log：缓存 node_modules/.bin/playwright test -c tools/dev/integration/probe.config.mts --reporter=line，单工 1/1。探针复用原专测的 dispatch 和隔离夹具，在工具副本仅开放结算函数入口。首次注入旧预占，刷新后结算 1200 ms、360 微元，成功重复对账用量号一致。再注入一次 503 被拒，独立查库接口仍为相同四条流水，仅一次 tasks 创建。测试后按 project.working_dir 查本树容器为空。之后仅补失败诊断与错误码兼容。
- unit-red.log、unit-green.log：根目录 node_modules/.bin/vitest run tools/dev/integration/browser-usage.test.mts，增加两个断言入口前 2 失败，补齐后 3/3。覆盖错任务、旧用量、等额换流水、乱序和单位互换。工具缺陷首败依据为实页探针。
- .cache/base008/verified.png SHA-256 为 9a46296908d761c6d31c4e703fb966e08c5c4f1871f4538ab5bda8e544919f12。待核图同目录 pending.png。实页只证明合成行为，不代表真实渠道结账。
- 补充诊断后，check-response.mts 的三组合成响应均符合预期，忽略异单与先到旧查询，区分首轮 POST 和重复 GET 的错误码。正常钩子首次缺原型检查依赖，从离线缓存按锁文件补齐后复跑。
