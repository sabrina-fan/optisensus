# QA-RELEASE 双仓集成准备

父终端 t192，2026-12-30 美西。仅新增本目录。**暂缓候选切换，正式签收阻塞。** 两个运行版本均早于候选且晚于手册回执。现网健康不证明候选可用。尚缺运行版恢复点、迁移演练、告警闭环以及前置七票的同版业务证明。实扣未知且可追溯时按待核处理，不单独阻止内部使用。

## 锁版和生产只读核验

| 项 | 业务 | 中台 |
|---|---|---|
| 本地候选 | work/back-release-1230 起点同 feature/sunwentong，b2924c4aef53f3b72d435bddd0e521ec363a31b1 | feature/sunwentong，13cf8c5743751bd7cd9ef8530925f1264513b521 |
| 运行证据 2026-12-31 02:53 UTC 起 | /api/health 为 ok，p0-753167252b6a，短号本地解析为 753167252b6a629bc1d0208bf8ca51448b34b4c9。/api/status 为 ready，workerReady=true | /platform-api/version 返回 fdbea6a64e4acde991b8c2af375f5deb8ecf5e2b，与 current 一致。/ready 首次缺跟踪头 400，补随机 X-Trace-Id 后 ready，workerReady=true |
| TLS 到期 UTC | 2027-03-26 07:59:59 | 2027-02-24 04:59:59 |
| 主机 | 独立 SSH 认证拒绝，无法核进程、磁盘、最新备份 | API、媒体 worker、nginx 均 active，数据盘已用 68%，余 33292468 KiB。旧备份清单存在，完整性未重验 |

按[当前手册](../../../../docs/launch-p0-commands.md)页首低频读取 HTTPS 及系统状态，未登录业务账号、连接生产库或接触订单写入。无模型调用、消费或重投。两个运行提交均为候选祖先。未读取其他工作树脏改动，其他并行提交待 t192 合入后重锁。此处不推断远端分支、CI 或制品完整性。

## 契约、配置和数据库

- 从两个运行版本的 Git 对象逐字比较 10 份 OpenAPI，候选 11 份。首次仅扫 contracts 少算 MP-002，补 apps/api/contracts 后复核。候选另过版本、摘要、请求响应约束及缺陷索引。新增 MP-005 0.9.0。先中台再业务，保留旧 0.8.0 路径。启用 TC_PLATFORM_MP005_VERSION=0.9.0 前核实签名声明 mp005Version、路径和已发布档案。错配不得降级重发。生产服务签名和双版本原键回读未验。
- 对照 apps/api/src/platform-readiness.ts、budget-policy.ts、jm/video-meter.ts 和中台 platform/api/src/config.ts。业务 OPTISENSUS_MODEL_METER_ONLY 与中台 PLATFORM_MODEL_METER_ALL 均需显式 true，各自控制计量路径。未读现网密钥或开关，需核两机批准值、服务身份、来源、COS 前缀、档案、价格及预算。CC0 自动同步和对外访问另核，默认 DNS 旧拒绝未消除。未见本轮批准计划与制品、配置、迁移、资源、凭据引用及回退标记的整套配对证明。
- 逐路径比 Git blob，业务 business 92→103，中台 28→28，旧 SQL 无删除改写。若从手册 cf81afa86425 / 897b215ba4ea 计算则为 +12/+2，会多算 text_usage_orders、meter_text、channel_meter。下附相对运行版本新增 11 份的 SHA-256。数据库实际迁移表、权限和行数待隔离副本核对，不能据源码宣布已应用。
- 170000 同前缀三目录按全名核。检查 bundle_batches 约束、历史重开和全文函数授权、跨画布快照、JM 旧任务空值、资产目录及节点订单唯一性。182000 用 pg_get_functiondef 文本替换，依赖既有上传守卫、资产与引用插入、绑定入口四处匹配，缺一抛错。恢复副本先核角色、迁移失败记录及校验和，再演练升级、二次无变更、旧稿重开与原件可取，禁止跳过失败或在现库试跑。

## 监控、备份和回退

业务日志脱敏用例 1/1。中台直接调用 sanitizeLogFields，合成授权头、嵌套令牌、URL 签名和 Bearer 均移除，traceId 保留。发布证据测试 4/4，覆盖错机错库、缺回退、混装、脏快照、过期和缺核心证据。仅验证合成拒绝与脱敏规则。未核生产日志落盘和保留、告警接收人、队列积压、磁盘阈值、证书续期、失败通知与恢复解除。

最后可引用的隔离恢复见手册，2026-12-30 中台 03:46:53 的 current-897b215ba4ea-1230（33 表、11936 行、1 序列和 storage.tar），业务 03:48:59 的 current-cf81afa86425-1230（147 表、1986 行和独立加密文件清单），各在对应服务根 backups。旧媒体缺 393 件，其中 27 条缺直接清理证明。保留最后副本。缺当前两库每日自动备份保留 7 天、每月选一份独立保留 3 个月、部署前额外快照、原件版本增量防误删、失败告警及从库记录打开媒体的演练证据。

任一版本错配、就绪失败、权限越界、媒体缺损、订单或金额异常即停受影响入口和派单。记录队列、待核单和新增写入，停写后保存双机配置、库和对象增量。按手册当前段校验 SHA256SUMS，在独立空库执行下列恢复，另目录恢复对象。先核权限、摘要、序列、增量对账和旧程序读写兼容，再按中台、业务顺序恢复匹配制品和配置，核版本、双机 ready、授权读取、跨账号拒绝和原单后再开放。未取得当前回退包及批准路径，阻断切换。不得直接切旧链接、覆盖原库或复用退役测试机命令。

```sh
pg_restore -h "${RESTORE_SOCKET:?}" -p 15378 --exit-on-error -1 -d recovery_probe < app.dump
```

## 业务与实证

[逐项矩阵](matrix.md)覆盖 IC 17、CY 16、JM 16，共 49 项和 56 张开发票。JM-003、012 分别归 JM-001、011。QA-PARITY 49/49 属历史开发，IC-014/015 按决定接受部分重叠短音效损失。CY-017～020 不计。QA-FINAL 旧批次 628/628，QA-TRACKING-1230 的 63c8fd45b 与候选在 apps/api、apps/worker、infrastructure、packages 无差异，复用已登记回放 5+5+6，未运行原版。旧 HOST、RUNTIME 完成记录不覆盖新部署。

[上线清单](../../../../docs/launch-p0-1229.md)与 [历史汇总](../QA-FINAL.md)记载 15 组 978 件演练、21 笔中 15 成功、2 独立取回、3 失败、1 未知，三份下载成片。未访问主树私有目录，未复算整批。按归档 worktrees.tsv 定位 20261230-zwm5401v 下各 files/.cache/p0-live-1229，仅查既有授权合成记录。

- budget-review-lifecycle-1229 的 final.tsv 为较早 15 单子集，调用和用量摘要各 15 个唯一，10 成功、3 失败、1 pending、1 unknown，实扣退款均未知。不可与 21 相加。glb-shared-1229 的 vad、dual-separation、dual-depth 末回执成功，前两项各 3000 audio_ms，另三份失败。旧分离和方图独立取回不计网关成功，即梦未知不重投。
- media-css-1229 的 order-1798555457275 原单调用及用量摘要匹配表首行。after 与 recheck 相同，订单、回执、用量、费用各一条。38830 tokens，计算 2.718100 元，实扣空。result.mp4 与 artifact 摘要一致，699336 字节，H.264 480×854 解码 97 帧。仅上游静物原片，不能签 JM 口型、真人或三份下载成片。
- 按[七票交接](../QA-TRACKING-1230.md)保留 QA-TEXT（109 Token 原单与模型档）、CHANNEL（真实账单与补算）、STORAGE（同版桶与清理）、ORIGINAL（逐件归属和恢复）、PROD-ACCESS（四角色隔离）、FLOW（历史失败逐例对齐及成品）、PERF（200 人和恢复边界）待签。SH 同名书、视频核价回焦及连接诊断须同版补证。JM-003、JM-013、IC-013 仅复用 t1gp、t1gr、t1gm 的同单交付，本次未代验。
- 前端单列交用户。IC 画布项目、Hypit 视频复刻与视频翻拍、Popost 场景、脚本视频，CY 工程剪辑及图书工作室，JM 连续口播与行程安排见清单入口差异。295px 侧栏旧全宽断言、Chromium 以外矩阵、CY 两项人工裁决和 Remotion 许可未闭环。未改页面、前端或浏览器 SDK，无截图。

## 定向复核

使用 pstack 的 principle-prove-it-works 和 verify-optisensus。工作目录独占 .cache/back-release。pnpm run doctor 离线自动创建依赖，已移入专属缓存。首轮模块定位影响 TS，直接运行 node tools/dev/doctor.mts 后 TS 7.0.2 通过，仍缺原型依赖和 Python .venv。未补前端环境。以下为执行入口，缓存脚本和日志供本机核查。未跑全量、终审、部署、推送。

```sh
C=.cache/back-release
git --git-dir="$HOME/Desktop/tc-agent-runtime/.git" archive 13cf8c574 platform/contracts platform/api/src platform/database/prisma platform/database/src/integration.test.ts | tar -xf - -C "$C"
node --import ./$C/deps.mjs tools/dev/compare.mts --pair "$C/platform"
python3 "$C/check.py"
python3 "$C/matrix.py"
(cd "$C" && node_modules/.bin/vitest run tools/dev/release-evidence.test.mts)
(cd "$C" && node --test --test-timeout=10000 apps/api/test/qa-sec-log-redaction.test.mts)
```

业务日志测试在缓存中以 Node stripTypeScriptTypes 转译 observability-log、observability-context，无完整构建。发布测试复制同版文件到缓存，超时 50 秒。status.py 只读探针逐项超时 9～14 秒，补头复核及 TLS 到期用 curl 单次上限 10 秒。以下为契约、迁移及原单摘要，最后两个散列分别对应历史表和视频。

```text
MP-002 两仓契约一致，版本 0.3.0，SHA-256 2324cbaa4d18c9b7abe0c514f9d8a929397878397ce1282c97a86402669811f7
MP-003 两仓契约一致，版本 0.1.0，SHA-256 1d9466932d9f5bd00bc6104e1d1150226799fdeaf2e0f1af96f4c3441598a512
MP-003-V2 两仓契约一致，版本 0.2.0，SHA-256 54a40a5cab271e0907b64db56f163aaafdd8aaa84fcad6d63450aaa039bffc7c
MP-003-V3 两仓契约一致，版本 0.3.0，SHA-256 63b00cb58051b0380c4f8ec7b8ddc0b1077ded0b954e419507e2657eaf86e6b6
MP-003-V3.1 两仓契约一致，版本 0.3.1，SHA-256 8e9198dfe6dda8b19da9a17d2e52dd2946c05972907e5f2e7928482408017be9
MP-003-V3.2 两仓契约一致，版本 0.3.2，SHA-256 783f68ebdacea08145d08e18177f8d279d93fdd1c5bf04b3653c325dad9f8f93
MP-005 两仓契约一致，版本 0.8.0，SHA-256 b90566be3743c58bab2111b3e910cd19733cfb4484849f11126cf84ba386d6c4
MP-005-V0.9 两仓契约一致，版本 0.9.0，SHA-256 5dd2e3db48852ca7c63165b931be73011b844a0cbe8f934dafbec7bb8e6438a9
MP-006 两仓契约一致，版本 0.5.1，SHA-256 54c826fa784da220394acd08778d650fdb29c75e42cce972293484da42e74ccb
MP-CNY 两仓契约一致，版本 1.0.0，SHA-256 150ff492c6d342627b4d9c896098b0a2a9240ebfebe4b602852444ff076b83ad
MP-COST 两仓契约一致，版本 0.8.0，SHA-256 5433acdd5dd2a83eebdd723b5f632bce62567b5aa096dc356185408ee9edd280
两仓缺陷索引通过 .cache/back-release/platform
753167252b6a 92 b2924c4ae 103
20270101130000_sh_project_create_intents 8c205ea42f7735883153446ccf8c1e50299c18279b97adf1bcf187b79e5e6d5e
20270101140000_ic_generation_history 2ea294173650d18f3e958da160460f2b32849b4b53554e35fb9c6229d8f6f8dd
20270101150000_jm_task_create_digest a8e3afb03df68946c5d53d7dc75924cab4ab5a03d0ad3148be0cb2692b5aae91
20270101160000_jm_task_create_default_library 55548e4e4e05f5da87d1f64dd4508f1e6e642e3a1fffcc65f9c21d90a811d43d
20270101170000_bundle_cc0_source 1e6ef8b11cbc8eabf60e310056cfa2c22ffdbe42ab0a4d1bc4e8bf211b9954cb
20270101170000_cy_history_reopen 54c175f66e30a8e7ec55e3509c5cb45fdcbfbe1d184316ec002e45ce6c26eef9
20270101170000_ic_canvas_clipboard 0ef46f47a6bc6642d72e67195202ff4259fab5ccaff215fee3db6d3ec9729c5c
20270101171000_cy_history_fulltext 5821c287e8fc80f7cca496c403e5e6f9677c276a1a4d1431c879bd50304c1b32
20270101180000_asset_catalog 2f8cff3212026c1d62516f062654a1582d853396e0bb7465d89906e8b7494421
20270101181000_canvas_node_orders 157a0c055d20e31ff83c46d6e6e4c11450130fae314d38a45002b7d01abdedc3
20270101182000_ic_library_reuse 60223794cf228696edee521ad73dab7f5b7c0306b4382823ff778c108d426bdd
fdbea6a64e4a 28 13cf8c574 28
753167252b6a fdbea6a64e4a 10 identical
b2924c4ae 13cf8c574 11 identical
8b777ea775ec9fa881d8eb363818d7dc8e71db5c0b80554f8d9c2e22f67cf6ea Counter({'succeeded': 10, 'failed': 3, 'pending': 1, 'unknown': 1})
succeeded {'outputTokens': 38830, 'totalTokens': 38830} {'currency': 'CNY', 'amount': '2.718100'} 676b126e27c2fdd9e7a6611c5cc531399275cef0f07fe7fd4f19646abeb7df6c
```

首次正常提交钩子因依赖已移入缓存，缺 @ast-grep/napi。临时还原本树离线依赖后按原钩子重试。
