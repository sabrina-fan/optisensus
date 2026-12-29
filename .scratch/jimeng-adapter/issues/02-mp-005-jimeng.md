# 02: MP-005-JIMENG · tc-agent-runtime 即梦视频适配器

**What to build:** MP-005 能通过 jimeng 供应商调用已经加固的 jimeng-hub，完成异步提交、按 biz_id 或 job_id 恢复、状态映射、成片下载、MP4 校验、对象存储归档和用量记录。模型档案可声明时长、分辨率、比例、素材与模式边界；积分独立记录并预留可选的积分到人民币换算倍数。

**Blocked by:** 01 JIMENG-HUB-HARDEN。

**Status:** needs-triage

**标签:** needs-triage

**责任目录:** /Users/tongchong/Desktop/tc-agent-runtime

**执行边界:**

- 只修改 tc-agent-runtime，不修改 Optisensus、本机运行中的 jimeng-hub 或 ~/.jimeng_hub。
- 使用假 hub、假 fetch 与合成视频完成测试，不调用真实即梦，不做付费请求。
- 不触碰 references 目录，不复制原版实现。
- 不更改 Seedance、HappyWan 和其他供应商的默认路由与全局出站策略。

## 必须交付

### 1. 适配器与注册

- 新增 JimengModelProviderAdapter，供应商 ID 为 jimeng，声明 generation.video 能力，按现有适配器接口实现 invoke、lookup 和 cancel。
- 在默认供应商注册表注册，不把 jimeng-hub 的 HTTP 细节暴露给业务层。
- cancel 首期明确抛出 unsupported。jimeng-hub 没有公开取消能力，不得把停止查询写成已取消。
- 模型档案的 providerOptions 至少支持 endpoint、提交/单次查单/下载超时、maxVideoBytes 与可选的 creditToProviderFeeMicros。未知参数必须拒绝。

### 2. 模型档案与能力约束

- 按即梦 CLI 1.4.22 和 hub 的真实规则建模文生视频、单图生视频、首尾帧和常规混合参考。
- 首期拒绝或隐藏 multiframe2video、session、count 大于 1、4k、草稿、mask、edit、extend、工作流和无法验证的模型模式。
- seedance2.5 在 VIP 与真实能力未确认前不得发布到模型目录；不能以通用档案悄悄覆盖其特殊限制。
- 参数校验、模式选择和状态映射尽量拆为纯函数，在外部边界统一解析与拒绝。

### 3. 稳定提交、幂等与无 job_id 恢复

- 同一 MP-005 调用重试必须复用一个稳定的 biz_id；用户主动再次生成生成新调用与新 biz_id。biz_id 不得包含密钥或私人提示词。
- hub 返回 202 时保存 job_id 为 providerRequestId；hub 因幂等回放返回 200 时接受同一个 job_id，不得创建第二个任务。
- 补上无 providerRequestId 时的恢复入口。提交超时、响应丢失或服务重启后，MP-005 必须能用同一 biz_id 查询 hub 并按结果更新调用状态。
- 未找到任务或无法确定是否提交时保持 unknown/ambiguous，禁止自动重提、换模型或切换到其他付费供应商。
- 只使用按 biz_id 的公开查询，不读取 hub 的 /v1/tasks 运维接口，不请求 debug=1。

### 4. 状态与成片映射

- queued、submitting 映射为 pending；generating 映射为 running。
- timeout 映射为仍可继续查询的 running 态，表示即梦侧尚未完成，不得转换为失败。异步生成等待周期与单次 HTTP 查单超时分开配置，不能受同步执行 10 分钟上限误伤。
- need_login 映射为 pending，但查询结果和错误/状态信息必须明确显示需要本机重新登录，不得静默伪装成普通排队。
- failed 映射为 failed，并保留有限的失败原因。
- unknown 映射为结果不明，禁止自动重提或自动换模。
- hub 报 succeeded 后，适配器必须从受控的 hub 视频接口下载，完成大小上限、MP4 探测和对象存储归档后才向平台返回 succeeded。下载返回 503、文件损坏或归档失败时保持可恢复状态，不得伪成功。

### 5. 精确出站策略

- 只为管理员在模型档案中配置且通过校验的精确 jimeng-hub origin 增加窄例外。允许经 SSH 隧道映射后的 http 回环地址，不启用全局 allowPrivateNetwork 或 allowSpecialNetwork。
- 同一策略只能放行配置 origin 的 host、端口和协议，其他回环端口、内网地址、Tailscale 网段、公网 URL 和任意重定向继续拒绝。
- 适配器只访问构造出的 hub 控制路由和视频下载路由，取片鉴权仅限该固定来源，不访问 hub 返回的其他 URL，不跟随重定向。
- 若修改 outbound-network.ts，必须按仓库脚本同步到 workers/media 的字节一致副本，并保留双份测试。
- 500 或错误响应不得泄漏接口密钥；请求日志、异常与测试快照都必须脱敏。

### 6. 平台落点

- 注册适配器到 platform/api/src/models/registry.ts。
- 扩展 platform/api/src/models/generated-video.ts 的归档供应商标识，确保 jimeng 也走 MP4 校验、大小限制和现有对象存储导入。
- 在 platform/api/src/models/service.ts 的 submissionOptionsParser 中登记 jimeng，并实现无 job_id 恢复挂接点，不能只依赖 providerRequestId。
- 在 platform/database/src/model-repository.ts 的异步确认来源中加入 jimeng，确保 unknown 恢复和用量确认不会被查询漏掉。
- 如需要扩展 ModelProviderUsage 或其他契约，保持向后兼容，并补数据库回读测试。

### 7. 积分与预留换算倍数

- 将 hub 返回的 credit_count 作为原始积分独立保留，例如 usage.creditCount 或等价观测字段，并在调用记录持久化后仍可读取。
- 不新增统一用量单位，不把 credit_count 直接赋给 providerFeeMicros。
- 模型档案 providerOptions 预留可选的正安全整数 creditToProviderFeeMicros，含义是每 1 积分对应的微元人民币。
- 未配置该倍数时，providerFeeMicros 必须保持未提供，现有账本继续记未知人民币费用。
- 配置倍数后，仅当 creditCount 是非负安全整数且乘积是安全整数时写入 providerFeeMicros；溢出或非法值不得截断、四舍五入或编造费用。原始积分始终保留。
- 按调用固定的配置版本保留换算倍数和来源，重查不重复入账，历史记录不随新倍数重算。首期倍数留空。不硬编码任何积分人民币汇率，不修改 Optisensus 的统一用量单位列表。

## 测试要求

- 使用本地假 hub 或假 fetch 覆盖提交 202、幂等回放 200、响应丢失后按 biz_id 恢复、服务重启恢复、重复提交只产生一个任务。
- 覆盖 queued、submitting、generating、timeout、need_login、succeeded、failed、unknown 和下载 503 的状态映射。
- 覆盖 need_login 可识别、unknown 不自动重提、取消返回 unsupported、debug 接口从未请求。
- 覆盖下载大小上限、MP4 探测、对象存储归档和三路失败路径。
- 覆盖精确 origin 例外：目标回环端口放行，其他端口、主机、内网、Tailscale 和公网地址拒绝。
- 覆盖积分只读记录、倍数未配置保持未知、配置后安全乘积、溢出拒绝以及数据库/账本回读。
- 覆盖凭据不会进入日志、错误、快照或模型配置视图。
- 实际运行定向测试、类型检查与受影响的数据库/契约测试，并报告命令和结果。

## 验收标准

- [ ] jimeng 适配器已注册并可处理 generation.video 调用。
- [ ] 同一调用在网络重试与重启后复用同一 biz_id 和 job_id，不重复创建任务。
- [ ] 无 providerRequestId 时可通过 biz_id 恢复，未确认时保持 unknown。
- [ ] 所有 hub 状态和下载失败路径映射正确，成片未归档绝不返回 succeeded。
- [ ] need_login 可被调用方识别，unknown 不自动换模或重提。
- [ ] cancel 明确返回 unsupported。
- [ ] 精确 origin 例外不放宽任何其他出站访问。
- [ ] service.ts 的解析入口与 model-repository.ts 的异步确认来源都已接入 jimeng。
- [ ] 原始积分可持久回读，未配置倍数时不产生人民币费用，配置倍数后只做安全整数换算。
- [ ] 假 hub 测试、类型检查和受影响回归全部通过，未访问真实即梦账号。
