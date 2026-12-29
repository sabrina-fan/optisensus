# JIMENG-ADAPTER 规格与决策基线

**状态:** needs-triage

**范围:** Optisensus、tc-agent-runtime 与本机 Mac Mini 的 jimeng-hub

**审查依据:** [20261228-agy.md](reviews/20261228-agy.md)

## 目标

通过 tc-agent-runtime 的 MP-005 增加 jimeng 视频供应商，由本机 Mac Mini 上唯一的 jimeng-hub 持有即梦账号、积分和队列。Optisensus 通过 MP-005 模型目录发现并按档案约束使用能力，不把即梦 CLI、登录态或账号密钥复制到远端服务器。

保留 Seedance 与 HappyWan 现有路由。任何提交结果不明的调用都不得自动换模型、自动重提或重复扣积分。

## 已确认决策

1. **并发上限按配置读取。** 当前本机配置为 maxInFlight = 10。代码不得写死默认值 1，也不得用代码默认值覆盖配置。配置缺失、不是正整数或超出安全整数范围时，jimeng-hub 必须在监听前失败并给出明确校验错误。10 并发是当前运行配置，真实账号能否支持 10 并发仍由单独授权的实测确认。
2. **调度有节奏，但不得把配置上限降成 1。** 调度每轮避免瞬时打满全部并发，同时允许在任务持续时逐步达到配置的 maxInFlight。
3. **积分与人民币分开记录。** 原始 credit_count 作为独立观测值保留，不直接冒充 providerFeeMicros，也不扩展统一用量单位。模型档案的 providerOptions 预留可选整数倍数 creditToProviderFeeMicros，表示每 1 积分对应的微元人民币。未配置倍数时 providerFeeMicros 保持未知；配置后仅在积分和乘法结果都为安全整数时换算并写账。积分原始值始终保留，便于后续添加换算倍数而无需改账本契约。
4. **网络首选 SSH 反向隧道。** 远端 Ubuntu 通过回环地址访问映射后的 jimeng-hub，继续遵守 ADR 0005 不使用 Tailscale 的决定。运行时只为管理员配置的精确 origin 增加窄例外，不放开全局私网或特殊网段。
5. **个人账号只在受控范围启用。** Jimeng 模型仅可在受控环境、指定命名空间或明确测试工作空间发布。真实人物素材、商业授权、个人账号条款、水印说明和首次网页合规确认必须取得负责人书面放行后才可使用。
6. **真实付费测试单独授权。** 所有实现与模拟测试必须零积分。真实即梦生成、账号并发阶梯测试和真实素材外发由独立工单执行，并再次取得用户授权。
7. **执行模型。** 已选 Codex-Ubuntu-B 的 GPT-6.3 Astra，推理强度 medium。未满足依赖或仍有设计未决的工单不得派发实现。

## 已确认的阻断处理

- 原子 biz_id 占位与 202 前落盘，并提供按 biz_id 的精确查询。
- 取消未知提交的盲目自动重提，无法唯一确认时保持 unknown，等待人工确认。
- 并发计数覆盖所有可能仍占用即梦额度的状态，登录态未知或过期时不派发，并发拒绝可观测。
- 出站下载采用流式限额、目标地址校验、禁重定向和文件落盘目录边界校验。
- 状态映射不得把 need_login 隐藏为普通排队，也不得把成片未下载记成 succeeded。
- 只读积分与可选换算倍数分离，不污染人民币账本和统一用量单位。
- 无 job_id 的提交恢复必须通过稳定的 biz_id 查询闭环。
- 受控发布范围与合规门禁进入验收。

## 工单

1. [JIMENG-HUB-HARDEN](issues/01-jimeng-hub-harden.md) 无阻塞。先加固本机 hub 的幂等、对账、并发、安全下载、日志与保留索引。
2. [MP-005-JIMENG](issues/02-mp-005-jimeng.md) 依赖 01。在 tc-agent-runtime 增加适配器、模型档案、无 job_id 恢复、状态映射、积分观测与精确出站例外。
3. [OPT-JIMENG](issues/03-opt-jimeng.md) 依赖 02。在 Optisensus 以能力档案驱动预检、JM、AI 视频和无限画布接入，并限制发布范围。
4. [OPS-JIMENG-TUNNEL](issues/04-ops-jimeng-tunnel.md) 依赖 01、02、03。建立受控 SSH 隧道、凭据交付、健康检查与文档边界记录。
5. [JIMENG-REAL-SMOKE](issues/05-jimeng-real-smoke.md) 依赖 01 至 04 和用户书面授权。验证真实积分、成片归档与并发阶梯。

## 非目标

- 不用即梦 CLI 替代 InfiniteCanvas 的 Kling、MiniMax、Grok、KIE、OpenAI 等其他视频供应商。
- 不把其他供应商工作流改写成即梦 CLI 流程。
- 不承诺撤销已经提交到即梦云端的任务。
- 不改 references 目录，不复制原版浏览器自动化实现。
- 不在未授权时做真实扣积分测试、真实人物素材外发或生产部署。
- 首期不开放 multiframe2video、session、count 大于 1、4k，也不在 VIP 与真实能力验证前发布 seedance2.5。
- 首期不做多账号池、高可用热备或全仓模型目录彻底去硬编码。

## 技术边界

- jimeng-hub 只监听本机回环地址，远端仅经受控隧道访问。
- hub 接口密钥只存于本地配置和 MP-005 加密凭据，不进入仓库、日志、报告、截图或工单。
- MP-005 适配器不把 jimeng-hub 传输细节暴露给业务侧。
- 适配器不请求 hub 的 debug 输出，不信任 CLI 返回的任意本地路径或下载地址。
- 异步生成等待周期与单次 HTTP 请求超时分开配置，不能把 hub 的 timeout 状态误判为生成失败。

## 相关材料

- 本机服务说明：/Users/tongchong/Desktop/即梦创作/jimeng-hub/README.md
- 本机运行程序：/Users/tongchong/Desktop/即梦创作/jimeng-hub/server.mjs
- 中台适配器接口：/Users/tongchong/Desktop/tc-agent-runtime/platform/api/src/models/provider.ts
- 中台供应商注册：/Users/tongchong/Desktop/tc-agent-runtime/platform/api/src/models/registry.ts
- 中台视频归档：/Users/tongchong/Desktop/tc-agent-runtime/platform/api/src/models/generated-video.ts
- 现有视频适配器参考：/Users/tongchong/Desktop/tc-agent-runtime/platform/api/src/models/happywan-provider.ts
- 网络约束：docs/adr/0005-platform-network.md
- 架构边界：docs/Optisensus.md
