import { accessFail } from './access-policy.js'
import { callTaskIdOf, modelKeyOf } from './budgeted-call-reconcile.js'
import type {
  BudgetedCallHandle,
  BudgetedCallInput,
  BudgetedCallScope,
  UsageDetailReader,
} from './budgeted-call-types.js'
import type { TaskStore } from './task-store.js'
import type { ModelInvocationView, ModelCapabilityView } from './mp-005-views.js'
import type { ModelGatewayClient } from './model-gateway.client.js'
import { allowedText } from './text-model-policy.js'
import { logStructured } from './observability-log.js'

function authorized(profile: ModelCapabilityView) {
  const { authorization: auth, available, unavailableReason } = profile
  return (
    available &&
    unavailableReason === null &&
    auth.authorized &&
    auth.state === 'active' &&
    (auth.expiresAt === null || Date.parse(auth.expiresAt) > Date.now())
  )
}

export async function prepareText(
  client: ModelGatewayClient,
  call: BudgetedCallInput,
  profileKey: string,
  trace: string,
): Promise<BudgetedCallHandle> {
  const { scope, userId, operation: purpose } = call
  const profiles = await client.listCapabilities(
    { actorId: userId, ownerNamespace: scope.ownerNamespace },
    { purpose },
    trace,
  )
  const selected = profiles.filter((p) => p.purpose === purpose && p.profileKey === profileKey)
  const profile = selected[0]
  if (selected.length !== 1 || !profile || !allowedText(profile) || !authorized(profile)) {
    accessFail(
      'MODEL_AUTHORIZATION_REVOKED',
      '当前文本档案不可用或未授权，请重新选择',
      403,
      'text_profile_unavailable',
    )
  }
  if (call.price?.pricingRuleId)
    accessFail('PRICING_RULE_CHANGED', '文本计费方式已更新，请刷新后再提交', 409, 'text_policy_changed')
  const { workspaceId, ownerNamespace, projectId, workbench } = scope
  const taskId = callTaskIdOf(call)
  const text = {
    id: taskId,
    keyDigest: modelKeyOf(call),
    workspaceId,
    ownerNamespace,
    projectId,
    workbench,
    userId,
    purpose,
    profileKey,
    configVersion: profile.configVersion,
    model: profile.modelId,
  }
  return { taskId, scope, userId, text, active: true, reservations: [] }
}

type Scope = { scope: BudgetedCallScope; userId: string }

export async function recordText(
  store: TaskStore,
  id: string,
  actor: Scope,
  receipt: ModelInvocationView,
  read?: UsageDetailReader,
) {
  const { usageId } = receipt
  const cost =
    usageId && read?.readCost
      ? await read.readCost(usageId).catch(() => {
          logStructured('warn', 'text.cost_pending', { usageId })
          return undefined
        })
      : undefined
  await store.textUsage.observe(id, actor, receipt, cost)
  if (cost?.state === 'confirmed') return { kind: 'settled' } as const
  return { kind: 'review', reason: 'provider_cost_pending' } as const
}

export async function recoverText(
  store: TaskStore,
  call: Scope & { operation: string; idempotencyKey: string },
  lookup: () => Promise<ModelInvocationView>,
  read: UsageDetailReader,
) {
  const id = callTaskIdOf({ ...call, taskKind: 'model_invocation' })
  if (!(await store.textUsage.find(call, { id }))) return undefined
  const receipt = await lookup()
  await recordText(store, id, call, receipt, read)
  return receipt
}
