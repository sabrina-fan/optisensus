版本　Optisensus `work/eng-env` 工作树基于 `2570846`，tc-agent-runtime `work/eng-env` 工作树基于 `47d48cc7`；均为未提交改动。Node.js 26.14.0、pnpm 11.21.0、TypeScript 7.0.2、Vitest 4.1.12。仅作本机检查、无写入的固定白名单只读 SSH 与无凭据只读 HTTP 探测；使用合成名称与合成测试，未读取或输出任何密钥/令牌，未部署、重启、安装、写入远端、触碰 SCRM 或既有服务，未提交、推送、创建 PR 或派发子线程。

复跑　Optisensus：`node tools/dev/remote-env.mts --help`、`node tools/dev/remote-env.mts --ssh`（报告存 `evidence/eng-env/remote-env-report.json`）、`pnpm exec vitest run tools/dev/remote-env/*.test.mts`、`pnpm fix tools/dev/remote-env.mts tools/dev/remote-env/*.mts`、`pnpm check`、`pnpm architecture --fitness`、`pnpm test`、`pnpm knip`（及 `pnpm verify`，记录既有阻断）、`python3 docs/check_tickets.py --write`、`python3 -B docs/check.py`、`git diff --check`。tc-agent-runtime：`node --test platform/scripts/remote-entry-check.test.mjs`、`env -u TC_PLATFORM_BASE_URL node platform/scripts/remote-entry-check.mjs`（报告存 `evidence/eng-env/remote-entry-check.json`）、`oxfmt --check`/`oxlint` 定向检查、`git diff --check`。

结果　远端入口核对**阻断，未通过**。`--ssh` 退出 1、`status=blocked`；阻断码：`BASE_URL_MISSING`、`PUBLIC_IP_MISMATCH`、`PRIVATE_HTTPS_NOT_CONFIGURED`、`SERVICE_NOT_VERIFIED`、`TEST_IDENTITY_PENDING`、`COS_TEST_STORAGE_PENDING`、`FRAME_11_REAL_ENV_PENDING`。测试与质量：Optisensus 新增 5 个测试文件 17/17 通过；`pnpm test` 退出 0（根 Vitest 24 文件 160/160、媒体 3/3、Python 22/22）；`pnpm check` 通过（JS/TS 1352 个、Python 10 个、TS 7.0.2）；`pnpm architecture --fitness` 通过（`newDebt=0`，27/27，可维护性提醒 0，新增重复率 0.55%）；`python3 docs/check_tickets.py --write` 与 `python3 -B docs/check.py` 通过（143 项归属唯一、104 张工单、197 项待办）；`git diff --check` 通过。tc-agent-runtime 4/4 通过，定向 `oxfmt`/`oxlint` 与 `git diff --check` 通过。`pnpm verify` 在既有 Knip 阶段退出 1：26 条未使用导出与 73 条未使用类型均在未改动模块，本次新增项为 0（修复后 `pnpm knip` 不再报告 `tools/dev/remote-env*`），未放宽规则或抬高基线；其余已执行阶段通过。

## 只读核对事实

- **本机配置与 Tailscale。** `.env` 位于主检出 `/Users/tongchong/Desktop/optisensus/.env`；脚本仅读取 `TC_PLATFORM_SERVER_IP` 与 `TC_PLATFORM_BASE_URL`。`TC_PLATFORM_SERVER_IP=124.221.89.232`；`TC_PLATFORM_BASE_URL` 未配置。Tailscale 节点 `VM-0-4-ubuntu` 在线，私网 `100.84.182.71`，DNS `vm-0-4-ubuntu.tail2c8d56.ts.net` 解析到 `100.84.182.71`，直连端点 `101.43.31.82`（relay `sea`）。本机真实 CLI 为 `/opt/homebrew/opt/tailscale/bin/tailscale`（`/usr/local/bin/tailscale` 为失效包装路径，脚本已优先使用可用二进制）。
- **主机对应不成立。** 设备只读元数据公网 IP 与 Tailscale 直连端点均为 `101.43.31.82`，与本机 `.env` 的 `TC_PLATFORM_SERVER_IP=124.221.89.232` 不一致。`124.221.89.232` 的 TCP 端口 `22/443/4000/4100/12146` 均开放，443 证书 CN/SAN 为 `airesp.tongchongpet.cn`，且 BatchMode SSH 被拒；设备私网仅 `22/443` 开放，`4000/4100/12146` 拒绝连接，443 证书为 `test-boomai.tazhuyipet.com`。按现有只读证据，`124.221.89.232` 与 `VM-0-4-ubuntu/100.84.182.71` 不是同一主机；未尝试访问 `124.221.89.232` 上的既有服务。
- **只读 SSH 身份与资源。** 仅以 `BatchMode=yes`、`StrictHostKeyChecking=yes`、禁用密码/键盘交互连接 `root@100.84.182.71`，执行固定白名单只读命令。返回 `hostname=VM-0-4-ubuntu`、`tailscale ip -4=100.84.182.71`、`Ubuntu 24.04.5 LTS`、内核 `6.8.0-147-generic`，ED25519 主机密钥指纹 `SHA256:7B2aGljJoKZSvkQemSAfjDHdf4BoD4GVZi3ftzBDz9s` 与本机 known_hosts 一致。4 核、总内存 7685 MiB、当前可用内存 5112 MiB、swap 已用 722 MiB、根分区剩余约 45.5 GiB（总 118 GiB）、负载 2.18/2.2/2.14；既有监听端口 `22,53,80,443,3000,8443,12121,13333,13334,33395,64542`，`4000/4100` 未被占用；`docker ps` 既有容器 10 个，未发现 SCRM/platform-api/platform-worker/optisensus/mastra 类容器。
- **私网 HTTPS 缺失。** 未配置 `TC_PLATFORM_BASE_URL`；`tailscale serve status` 为 `No serve config`；设备 443 由既有 nginx 占用，证书 CN/SAN `test-boomai.tazhuyipet.com` 与私网域名 `vm-0-4-ubuntu.tail2c8d56.ts.net` 不匹配（`certificateValidForHost=false`），设备 8443 端口非 TLS。不能复用或改动既有 443 服务/证书来冒充联调入口。
- **平台只读入口未验证。** 因缺少可用私网 HTTPS 基地址，未对 `/health`、`/version`、`/ready`、`/v1/identity/probe` 发起远端请求；对应 `SERVICE_NOT_VERIFIED`。未验证测试服务身份授权、跨应用隔离或 403（`TEST_IDENTITY_PENDING`），未验证真实 COS 限额测试桶/前缀、预签名、Range、撤权与清理（`COS_TEST_STORAGE_PENDING`），当前真实存储仅有 BASE-008 本机模拟。
- **取帧 11 环境记录缺口。** 取帧第 11 票所需真实跨机 COS 联调记录（两仓提交、契约/SDK 版本、环境、traceId、jobId、executionId、尝试、输入输出版本与摘要、请求点、实际 PTS 与时间基准、耗时、用量、费用、预留、结算、持有与清理）未取得，保留 `FRAME_11_REAL_ENV_PENDING`；条件未满足前只能维持本地模拟结论。

## 最小配置步骤

1. 确认联调主机：若使用 `VM-0-4-ubuntu/100.84.182.71`，由负责人核对设备实际公网 IP 与本机 `.env` 的 `TC_PLATFORM_SERVER_IP=124.221.89.232` 并使二者一致（本票未修改 `.env`）；若改用 `124.221.89.232`，需提供该主机的只读 SSH（BatchMode）与设备名/私网地址，确认其与目标设备的关系。
2. 为确认的测试实例准备独立进程、配置、端口与版本（不得复用或改动既有 443 服务与证书，不得触碰 SCRM），配置匹配私网域名的 HTTPS 入口（如 `tailscale serve --bg` 指向新的回环联调端口，或既有受控反代的新监听与新证书），将验证通过的私网 HTTPS 地址写入本机 `.env` 的 `TC_PLATFORM_BASE_URL`。
3. 由授权人员为独立测试空间配置测试服务身份（凭据仅存环境变量或密钥服务，不进入仓库、证据或命令行），通过带鉴权的只读验收核对授权、命名空间隔离与跨应用 403。
4. 配置限额测试 COS 桶/前缀与独立测试凭据（不进入仓库或证据），按 BASE-008 与 MP-003 契约补跑真实 COS 上传、预签名读取、Range、撤权与清理验收。
5. 上述条件满足后重跑 `node tools/dev/remote-env.mts --ssh` 与 `node platform/scripts/remote-entry-check.mjs --base-url <私网HTTPS>`，再由 QA-FRAME 按取帧第 11 票补齐真实跨机联调记录；此前只保留本地模拟结论。

## 本次新增与验证

- **Optisensus 只读脚本。** 新增 `tools/dev/remote-env.mts` 与 `tools/dev/remote-env/`（env 白名单解析、Tailscale/DNS/TCP/TLS 观测、固定白名单 BatchMode SSH 只读脚本、平台入口无凭据 GET、阻断与最小步骤评估、脱敏）。默认不执行 SSH，`--ssh` 才连接；脚本不读凭据、不写入、不部署、不启停服务、不触碰既有 HTTP 服务；输出结构化 JSON，退出码 0/1/2。补充合成测试 `env-file.test.mts`、`observe.test.mts`、`base-probe.test.mts`、`evaluate-blocked.test.mts`、`evaluate-ready.test.mts`，全部使用合成设备/IP/域名与本地合成服务。
- **tc-agent-runtime 只读脚本。** 新增 `platform/scripts/remote-entry-check.mjs`：只接受无凭据、无查询参数与片段的 HTTPS 基地址（`--allow-http-loopback` 仅限合成测试），无凭据 GET `/health`、`/version`、`/ready`（合成 `X-Trace-Id` 回显校验）、`/v1/identity/probe`（匿名 401/403 期望），不跟随重定向、限制超时与响应体积、仅保留白名单响应字段；不读取凭据、不写入、不部署/重启、不触碰 SCRM。`readonly-pass` 仍显式列出授权身份、真实 COS 与取帧 11 未覆盖缺口。新增 `remote-entry-check.test.mjs` 覆盖通过与阻断场景。
- **文档。** 更新 `Optisensus/tools/dev/README.md` 与 `tc-agent-runtime/platform/README.md` 的只读核对范围、命令与退出码说明。
- **自动化结果。** Optisensus：`pnpm exec vitest run tools/dev/remote-env/*.test.mts` 5 个文件 17/17 通过；`pnpm fix tools/dev/remote-env.mts tools/dev/remote-env/*.mts` 与 `pnpm check` 通过（JS/TS 1352 个、Python 10 个、TS 7.0.2）；`pnpm architecture --fitness` 6 套件 27/27 通过、`newDebt=0`、可维护性提醒 0、新增重复率 0.55%；`pnpm test` 退出 0（根 Vitest 24 文件 160/160、媒体 3/3、Python 22/22）；`python3 docs/check_tickets.py --write` 与 `python3 -B docs/check.py` 通过；`git diff --check` 通过。tc-agent-runtime：`node --test platform/scripts/remote-entry-check.test.mjs` 4/4 通过；`node platform/scripts/remote-entry-check.mjs --help` 退出 0；无基地址时退出 1 并输出 `BASE_URL_REQUIRED`；定向 `oxfmt`/`oxlint` 通过。`node tools/dev/remote-env.mts --ssh` 退出 1，报告已保存；`env -u TC_PLATFORM_BASE_URL node platform/scripts/remote-entry-check.mjs` 退出 1，报告已保存。`pnpm verify` 在既有 Knip 阶段退出 1（26 条未使用导出、73 条未使用类型，均为既有模块；本次新增项为 0）。
- **首败与修复。** 单元测试首轮 1 项失败：`blockedObservation` 的默认公网 IP 与 `serverIp` 相同，未触发 `PUBLIC_IP_MISMATCH`；在合成夹具中区分设备实际公网 IP 与 `.env` 目标 IP 后复跑全绿。架构首轮报 13 项新增复杂度债务、次轮剩 1 项；拆小评估/解析/探测辅助函数后 `newDebt=0`，未放宽规则或抬高基线。`pnpm fix` 首轮另报未使用常量与字符串化类型规则，已改为白名单校验与显式布尔文本化后通过；Knip 首轮另报新增文件 7 个未使用导出函数与 1 个未使用导出类型，改为内部声明后新增项为 0。`pnpm test` 首轮 Python 工单文档测试 2 项失败，因工单正文链接 `../evidence/ENG-ENV.md` 在忽略 evidence 的隔离夹具中不可解析；改为代码路径文本后复跑 `pnpm test` 退出 0。

## 边界与说明

- 本票只涉及本机/远端只读核对与工具、测试、文档；无页面或 UI 改动，因此没有可嵌入的页面截图，验证证据为上面的 CLI JSON 报告与测试/质量命令输出。
- 未修改 `.env`，未读取或输出任何密钥/令牌值；远端只读脚本无 sudo、无安装、无服务启停、无文件写入，未访问既有服务 HTTP 接口。
- BASE-008/MP-012 前置均已完成，但 ENG-ENV 仍因主机对应、私网 HTTPS、测试身份、真实 COS 与取帧 11 记录缺口保持 `in-progress`，两条验收项均未勾选。
- 仅修改两仓工作树，未提交、未推送、未部署、未创建 PR、未派发子线程；远端报告与平台只读报告位于 `evidence/eng-env/`。

## 模型凭据准备（2026-12-24）

- **来源核对。** 通过已连接的 `sunwentong-macbook`（`sunwentong@100.65.124.7`）读取 `heirloom-lite/.env`，仅提取本次所需变量到内存和权限为 `600` 的私有文件，全程未回显、未写入日志或 Git。核对到 `ARK_API_KEY` 与 `DOUBAO_ASR_API_KEY` 相同，对应火山引擎 Agent Plan。`ARK_VIDEO_API_KEY` 与 `VOLCANO_API_KEY` 相同且不同于 Agent Plan，属于 Seedance 直连 API，本次未导入。`DOUBAO_REALTIME_ASR_ENABLED=true`。
- **本机私有配置。** 已创建 Git 忽略的 `/Users/tongchong/Desktop/tc-agent-runtime/.secrets/platform-model.env`（目录 `700`、文件 `600`）。文件保存 `PLATFORM_MODEL_CREDENTIAL_KEY`，以及用于后续经 MP-005 凭据接口初始化的百炼、Agent Plan 配置映射。百炼包含 `QWEN_API_KEY`、`QWEN_BASE_URL` 与 `qwen-plus`；TTS 模型和音色在 `heirloom-lite` 的 `.env` 中为空，暂按其代码默认值记录为可编辑初始化项。Agent Plan 包含 `ARK_API_KEY`、`https://ark.cn-beijing.volces.com/api/plan/v3`、`doubao-seed-2-1-lite-260915`、实时 ASR 地址 `wss://openspeech.bytedance.com/api/v3/plan/sauc/bigmodel_async` 与资源 ID `volc.seedasr.sauc.duration`。具体密钥值不进入文档。
- **中台服务器配置。** 已核对已确认的 `tc-agent-runtime` 服务器（`ubuntu@124.221.89.232`）没有新中台的 `PLATFORM_MODEL_CREDENTIAL_KEY`，现有 `/data/tc-ai/runtime/config` 属于既有 SCRM 运行实例，全程未修改。新中台独立目录 `/data/tc-ai/platform-api/config/platform.env` 已创建，为 `root:root`、文件 `600`、目录 `700`，仅保存 `PLATFORM_MODEL_CREDENTIAL_KEY`。已通过 SHA-256 校验确认服务器与本机主密钥一致，校验过程不输出密钥值。
- **待完成。** 新中台 `platform-api` 及其数据库尚未部署，供应商密钥尚未加密写入 `platform.model_credentials`。火山 Agent Plan 实时 ASR 适配器尚未接入，不能据此声称真实 ASR 已可调用。Seedance 直连 API 与腾讯云 COS 凭据待负责人提供后另行配置。
- **边界。** 本次未执行付费模型调用，未部署或重启现有服务，未修改 SCRM，未提交或推送 Git；`git check-ignore` 确认本机密钥文件被忽略，文档和命令输出均不含密钥值。
