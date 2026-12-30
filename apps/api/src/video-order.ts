import { requireDraft } from './mp-005-video-draft.js'
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { accessFail } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import { legacyMicros } from './budget-cny.js'
import { mapBudgetError } from './budgeted-call-errors.js'
import { callTaskIdOf, modelKeyOf, missingInvocation } from './budgeted-call-reconcile.js'
import type { BudgetedCallService } from './budgeted-call.service.js'
import { authorizedModelOf, detailReader, requestDigest, uniqueModelProfile } from './model-gateway-budget.js'
import type { ModelGatewayApi } from './platform-gateway-types.js'
import { approvedVideo } from './video-order-confirmation.js'
import type { ConfirmedCallPrice } from './budgeted-call-types.js'
import { videoRequest } from './model-price-binding.js'
import { canonicalJson, sha256Hex } from './mp-003-contract.js'
import { parseGenerationBody } from './mp-005-contract.js'
import { resolveGenerationInput } from './mp-005-generation.js'
import { preflightGeneration } from './mp-005-generation-preflight.js'
import { videoConflict } from './video-order-store.js'
import type { VideoOwner, VideoIntent, VideoProof } from './video-order-types.js'

type Dependencies = {
  budgeted: BudgetedCallService
  client: ModelGatewayApi
  managed?: (price: ConfirmedCallPrice) => ModelGatewayApi
  assets: AssetStore
  secret: Buffer
}

function signature(secret: Buffer, proof: VideoProof) {
  if (secret.length < 32) throw new Error('视频核价签名密钥过短')
  return createHmac('sha256', secret)
    .update('project-video-v1:' + canonicalJson(proof))
    .digest('hex')
}

async function prepare(deps: Dependencies, owner: VideoOwner, body: unknown) {
  const parsed = parseGenerationBody(body)
  if (!parsed) accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_video')
  if (
    !parsed.expectedModel ||
    parsed.kind !== 'video' ||
    parsed.workflow ||
    !['media.generate', 'video.generate'].includes(parsed.purpose)
  )
    accessFail('INVALID_INPUT', '需要指定视频档案和版本', 400, 'invalid_video')
  const { scope, userId } = owner
  const orders = await deps.budgeted.videoOrders()
  await orders.opening(owner).catch(mapBudgetError)
  const { purpose, profileKey, idempotencyKey, parameters, expectedModel } = parsed
  const input = await resolveGenerationInput(deps.assets, scope, parsed)
  const request = { purpose, profileKey, idempotencyKey, parameters, expectedModel, input }
  const call = { scope, userId, operation: purpose, idempotencyKey, taskKind: 'model_invocation' }
  const intent: VideoIntent = {
    scope,
    userId,
    kind: 'video',
    count: parsed.count ?? 1,
    ...(parsed.resolution && { resolution: parsed.resolution }),
    operation: purpose,
    idempotencyKey,
    profileKey,
    taskId: callTaskIdOf(call),
    keyDigest: modelKeyOf(call),
    requestDigest: requestDigest(request),
    inputDigest: sha256Hex(canonicalJson(input)),
    model: expectedModel.modelId,
    configVersion: expectedModel.configVersion,
  }
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: userId }
  return { intent, parsed, request, caller, orders, trace: randomUUID() }
}
type Prepared = Awaited<ReturnType<typeof prepare>>

async function quote(
  { client, budgeted }: Dependencies,
  { caller, request, parsed, intent, trace, orders }: Prepared,
) {
  const profiles = await client.listCapabilities(caller, { purpose: request.purpose }, trace)
  const profile = uniqueModelProfile(profiles, request)
  if (!profile) accessFail('MODEL_PROFILE_NOT_FOUND', '视频档案不存在或不唯一', 404, 'profile_missing')
  authorizedModelOf(profile)
  const check = preflightGeneration(
    profile,
    parsed,
    request.input.generation.references.map((r) => r.sample.mediaType),
    'video-order',
  )
  if (!check.ok) {
    const { code, status, message } = check.failure
    accessFail(code, message, status, code.toLowerCase())
  }
  await requireDraft(intent, parsed, budgeted, client)
  if (!client.quoteCost) accessFail('MODEL_PRICE_UNVERIFIED', '核价服务不可用', 503, 'quote_unavailable')
  const q = await client.quoteCost(caller, request, trace)
  let estimate: number | null
  try {
    estimate = legacyMicros(q.estimatedCny, undefined)
  } catch {
    accessFail('PLATFORM_RESPONSE_INVALID', '报价金额超出支持范围', 502, 'invalid_video_quote')
  }
  return orders
    .preview({
      ...intent,
      provider: profile.provider,
      priceVersion: q.priceVersion,
      source: q.priceSource ?? null,
      estimate,
    })
    .catch(mapBudgetError)
}

async function issue(deps: Dependencies, p: Prepared, confirmation: string) {
  const { client, secret } = deps
  const { intent, orders, request, caller, trace } = p
  const prior = await orders.find(intent).catch(mapBudgetError)
  if (prior?.video.state === 'rejected') videoConflict()
  if (prior) return prior
  const { proof } = await quote(deps, p)
  verifyConfirmation(secret, proof, confirmation)
  // 旧系统可能存在无本地预留的原键，不能将其认领为新单。
  try {
    await client.lookupInvocation(caller, request.idempotencyKey, trace)
    const concurrent = await orders.find(intent).catch(mapBudgetError)
    if (concurrent && concurrent.video.state !== 'rejected') return concurrent
    videoConflict()
  } catch (error) {
    if (!missingInvocation(error)) throw error
  }
  return orders.reserve(proof).catch(mapBudgetError)
}

function verifyConfirmation(secret: Buffer, proof: VideoProof, confirmation: string) {
  const expected = signature(secret, proof)
  if (
    typeof confirmation !== 'string' ||
    !/^[0-9a-f]{64}$/u.test(confirmation) ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(confirmation))
  )
    accessFail('PRICE_CHANGED', '视频报价已变更，请刷新后确认', 409, 'price_changed')
}

export function projectVideoOrders(deps: Dependencies, owner: VideoOwner) {
  const { client, budgeted } = deps
  return {
    async preview(body: unknown) {
      const p = await prepare(deps, owner, body)
      const { proof, available } = await quote(deps, p)
      return {
        confirmation: signature(deps.secret, proof),
        available,
        priceVersion: proof.priceVersion,
        ...(proof.provider === 'jimeng' ? { cancellable: false } : {}),
        source: proof.source ?? 'provider',
        estimate: proof.estimate,
        overrunRisk: proof.estimate === null,
      }
    },
    async submit(body: unknown, confirmation: string) {
      const p = await prepare(deps, owner, body)
      const { request, caller, trace } = p
      const handle = await issue(deps, p, confirmation)
      const pinned = videoRequest(handle.video, request)
      if (handle.attemptId && deps.managed)
        return deps.managed(approvedVideo(handle)).submitInvocation(caller, pinned, trace)
      const result = handle.attemptId
        ? await client.submitInvocation(caller, pinned, trace).catch(async (error: unknown) => {
            await budgeted.handleError(handle, error)
            throw error
          })
        : { replayed: true, invocation: await client.lookupInvocation(caller, pinned.idempotencyKey, trace) }
      await budgeted
        .wrapInvocationResponse({
          handle,
          invocation: result.invocation,
          readDetail: detailReader(client, caller, trace),
        })
        .catch(mapBudgetError)
      return result
    },
    // 原素材可能已经归档，恢复只按原键查询，绝不重新解析输入或重新签发。
    recover: (operation: string, key: string) => recover(deps, owner, operation, key),
    async cancel(body: unknown) {
      const { orders, intent, caller, trace } = await prepare(deps, owner, body)
      const handle = await orders.find(intent).catch(mapBudgetError)
      if (!handle?.video.invocationId || handle.video.state !== 'accepted') videoConflict()
      if (handle.video.provider === 'jimeng')
        accessFail('MODEL_CANCEL_UNSUPPORTED', '本机即梦通道不可取消', 422, 'jimeng_not_cancellable')
      const invocation = await client.cancelInvocation(caller, handle.video.invocationId, trace)
      await budgeted
        .wrapInvocationResponse({ handle, invocation, readDetail: detailReader(client, caller, trace) })
        .catch(mapBudgetError)
      return invocation
    },
    async find(body: unknown) {
      const p = await prepare(deps, owner, body)
      return (await p.orders.find(p.intent).catch(mapBudgetError))?.video
    },
  }
}

async function recover(deps: Dependencies, owner: VideoOwner, operation: string, idempotencyKey: string) {
  const { scope, userId } = owner
  const { client, budgeted } = deps
  const call = { scope, userId, operation, idempotencyKey }
  const orders = await budgeted.videoOrders()
  const taskId = callTaskIdOf({ ...call, taskKind: 'model_invocation' })
  const handle = await orders.byKey(owner, modelKeyOf(call), taskId).catch(mapBudgetError)
  if (!handle) return null
  const caller = { actorId: userId, ownerNamespace: scope.ownerNamespace }
  const trace = randomUUID()
  const invocation = await client.lookupInvocation(caller, idempotencyKey, trace)
  await budgeted
    .wrapInvocationResponse({ handle, invocation, readDetail: detailReader(client, caller, trace) })
    .catch(mapBudgetError)
  return invocation
}
