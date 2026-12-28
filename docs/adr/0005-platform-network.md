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

**已部署记录**　2026-12-25 核对的中台版本为`ff502db5c94e`。当时平台路由的请求体上限为 16 MiB，默认分片为 5 MiB。

**本地代码**　中台提交`15d4e689`的`platform/deploy/nginx-platform-api.conf`保留普通请求 16 MiB 上限。仅对象授权路径`/platform-api/v1/cos/grants/`接受至多 2048 MiB 的请求体，放行 GET/HEAD/PUT/POST/OPTIONS（GET 隐含 HEAD），关闭该路径的访问日志和错误日志。POST 与 OPTIONS 继续由 API 校验来源、动作和签名，其他方法由 Nginx 拒绝。存储服务仍按`platform/api/src/storage/config.ts`和每次授权校验，默认对象上限 128 MiB、分片 5 MiB，可配置上限分别为 2 GiB、64 MiB。变更限额时同时核对授权、服务与代理。模板尚未据此部署，不能用代理上限推断当前环境的可用容量。

## 待提供项

| 项目 | 用途 | 状态 |
|---|---|---|
| `tc-agent-runtime` 服务器内网 IP | 设置 `PLATFORM_API_HOST` 和 Nginx 上游地址，仅公司内网可达 | 已确认：`172.17.32.15` |
| Optisensus 服务器内网 IP | 核对 Optisensus 到中台及中台到 Optisensus 的网络路径，用于部署记录，不作为访问白名单 | 待负责人提供 |

内网 IP 只用于部署配置与本记录。源码不硬编码具体地址。已核对现有 Nginx 无 `/platform-api/` 冲突，既有 BoomAI 与 SCRM 路由保持原样。

## 验证

[ENG-ENV 跨机记录](../../.scratch/delivery/evidence/ENG-ENV.md)已收口。macOS 与 Windows 的 HTTPS 健康、版本与就绪检查通过，匿名访问受保护接口返回 401。旧版本还完成 29 项合成服务身份、授权、断传续签、Range、命名空间隔离与清理检查。WebSocket 升级和超时配置已核对，未实际等待完整 10 分钟。BoomAI 和 SCRM 保持原样。

[QA-FRAME](../../.scratch/delivery/evidence/QA-FRAME.md) 单列网页与后台对账证据。本轮对象存储使用文件系统模拟器，真实 COS 留待取得测试环境后联调。真实 Seedance 和模型效果分别按 QA-JM 与 QA-AI 验收。新提交的本机测试不能证明远端正在运行相同代码。

## 回退与复核

回退时移除新增的 `/platform-api/` Nginx 路由，停用新中台进程及其内网入口，不修改 BoomAI、SCRM 和既有证书。若单次同步任务需要超过 10 分钟，先评估任务是否应改为异步，再提高中台代码上限并更新本记录。两台服务器的内网 IP、Nginx 路由或超时策略变化时同步更新本 ADR。
