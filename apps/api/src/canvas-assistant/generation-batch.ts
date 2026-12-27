import { AccessError } from '../access-policy.js'
import { MP005_GENERATION_LIMITS } from '../mp-005-contract-base.js'
import { assistantFail, AssistantError } from './errors.js'
import { invalidMedia } from './media-fields.js'
import { digest } from './turn-key.js'
import { imageBatchGraph, validateImageBatch } from './generation-graph.js'
import { prepareVisual } from './generation-visual.js'
import type { GenerationInput, GenerationExecution } from './generation-types.js'
import type { Outcome } from './media-action.js'

type Details = Pick<GenerationInput['profile'], 'profileKey' | 'modelId' | 'configVersion'> & {
  count: number
  kind: string
}
type Order = Omit<GenerationExecution, 'artifacts'> | { status: 'failed' | 'pending'; code: string }

async function checkAccess({ req, args }: GenerationInput) {
  const { canvas, scope, grantId } = req
  const current = await req.services.openCanvas()
  if (current.id !== canvas.id || current.version !== req.expectedVersion)
    assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
  const grant = await req.store.getGrant({ scope, canvasId: canvas.id, grantId })
  if (
    grant?.status !== 'active' ||
    !grant.allowedTools.includes(req.name) ||
    args.sourceNodeIds.some((id) => !grant.allowedNodeIds.includes(id))
  )
    assistantFail('ASSISTANT_GRANT_REVOKED', '授权已失效')
}

async function prepareOne(input: GenerationInput, index: number) {
  const { args, profile, references } = input
  const key = 'image-' + digest([input.req.key, index])
  const req = { ...input.req, key }
  const run = await prepareVisual({ ...input, req, args: { ...args, count: 1 } })
  const { scope, canvas, expectedVersion: version } = req
  const fingerprint = digest([
    key,
    scope.projectId,
    profile.profileKey,
    profile.modelId,
    profile.configVersion,
    args,
    references,
  ])
  return async () => {
    await checkAccess(input)
    // A durable claim precedes each debit. Even after a lost response only look up that key.
    const mode = await req.store.beginTurn({
      scope,
      canvasId: canvas.id,
      id: 'aud_' + digest(key),
      version,
      fingerprint,
    })
    req.recovering = mode !== 'initial'
    return run().catch(failure)
  }
}

function summarize(details: Details, orders: Order[], done: GenerationExecution[]): Outcome {
  const last = orders.at(-1)!
  const status =
    last.status !== 'pending' && last.status !== 'succeeded' && done.length ? 'partial' : last.status
  return {
    ...details,
    status,
    orders,
    artifacts: done.flatMap((o) => o.artifacts),
    ...(last.code && { code: last.code }),
  }
}

function failure(error: unknown): Order {
  if (error instanceof AccessError) {
    if (error.code === 'BUDGET_EXCEEDED') return { status: 'failed', code: error.code }
    if (error.status < 500 && error.status !== 404) throw error
  } else if (!(error instanceof AssistantError && error.code === 'ASSISTANT_INVOCATION_FAILED')) throw error
  return { status: 'pending', code: 'ORDER_UNCONFIRMED' }
}

export async function prepareImageBatch(input: GenerationInput, details: Details) {
  const { req, profile } = input
  const limit = profile.generation?.maxCount
  if (
    !limit ||
    !profile.capabilities.includes('generation.image') ||
    details.count <= Math.min(limit, MP005_GENERATION_LIMITS.maxCount) ||
    req.options.confirmedCount !== details.count
  )
    invalidMedia()
  validateImageBatch(input)
  const first = await prepareOne(input, 0)
  return async () => {
    const done: GenerationExecution[] = []
    const orders: Order[] = []
    for (let index = 0; index < details.count; index++) {
      const submit = index === 0 ? first : await prepareOne(input, index)
      const receipt = await submit()
      if (!('artifacts' in receipt)) {
        orders.push(receipt)
        break
      }
      const { artifacts: _artifacts, ...order } = receipt
      orders.push(order)
      if (order.status !== 'succeeded') break
      done.push(receipt)
    }
    const outcome = summarize(details, orders, done)
    if (outcome.status === 'pending' || !done.length) return { outcome }
    req.binding.outputs = done.flatMap((o) =>
      o.artifacts.map(({ assetId, versionId }) => ({ assetId, versionId })),
    )
    return { outcome, change: imageBatchGraph(input, done) }
  }
}
