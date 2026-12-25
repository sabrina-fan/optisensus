# ADR 0005　中台网络接入与部署约束

2026-12-25 采用并完成中台侧落地。负责人确认接入方式，`tc-agent-runtime` 服务器内网 IP 已确认为 `172.17.32.15`，Optisensus 服务器内网 IP 待提供。关联[架构设计第 17 章](../Optisensus.md#s17)和 [ENG-ENV](../../.scratch/delivery/issues/ENG-ENV.md)。

## 背景

Optisensus 与 `tc-agent-runtime` 分属独立仓库和服务器。本次不使用 Tailscale，不新增域名或证书，不为 Optisensus 单机增加来源 IP 白名单。BoomAI 已通过 `https://airesp.tongchongpet.cn` 使用宿主 Nginx 的 443 端口和 TLS 证书。新中台复用该入口时，不能影响 BoomAI 既有接口和 SCRM 配置与服务。

## 决策

| 项目 | 约定 |
|---|---|
| 正式入口 | `https://airesp.tongchongpet.cn/platform-api`，业务后端和 Worker 统一使用该基础地址 |
| Nginx 路由 | 在现有 443 站点增加独立 `/platform-api/` 路由，去掉前缀后代理到 `http://172.17.32.15:4000` |
| 既有服务 | BoomAI `/api/agents/commerce-seller/stream`、`/api/agents/followup-suggester/generate` 与其他既有路由保持不变，SCRM 服务和配置不修改 |
| 中台监听 | `PLATFORM_API_HOST=172.17.32.15`，不使用 `127.0.0.1`。4000 端口仅允许公司内网访问，公网不可达，不增加 Optisensus 单机白名单 |
| 直连边界 | 正式业务走复用后的 HTTPS 路径。中台内网 IP 与 4000 用于 Nginx 上游、内网健康检查和排错 |
| 反代与路径前缀 | `PLATFORM_API_TRUST_PROXY=true`，只信任 Nginx 传入的 `X-Forwarded-Proto`、`X-Forwarded-Host`、`X-Forwarded-Prefix`；校验值合法性并拒绝歧义头。绝对下载、上传、续签和语音地址统一使用外部基地址，实时语音继续生成带 `/platform-api` 前缀的 `wss://` 地址 |
| 请求与执行超时 | `PLATFORM_EXECUTION_TIMEOUT_MS=600000`。Nginx `proxy_connect_timeout` 为 10 秒，平台路由读写超时为 3600 秒，关闭请求缓冲并支持 WebSocket Upgrade。当前限制可接受，后续发现不足再调整 |
| 鉴权与隔离 | 继续使用短时 EdDSA 服务 JWT，校验签发方、受众、应用、租户、命名空间、权限和有效期。数据库、Redis、Worker、管理入口和 4000 端口不对公网开放 |

`platform-api` 已支持并部署公开路径前缀及可信反代头。当前 release 为 `ff502db5c94e`；静态存储分片上限为默认 5 MiB，Nginx 平台路由 `client_max_body_size` 为 16 MiB。后续若提高分片大小，必须同步核对反代上限。

## 待提供项

| 项目 | 用途 | 状态 |
|---|---|---|
| `tc-agent-runtime` 服务器内网 IP | 设置 `PLATFORM_API_HOST` 和 Nginx 上游地址，仅公司内网可达 | 已确认：`172.17.32.15` |
| Optisensus 服务器内网 IP | 核对 Optisensus 到中台及中台到 Optisensus 的网络路径，用于部署记录，不作为访问白名单 | 待负责人提供 |

内网 IP 只用于部署配置与本记录。源码不硬编码具体地址。已核对现有 Nginx 无 `/platform-api/` 冲突，既有 BoomAI 与 SCRM 路由保持原样。

## 验证

中台侧已核对 `https://airesp.tongchongpet.cn/platform-api/health`、`/version` 和带 `X-Trace-Id` 的 `/ready`，均返回 200；无凭据访问受保护接口返回 401，WebSocket Upgrade 已透传到 API。确认 BoomAI 原有接口、SCRM 服务和配置未受影响，公网直连 `124.221.89.232:4000` 超时。本轮没有真实 COS 测试环境，对象存储只使用本地 COS 文件系统模拟器，真实 COS 联调留作后续环境项且不得宣称已通过。独立测试身份下带前缀的绝对地址、授权范围、命名空间隔离、SSE、WebSocket、长超时、本地 COS 模拟器清理与 Seedance 联调仍待完成，完成前 ENG-ENV 不签收。

## 回退与复核

回退时移除新增的 `/platform-api/` Nginx 路由，停用新中台进程及其内网入口，不修改 BoomAI、SCRM 和既有证书。若单次同步任务需要超过 10 分钟，先评估任务是否应改为异步，再提高中台代码上限并更新本记录。两台服务器的内网 IP、Nginx 路由或超时策略变化时同步更新本 ADR。
