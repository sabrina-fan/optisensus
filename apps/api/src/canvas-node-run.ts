import { isIdentifier } from './access-policy.js'
import { isRecord } from './mp-005-contract-base.ts'
import { parseGenerationBody } from './mp-005-contract.ts'
import { parseSpeechSynthesisBody } from './mp-006-contract.ts'
import { CanvasError } from './canvas/errors.ts'
import type { CanvasJsonObject } from './canvas/types.ts'
import { bindNode, invalidNode, rollbackNode, verifiedLink, type NodeContext } from './canvas-node-binding.ts'
import { dispatchNode, type Gateways, type Receipt } from './canvas-node-dispatch.ts'
import { lockedOrder, markApplied, type Order, type Owner, type Intent } from './canvas-node-orders.ts'
import { appendOutputs, sourceDigest } from './canvas-node-writeback.ts'

function intent(body: Record<string, unknown>): Intent {
  const { projectId, nodeId, kind, sourceVersion, prompt, parameters } = body
  if (
    !isIdentifier(projectId) ||
    !isIdentifier(nodeId) ||
    typeof sourceVersion !== 'number' ||
    !Number.isSafeInteger(sourceVersion) ||
    typeof prompt !== 'string' ||
    !isRecord(parameters) ||
    !isIdentifier(parameters.idempotencyKey) ||
    !mediaKind(kind)
  )
    invalidNode()
  if (!validRequest(kind, parameters)) invalidNode()
  return {
    projectId,
    nodeId,
    kind,
    sourceVersion,
    requestKey: parameters.idempotencyKey,
    snapshot: { prompt, parameters: parameters as CanvasJsonObject },
  }
}

async function apply(ctx: NodeContext, owner: Owner, o: Order, receipt: Receipt) {
  const { workspaceId, ownerNamespace, canvasId } = owner
  const scope = { workspaceId, ownerNamespace, workbench: 'ic' as const }
  const links = await Promise.all(
    receipt.outputs.map((out) => verifiedLink(ctx, o.projectId, out.assetId, out.versionId, out)),
  )
  const current = await ctx.store.open({ scope, projectId: canvasId })
  const input = { scope, projectId: canvasId, expectedVersion: current.version, document: null }
  return ctx.store.saveDocumentLocked(input, {
    state: [] as Parameters<typeof rollbackNode>[0],
    abort: rollbackNode,
    async run(locked, rollback) {
      const prior = await locked.runInTransaction((tx) => lockedOrder(tx, owner, o.id, receipt.id))
      if (!prior) invalidNode()
      if (prior.appliedVersion !== null) return locked.current
      const { document, version } = locked.current
      if (sourceDigest(document, o.nodeId) !== o.sourceDigest || version !== current.version)
        throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布冲突，已保留任务产物，请重新打开核对')
      await ctx.check(o.projectId)
      const outputs = []
      for (const link of links) outputs.push(await bindNode(ctx, link, rollback))
      await ctx.check(o.projectId)
      const next = appendOutputs(document, { ...o, taskId: receipt.id }, outputs)
      const saved = await locked.persist(next)
      await locked.runInTransaction((tx) =>
        markApplied(tx, owner, { id: o.id, taskId: receipt.id }, saved.version, receipt.outputs),
      )
      return saved
    },
  })
}

async function resume(ctx: NodeContext, g: Gateways, owner: Owner, o: Order) {
  const receipt = await dispatchNode(ctx, g, o)
  if (!receipt) return null
  await ctx.check(o.projectId)
  const known = await ctx.store.nodeOrders.remember(owner, o.id, receipt.id)
  if (known.appliedVersion !== null || receipt.status !== 'succeeded')
    return { ...receipt, version: known.appliedVersion }
  const saved = await apply(ctx, owner, known, receipt)
  return { ...receipt, version: saved.version }
}

export async function runCanvasOrder(ctx: NodeContext, g: Gateways, body: unknown) {
  if (!isRecord(body)) invalidNode()
  const { workspaceId, ownerNamespace, userId } = ctx.scope
  const owner = { workspaceId, ownerNamespace, userId, canvasId: ctx.canvasId }
  const orders = ctx.store.nodeOrders
  if (body.action === 'resume' && Object.keys(body).length === 1) {
    const results = []
    const errors: string[] = []
    for (const order of await orders.pending(owner)) {
      try {
        const result = await resume(ctx, g, owner, order)
        if (result) results.push(result)
        else errors.push('尚未找到原单，请按原输入查询')
      } catch (e) {
        errors.push(e instanceof CanvasError ? e.message : '任务暂时无法恢复，请核对项目授权和原单')
      }
    }
    return { results, errors }
  }
  if (body.action !== 'reserve' || Object.keys(body).length !== 7) invalidNode()
  const input = intent(body)
  await ctx.check(input.projectId)
  await orders.reserve(owner, input)
  return { results: [], errors: [] }
}

function mediaKind(kind: unknown): kind is Intent['kind'] {
  return kind === 'image' || kind === 'audio' || kind === 'video'
}
function validRequest(kind: string, parameters: unknown) {
  return kind === 'audio'
    ? !!parseSpeechSynthesisBody(parameters)
    : parseGenerationBody(parameters)?.kind === kind
}
