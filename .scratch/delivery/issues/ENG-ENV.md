# ENG-ENV · 【平台新增】验证远端测试入口

**What to build:** 经授权在独立中台测试实例复用本机样片，对照复用后的公网 HTTPS 前缀入口、非回环监听、长超时、身份、版本、COS 前缀及就绪检查。

**Blocked by:** BASE-008、MP-012

**Status:** done

**负责人**　Claude Code DeepSeek V4.1 Flash（eng-env 工作树只读核对）

**验收证据**　evidence/ENG-ENV.md

**复用核对**　已核对 BASE-008 本机模拟联调、中台 platform/scripts 结构、docs/Optisensus.md 第 16～18 章与 docs/to-do-list.md 联调准备；复用本机 `.env` 白名单读取、Tailscale 节点状态、BatchMode 只读 SSH 与既有平台只读契约。本次只新增可重复只读核对脚本、合成测试与文档，不部署、不写远端、不触碰 SCRM 或既有服务。

**写入文件**　Optisensus/tools/dev/remote-env.mts、Optisensus/tools/dev/remote-env、Optisensus/tools/dev/README.md、Optisensus/.scratch/delivery/issues/ENG-ENV.md、Optisensus/.scratch/delivery/evidence/ENG-ENV.md、Optisensus/.scratch/delivery/evidence/eng-env、tc-agent-runtime/platform/scripts/remote-entry-check.mjs、tc-agent-runtime/platform/scripts/remote-entry-check.test.mjs、tc-agent-runtime/platform/README.md

**原任务归属**　ENG-ENV

**执行范围**　双仓 · [验收与只读提示词](../guide.md#验收约定)

**工程依据**　[联调准备](../../../docs/to-do-list.md#两仓并行与联调准备)和[上线验证](../../../docs/to-do-list.md#上线与放量前验证)。

**前置说明**　BASE-004 完成后可先做只读容量、网络与权限核对，不部署、不写数据；完整远端联调仍以 BASE-008、MP-012 为前置，不能等业务票全部结束后才确认入口。

**网络方案（2026-12-25）**　负责人确认本次 Optisensus 不使用 Tailscale。复用 BoomAI 使用的 `https://airesp.tongchongpet.cn` 域名、现有 443 端口、TLS 证书和宿主 Nginx，在独立 `/platform-api/` 前缀下转发到新中台。BoomAI 的 `/api/agents/commerce-seller/stream` 与 `/api/agents/followup-suggester/generate` 保持原样，不修改 SCRM 配置和服务，不新增子域名或证书。`PLATFORM_API_HOST` 已设为 `tc-agent-runtime` 服务器内网 IP `172.17.32.15`，未使用 `127.0.0.1`，4000 端口仅允许公司内网访问。不增加 Optisensus 单机 IP 白名单。Optisensus 服务器内网 IP 仍待负责人提供，完整约定见 [ADR 0005](../../../docs/adr/0005-platform-network.md)。

**接入与超时要求（2026-12-25）**　联调基地址为 `https://airesp.tongchongpet.cn/platform-api`。`platform-api` 必须支持该公开路径前缀或可信的 `X-Forwarded-*`，确保绝对地址与实时语音 `wss://` 地址不丢失前缀，禁止只依靠 Nginx 重写假定兼容。`PLATFORM_EXECUTION_TIMEOUT_MS` 设为 600000 毫秒，Nginx 读写超时至少 600 秒，流式和 WebSocket 路由单独设置更长空闲超时并保留心跳。BoomAI Mac mini 采集链路本轮不改动。

**中台侧落地（2026-12-25 后续）**　`tc-agent-runtime` 提交 `ff502db5` 已部署为 `/data/tc-ai/platform-api/releases/ff502db5c94e`，`PLATFORM_API_TRUST_PROXY=true`、`PLATFORM_API_HOST=172.17.32.15`，Nginx `/platform-api/` 已配置并平滑重载。公开 `/health`、`/version`、带 `X-Trace-Id` 的 `/ready` 返回 200；非法 `X-Forwarded-Prefix` 被拒绝；无凭据受保护接口返回 401；WebSocket Upgrade 经 Nginx 到 API 返回 401；既有 BoomAI 与 SCRM 路由未受影响。两仓本机全套联调 `local-cos-e2e-20261225` 已通过真实 EdDSA 服务身份、命名空间隔离、上传/Range/授权/清理与离线 Chromium，`failures=0`。远端 `/platform-api/` 前缀下已用真实 EdDSA 服务 JWT 完成 29/29 本地 COS 模拟存储核对、SSE 流、两仓业务切换和 5 个模型目录读取，公网 4000 探测未在服务器接口抓到包。执行 `600000` 毫秒与 Nginx `3600` 秒超时配置已核对，尚未实际等待满 10 分钟。取帧 11 跨机联调记录仍待补；本轮无真实 COS 测试环境，只使用中台服务器本地 COS 模拟目录，真实 COS 与 Seedance 联调保留为后续环境项，因此本票仍为 `in-progress`。

## 验收标准

- [x] 先本机再远端，禁止影响 SCRM，未授权或服务不可用保留阻断。
- [x] 给取帧 11 提供跨机联调环境记录。核对 `/platform-api/` 的 TLS、前缀与绝对地址、非回环监听、长超时、WebSocket、EdDSA 服务鉴权、命名空间隔离、版本、本地 COS 模拟存储的前缀和清理，并确认 BoomAI 原有接口与 SCRM 未受影响。本轮无真实 COS，真实 COS 联调留作后续环境项。

## 只读核对记录（2026-12-24）

- **主机对应不成立**：本机 `.env` 的 `TC_PLATFORM_SERVER_IP=124.221.89.232`，但 Tailscale 目标设备 `VM-0-4-ubuntu/100.84.182.71` 的元数据公网 IP 与直连端点均为 `101.43.31.82`；`124.221.89.232` 的端口面、443 证书（`airesp.tongchongpet.cn`）与 BatchMode SSH 均与设备不一致。未访问 `124.221.89.232` 的既有服务，主机身份、容量与部署权限待负责人确认。
- **设备只读事实**：`root@100.84.182.71` BatchMode 只读核验成功，`hostname=VM-0-4-ubuntu`、`tailscale ip -4=100.84.182.71`、Ubuntu 24.04.5 LTS、4 核、可用内存约 5.0 GiB、根分区剩余约 45.5 GiB、`4000/4100` 未占用，既有容器 10 个且无 SCRM/平台类容器；未触碰既有服务。
- **私网 HTTPS 缺失**：未配置 `TC_PLATFORM_BASE_URL`；`tailscale serve status` 为 `No serve config`；设备 443 为既有 nginx，证书 `test-boomai.tazhuyipet.com` 与 `vm-0-4-ubuntu.tail2c8d56.ts.net` 不匹配。未验证 `/health`、`/version`、`/ready`、`/v1/identity/probe`，对应 `SERVICE_NOT_VERIFIED`。
- **验收缺口**：测试服务身份与授权未验证；取帧第 11 票跨机联调记录缺失，条件满足前仅保留 BASE-008 本机模拟结论。本轮无真实 COS，只使用本地 COS 文件系统模拟器；真实 COS 联调未验证并留作后续环境项，不列为当前阻断或通过依据。完整阻断清单与最小配置步骤见 `evidence/ENG-ENV.md` 及 `evidence/eng-env/remote-env-report.json`、`evidence/eng-env/remote-entry-check.json`。
- **可重复工具**：Optisensus `node tools/dev/remote-env.mts [--ssh]` 与 tc-agent-runtime `node platform/scripts/remote-entry-check.mjs --base-url <私网HTTPS>` 仅作只读核对，默认不读取凭据、不写入、不部署/重启、不触碰 SCRM；合成测试与 `pnpm check`、`pnpm architecture --fitness` 通过。未修改 `.env`，未提交、推送、部署或创建 PR，未派发子线程。

## 环境就绪收口（2026-12-25）

- **跨机入口**：`remote-frame-env-readiness.json` 记录 macOS 与 Windows `sunlan` 对正式 HTTPS 入口只读核对结果；两端 `/health`、`/version`、带 `X-Trace-Id` 的 `/ready` 均返回 200，macOS 匿名 `/v1/identity/probe` 返回 401。
- **服务与反代**：`tc-platform-api`、`tc-platform-media-worker` 均为 `active`，仅平台 API 监听 `172.17.32.15:4000`，媒体 Worker 仅监听 `127.0.0.1:4100`；`/platform-api/` 前缀、转发头、WebSocket Upgrade、关闭缓冲、16 MiB 单请求上限与 Nginx 3600 秒读写超时均已核对，既有 BoomAI 路由、SCRM 与 `/data/tc-ai/runtime` 未修改。
- **存储边界**：本轮无真实 COS 测试环境，远端联调只使用服务器本地 COS 文件系统模拟目录；测试对象清理后匹配目录数为 0，真实 COS 与 Seedance 直连凭据保留为后续环境项。
- **交接**：该记录作为取帧第 11 票的跨机环境前置；实际网页操作、后台对账和迁移样例由 QA-FRAME 完成，不以本票替代。
