# AGY 第四次增量架构评审

日期　2026-12-26

版本　送审快照为 Optisensus `feature/sunwentong@1c9787c9`、tc-agent-runtime `feature/sunwentong@5795792d`。未合入的 contract sync、media probe、B2、B3、B6 工作树不计为已完成。

复跑　由 sunwentong MacBook 的独立 agy 线程完成，使用 Gemini Helium XHigh、完全访问模式、非 Plan，只读评审两仓已提交快照。未读取 `references/`，未修改两仓，未读取或输出密钥、令牌、JWT 或签名 URL。

结果　顶层架构继续成立，允许继续并行推进剩余工单；但快照基线仍不能进入生产放量或 QA-FINAL 签收。r3 后的平台整改修在正确边界，未引入新的系统性阻断。剩余阻断收口为 W1～W8，全部合入并锁定两仓版本后仍需新的独立 AGY 做最终全量复审。

## 已确认关闭的平台整改

- 统一出站网络已禁用 Node 全局 keep-alive 连接复用，DNS 与连接/响应头共用总超时，并覆盖 RFC 8215 本地 NAT64 `64:ff9b:1::/48`；API 与媒体 Worker 规范源逐字节同步。
- 服务身份默认剔除特权 scope，`clientId` 与公钥跨类互斥，身份类型强校验，`jti` 重放缓存采用最小堆并在额度耗尽时 fail-closed。
- 配置在服务身份或平台管理员缺少必要公钥时于启动期失败，密钥环可轮换。
- 媒体 Worker 的 CAS 配额隔离与 Compose 资源限制已落地。
- 平台侧 B1、I2、I3、I5（单实例）可确认关闭。

## 仍然保留的阻断项

| 编号 | 当前判断 | 最小整改边界 |
|---|---|---|
| B1 | 平台侧已关闭，Optisensus 业务侧仍为阻断 | 合入 probe 迁移后移除 5 处业务 JWT 自签 `media.worker`；删除业务侧 `storage.admin` 清理调用，JM 彻底删除只释放 Hold，物理回收交给平台 `StorageCleanupScheduler` |
| B2 | 仍为阻断 | 落地管理员 RBAC、短时管理员会话与真实 `actorId` 审计，生产禁止回退共享静态 `OPTISENSUS_ADMIN_TOKEN` |
| B3 | 仍为阻断 | 深度视频二进制迁出 PostgreSQL，使用平台对象版本与 Hold，旧数据按 expand/contract 迁移 |
| B4 | 仍为阻断 | 对象存储、Seedance 下载与业务大文件改为流式或分片，对象 I/O 移出数据库事务，统一 Nginx、WriteGrant、BFF 与业务上传上限 |
| B5/B7 | 沙箱基线已加固，执行器边界仍为阻断 | 将 Docker 控制、挂载准备、孤儿回收与容量账本抽离到独立 render-worker；对齐宿主与容器 UID/GID，增加硬临时盘、总并发与内存预算 |
| B6 | 仍为阻断 | 任务状态统一补 `version + leaseOwner` 围栏；结算扫描关联过滤并防饥饿；两张 Hold Outbox 补退避、次数上限、死信和错误码；JM 预算收敛到单连接单事务单账本；无预算账户默认 fail-closed |

## 重要但不升级为当前阻断的事项

- 契约漂移：中台 MP-005/MP-006 的请求侧 `contractVersion` Schema 仍固定当前版本，运行时却接受当前与上一版；Optisensus 镜像仍停留在旧版本。先在 tc-agent-runtime 改为兼容枚举，再一次性同步 MP-002、MP-005、MP-006。
- TTS 进程内归档仍先全量下载一次，再让媒体 Worker 从同一 URL 拉取一次，并依赖伪造 WriteGrant；并入 B4 改为流式归档、平台短时 ReadGrant 探测和结果升级。
- 存储清理扫描缺少 SQL 分批、时间过滤、结构化错误日志、`clientId` 归属边界和多实例领导者锁。
- 媒体 Worker 授权 DNS 解析尚未复用统一超时/取消包装；平台 Worker 客户端尚未统一禁用连接复用并拒绝 3xx。
- `docs/to-do-list.md` 尚未反映 r3/r4 最新结论，应在 W6 契约与证据同步时更新。
- I4 FFmpeg/CJK 字体基线、I6 语音异步与 Worker 有界并发、I7 目录收敛在阻断关闭后处理。

## 最小工单与顺序

| 批次 | 编号 | 范围 | 依赖 |
|---|---|---|---|
| 1 | W1 | 修正 MP-005/MP-006 请求兼容 Schema，补清理扫描与出站客户端收尾 | 无 |
| 1 | W2 | B1 业务侧清理，probe 迁移后移除特权 scope 与同步清理 | probe 迁移 |
| 1 | W3 | B2 管理员 RBAC、短时会话与真实操作者审计 | 无 |
| 1 | W4 | B3 深度视频对象存储与 expand/contract 迁移 | 无 |
| 1 | W5 | B6 任务围栏、扫描防饥饿、Outbox 退避死信、JM 单账本与默认 fail-closed | 无 |
| 2 | W6 | 同步 MP-002/MP-005/MP-006 镜像并更新文档至 r3/r4 | W1 |
| 3 | W7 | B4 流式对象 I/O、事务外对象操作、TTS/Seedance 与反代上限统一 | 建议 W2/W4/W5 稳定后 |
| 3 | W8 | B5/B7 独立 render-worker、UID/GID、硬配额与容量账本 | 建议 W2/W5 稳定后，可与 W7 并行 |

## 原始审查终端

- 终端：`sunwentong-macbook/t1k`
- Space：`sunwentong-macbook/spab4335a1d63c444e56974d26402a46d8`
- 标签页：“四次复审”
- 快照目录：`/Users/sunwentong/Desktop/optisensus-arch-review-20261226-r4`

最终判定：当前大方向允许继续并行开发，先执行 W1～W5，再做 W6，之后并行执行 W7、W8；全部阻断合入并锁定新提交后，重新打包只读快照进行最终全量架构复审与 QA-FINAL 验收。
