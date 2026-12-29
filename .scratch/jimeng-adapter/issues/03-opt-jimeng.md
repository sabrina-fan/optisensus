# 03: OPT-JIMENG · Optisensus 视频业务接入即梦能力

**What to build:** Optisensus 的模型预检、JM 即梦工作台、项目生成和无限画布能根据 MP-005 返回的 jimeng 模型档案识别并约束即梦模型。业务界面只展示当前受控范围已发布的档案，并明确单机通道、不可取消、等待登录和结果不明的处理方式。

**Blocked by:** 02 MP-005-JIMENG。

**Status:** needs-triage

**标签:** needs-triage

**责任目录:** /Users/tongchong/Desktop/optisensus

**执行边界:**

- 只做即梦接入所需的最小改造，不重构全部模型目录或无关页面。
- 不修改 references，不复制原版浏览器自动化或旧实现。
- 不把 jimeng 模型默认发布到全部租户、全部环境或全部工作空间。
- 不在缺少真实服务授权时发起付费生成或真实人物素材外发。

## 必须交付

### 1. 用能力表替换供应商布尔分支

- 将 mp-005-video-preflight.ts 中的 happyWan 布尔分支改为小型供应商能力表，按 duration、prompt 是否必填、draft、assetUri、mask、workflow、omniReferenceTaskType 和比例规则描述能力。
- 为 seedance、happywan、jimeng 分别补行为测试，确认 jimeng 未发布或不支持的参数会明确拒绝，种子服务既有行为不回归。
- jimeng 首期拒绝草稿、mask、workflow、edit、extend、count 大于 1、session、4k 与 multiframe2video。只有模型档案声明且供应商实现支持的参数可以通过。

### 2. 供应商识别与业务入口

- 更新 mp-005-generation-preflight.ts 中的供应商识别，不再只列 seedance 和 happywan。
- 更新 model-gateway-project-generation.ts，使项目生成接受中台已返回的 jimeng 能力档案。
- 更新 jm/model-video.ts，使 JM 工作台按模型档案校验时长、分辨率、素材与模式，不写死 jimeng 专用范围。
- 更新 canvas-node-request.ts，移除仅按 profile.provider === seedance 决定视频尺寸、时长和参数的限制，改为读取模型档案的能力与边界。
- video-generation-types.ts 在核对后若无供应商硬编码则不修改；jm/prompt-edits.ts 中的夹具注释不作为改造项。

### 3. 模型列表与受控发布

- 通过现有模型目录刷新流程获取 tc-agent-runtime 的模型列表，能出现已配置并发布的 jimeng 模型。
- 受控环境或指定命名空间之外不得看到 jimeng 模型。发布范围由模型档案和目录范围控制，不靠前端隐藏。
- 未验证的 seedance2.5、未实现模式和未批准模型不得出现在可选列表。
- 模型能力、允许参数、最大参考素材数和不可取消语义以中台档案为准，不在业务侧维护第二份完整规则。

### 4. 状态与限制提示

- 界面明确标注 jimeng 是单机本机即梦通道，不是高可用服务。
- 调用不可取消时必须显示原因，不提供无效取消按钮。
- 返回需要本机重新登录时，显示明确的等待登录提示。
- 返回结果不明时，显示需人工确认，不提供自动重试、自动切换模型或重复提交按钮。
- 视频时长、分辨率、比例、参考素材类型和数量由模型档案提供的边界驱动。

### 5. 合规门禁

- 真人素材继续要求有效的授权素材引用；没有 assetUri 的真人引用在提交前拒绝。
- 只允许在负责人指定的受控环境/命名空间启用。个人账号条款、水印说明、真人素材授权和首次网页合规确认未放行时，不开放该范围的 jimeng 发布。
- 不把本工单实现当作生产全量开放许可。

## 测试要求

- 覆盖 jimeng、seedance、happywan 的视频预检：支持与拒绝参数、模式、时长、分辨率、比例、参考素材和授权。
- 覆盖 JM 场景在 jimeng 档案下按能力提交，不再因为 provider 字符串被漏判。
- 覆盖画布视频节点对非 seedance 档案读取能力边界，不再输出错误分辨率或时长。
- 覆盖模型目录刷新与受控范围：范围内可见、范围外不可见、未验证模型不出现。
- 覆盖不可取消、需要登录、结果不明和单机非高可用的界面文案。
- 实际运行相关 API、Web 测试与类型检查；完成后按项目约定提供验证截图或说明无法截图的原因。

## 验收标准

- [ ] 视频预检由能力表驱动，不再用 happyWan 布尔值区分所有供应商。
- [ ] JM、AI 视频、项目生成和无限画布都能识别已发布的 jimeng 档案。
- [ ] 模型列表刷新后只在受控范围显示 jimeng，且不包含未验证模型。
- [ ] 不支持的模式、参数、素材数量、取消与未知结果均在提交前或界面明确处理。
- [ ] 真人素材授权门禁生效，范围外不可见。
- [ ] Seedance 和 HappyWan 现有能力与默认路由保持通过。
- [ ] 相关测试、类型检查和实际验证证据齐全。
