# QA-RECOVERY · MP-002 / MP-003 回环故障叠加

业务基线 `b2924c4aef53f3b72d435bddd0e521ec363a31b1`，分支 `work/back-recovery-1230`，Node 26.14.0。仅新增后端专测与本证据。使用本树 PlatformMediaClient、completePlatformWrite、合成媒体、回环代理及存储与执行模拟器。端口由系统分配，测试结束关闭。未连接其他树、共享数据库、容器或真实服务。

## 范围与判据

[历史演练](../QA-RECOVERY.md) 记载旧双仓两轮 205 项，含容器与卷恢复。[Worker 记录](../worker-outbox-recovery.md) 已覆盖租约接管、重绑、预算与 outbox。既有 mp-003-simulator-derive 单测分别覆盖回执丢失、授权恢复、取消。以上不计入本版通过数。本次仅补同一订单跨多次故障的两条路径。

1. MP-003 0.3.2 裁剪任务受理 202 后代理丢响应，提交子进程在收到 ambiguous 后 SIGKILL。新客户端首次查单离线，返回 unknown 且禁止自动补交。恢复按原键查到 queued，派发一次，用量 reserved 0。执行完成后 MP-002 确认 201 再次丢响应，复用写入 ID 得 200。错误摘要确认 409，正确摘要再确认返回同版本。产物读流中断后回读原版本，再读产物，分别逐字节比对。用量接口断连报 UNAVAILABLE，恢复后同键故意重放，仍为同一执行、同一输出写入 ID、同一用量 ID，settled 1。
2. 同样的宕机与查单故障后，取消 202 丢响应。查单 cancelled 无输出，重放取消、迟到完成、未写入确认 409 后用量仍为 released 0，原片逐字节相同。回退覆盖原版本读取与预留释放。

## 复跑

```sh
mkdir -p .cache/back-recovery
TMPDIR="$PWD/.cache/back-recovery" node --test --test-timeout=20000 apps/api/test/back-recovery.test.mts
node_modules/.bin/oxlint --type-aware --deny-warnings apps/api/test/back-recovery.test.mts apps/api/test/support/back-recovery-submit.mts
```

首次定向 lint 检出 GET 带请求体和异步事件回调问题，限定 POST、拆分事件处理后退出 0。行为测试未出现产品首败。外层 40 秒超时，子进程 6 秒，HTTP 客户端 3 秒。以下为本树实测输出，退出 0。

```text
✔ QA-RECOVERY 提交宕机后查原单，确认回执丢失、读流中断与用量重放 (191.284458ms)
ℹ {"source":"2033430051065a87af654fa35570925ce339db1be9fa678a0152001f893f433e","output":"e5ef1f0ed7edb98f0dc8d945816b70bf29a96d76620603b2568b04c52c12d8c5","bytes":16044,"media":[["POST","drop-after-forward",202],["POST","offline",null],["POST","forwarded",200],["GET","forwarded",200],["GET","offline",null],["GET","forwarded",200],["POST","forwarded",202],["GET","forwarded",200],["GET","forwarded",200]]}
✔ QA-RECOVERY 取消回执丢失后重放，迟到写入不能消耗已释放用量 (118.473708ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 544.653667
```

## 签收边界

[ENG-COS](../ENG-COS.md) 记载已授权直传、续传和回读，但指向的 .cache/uat-delivery-1228 与 .cache/archived-worktrees 在本树缺失。[MP-COST](../MP-COST.md) 为合成账单，未取得对应真实供应商原单。真实桶重启回退和逐单实扣阻塞，未外联补取。计量断言限模拟用量接口，未验业务账本或资金划转。宕机限提交客户端，执行和存储桩保留状态，未重演服务进程、数据库、双仓部署或镜像回退。纯后端无页面截图，未跑全仓 verify。

按 pstack 的 principle-test-behavior-not-implementation 核公开结果，principle-make-operations-idempotent 核故障后同键重放，principle-prove-it-works 核原片与产物实字节。
