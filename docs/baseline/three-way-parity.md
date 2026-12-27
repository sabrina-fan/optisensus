# 原版、HTML 原型与正式系统三方对照

用[原版行为基线](original-behavior.md)、只读源码和原版实测确定功能范围，用负责人确认的 HTML 版本确定视觉与交互目标。正式 Web 页面要连通实际业务。此表用于汇总证据，初始“待核”只表示尚未完成三方核对，已有单项验收记录继续有效。

## 怎样填写

- **固定标识**　按功能编号关联三方。一个编号包含多个动作时按“编号＋动作＋场景”拆行，例如 IC-003 添加视频节点、删除节点、撤销删除。页面改名、换色或拆分组件仍沿用同一编号。DOM 结构、像素坐标和组件名不作关联条件。
- **原版**　记录版本、用户权限、入口、主要布局、操作顺序、默认值和结果，链接源码位置或实测证据。未对原用户开放的入口继续隐藏。CY-017～020 仅核对未暴露，不计入下列 49 项。SH、PL 和 MP 仍按[交付清单](../Optisensus.html#s13)单独验收。
- **HTML**　按[原型说明](../prototypes/README.md)区分历史参考和确认稿。记录 HTML 入口、页面状态、操作与确认记录。版本或内容指纹须覆盖配套脚本、样式与素材。原型尚未展示的有效功能标为“待补原型”，保留正式实现要求。可先核对原版和正式系统的行为，定稿后补视觉核验。
- **正式系统**　前端填写实际路径、操作结果、双主题截图或录屏和测试链接。后端填写双仓版本、输入、输出、资产或用量变化及证据链接。纯浏览器操作写明后端不适用的原因。复用已有验收证据，禁止以演示数据代签。
- **判定**　功能和视觉独立填写“待核、通过、已批准差异、缺失、阻断”。已批准差异须关联负责人决定。缺失或阻断项标明责任票、首次失败和复测结果。原版提示词按 QA-AI 逐字核对，变更须单列批准。每个编号下所有必交动作均有结论后才汇总。
- **改版复验**　仅改颜色、字体、图标或动画时，更新原型版本并复核受影响的浅深色、可读性、焦点、遮挡和动效。确认操作路径、权限、请求和结果未变后，可沿用对应功能证据，记录沿用依据。入口变化、快捷键或手势变化、动效拦截操作、默认值或业务结果变化时，重跑受影响场景。不得直接用新截图覆盖旧基线消除差异。

UI-002 维护原版和原型对照，UI-003～006 补正式页面证据，[QA-PARITY](../../.scratch/delivery/issues/QA-PARITY.md) 回填后端证据，[QA-FINAL](../../.scratch/delivery/issues/QA-FINAL.md) 汇总签收。功能与视觉有任一必交项未核实或差异未经批准，均保留阻断。

## 无限画布（17 项）

| 功能编号与名称 | 原版入口与结果 | HTML 版本与入口 | 正式页面与操作 | 后端证据 | 功能 | 视觉 | 差异与责任票 |
|---|---|---|---|---|---|---|---|
| [IC-001](../Optisensus.html#IC-001) 画布项目管理 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#ic-001) | 待核 | 待核 | — |
| [IC-002](../Optisensus.html#IC-002) 画布视图与编辑 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#ic-002) | 待核 | 待核 | — |
| [IC-003](../Optisensus.html#IC-003) 媒体节点与连线 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#ic-003) | 待核 | 待核 | — |
| [IC-004](../Optisensus.html#IC-004) 摄像机与全景图 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#ic-004) | 待核 | 待核 | — |
| [IC-005](../Optisensus.html#IC-005) 三维导演台 | — | — | — | [缺实现](../../.scratch/delivery/evidence/QA-PARITY.md#ic-005) | 待核 | 待核 | — |
| [IC-006](../Optisensus.html#IC-006) 图片工作流 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#ic-006) | 待核 | 待核 | — |
| [IC-007](../Optisensus.html#IC-007) AI 图片创作 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#ic-007) | 待核 | 待核 | — |
| [IC-008](../Optisensus.html#IC-008) AI 视频创作 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#ic-008) | 待核 | 待核 | — |
| [IC-009](../Optisensus.html#IC-009) 提示词库 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#ic-009) | 待核 | 待核 | — |
| [IC-010](../Optisensus.html#IC-010) 画布助手与工具调用 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#ic-010) | 待核 | 待核 | — |
| [IC-011](../Optisensus.html#IC-011) 我的素材与素材库 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#ic-011) | 待核 | 待核 | — |
| [IC-012](../Optisensus.html#IC-012) 账号与管理后台 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#ic-012) | 待核 | 待核 | — |
| [IC-013](../Optisensus.html#IC-013) Hypit 创作入口 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#ic-013) | 待核 | 待核 | — |
| [IC-014](../Optisensus.html#IC-014) Popost 视频创作 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#ic-014) | 待核 | 待核 | — |
| [IC-015](../Optisensus.html#IC-015) 视频复刻 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#ic-015) | 待核 | 待核 | — |
| [IC-016](../Optisensus.html#IC-016) 视频深度捕捉 | — | — | — | [缺实现](../../.scratch/delivery/evidence/QA-PARITY.md#ic-016) | 待核 | 待核 | — |
| [IC-017](../Optisensus.html#IC-017) 脚本视频与示例工程 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#ic-017) | 待核 | 待核 | — |

## CY·Studio（16 项）

| 功能编号与名称 | 原版入口与结果 | HTML 版本与入口 | 正式页面与操作 | 后端证据 | 功能 | 视觉 | 差异与责任票 |
|---|---|---|---|---|---|---|---|
| [CY-001](../Optisensus.html#CY-001) 工程剪辑 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#cy-001) | 待核 | 待核 | — |
| [CY-002](../Optisensus.html#CY-002) 本地素材与自动选镜 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#cy-002) | 待核 | 待核 | — |
| [CY-003](../Optisensus.html#CY-003) 代码动画 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#cy-003) | 待核 | 待核 | — |
| [CY-004](../Optisensus.html#CY-004) 口播原片与文案配对 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#cy-004) | 待核 | 待核 | — |
| [CY-005](../Optisensus.html#CY-005) 参考片研究与风格提案 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#cy-005) | 待核 | 待核 | — |
| [CY-006](../Optisensus.html#CY-006) 截图与样片审批 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#cy-006) | 待核 | 待核 | — |
| [CY-007](../Optisensus.html#CY-007) 取帧批注与多轮改片 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#cy-007) | 待核 | 待核 | — |
| [CY-008](../Optisensus.html#CY-008) 暂停续作与历史版本 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#cy-008) | 待核 | 待核 | — |
| [CY-009](../Optisensus.html#CY-009) 风格图鉴与模板 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#cy-009) | 待核 | 待核 | — |
| [CY-010](../Optisensus.html#CY-010) 书架与 PDF 导入 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#cy-010) | 待核 | 待核 | — |
| [CY-011](../Optisensus.html#CY-011) 图书剪辑与一键出片 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#cy-011) | 待核 | 待核 | — |
| [CY-012](../Optisensus.html#CY-012) 图书创作模式 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#cy-012) | 待核 | 待核 | — |
| [CY-013](../Optisensus.html#CY-013) 原稿校对与截图插入 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#cy-013) | 待核 | 待核 | — |
| [CY-014](../Optisensus.html#CY-014) 动作音效与配乐 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#cy-014) | 待核 | 待核 | — |
| [CY-015](../Optisensus.html#CY-015) 图书批量出片 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#cy-015) | 待核 | 待核 | — |
| [CY-016](../Optisensus.html#CY-016) 成片、字幕与工程交接 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#cy-016) | 待核 | 待核 | — |

## 即梦自动生成工作台（16 项）

| 功能编号与名称 | 原版入口与结果 | HTML 版本与入口 | 正式页面与操作 | 后端证据 | 功能 | 视觉 | 差异与责任票 |
|---|---|---|---|---|---|---|---|
| [JM-001](../Optisensus.html#JM-001) 口播任务 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#jm-001) | 待核 | 待核 | — |
| [JM-002](../Optisensus.html#JM-002) 人物与音色素材库 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#jm-002) | 待核 | 待核 | — |
| [JM-003](../Optisensus.html#JM-003) 平台登录与模型授权 | — | — | — | [待授权](../../.scratch/delivery/evidence/QA-PARITY.md#jm-003) | 待核 | 待核 | — |
| [JM-004](../Optisensus.html#JM-004) 语音转写与标点恢复 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#jm-004) | 待核 | 待核 | — |
| [JM-005](../Optisensus.html#JM-005) 语速校准与均衡分段 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#jm-005) | 待核 | 待核 | — |
| [JM-006](../Optisensus.html#JM-006) 连续口播与镜头提示词 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#jm-006) | 待核 | 待核 | — |
| [JM-007](../Optisensus.html#JM-007) 场景带看与路线规划 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#jm-007) | 待核 | 待核 | — |
| [JM-008](../Optisensus.html#JM-008) 人物、服装与产品参考 | — | — | — | [待授权](../../.scratch/delivery/evidence/QA-PARITY.md#jm-008) | 待核 | 待核 | — |
| [JM-009](../Optisensus.html#JM-009) API 费用估算与预算上限 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#jm-009) | 待核 | 待核 | — |
| [JM-010](../Optisensus.html#JM-010) 生成前检查与分段提交 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#jm-010) | 待核 | 待核 | — |
| [JM-011](../Optisensus.html#JM-011) 中断恢复与停止 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#jm-011) | 待核 | 待核 | — |
| [JM-012](../Optisensus.html#JM-012) 单段重做 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#jm-012) | 待核 | 待核 | — |
| [JM-013](../Optisensus.html#JM-013) 语音与片段复核 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#jm-013) | 待核 | 待核 | — |
| [JM-014](../Optisensus.html#JM-014) 视频合成与保存 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#jm-014) | 待核 | 待核 | — |
| [JM-015](../Optisensus.html#JM-015) 模板复用与剪辑草稿 | — | — | — | [已验证](../../.scratch/delivery/evidence/QA-PARITY.md#jm-015) | 待核 | 待核 | — |
| [JM-016](../Optisensus.html#JM-016) 任务回收站 | — | — | — | [仅离线](../../.scratch/delivery/evidence/QA-PARITY.md#jm-016) | 待核 | 待核 | — |
