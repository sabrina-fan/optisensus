# MP-SCHEMA · 【平台新增】按模型档案声明工具能力与严格 JSON Schema

**What to build:** 平台管理员发布模型档案后，三台能从中台查询该版本支持的工具调用和结构化输出方式。选用严格模式时，业务请求经签名网关到达支持该模式的供应商，返回结果仍经过服务端校验。

**Blocked by:** MP-005-L、MP-005-C、SH-004

**Status:** done

**原任务归属**　MP-SCHEMA

**范围决定**　2026-12-28，用户确认采用原生工具优先、按能力选择严格或普通 JSON Schema、保留提示词 JSON 兼容的方案。中台统一提供能力，业务策略归 [SH-AI-MODE](SH-AI-MODE.md)。保留原版业务提示词、参数和审批流程。

**复用核对**　沿用 [MP-005-L](MP-005-L.md) 的结构化结果校验、[MP-005-C](MP-005-C.md) 的目录授权与隔离，以及 [SH-004](SH-004.md) 的发布版本。立项时的 [MP-005 契约](../../../contracts/mp-005/README.md) 支持普通 JSON Schema。中台 `platform/api/src/models/modes.ts` 当时只接受 type、name、schema，`bailian-provider.ts` 尚未传 strict。参考[百炼结构化输出](https://help.aliyun.com/zh/model-studio/qwen-structured-output)，按实际模型、接口和版本核验。

**验收证据**　evidence/MP-SCHEMA.md

**人工验收**　[未完成项目与通过标准](../human-acceptance.md#mp-schema)

## 验收标准

- [x] 从正式发布和能力查询入口区分原生工具、严格 JSON Schema、普通 JSON Schema 与提示词 JSON 的可用性。按渠道、模型、接口及配置版本记录依据和限制。未知能力不推定为支持，不用付费请求探测。非管理员不能伪造能力或修改共享档案。
- [x] 对已声明且符合供应商 Schema 子集的请求，在百炼兼容接口实收 `response_format.type=json_schema` 和 `response_format.json_schema.strict=true`，保留名称与完整结构。普通模式及旧请求保持原协议。工具调用、纯文本和提示词 JSON 不夹带严格字段。
- [x] 覆盖不支持严格模式、缺能力声明、结构不兼容、客户端强制错误模式及档案换版。手动指定不支持的组合须在送单前明确拒绝，无新增出站或遗留预留。自动选择由下游按已知能力在首次提交前完成，禁止网关自行改模型或重新送单。
- [x] 同步和已有流式入口分别验证合法响应、非法 JSON、缺必填字段、多余字段、错误类型及截断。完整响应才可校验并交给业务。校验失败或断流保留原有失败与计量语义，不执行工具、不写成品、不自动重发。
- [x] 两仓契约、SDK、服务端校验及示例同步。验证新旧客户端与服务端组合、配置回滚、旧原单回读和同键异参冲突。运行 `pnpm contract:compare`，留存首次失败、双仓版本、模拟供应商实收请求及脱敏回执。真实模型支持范围与模拟验证分报。
