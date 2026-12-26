# AGY 首轮架构与底层评审

版本　送审快照为 Optisensus `feature/sunwentong@9c9cd9d9`、tc-agent-runtime `feature/sunwentong@8925f750`；评审后已合入 tc-agent-runtime 统一用量 `5eb5703d` 与 Optisensus 文档对齐 `b4404243`，未合入整改分支不视为已实现。
复跑　2026-12-26 由 sunwentong MacBook 的 agy（Gemini Helium XHigh、完全访问、非 Plan、只读）完成首轮审查。未读取 `references/`，未修改两仓，未读取或输出密钥、令牌、JWT 或签名 URL。
结果　大方向可行，双仓契约、服务 JWT、共享模型目录、命名空间隔离、PostgreSQL Outbox、无网渲染沙箱和 TS7 门禁方向正确；生产放量前仍有 6 类阻断项。阻断项修复并复测后必须再次送审。

## 阻断项

| 编号 | 结论 | 证据 | 必须完成的整改 |
|---|---|---|---|
| B1 | 业务身份默认持有 `media.worker` 与 `storage.admin`，Optisensus 还主动签发这些 scope | `tc-agent-runtime/platform/api/src/config.ts`、`execution/http.ts`、`storage/http/cleanup.ts`；Optisensus `asset-kernel.ts`、`task-media.gateway.ts`、`jm-access.ts`、`canvas-frame-job.ts`、`platform-assets.client.ts` | 从默认业务 scope 移除两类特权 scope；worker 与清理使用独立 clientId、公钥和内部调度器；业务端停止签发和调用特权入口 |
| B2 | 平台管理员、开户与共享模型目录共用静态 `ADMIN_TOKEN`，审计缺少真实操作者 | Optisensus `identity.service.ts`、`model-config.service.ts`、`platform-admin-config.ts` | 独立管理员账号、RBAC 与短时会话，记录真实 `actorId`；静态凭据只保留受控 bootstrap |
| B3 | 深度视频二进制直接写入 PostgreSQL `DepthArtifact.data` | Optisensus `infrastructure/database/prisma/business/schema.prisma`、`apps/api/src/depth-settlement.ts`、`depth-store-records.ts` | 对象存储保存二进制并登记持有；业务库只保存版本号、摘要、大小、时基和元数据 |
| B4 | 中台存储、Seedance 下载和业务上传全量缓冲；部分对象 I/O 发生在数据库事务内；Nginx 16 MiB 与允许的 WriteGrant 大小冲突 | `platform/api/src/storage/{cos,complete-upload,read-grants,cleanup}.ts`、`models/seedance-provider.ts`；Optisensus `apps/api/src/main.ts`、`apps/web/lib/identity-proxy.ts`、`docs/adr/0005-platform-network.md` | 对象存储与业务网关改为流式 I/O；事务只处理元数据；预签名直传或分片；统一大文件路径和反代上限 |
| B5 | 渲染沙箱 `/tmp` 只有 64 MiB、挂载目录使用 0777、`tempDiskBytes` 无真实配额、缺孤儿容器回收、非生产环境可隐式回退宿主机，Docker 控制仍在 HTTP API | Optisensus `apps/api/src/render/{sandbox-config,sandbox-docker}.ts` | 取消隐式 local 回退；使用独立 UID/GID 或最小权限挂载；落实真实容量保护与孤儿回收；拆分独立 render-worker，避免 API 进程持有 Docker 控制权 |
| B6 | 任务状态更新缺版本/租约围栏；结算扫描会饥饿；资产 Outbox 无退避与死信；JM 预算跨连接双写；无预算账户时隐式放行 | Optisensus `task-dispatch.ts`、`task-execution.ts`、`task-store-worker.ts`、`asset-store-outbox.ts`、`jm/budget-settle.ops.ts`、`budget-lifecycle.ts` | 状态跃迁增加 version/fencing 条件；结算使用关联过滤与 `SKIP LOCKED`；Outbox 增加退避和死信；预算收敛到单账本单连接；免费或无预算模式必须显式配置并默认拒绝 |

## 重要问题

| 编号 | 问题 | 处理方向 |
|---|---|---|
| I1 | 计量与 probe/analyzeAudio 分散，部分媒体同步路径绕过容量管理与计量 | 统一用量已合入；probe 迁移与容量/计量接入在独立分支验收后复评 |
| I2 | 模型凭据主密钥固定 `primary`，不支持轮换；供应商视频 URL 与授权 URL 缺私网/特殊地址/SSRF 防线；存储签名密钥最短仅 8 字符 | 多 keyId 密钥环与离线重加密、域名/解析后地址校验、最小密钥长度；本地模拟保留显式开关 |
| I3 | 媒体 Worker CAS 先 rename 后淘汰，峰值可超配额；缓存与在途文件共享 512 MiB tmpfs；容器缺 CPU/内存/PID 限制 | 提交前腾出空间、拆分缓存与临时预算、补齐 compose 资源限制和真实盘余量预检 |
| I4 | 中台与业务仓 FFmpeg 5.1.9/8.0.1、CJK 字体版本不一致 | 对齐镜像基线或建立帧级交叉回归矩阵 |
| I5 | service-auth 的 jti Map 每次全扫，容量满会驱逐未过期项，多实例不可共享防重放 | 单实例改高效清理并容量满时关闭；多实例部署前使用共享防重放存储或网关校验 |
| I6 | 语音异步推进依赖调用方轮询，模型同步 HTTP 阻塞，业务 Worker 串行队头阻塞 | 后台异步推进、有界并发池、任务与 Outbox 分离调度 |
| I7 | Optisensus 扁平化，渲染控制混入 API，37 处本地 probe 尚未全部收敛 | 独立 render-worker、按工作台边界收敛目录、probe 迁移后仅保留确需的沙箱内输出校验 |
| I8 | 部分架构/待办文档与代码不一致 | 已由 `b4404243` 修正 PostgreSQL Outbox、当前目录与 MP-005/MP-006 版本；后续变更同步维护 |

## 可暂缓或部署前处理

- 观测表保留期、窗口聚合及三处观测细节。
- 中台 HTTP 显式超时、鉴权前解析边界。
- 中台边界检查补循环依赖与 OpenAPI 漂移检查。
- Worker 优雅停机超时改为非零退出码。
- `Origin`、MIME magic、`adminGrant` 和事件路由头身份等防御纵深。
- 真实腾讯云 COS、Seedance 正式凭据/档案，以及 Hypit、Popost、Remotion、商业字体和真人资料授权仍是外部发布阻断。

## 不采纳的方向

- 不引入 Redis/BullMQ 作为业务队列，继续使用 PostgreSQL Outbox、租约轮询和 `FOR UPDATE SKIP LOCKED`。
- 不把三工作台拆成三套 HTTP 微服务；只把持有 Docker 权限和资源峰值的渲染执行拆成独立进程。
- 不合并三工作台业务入口，不让中台持有用户账号、Cookie 或预算账本。
- 不放宽 NOINHERIT、TS7、`model.admin` 独立公钥、边界检查或类型豁免门禁。

## 整改派发与复评门槛

- 预算统一分支除收敛账本外，必须消除无账户默认放行和结算饥饿。
- probe 迁移分支合入后，核对旋转、VFR、PTS、endConfirmed、容量和计量，并保留渲染沙箱内部必要的输出校验。
- 认证、缓存/容量、渲染沙箱等整改分支均需先完成行为测试、静态检查与两仓契约核对，再合入主干；未合入分支不得写为已完成。
- 全部整改合入并锁定两仓同一组提交后，重新打包只读快照，由 agy 做最终全量架构与底层复审；有效阻断项必须修复、复测并复审通过，才能签收 QA-FINAL。
