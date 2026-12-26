import { submitGenerationWithLookup } from './model-gateway-generation.js'
import { AccessError } from './access-policy.js'
import { platformTraceId } from './mp-005-contract.js'
import { currentTraceId } from './observability-context.js'
import type { PlatformGatewayService } from './platform-gateway.service.js'
import type { AssistantScope, RunAssistantPayload } from './canvas-assistant/index.js'
import type { grantTools } from './canvas-assistant-prompt.js'

export type AssistantAuditInput = {
  action: string
  outcome: 'ok' | 'denied' | 'error'
  grantId?: string
  changeId?: string
  toolName?: string
  reason?: string
  details: Record<string, unknown>
}

function gatewayInput(messages: Record<string, unknown>[], tools: unknown) {
  return tools === undefined ? { messages } : { tools, messages }
}

export type InvocationLike = {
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
  tools: ReturnType<typeof grantTools>
  idempotencyKey: string
  messages: Record<string, unknown>[]
  recovering: boolean
}

type GatewayDependencies = {
  gateway: PlatformGatewayService
  input: RunAssistantPayload
  auditSafe: (entry: AssistantAuditInput) => Promise<void>
}

export async function invokeModel(
  deps: GatewayDependencies,
  scope: AssistantScope,
  request: GatewayRequest,
): Promise<InvocationLike> {
  const { tools, idempotencyKey, messages, recovering } = request
  const client = deps.gateway.forModel(
    {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      projectId: '',
    },
    scope.userId,
  )
  const { input } = deps
  const traceId = platformTraceId(currentTraceId())
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  try {
    if (recovering) {
      try {
        return await client.lookupInvocation(caller, idempotencyKey, traceId)
      } catch (error) {
        if (!(error instanceof AccessError) || error.code !== 'MODEL_INVOCATION_NOT_FOUND') throw error
      }
    }
    const result = await submitGenerationWithLookup(
      client,
      caller,
      {
        purpose: input.purpose,
        profileKey: input.profileKey,
        idempotencyKey,
        parameters: input.parameters,
        input: gatewayInput(messages, tools),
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
        details: { profileKey: input.profileKey, purpose: input.purpose },
      })
    }
    throw error
  }
}
