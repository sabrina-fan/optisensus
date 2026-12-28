import { frameStudy } from './model-gateway-frames.js'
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

function instructed(input: ModelInvocationInput['input'], instruction: string) {
  const messages = input.messages
  if (
    !Array.isArray(messages) ||
    !isRecord(messages[0]) ||
    messages[0].role !== 'system' ||
    typeof messages[0].content !== 'string'
  )
    accessFail('INVALID_INPUT', '缺少结构化任务指令', 400, 'missing_system')
  const rest: unknown[] = messages.slice(1)
  const content = messages[0].content + instruction
  return {
    ...input,
    messages: [{ ...messages[0], content }, ...rest],
  }
}

function structuredInput(context: ModelCallContext, request: ModelInvocationInput) {
  if (context.scope.workbench !== 'cy' || 'canWrite' in context) return
  const format = request.input.responseFormat
  if (!format) return frameStudy(request)
  if (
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
  const profile = await businessProfile(client, caller, request, trace)
  if (!profile?.chatModes) return request
  const { modelId, configVersion } = profile
  verifyVersion(request.expectedModel, modelId, configVersion)
  const expectedModel = { modelId, configVersion }
  const frames = format.name === 'cy_frame_study'
  if (frames && profile.chatModes.nativeTools) return { ...request, expectedModel }
  const mode = jsonProtocolFor(profile.chatModes, format.schema)
  if (!mode)
    accessFail('MODEL_SCHEMA_UNSUPPORTED', '当前模型没有能保留完整结构的输出方式', 422, 'schema_unsupported')
  const base = frames ? frameInput(request.input) : request.input
  const input =
    mode === 'prompt-json'
      ? {
          ...instructed(
            base,
            '\n仅输出符合以下 JSON Schema 的完整 JSON 对象：' + JSON.stringify(format.schema),
          ),
          responseFormat: { type: 'prompt_json' as const },
        }
      : { ...base, responseFormat: { ...format, ...(mode === 'strict-json' && { strict: true }) } }
  return { ...request, expectedModel, input }
}

function frameInput(input: ModelInvocationInput['input']) {
  const { tools, ...base } = input
  return instructed(
    base,
    '\n仅用 frameCalls 请求取帧，限 video 和 reference。取帧时省略 report，完成后 frameCalls 为空并返回完整 report。工具定义：' +
      JSON.stringify(tools),
  )
}

async function businessProfile(
  client: ModelGatewayClient,
  caller: ModelGatewayCaller,
  request: ModelInvocationInput,
  trace: string,
) {
  const profiles = await client.listCapabilities(caller, { purpose: request.purpose }, trace)
  const matches = profiles.filter((p) => p.profileKey === request.profileKey && p.purpose === request.purpose)
  const profile = matches[0]
  // 无档案的旧请求仍由网关返回原有错误。
  if (!profile) return
  if (matches.length !== 1 || !profile.available || !profile.authorization.authorized)
    accessFail('MODEL_PROFILE_NOT_FOUND', '当前模型档案不可用', 403, 'unavailable_profile')
  return profile
}
