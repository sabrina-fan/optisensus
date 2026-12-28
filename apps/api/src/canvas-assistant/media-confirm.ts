import { accessFail } from '../access-policy.js'
import { prepareOutput } from './hypit-access.js'
import { permissionFor, hypitPermission, isHypitOutput } from './hypit-policy.js'
import { bindTurn } from '../canvas-assistant-store/turn-binding.js'
import { coalesce } from './media-flight.js'
import { prepareMedia } from './media-prepare.js'
import { projectChange } from './media-render.js'
import { generationKind } from './generation-fields.js'
import { prepareGeneration, quoteGeneration } from './generation.js'
import { authorizeHistory, digest, turnId } from './media-dialog.js'
import type { CanvasAssistantStore } from '../canvas-assistant-store/index.js'

import { assistantFail } from './errors.js'
import { deniedMedia, fields, identifier, invalidMedia, isMediaTool } from './media.js'
import type { MediaRequest, Outcome, MediaBase } from './media-action.js'

type Receipt = NonNullable<Awaited<ReturnType<CanvasAssistantStore['readTurn']>>>
type Context = MediaBase & Pick<MediaRequest, 'route'>
const optionKeys = [
  'profileKey',
  'generationMode',
  'confirmation',
  'confirmedCount',
  'confirmedJobs',
  'expectedModel',
  'visionModel',
  'frameCount',
  'frameIntervalMs',
  'images',
  'analysisTurnKey',
]
export function parseConfirmation(body: unknown) {
  const data = fields(body, ['turnKey', 'projectId', 'expectedVersion', ...optionKeys])
  const { expectedVersion } = data
  if (typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
    return invalidMedia()
  const { turnKey, projectId, ...rest } = data
  const options = Object.fromEntries(optionKeys.filter((k) => k in rest).map((k) => [k, rest[k]]))
  return {
    turnKey: identifier(turnKey),
    projectId: identifier(projectId),
    expectedVersion,
    options,
  }
}
type Confirmation = ReturnType<typeof parseConfirmation>
function turn(ctx: MediaBase, key: string) {
  const { scope, canvas } = ctx
  return { scope, canvasId: canvas.id, id: turnId(scope, canvas.id, key) }
}

async function loadProposal(ctx: MediaBase, input: { turnKey: string; expectedVersion?: number }) {
  const { store, scope, canvas } = ctx
  const origin = turn(ctx, input.turnKey)
  const receipt = await store.readTurn(origin)
  const grantId = receipt?.conversation.grantId
  if (!receipt || !grantId) return deniedMedia()
  const grant = await store.getGrant({ scope, canvasId: canvas.id, grantId })
  if (grant?.status !== 'active') return assistantFail('ASSISTANT_GRANT_REVOKED', '授权已失效')
  const { proposal, args } = proposalOf(receipt, grant.allowedTools)
  if (input.expectedVersion !== undefined && receipt.body.canvasVersion !== input.expectedVersion)
    return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
  return { receipt, proposal, grantId, grant, origin, args }
}
function proposalOf(receipt: Receipt, allowedTools: string[]) {
  const proposal = receipt.body.toolResults.at(-1)
  if (!proposal || proposal.result.status !== 'awaiting_confirmation' || !isMediaTool(proposal.name))
    return deniedMedia()
  const args = proposal.result.arguments
  if (!args || typeof args !== 'object' || Array.isArray(args)) return invalidMedia()
  if (
    hypitPermission(proposal.name) ||
    !allowedTools.includes(permissionFor(proposal.name, Reflect.get(args, 'action')))
  )
    return deniedMedia()
  return { proposal, args: args as Record<string, unknown> }
}
type Proposal = Awaited<ReturnType<typeof loadProposal>>

function response(turnKey: string, receipt: Receipt, fingerprint: string) {
  if (receipt.fingerprint !== fingerprint) return invalidMedia()
  return {
    status: 200,
    body: {
      status: 'ok',
      turnKey,
      change: receipt.body.change,
      result: receipt.body.toolResults.at(-1)?.result,
    },
  }
}
type Decision = { outcome: Outcome; change?: ReturnType<typeof projectChange> }
async function prepareAction(req: MediaRequest, source: Proposal): Promise<() => Promise<Decision>> {
  if (isHypitOutput(req.name, req.args.action)) {
    return prepareOutput(
      req,
      source.grant.revision,
      source.receipt.body.invocation.profileKey,
      source.receipt.fingerprint,
    )
  }
  if ('confirmedJobs' in req.options) return invalidMedia()
  const kind = generationKind(req.name)
  if (kind) return prepareGeneration(req, kind)
  if ('confirmedCount' in req.options) return invalidMedia()
  const execute = await prepareMedia(req)
  return async () => {
    const outcome = await execute()
    if (req.name === 'popost_render' && outcome.status === 'succeeded')
      return { outcome, change: projectChange(req, req.grantId, outcome) }
    return { outcome }
  }
}

async function complete(
  ctx: MediaBase,
  source: Proposal,
  { outcome, change }: Decision,
  req: MediaRequest | undefined,
  fingerprint: string,
) {
  const { receipt, proposal, grantId } = source
  const turnKey = turnKeyOf(source)
  const result = { ...proposal, result: outcome }
  const messages = receipt.conversation.messages.slice(0, -1)
  messages.push({
    role: 'tool',
    name: proposal.name,
    toolCallId: proposal.callId,
    content: JSON.stringify(outcome),
  })
  const version = writtenVersion(req, outcome)
  const conversation = {
    ...receipt.conversation,
    messages,
    media: req?.binding,
    ...(version ? { previousId: null } : {}),
  }
  const saved = await ctx.store.finishTurn({
    ...turn(ctx, turnKey),
    grantId,
    fingerprint,
    toolInvocationIds: [receipt.body.invocation.invocationId],
    conversation,
    ...(change && req
      ? { proposal: change, binding: bindTurn({ media: req.binding }, source.grant, change, ctx.canvas.name) }
      : {}),
    response: {
      status: 'ok',
      reply: '',
      invocation: receipt.body.invocation,
      canvasVersion: version ?? receipt.body.canvasVersion,
      toolResults: [result],
    },
  })
  if (['failed', 'cancelled', 'partial'].includes(outcome.status)) {
    await ctx.store.appendAudit({
      scope: ctx.scope,
      canvasId: ctx.canvas.id,
      grantId,
      action: 'media.result',
      toolName: proposal.name,
      outcome: 'error',
      reason: outcome.status,
      details: { callId: proposal.callId },
    })
  }
  return response(turnKey, saved, fingerprint)
}

async function videoApproval(req: MediaRequest, recoveringVideo: boolean) {
  const { name, options, expectedVersion, canvas } = req
  const { confirmation } = options
  if (generationKind(name) === 'video') {
    if (options.generationMode === 'quote') {
      if (canvas.version !== expectedVersion) return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
      return { status: 200, body: { status: 'ok', ...(await quoteGeneration(req)) } }
    }
    if (!recoveringVideo && options.generationMode === 'execute' && typeof confirmation !== 'string')
      accessFail('PRICE_CHANGED', '请先核对并确认视频费用', 409, 'video_confirmation_required')
  } else if (confirmation !== undefined) return invalidMedia()
  return undefined
}
export async function confirmMedia(ctx: Context, input: Confirmation) {
  const source = await loadProposal(ctx, input)
  const key = turnKeyOf(source)
  // 报价可以在未受理时刷新。持久化指纹仍锁定提案、档案、版本和执行方式。
  const recoveringVideo =
    generationKind(source.proposal.name) === 'video' && input.options.generationMode === 'recover'
  if (recoveringVideo)
    input.options = { ...input.options, generationMode: 'execute', confirmation: undefined }
  const { confirmation: _confirmation, ...intent } = input.options
  const fingerprint = digest([source.receipt.fingerprint, { ...input, options: intent }])
  const target = turn(ctx, key)
  const name = source.proposal.name
  const { options, expectedVersion } = input
  const req: MediaRequest = {
    binding: { projectId: input.projectId, assets: [] },
    ...ctx,
    scope: { ...ctx.scope, projectId: input.projectId },
    options,
    key,
    name,
    allowedNodeIds: source.grant.allowedNodeIds,
    args: source.args,
    grantId: source.grantId,
    recovering: false,
    expectedVersion,
  }
  const preview = await videoApproval(req, recoveringVideo)
  if (preview) return preview
  if (generationKind(name)) {
    const existing = await ctx.store.readTurn(target)
    if (existing) {
      const {
        scope,
        canvas,
        store,
        route,
        services: { workbench, assets },
      } = ctx
      await authorizeHistory(
        {
          scope,
          store,
          grant: source.grant,
          access: { route, workbench, assets },
          deps: { canvasId: canvas.id },
        },
        existing.conversation,
      )
      return response(key, existing, fingerprint)
    }
  }
  const execute = await prepareAction(req, source)
  return submitOnce(target.id, fingerprint, () => settle(ctx, source, req, execute, fingerprint))
}
const submitOnce = coalesce<Awaited<ReturnType<typeof settle>>>()
async function settle(
  ctx: Context,
  source: Proposal,
  req: MediaRequest,
  execute: () => Promise<Decision>,
  fingerprint: string,
) {
  const { expectedVersion, name, key } = req
  const target = turn(ctx, key)
  const existing = await ctx.store.readTurn(target)
  if (existing) return response(key, existing, fingerprint)
  if (ctx.canvas.version !== expectedVersion && name !== 'popost_capture_depth')
    return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
  req.recovering =
    (await ctx.store.beginTurn({ ...target, fingerprint, version: expectedVersion })) !== 'initial'
  if (!req.recovering && ctx.canvas.version !== expectedVersion)
    return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
  const grant = await ctx.store.getGrant({
    scope: ctx.scope,
    canvasId: ctx.canvas.id,
    grantId: source.grantId,
  })
  if (grant?.status !== 'active') return assistantFail('ASSISTANT_GRANT_REVOKED', '授权已失效')
  const decision = await execute()
  const { outcome } = decision
  if (outcome.status === 'pending') return { status: 202, body: { status: 'pending', result: outcome } }
  return complete(ctx, source, decision, req, fingerprint)
}

export async function rejectMedia(ctx: MediaBase, body: unknown) {
  const turnKey = identifier(fields(body, ['turnKey']).turnKey)
  const source = await loadProposal(ctx, { turnKey })
  const target = turn(ctx, turnKeyOf(source))
  const fingerprint = digest(['reject', source.receipt.fingerprint])
  const existing = await ctx.store.readTurn(target)
  if (existing) return response(turnKeyOf(source), existing, fingerprint)
  await ctx.store.beginTurn({ ...target, fingerprint, version: source.receipt.body.canvasVersion })
  return complete(ctx, source, { outcome: { status: 'rejected' } }, undefined, fingerprint)
}
function turnKeyOf(source: Proposal) {
  return 'media-' + digest(source.origin.id)
}

function writtenVersion(req: MediaRequest | undefined, outcome: Outcome) {
  if (req?.name !== 'popost_capture_depth' || outcome.status !== 'succeeded') return
  const write = outcome.writeback
  if (!write || typeof write !== 'object' || Reflect.get(write, 'status') !== 'written') return
  const version: unknown = Reflect.get(write, 'canvasVersion')
  return typeof version === 'number' ? version : undefined
}
