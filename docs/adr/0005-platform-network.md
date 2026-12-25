# ADR 0005　中台网络接入与部署约束

2026-12-25 采用。负责人确认接入方式，两台服务器的内网 IP 待提供。关联[架构设计第 17 章](../Optisensus.md#s17)和 [ENG-ENV](../../.scratch/delivery/issues/ENG-ENV.md)。

## 背景

Optisensus 与 `tc-agent-runtime` 分属独立仓库和服务器。本次不使用 Tailscale，不新增域名或证书，不为 Optisensus 单机增加来源 IP 白名单。BoomAI 已通过 `https://airesp.tongchongpet.cn` 使用宿主 Nginx 的 443 端口和 TLS 证书。新中台复用该入口时，不能影响 BoomAI 既有接口和 SCRM 配置与服务。

## 决策

| 项目 | 约定 |
|---|---|
| 正式入口 | `https://airesp.tongchongpet.cn/platform-api`，业务后端和 Worker 统一使用该基础地址 |
| Nginx 路由 | 在现有 443 站点增加独立 `/platform-api/` 路由，去掉前缀后代理到 `http://<tc-agent-runtime 内网 IP>:4000` |
| 既有服务 | BoomAI `/api/agents/commerce-seller/stream`、`/api/agents/followup-suggester/generate` 与其他既有路由保持不变，SCRM 服务和配置不修改 |
| 中台监听 | `PLATFORM_API_HOST` 使用 `tc-agent-runtime` 服务器内网 IP，不使用 `127.0.0.1`。4000 端口仅允许公司内网访问，公网不可达，不增加 Optisensus 单机白名单 |
| 直连边界 | 正式业务走复用后的 HTTPS 路径。中台内网 IP 与 4000 用于 Nginx 上游、内网健康检查和排错 |
| 请求与执行超时 | `PLATFORM_EXECUTION_TIMEOUT_MS=600000`。Nginx `proxy_connect_timeout` 为 10 秒，读写超时至少 600 秒，SSE、流式和 WebSocket 路由单独配置更长空闲超时并保留心跳。当前限制可接受，后续发现不足再调整 |
| 鉴权与隔离 | 继续使用短时 EdDSA 服务 JWT，校验签发方、受众、应用、租户、命名空间、权限和有效期。数据库、Redis、Worker、管理入口和 4000 端口不对公网开放 |

`platform-api` 接入前必须支持公开路径前缀或可信的 `X-Forwarded-Proto`、`X-Forwarded-Host`、`X-Forwarded-Prefix`。当前绝对地址逻辑按 `http://${Host}` 生成，只增加 Nginx 重写会导致协议错误或丢失 `/platform-api` 前缀。实时语音 WebSocket 必须生成带前缀的 `wss://` 地址。

## 待提供项

| 项目 | 用途 | 状态 |
|---|---|---|
| `tc-agent-runtime` 服务器内网 IP | 设置 `PLATFORM_API_HOST` 和 Nginx 上游地址，仅公司内网可达 | 待负责人提供 |
| Optisensus 服务器内网 IP | 核对 Optisensus 到中台及中台到 Optisensus 的网络路径，用于部署记录，不作为访问白名单 | 待负责人提供 |

内网 IP 提供后写入部署配置和本记录。源码与仓库不硬编码具体地址。部署前只读核对现有 Nginx 是否有 `/platform-api/` 冲突，有冲突时改用其他唯一前缀并同步文档。

## 验证

从开发机和 Optisensus 服务器核对 `https://airesp.tongchongpet.cn/platform-api/health`、`/version` 和 `/ready`。无凭据访问受保护接口应返回 401 或 403。用独立测试身份验证前缀、授权范围、命名空间隔离、SSE、WebSocket、长超时和清理。确认 BoomAI 原有接口正常、SCRM 未受影响、公网无法访问 4000，并记录两仓版本与 `traceId`。

## 回退与复核

回退时移除新增的 `/platform-api/` Nginx 路由，停用新中台进程及其内网入口，不修改 BoomAI、SCRM 和既有证书。若单次同步任务需要超过 10 分钟，先评估任务是否应改为异步，再提高中台代码上限并更新本记录。两台服务器的内网 IP、Nginx 路由或超时策略变化时同步更新本 ADR。
