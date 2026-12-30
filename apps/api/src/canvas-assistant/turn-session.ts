import type { SystemSkill } from '../ic-system-skills.js'
import type { AssistantAuditInput } from '../canvas-assistant-gateway.js'
import type { CanvasDatabaseService } from '../canvas-database.service.js'
import type { AssistantHttpScope } from '../canvas-assistant-http.js'
import type { CanvasProject } from '../canvas/index.js'
import { assistantFail } from './errors.js'
import type { AssistantScope, AssistantGrantRecord } from './types.js'
import type { QueryDependencies } from './generation-query-deps.js'
import type { TurnBoundary, turnTools } from './turn-scope.js'
import type { RunAssistantPayload } from './run-input.js'

export type AssistantRunDeps = QueryDependencies & {
  readonly explicitNative?: boolean
  readonly skill?: SystemSkill[]
  readonly checkSkill?: () => Promise<void>
  readonly instruction: string
  readonly scope: AssistantHttpScope
  readonly input: RunAssistantPayload
  readonly canvases: CanvasDatabaseService
  readonly auditSafe: (entry: AssistantAuditInput) => Promise<void>
}

type LoadedGrant = AssistantGrantRecord | null

export async function loadActiveGrant(deps: AssistantRunDeps, scope: AssistantScope): Promise<LoadedGrant> {
  const { input, canvasId } = deps
  if (input.grantId === undefined) return null
  const store = await deps.assistants.store()
  const grant = await store.getGrant({ scope, canvasId, grantId: input.grantId })
  if (!grant) {
    await deps.auditSafe({
      action: 'assistant.run',
      outcome: 'denied',
      grantId: input.grantId,
      reason: 'ASSISTANT_GRANT_NOT_FOUND',
      details: { profileKey: input.profileKey, purpose: input.purpose },
    })
    return assistantFail('ASSISTANT_GRANT_NOT_FOUND', '画布助手授权不存在或无权访问')
  }
  if (grant.status !== 'active') {
    await deps.auditSafe({
      action: 'assistant.run',
      outcome: 'denied',
      grantId: grant.id,
      reason: 'ASSISTANT_GRANT_REVOKED',
      details: { profileKey: input.profileKey, purpose: input.purpose },
    })
    return assistantFail('ASSISTANT_GRANT_REVOKED', '画布助手授权已撤销')
  }
  return grant
}

export type TurnInput = {
  boundary: TurnBoundary
  tools: ReturnType<typeof turnTools>
  scope: AssistantScope
  grant: LoadedGrant
  canvas: CanvasProject
  key: { scope: AssistantScope; canvasId: string; id: string }
  fingerprint: string
}

export async function openCanvas(deps: AssistantRunDeps, scope: AssistantScope) {
  const { workspaceId, workbench, ownerNamespace } = scope
  const store = await deps.canvases.store()
  return store.open({ scope: { workspaceId, workbench, ownerNamespace }, projectId: deps.canvasId })
}
export async function recheck(deps: AssistantRunDeps, turn: TurnInput) {
  await deps.checkSkill?.()
  const canvas = await openCanvas(deps, turn.scope)
  if (canvas.version !== turn.canvas.version) return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
  const grant = await loadActiveGrant(deps, turn.scope)
  if (grant?.revision !== turn.grant?.revision)
    return assistantFail('ASSISTANT_GRANT_VERSION_CONFLICT', '授权版本已变化')
}

// 收到专用回退信号后，在下一次计费前重新核验登录主体和工作台写权限。
export async function reauthorizeFallback(deps: AssistantRunDeps, turn: TurnInput) {
  const { route, workbench } = deps.queryAccess
  const current = await workbench.authorizeScope(
    route.workspaceId,
    route.workbench,
    route.cookieHeader,
    'assistant.run',
    true,
  )
  if (
    current.userId !== turn.scope.userId ||
    current.ownerNamespace !== turn.scope.ownerNamespace ||
    current.workbench !== turn.scope.workbench ||
    current.workspaceId !== turn.scope.workspaceId
  )
    return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '当前授权主体已变化')
}
