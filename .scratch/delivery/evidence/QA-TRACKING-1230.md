# 第三批复核及八项 QA 交接核查

核查人 t192，业务版本 63c8fd45bdfb169d263b0f9927978bdd9157828b，中台 13cf8c5743751bd7cd9ef8530925f1264513b521。本文登记交接与证据，未作生产放行。

## 两张 CY 只读复核

[提交剪辑](CY-EDIT-FLOW-AUDIT.md)和[连续改片](CY-REVISION-CHAT-AUDIT.md)已由 t1fn 接收并交回。原父 t1cy，Claude Code，opencode-go/subq-savant-1.5，Max。原线程仅写入主树本机 .cache/t192-reconcile/cy-audit/ 的 00-receipt.md、两份同名报告和探针记录，故当时无工单提交。t192 已在本次提交登记为等待人工决定，没有重复派发。

主线程复核四个合成探针，输出与原报告一致。对照当前正式网页、共享客户端和后端，以下 9 个测试文件合计 58/58，四个实页文件串行退出 0。复跑使用隔离数据库、合成素材与拦截外联，先完成项目构建。原始日志在本机 .cache/t192-reconcile/cy-audit/current/ 和 .cache/t192-reconcile/third/qa/cy-browser.log。

```sh
node --test apps/api/test/{edit-revision-domain,edit-revision-look,editor-pause-domain,editor-pause-timeline,edit-approval-domain,animation-domain,editor-domain}.test.mts apps/web/test/{edit-revision-model,editor-pause-model}.test.mts
node tools/dev/node-test.mts --test-concurrency=1 --test-timeout=120000 apps/web/test/cy-{001-b-editor,006-edit-approval,007-edit-revision,007-parity}-browser.test.mts
```

## 八项 QA 责任和进度

[原范围](../production-scope.md)中八张票均未完成正式签收。下表区分历史执行人和当前在途人员。未找到独立负责人的部分由 t192 追踪，不能按票面状态直接重派。QA-FINAL 另由 t192 汇总。

| 工单 | 核实的执行人和归属 | 可复查结果 | 尚缺的证据 |
|---|---|---|---|
| [QA-TEXT](../issues/QA-TEXT.md) | t192 主线整合，未找到独立整票接单记录。计量工作与渠道组交叉 | 中台 bc8fc519、业务 3d4536dd 和 84a5bb80e 已有实现。原票记录 45 加 64 共 109 Token，实扣未知 | 各入口本地与生产实际版本、推理档、用量和账单逐单复核 |
| [QA-CHANNEL](../issues/QA-CHANNEL.md) | 原中台计量 t1cs、业务账本 t1ct、分段 t1cv、展示 t1cw，另有 t1d3～t1d7 分项。未见在跑的整票线程 | 8c684f192、bc2eb2ddf，双版签名模拟四单，重复账单八录四条。归档 xq-receipt9、xq-jmledger9 等 | 真实渠道回执和成品、实际账单与历史补算闭环。合成结果不代表真实渠道开通 |
| [QA-STORAGE](../issues/QA-STORAGE.md) | t1cm 旧树已归档 | xq-storage-1230 的 QA-STORAGE/QA-STORAGE.md。分拆复跑，续传、过期重新取件、撤权有证据 | 当前版本真实桶与三台操作逐项对照，含跨域及清理 |
| [QA-ORIGINAL](../issues/QA-ORIGINAL.md) | t1cj 旧树已归档 | xq-original-1230 的 QA-ORIGINAL/QA-ORIGINAL.md。三台授权样例、Range 206、匿名拒绝、损坏恢复和失败项重试有记录 | 逐件来源、所有者、目标版本、缺件及恢复对账 |
| [QA-PROD-ACCESS](../issues/QA-PROD-ACCESS.md) | t1ck 旧树已归档 | xq-access-1230 的 QA-PROD-ACCESS.md。跨域拒绝、切号和撤权有隔离测试 | 当前锁版四角色与真实生产会话矩阵 |
| [QA-FLOW](../issues/QA-FLOW.md) | 原接口 t1cn、IC t1cp、CY t1cq、JM t1cr。t1gf 只负责共享接入缺陷 | 旧 gaps8/coverage.tsv 为 1072 通过、11 失败。第三批组合 22/22、15/15 和本轮 21/21 是不同集合 | 逐例对齐旧失败与后继复验，核三台完整产物。不能把旧失败数当作当前剩余数 |
| [QA-PERF](../issues/QA-PERF.md) | t1ch 正在独立做 200 人补测 | 84747f4a6 已合。两核四 GiB 合成 100 人长组吞吐约 1.70 倍，P95 降约 45%，短组吞吐降 7%，峰值内存增 63 MiB | 200 人和恢复边界，不能外推生产容量 |
| [QA-RELEASE](../issues/QA-RELEASE.md) | t192 负责，依赖前七票 | 本地双仓版本已标明。业务组合 full 运行 d76b3929bb8942f1ba6a78ed13dbbf4f 通过 546 项 | 前置签收、双仓最终版本、生产运行与回退复验。未部署 |

派发证据位于本机 .cache/main-thread-1229/qa06-dispatch-*.json，历史清单位于 .cache/main-thread-1229/qa06/gaps8/coverage.tsv。旧树按 ~/Optisensus-Worktree-Archive/20261230-zwm5401v/worktrees.tsv 的归档目录定位 files/.cache/。本次未再发起外联、付费或生产操作。

## 已授权的三项历史回放

t1fx 在同一业务版本、同一资料快照下分三次执行。主线程逐份重算 results.json 的 SHA-256，核对快照并按编号取匹配集合的并集。[摘要与三份结果指纹](cy-review/replay-summary.json)。本机原件位于第三批集成树 .cache/replay-63c8fd45b/。

- IC-006 5/5，CY-011 5/5，JM-005 6/6，共 16 个回放样例，无差异。
- 普通离线检查为 71/74。每次单项授权为 72/74，另两项未选。三份去重为 74/74。该口径只覆盖已登记样例，与两项 CY 审计和八张 QA 的签收分别记录。
