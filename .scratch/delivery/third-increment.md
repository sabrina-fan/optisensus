# 第三批功能补齐与专项复核

以本轮用户确认为准。A、B、C、D、H 做，另两项仅核实差异。沿用已有功能编号，全部列入 [QA-FINAL](issues/QA-FINAL.md) 签收前置。前两批证据不能代替本批验收。

| 范围 | 执行票 | 交付 |
|---|---|---|
| A | [IC-MANIFEST-IMPORT](issues/IC-MANIFEST-IMPORT.md) | 正式画布列表回导 JSON 清单 |
| B | [PL-HISTORY-IMPORT](issues/PL-HISTORY-IMPORT.md) | 从三个工作台预检并导入历史工程 |
| C | [CY-BOOK-SETTINGS](issues/CY-BOOK-SETTINGS.md) | 书架编辑图书资料与每日设置 |
| D | [IC-PROMPT-START](issues/IC-PROMPT-START.md) | 首页一句话创建画布并发送给助手 |
| H | [IC-HYPIT-DOWNLOAD](issues/IC-HYPIT-DOWNLOAD.md) | 通过正式网站下载助手生成的 Hypit 成片 |
| 复核 1 | [CY-EDIT-FLOW-AUDIT](issues/CY-EDIT-FLOW-AUDIT.md) | 复核提交剪辑后的自动推进流程 |
| 复核 2 | [CY-REVISION-CHAT-AUDIT](issues/CY-REVISION-CHAT-AUDIT.md) | 复核连续自然语言改片 |

本批不新增 E 用户账号编辑、禁用和删除，F 管理员调整算力点，G 后台统一管理公共素材，I 计算资源调度配置页，J 扩展注册与兼容管理页。保留已交付能力，包括用户自行公开和撤回素材。

## 实施验收

五张实施票按[单票签收清单](increment-acceptance.md#单票签收清单)逐层留证，原 32 票统计不变。先核实已有实现、前置与在途负责人。A 与 B 共用同一画布入口时由一人集成，区分两种格式。共享 API 由所属模块统一维护，页面不重复封装，公共层不导入工作台。仅补已证实的服务端缺口。

保留现有风格和操作习惯。对照独立 HTML 与正式 React 的授权、请求、结果、失败恢复及副作用，注明不适用层次及理由。新增操作登记客户端、入口、方法、路径与测试，已有缺口凭实测更新。定向验证后回归受影响调用方，按仓库规则检查架构、契约、权限和迁移。使用合成素材、隔离环境并拦截外联。真实外联和付费另行授权。

## 复核验收

两张复核票只交付行为对照记录。按原版操作记录定位只读源码，记录当前版本、入口、输入、预期、实际、权限与副作用。逐项区分已等价、已确认的产品差异、可复现缺口和证据不足。发现缺口时提供最小复现、影响、归属和建议补票范围，交主线程确认后单独实施。复核完成不等于缺口已修复，未决项写入最终签收记录。
