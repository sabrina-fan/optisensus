import { accessFail } from './access-policy.js'
import type { ModelGatewayCaller, ModelGatewayClient } from './model-gateway.client.js'
import type { ModelInvocationInput } from './mp-005-contract.js'
import { isRecord } from './mp-005-contract-base.js'
import { jsonProtocolFor } from './mp-005-protocol.js'
import type { ModelCallContext } from './model-gateway-scope.js'

const structuredTasks = new Map([
  ['style.propose', 'cy_style_proposal'],
  ['recipe.patch', 'cy_recipe_patch'],
  ['book.free', 'book_free'],
])

function promptInput(input: ModelInvocationInput['input'], schema: Record<string, unknown>) {
  const messages = input.messages
  if (
    !Array.isArray(messages) ||
    !isRecord(messages[0]) ||
    messages[0].role !== 'system' ||
    typeof messages[0].content !== 'string'
  )
    accessFail('INVALID_INPUT', '缺少结构化任务指令', 400, 'missing_system')
  const rest: unknown[] = messages.slice(1)
  const content =
    messages[0].content + '\n仅输出符合以下 JSON Schema 的完整 JSON 对象：' + JSON.stringify(schema)
  return {
    ...input,
    messages: [{ ...messages[0], content }, ...rest],
    responseFormat: { type: 'prompt_json' as const },
  }
}

function structuredInput(context: ModelCallContext, request: ModelInvocationInput) {
  const format = request.input.responseFormat
  if (
    context.scope.workbench !== 'cy' ||
    'canWrite' in context ||
    format?.type !== 'json_schema' ||
    format.strict !== undefined ||
    !format.name ||
    structuredTasks.get(request.purpose) !== format.name
  )
    return
  return format
}

function verifyVersion(
  expected: ModelInvocationInput['expectedModel'],
  modelId: string,
  configVersion: number,
) {
  if (expected && (expected.modelId !== modelId || expected.configVersion !== configVersion))
    accessFail('MODEL_CONFIG_CHANGED', '模型配置已更新，请重新确认', 409, 'model_config_changed')
}

// 业务请求在核价、绑定摘要前选定协议。通用模型接口的显式请求保持原样。
export async function businessProtocol(
  client: ModelGatewayClient,
  context: ModelCallContext,
  caller: ModelGatewayCaller,
  request: ModelInvocationInput,
  trace: string,
): Promise<ModelInvocationInput> {
  const format = structuredInput(context, request)
  if (!format) return request
  const profiles = await client.listCapabilities(caller, { purpose: request.purpose }, trace)
  const matches = profiles.filter((p) => p.profileKey === request.profileKey && p.purpose === request.purpose)
  const profile = matches[0]
  // 无档案的旧请求仍由网关返回原有错误。
  if (!profile) return request
  if (matches.length !== 1 || !profile.available || !profile.authorization.authorized)
    accessFail('MODEL_PROFILE_NOT_FOUND', '当前模型档案不可用', 403, 'unavailable_profile')
  if (!profile.chatModes) return request
  const { modelId, configVersion } = profile
  verifyVersion(request.expectedModel, modelId, configVersion)
  const mode = jsonProtocolFor(profile.chatModes, format.schema)
  if (!mode)
    accessFail('MODEL_SCHEMA_UNSUPPORTED', '当前模型没有能保留完整结构的输出方式', 422, 'schema_unsupported')
  const input =
    mode === 'prompt-json'
      ? promptInput(request.input, format.schema)
      : mode === 'strict-json'
        ? { ...request.input, responseFormat: { ...format, strict: true } }
        : request.input
  return { ...request, expectedModel: { modelId, configVersion }, input }
}
