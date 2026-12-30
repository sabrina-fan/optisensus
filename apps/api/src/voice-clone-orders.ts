import { AccessError, accessFail } from './access-policy.js'
import { firstAttempt } from './budget-reservation-policy.js'
import { callTaskIdOf, missingInvocation, modelKeyOf } from './budgeted-call-reconcile.js'
import type { BudgetedCallService } from './budgeted-call.service.js'
import {
  detailReader,
  requestDigest,
  runBudgetedModelCall,
  type AuthorizedModelCall,
} from './model-gateway-budget.js'
import type { ModelGatewayClient } from './model-gateway.client.js'
import { canonicalJson, sha256Hex } from './mp-003-contract.js'
import { hasExactKeys, isRecord } from './mp-005-contract-base.js'
import { parseInvocationId, type PinnedModelInput } from './mp-005-contract.js'
import type { ModelInvocationView } from './mp-005-views.js'
import type { TaskStore } from './task-store.js'
import { maxQueries, targetModel, type VoiceCommand, type voiceModel } from './voice-clone-contract.js'
import { authorizedVoiceInput } from './voice-clone-guard.js'

type Context = {
  call: AuthorizedModelCall
  store: TaskStore
  budgeted: BudgetedCallService
  client: ModelGatewayClient
  trace: string
  model: ReturnType<typeof voiceModel>
  source: { scopeDigest: string; assetVersionId: string; audioSha256: string; audioByteSize: number }
}

function conflict(): never {
  accessFail('LEDGER_IDEMPOTENCY_CONFLICT', '声音复刻原单与请求不一致', 409, 'voice_order_conflict')
}
function verify(view: ModelInvocationView, order: PinnedModelInput) {
  if (
    view.purpose !== order.purpose ||
    view.profileKey !== order.profileKey ||
    view.provider !== 'bailian' ||
    view.modelId !== targetModel ||
    view.configVersion !== order.expectedModel.configVersion
  )
    conflict()
  if (!parseInvocationId(view.invocationId)) conflict()
  if (view.inputDigest !== sha256Hex(canonicalJson(order.input)) || Object.keys(view.parameters).length)
    conflict()
  if (view.status === 'succeeded') resultState(view.output, order.input.action)
  return view
}
function resultState(output: unknown, action: unknown) {
  if (!isRecord(output) || output.action !== action || output.targetModel !== targetModel) conflict()
  if (action === 'create' && hasExactKeys(output, ['action', 'targetModel'])) return 'created'
  if (action !== 'query' || !hasExactKeys(output, ['action', 'targetModel', 'status'])) conflict()
  return deploymentState(output.status)
}
function deploymentState(status: unknown) {
  switch (status) {
    case 'OK':
      return 'ready'
    case 'DEPLOYING':
      return 'deploying'
    case 'UNDEPLOYED':
      return 'unavailable'
    default:
      return conflict()
  }
}
function stateOf(view: ModelInvocationView, revision: number) {
  if (view.status === 'failed' || view.status === 'cancelled') return { state: 'failed', revision } as const
  if (view.status !== 'succeeded') return { state: 'pending', revision } as const
  return {
    state: resultState(view.output, revision ? 'query' : 'create'),
    revision,
    invocationId: view.invocationId,
  } as const
}
function identity({ call: { scope, userId }, model }: Context, idempotencyKey: string) {
  return { scope, userId, operation: model.purpose, idempotencyKey }
}
async function binding(ctx: Context, key: string) {
  const original = identity(ctx, key)
  const taskId = callTaskIdOf({ ...original, taskKind: 'model_invocation' })
  const rows = await ctx.store.listScopedReservations(taskId, original.scope)
  if (
    rows.some(
      (row) => row.userId !== original.userId || row.metadata?.modelKeyDigest !== modelKeyOf(original),
    )
  )
    conflict()
  const accepted = rows.length > 0 && rows.every((row) => typeof row.metadata?.modelInvocationId === 'string')
  return { original, rows, accepted }
}
// 查单暂不可用时保留已经取号的查询次数，不能以占位预留冒充受理回执。
async function acceptedRevision(ctx: Context) {
  let n = 0
  while (n < maxQueries) {
    const prior = await binding(ctx, queryKey(ctx, n + 1))
    if (!prior.accepted) break
    n++
  }
  return n
}
async function read(ctx: Context, order: PinnedModelInput, prior: Awaited<ReturnType<typeof binding>>) {
  const { client, call, budgeted, trace } = ctx
  const { original, rows } = prior
  if (rows.some((row) => !row.metadata?.modelRequestDigest)) return null
  const digest = requestDigest(order)
  const inputDigest = sha256Hex(canonicalJson(order.input))
  if (
    rows.some(
      ({ metadata }) =>
        metadata?.modelRequestDigest !== digest ||
        metadata.modelInputDigest !== inputDigest ||
        metadata.modelProfileKey !== order.profileKey,
    )
  )
    conflict()
  return budgeted.recoverModelInvocation(
    original,
    async () => verify(await client.lookupInvocation(call.caller, order.idempotencyKey, trace), order),
    detailReader(client, call.caller, trace),
  )
}

async function submit(ctx: Context, order: PinnedModelInput) {
  const { budgeted, call, client, trace } = ctx
  const result = await runBudgetedModelCall({
    budgeted,
    context: call,
    purpose: order.purpose,
    profileKey: order.profileKey,
    idempotencyKey: order.idempotencyKey,
    openClient: () => client,
    trace,
    execute: async (gateway, traceId, { handle }) => {
      if (!handle.active)
        accessFail('BUDGET_ACCOUNT_MISSING', '声音复刻需要持久化计量记录', 409, 'voice_meter_required')
      // 同时读到空结果时，仅原子创建预留的首次尝试可签发。
      if (!handle.reservations.every((r) => firstAttempt(r, handle.attemptId ?? ''))) {
        accessFail('VOICE_IN_PROGRESS', '原单处理中', 409, 'voice_in_progress')
      }
      const receipt = await gateway.submitInvocation(call.caller, order, traceId)
      verify(receipt.invocation, order)
      return receipt
    },
  })
  return result.invocation
}
// 已有预留只查原键。此次才找回的受理号不能同时充当用户对下一次查询的确认。
async function resolveOrder(ctx: Context, order: PinnedModelInput, send: boolean, revision: number) {
  const prior = await binding(ctx, order.idempotencyKey)
  if (!prior.rows.length && !send) return
  let view: ModelInvocationView | null
  try {
    view = prior.rows.length ? await read(ctx, order, prior) : await submit(ctx, order)
  } catch (error) {
    if (!uncertain(error)) throw error
    view = null
  }
  const status = view
    ? stateOf(view, revision)
    : { state: 'pending' as const, revision: await acceptedRevision(ctx) }
  return { ...status, acceptedBefore: prior.accepted }
}
function uncertain(error: unknown) {
  if (missingInvocation(error)) return true
  if (!(error instanceof AccessError)) return false
  return error.code === 'VOICE_IN_PROGRESS' || (error.status >= 500 && error.code.startsWith('PLATFORM_'))
}
function queryKey(ctx: Context, revision: number) {
  return 'vcq-' + ctx.source.scopeDigest + '-' + revision
}
function nextOrder(ctx: Context, enrollmentId: string, revision: number) {
  const { scopeDigest } = ctx.source
  return {
    ...ctx.model,
    idempotencyKey: queryKey(ctx, revision),
    input: authorizedVoiceInput({ action: 'query', scopeDigest, enrollmentId }),
  }
}
export async function voiceStatus(ctx: Context, command: VoiceCommand) {
  const create = {
    ...ctx.model,
    idempotencyKey: 'vce-' + ctx.source.scopeDigest,
    input: authorizedVoiceInput({ action: 'create', consent: true, mediaType: 'audio/wav', ...ctx.source }),
  }
  const created = await resolveOrder(ctx, create, command.action === 'create', 0)
  if (created === undefined) return { state: 'absent', revision: 0 } as const
  let current = created
  if (current.state !== 'created') return current
  const enrollmentId = current.invocationId
  for (let n = 1; n <= maxQueries; n++) {
    const send = current.acceptedBefore && command.action === 'refresh' && command.expectedRevision === n - 1
    const receipt = await resolveOrder(ctx, nextOrder(ctx, enrollmentId, n), send, n)
    if (receipt === undefined) break
    current = receipt
    if (current.state !== 'deploying') break
  }
  return current
}
