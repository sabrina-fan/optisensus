import { AccessError, accessFail } from '../access-policy.js'
import type { BudgetedCallService } from '../budgeted-call.service.js'
import { modelTrace } from '../model-gateway-budget.js'
import type { PlatformGatewayService } from '../platform-gateway.service.js'
import type { ImageWorkflowStore } from '../image-workflow-store.js'
import type { ModelGatewayService } from '../model-gateway.service.js'
import { imageWorkflowModelRoute } from './access.js'
import {
  submissionBody,
  newItemRecord,
  requireRun,
  requireItem,
  summarizeRun,
  invocationPatch,
  parseGenerationBody,
  type ImageWorkflowGenerationBody,
  submissionKey,
  type ImageWorkflowRuntime,
} from './runtime.js'
import type { ImageWorkflowItemRecord, ImageWorkflowRunRecord } from './store-records.js'

export async function supportsPrompt(
  gateway: PlatformGatewayService,
  runtime: ImageWorkflowRuntime,
  profileKey: string,
): Promise<boolean> {
  const client = gateway.forModel({ ...runtime.scope, workbench: 'ic' }, runtime.userId)
  const profiles = await client.listCapabilities(
    { ownerNamespace: runtime.scope.ownerNamespace, actorId: runtime.userId },
    { purpose: 'media.generate' },
    modelTrace(),
  )
  return profiles.find((profile) => profile.profileKey === profileKey)?.parameters.prompt?.type === 'string'
}

export async function recoverInvocation(
  deps: { gateway: PlatformGatewayService; budget: BudgetedCallService },
  runtime: ImageWorkflowRuntime,
  run: ImageWorkflowRunRecord,
  item: ImageWorkflowItemRecord,
): Promise<string | null> {
  const scope = { ...runtime.scope, workbench: 'ic' }
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: runtime.userId }
  const client = deps.gateway.forModel(scope, runtime.userId)
  const trace = modelTrace()
  const idempotencyKey = submissionKey(run, item)
  const recovered = await deps.budget.recoverModelInvocation(
    { scope, userId: run.createdByUserId, operation: 'media.generate', idempotencyKey },
    async () => {
      const invocation = await client.lookupInvocation(caller, idempotencyKey, trace)
      if (invocation.purpose !== 'media.generate' || invocation.profileKey !== run.config.profileKey) {
        accessFail(
          'IMAGE_WORKFLOW_IDEMPOTENCY_CONFLICT',
          '原调用与图片工作流不匹配',
          409,
          'invocation_mismatch',
        )
      }
      return invocation
    },
    (id) => client.getUsageDetail(caller, id, trace),
  )
  return recovered?.invocationId ?? null
}

export function canDispatch(item: ImageWorkflowItemRecord): boolean {
  // 传输中断后，查无记录也不能排除请求仍在途中。
  return (
    item.status === 'pending' &&
    item.invocationId === null &&
    item.error?.code !== 'PLATFORM_UNAVAILABLE' &&
    item.error?.code !== 'PLATFORM_RESPONSE_INVALID'
  )
}

export async function submitItem(
  models: ModelGatewayService,
  runtime: ImageWorkflowRuntime,
  store: ImageWorkflowStore,
  run: ImageWorkflowRunRecord,
  item: ImageWorkflowItemRecord,
): Promise<void> {
  if (!canDispatch(item) || runtime.userId !== run.createdByUserId) return
  const now = new Date(Math.max(Date.now(), Date.parse(item.updatedAt) + 1)).toISOString()
  const claim = { status: 'running' as const, submittedAt: now, updatedAt: now, error: null }
  if (!(await store.updateItem(item, claim))) return
  let body: ImageWorkflowGenerationBody
  try {
    const result = await models.generateProjectArtifacts(
      imageWorkflowModelRoute(runtime),
      submissionBody(run, item),
    )
    body = parseGenerationBody(result)
  } catch (error) {
    if (!(error instanceof AccessError)) throw error
    const uncertain = [
      'MODEL_RATE_LIMITED',
      'MODEL_PROVIDER_UNAVAILABLE',
      'PLATFORM_UNAVAILABLE',
      'PLATFORM_RESPONSE_INVALID',
      'BUDGET_UNAVAILABLE',
    ].includes(error.code)
    await store.updateItem(
      { ...item, ...claim },
      {
        status: uncertain ? 'pending' : 'failed',
        error: { code: error.code, message: error.message },
        submittedAt: now,
        completedAt: uncertain ? null : now,
        updatedAt: now,
      },
    )
    return
  }
  await store.updateItem(item, invocationPatch(body, now, now))
}

export async function retryFailed(
  models: ModelGatewayService,
  runtime: ImageWorkflowRuntime,
  store: ImageWorkflowStore,
  runId: string,
  itemId: string,
) {
  const run = await requireRun(store, runtime.scope, runId)
  const item = await requireItem(store, runtime, run.id, itemId)
  if (runtime.userId !== run.createdByUserId)
    accessFail('IMAGE_WORKFLOW_RETRY_FORBIDDEN', '仅发起人可重试', 403, 'retry_forbidden')
  if (item.status !== 'failed')
    accessFail('IMAGE_WORKFLOW_RETRY_INVALID', '仅可重试失败项', 409, 'retry_invalid')
  const retry = newItemRecord(runtime, run.id, new Date().toISOString(), {
    position: 0,
    label: '重试第 ' + (item.position + 1) + ' 项',
    rendered: item,
  })
  const saved = await store.appendRetry({ ...retry, id: 'iwi_retry_' + run.id + '_' + item.position })
  if (saved) await submitItem(models, runtime, store, run, saved)
  return summarizeRun(store, runtime, saved ? { ...run, completedAt: null } : run)
}
