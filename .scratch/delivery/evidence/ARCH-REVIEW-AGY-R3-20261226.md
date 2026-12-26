# AGY 第三次增量架构评审

日期　2026-12-26

版本　送审快照为 Optisensus `feature/sunwentong@cea83bf8`、tc-agent-runtime `feature/sunwentong@d5075a04`。未合入的 `work/contract-sync-r1`、`work/media-probe-r1`、`work/arch-b2-admin-r1`、`work/arch-depth-artifact-r1`、`work/budget-unification-r1` 不计为已完成。

复跑　由 sunwentong MacBook 的独立 agy 线程完成，使用 Gemini Helium XHigh、完全访问模式、非 Plan，只读评审两仓已提交快照。未读取 `references/`，未修改两仓，未读取或输出密钥、令牌、JWT 或签名 URL。

结果　顶层架构继续成立，允许继续并行派发剩余整改工单；B1（Optisensus 业务侧）、B2、B3、B4、B5/B7、B6 仍是生产放量阻断。本轮不是最终 QA-FINAL 签收，全部阻断合入并锁定两仓版本后还需重新做全量复审。

## 本轮新增确认并已修复的平台缺口

| 问题 | 影响 | 处理结果 |
|---|---|---|
| 统一出站策略未禁用 Node 全局 keep-alive Agent 连接复用 | 已有套接字可能绕过 `createPinnedLookup` 的固定解析校验 | 已在 `5795792d` 为 HTTP、WebSocket 与媒体 Worker 授权请求统一设置 `agent: false`，并补连接隔离回归测试 |
| DNS 与连接/响应头各自计时，最坏可超过调用方总超时 | 出站总时限不可预测 | 已改为共用同一 deadline，并补慢解析加慢响应回归测试 |
| 未覆盖 RFC 8215 本地 NAT64 `64:ff9b:1::/48` | 特殊 IPv6 地址可漏过分类 | 已补分类和测试，并保持 API/Worker 出站策略逐字节一致 |
| TTS 归档通过平台外部 baseUrl 对自身做回环 PUT | 生产禁止私网出站时，TTS 归档确定性失败，且绕经 Nginx/TLS | 已改为调用进程内 `importGeneratedObject`，移除无用授权与回环请求 |
| 配置辅助服务身份或平台管理员但漏配业务主/管理员公钥 | 部分配置会被静默忽略，服务以未配置鉴权状态启动 | 已改为启动期 `ConfigError`，并补配置回归测试 |

修复提交 `tc-agent-runtime`：

- `5795792d` `fix(platform): close outbound review gaps`
- 完整复跑：在 tc-agent-runtime 执行平台完整验证 `platform:verify` 通过。SDK 13 项、数据库 51 项、平台 API 478 项、媒体 Worker 92 项、构建与进程级验收 11 项全部通过。

## 仍然保留的阻断项

| 编号 | 当前判断 | 最小整改边界 |
|---|---|---|
| B1 | 平台侧已关闭；Optisensus 仍有 5 处业务 JWT 自签 `media.worker`，以及业务身份自签 `storage.admin` 调清理 | 合入 probe 迁移后清理全部业务侧特权 scope；JM 彻底删除只释放 Hold，物理删除交由平台 `StorageCleanupScheduler` |
| B2 | 仍为阻断 | 完成管理员 RBAC、短时账户会话和真实 `actorId` 审计，移除生产静态 `OPTISENSUS_ADMIN_TOKEN` 回退 |
| B3 | 仍为阻断 | 深度视频二进制迁出 PostgreSQL，使用平台对象版本与 Hold，旧记录按 expand/contract 兼容迁移 |
| B4 | 仍为阻断 | 对象存储和业务大文件改为流式或分片，对象 I/O 移出数据库事务，统一 Nginx 16 MiB、WriteGrant 与业务上传上限 |
| B5/B7 | 仍为阻断 | 将 Docker 控制、挂载、孤儿回收和容量账本抽离到独立 render-worker；统一 UID/GID，明确内存、tmpfs、临时盘和并发预算 |
| B6 | 仍为阻断 | 完成 version + leaseOwner 围栏、结算扫描防饥饿、Outbox 退避/死信、JM 单账本单连接和预算默认 fail-closed |

## 重要但不升级为当前阻断的事项

- 契约镜像仍需一次性同步 MP-002、MP-005、MP-006；请求侧 `contractVersion` Schema 的兼容窗口应与运行时一致，不能只写当前版本 `const`。
- 清理扫描应补时间条件、分批上限与错误日志；多实例部署前增加领导者锁或显式启用开关。
- 媒体 Worker 授权客户端应继续复用统一解析和超时辅助函数；当前先保证禁止连接复用和 3xx 拒绝。
- I4 FFmpeg/CJK 字体基线、I6 语音异步推进与 Worker 有界并发、I7 目录收敛均可在阻断项合入后收口，不在本轮阻断并行。

## 后续顺序

1. 立即并行推进 W1 平台增量、W2 B1 业务侧、W3 B2、W4 B3、W5 B6。
2. W6 契约与文档同步等待平台 OpenAPI 兼容窗口修正后一次完成。
3. W7 B4 与 W8 独立 render-worker 在 B1/B3/B6 稳定后并行接入。
4. 全部阻断合入并锁定两仓提交后，重新打包只读快照，由新的独立 agy 线程完成最终全量架构与底层复审。

原始审查终端：`sunwentong-macbook/t1j`（Space `optisensus-arch-review-20261226-r3`，标签页“三次架构审查”）。
