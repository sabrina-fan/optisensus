# MP-CNY 双仓人民币金额与历史兼容

版本　业务基线 e0929c5f，数据库 143f2d81、483ee320，API a002f425、2da18b7f、81836381、8b44e85c，三台回环 898b636d，Web 1865c32b、ee34619e、bff0d4f1，形式模型 80f23219，整合 2f72a89c。中台由 4b7fc3c1 经 3c6d227a、2013b312、8163e46b 到 a26e3d84。

复跑　中台运行 `pnpm --dir "$OPTISENSUS_RUNTIME_ROOT" run platform:verify`，业务运行 `pnpm build:business`、`pnpm contract:compare "$OPTISENSUS_RUNTIME_ROOT/platform"`、`pnpm test:registry`、`pnpm formal`、`pnpm architecture --fitness`。两仓已构建且使用隔离 Docker 时，执行 `node --test --test-timeout=240000 apps/api/test/qa-cny-runtime.test.mts`。业务库目录运行 `node --test --test-timeout=110000 test/cny.test.mts test/ownership-registry.test.mts`。

结果　临时 PostgreSQL 17、Redis、双仓 API 和 Worker 本机回环通过。业务库与归属 11/11，中台旧新写法并发 20 组各记一次。三台各两种客户端共六场景及父测试 7/7。仅测试合成账本和合成媒体，未操作生产数据，真实账本最大值未知。

## 金额边界

| 使用方 | 约定与兼容边界 |
|---|---|
| 账户、价目、预留、流水 | 业务库六表含下行两表，共 16 列。旧整数微元和明确的 feeCurrency=CNY 派生只读 DECIMAL(18,6)。授权后的金额对象使用 currency 和十进制字符串 amount。冲正流水保留符号。 |
| 即梦任务和轮次 | 旧浮点列仅接受安全整数微元。9007199254740991 可表示，9007199254740992 和 100.25 阻断。积分、时长、次数、Token 不换算。即梦渠道切换另验 JM-CNY。 |
| 中台用量明细与合计 | 逐条 quantityCny、同来源 measuredCny 和 estimatedCny 分开。混有未确认币种时对应合计为空。旧微元不能无损表示时不输出近似值。 |
| 模型调用与页面 | 新客户端用 X-Optisensus-Money 请求 CNY 投影。旧调用保留旧形状，旧币种不明时无人民币投影。旧客户端不因重放给原单补币种。 |

已覆盖零、0.000001、3.256800、100、999999999999.999999 元。十进制原文禁止超精度、指数、非法负预算及双字段冲突。旧业务 number 通道上界 9007199254.740991 元，超界拒写。中台直接写入超精度 3.2568001 曾被数据库舍入，在包写入边界补验原文。其他首败包括业务缺投影列 42703、中台旧约束 23514、旧取帧和管理账表越界、旧图书明细遗漏。迁移、原单位明细、窄屏逐格复验分别通过。Web 执行 `node --test apps/web/test/mp-cny-display.test.mts`，窄屏与桌面账表 3/3。

## 账本与切读

- 六组本机回环在 bff0d4f1 与 a26e3d84 联测。每单由 100.000000 元预留 3.256800 元，可用 96.743200 元，排队后取消恢复 100 元。重复取消不增加流水，另一个用户查账与取消均 403。旧写入 101000001 微元在已核币种账户读回 101.000001 元。
- 业务库独立样例并发确认 3.100000 元后只有一笔实扣，预留清零，余额 96.900000 元。末表冲突与缺单清单均整批回滚。中台重复部署、在途记录、先旧后新与先新后旧回放均通过。
- 先扩列，保留历史原始回执。业务库迁移目录的 `cny-confirm.sql` 只按已核凭证和逐行清单执行。切读前另跑业务 `cny-check.sql` 和中台 `check-cny.sql`，逐账户和逐单核笔数、总额、在途与最大值。未确认币种、非整微元或越界时保持旧读并报告，禁止批量猜测。
- Cny.smt2 检查整微元还原、未知币种、可表示上界和零值。模型不覆盖数据库锁与供应商扣款。实际供应商导入另见 [MP-COST](MP-COST.md)。
