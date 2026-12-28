import { dialogueFields } from './canvas-assistant/context-budget.js'
import type { TurnMode } from './canvas-assistant/turn-key.js'
import { submitGenerationWithLookup } from './model-gateway-generation.js'
import { AssistantError, assistantFail } from './canvas-assistant/errors.js'
import { AccessError, accessFail } from './access-policy.js'
import { platformTraceId, type ModelInvocationInput } from './mp-005-contract.js'
import { currentTraceId } from './observability-context.js'
import type { PlatformGatewayService } from './platform-gateway.service.js'
import type { AssistantScope, RunAssistantPayload } from './canvas-assistant/index.js'
import type { turnTools } from './canvas-assistant/turn-scope.js'
import { checkModel } from './canvas-assistant/turn-history.js'

export type AssistantAuditInput = {
  id?: string
  action: string
  outcome: 'ok' | 'denied' | 'error'
  grantId?: string
  changeId?: string
  toolName?: string
  reason?: string
  details: Record<string, unknown>
}

function gatewayInput(
  messages: Record<string, unknown>[],
  tools: unknown,
  instruction: string,
  historyRange?: { start: number; end: number },
) {
  if (instruction) {
    const [system, ...rest] = messages
    if (system?.role !== 'system' || typeof system.content !== 'string')
      return assistantFail('INVALID_ASSISTANT_INPUT', '缺少助手系统指令')
    messages = [{ ...system, content: instruction + '\n\n' + system.content }, ...rest]
  }
  return dialogueFields(messages, tools, historyRange)
}

export type InvocationLike = {
  configVersion: number
  invocationId: string
  status: string
  profileKey: string
  provider: string
  modelId: string
  usage: unknown
  output: unknown
  error: { code: string } | null
}

type GatewayRequest = {
  responseFormat?: ModelInvocationInput['input']['responseFormat']
  tools: ReturnType<typeof turnTools> | undefined
  idempotencyKey: string
  messages: Record<string, unknown>[]
  expectedModel?: ModelInvocationInput['expectedModel']
  turnId?: string
  recovery: TurnMode
  checkedProfile?: Awaited<ReturnType<typeof requireProfile>>
  historyRange?: { start: number; end: number }
}

type GatewayDependencies = {
  explicitNative?: boolean
  instruction: string
  gateway: PlatformGatewayService
  input: RunAssistantPayload
  auditSafe: (entry: AssistantAuditInput) => Promise<void>
}

type InvocationGrant = { id: string } | null

function invocationFailureReason(invocation: { error: { code: string } | null; status: string }): string {
  return invocation.error?.code ?? `invocation_${invocation.status}`
}

export async function failInvocation(
  deps: Pick<GatewayDependencies, 'auditSafe'>,
  grant: InvocationGrant,
  invocation: InvocationLike,
  reason: string,
  message: string,
): Promise<never> {
  await deps.auditSafe({
    action: 'assistant.run',
    outcome: 'error',
    ...(grant ? { grantId: grant.id } : {}),
    reason,
    details: {
      invocationId: invocation.invocationId,
      profileKey: invocation.profileKey,
      modelId: invocation.modelId,
      status: invocation.status,
      errorCode: reason,
    },
  })
  return assistantFail('ASSISTANT_INVOCATION_FAILED', message)
}

export async function validateInvocation(
  deps: GatewayDependencies,
  grant: InvocationGrant,
  model: Parameters<typeof checkModel>[0],
  invocation: InvocationLike,
) {
  checkModel(model, invocation)
  if (invocation.profileKey !== deps.input.profileKey)
    return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '模型档案不一致')
  if (invocation.status !== 'succeeded') {
    const reason = invocationFailureReason(invocation)
    return failInvocation(deps, grant, invocation, reason, '模型调用未成功：' + reason)
  }
}

function connection(gateway: PlatformGatewayService, scope: AssistantScope) {
  const client = gateway.forModel(
    {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      projectId: '',
    },
    scope.userId,
  )
  const traceId = platformTraceId(currentTraceId())
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  return { client, traceId, caller }
}
async function currentProfile(deps: GatewayDependencies, scope: AssistantScope) {
  const { client, traceId, caller } = connection(deps.gateway, scope)
  const profiles = await client.listCapabilities(caller, { purpose: 'text.generate' }, traceId)
  const profile = profiles.find((item) => item.profileKey === deps.input.profileKey)
  if (
    (deps.input.toolMode || deps.explicitNative) &&
    (!profile?.available ||
      profile.purpose !== 'text.generate' ||
      !profile.capabilities.includes('text.generate'))
  )
    return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '当前档案未授权文本生成')
  return profile
}

export async function requireProfile(
  deps: GatewayDependencies,
  scope: AssistantScope,
  model: ModelInvocationInput['expectedModel'],
  operation: 'read' | 'submit' = 'submit',
) {
  const profile = await currentProfile(deps, scope)
  if (!model && profile?.available) return profile
  if (!model || !profile?.available || profile.modelId !== model.modelId)
    return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '模型未授权或型号已变化')
  if (operation === 'submit') requireVersion(model, profile)
  return profile
}

function requireVersion(expected: { configVersion: number }, active: { configVersion: number }) {
  if (active.configVersion !== expected.configVersion)
    accessFail('MODEL_CONFIG_CHANGED', '模型配置已更新，请刷新后重新选择', 409, 'model_config_changed')
}

function verifyMissingOrder(
  deps: GatewayDependencies,
  request: GatewayRequest,
  profile: GatewayRequest['checkedProfile'],
) {
  const { expectedModel } = request
  if (request.recovery === 'lookup-only')
    accessFail('MODEL_CONFIG_CHANGED', '系统提示词已更新，请核对原单后另开新一轮', 409, 'instruction_changed')
  if (profile && expectedModel) requireVersion(expectedModel, profile)
  if (deps.input.toolMode === 'auto' || profile?.chatModes)
    return assistantFail('ASSISTANT_INVOCATION_FAILED', '尚未查到本轮原单，请稍后核对，不会自动重新提交')
}

// 同一档案热发布后仍可读取本人的原单。只有当前版本一致时才能提交尚未受理的步骤。
async function recover(
  deps: GatewayDependencies,
  scope: AssistantScope,
  request: GatewayRequest,
  conn: ReturnType<typeof connection>,
) {
  const { expectedModel, idempotencyKey } = request
  const profile =
    request.checkedProfile ??
    (expectedModel ? await requireProfile(deps, scope, expectedModel, 'read') : undefined)
  try {
    return await conn.client.lookupInvocation(conn.caller, idempotencyKey, conn.traceId)
  } catch (error) {
    if (!(error instanceof AccessError) || error.code !== 'MODEL_INVOCATION_NOT_FOUND') throw error
    verifyMissingOrder(deps, request, profile)
    return undefined
  }
}

export async function invokeModel(
  deps: GatewayDependencies,
  scope: AssistantScope,
  request: GatewayRequest,
): Promise<InvocationLike> {
  const { tools, idempotencyKey, messages, recovery } = request
  const { client, traceId, caller } = connection(deps.gateway, scope)
  const { input } = deps
  try {
    if (recovery !== 'initial') {
      const saved = await recover(deps, scope, request, { client, traceId, caller })
      if (saved) return saved
    }
    const result = await submitGenerationWithLookup(
      client,
      caller,
      {
        ...(request.expectedModel ? { expectedModel: request.expectedModel } : {}),
        purpose: input.purpose,
        profileKey: input.profileKey,
        idempotencyKey,
        parameters: input.parameters,
        input: {
          ...gatewayInput(messages, tools, deps.instruction, request.historyRange),
          ...(request.responseFormat ? { responseFormat: request.responseFormat } : {}),
        },
      },
      traceId,
    )
    return result.invocation
  } catch (error) {
    if (error instanceof AccessError) {
      await deps.auditSafe({
        action: 'assistant.run',
        outcome: 'error',
        reason: error.code,
        ...(request.turnId && error.code === 'BUDGET_EXCEEDED' && { id: 'budget_' + request.turnId }),
        details: { profileKey: input.profileKey, purpose: input.purpose },
      })
    }
    throw error
  }
}

export async function auditPlanFailure(
  deps: Pick<GatewayDependencies, 'auditSafe'>,
  grant: InvocationGrant,
  invocation: InvocationLike,
  error: unknown,
): Promise<void> {
  if (!(error instanceof AssistantError)) return
  const fields = {
    action: 'assistant.run',
    outcome: 'denied' as const,
    ...(grant ? { grantId: grant.id } : {}),
    ...(error.toolName ? { toolName: error.toolName } : {}),
    reason: error.code,
    details: {
      invocationId: invocation.invocationId,
      profileKey: invocation.profileKey,
      modelId: invocation.modelId,
      ...(error.toolName ? { toolName: error.toolName } : {}),
    },
  }
  await deps.auditSafe(fields)
  if (error.toolName) {
    await deps.auditSafe({ ...fields, action: 'tool.call', outcome: 'denied' })
  }
}
