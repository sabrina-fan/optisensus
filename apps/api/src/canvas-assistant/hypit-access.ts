import type { AssistantRoute } from '../canvas-assistant-http.js'

import type { MediaKey, MediaOrder } from './hypit-ledger.js'
import { outputPlan, permissionFor, inspectName } from './hypit-policy.js'
import { unavailable } from './hypit-runtime.js'
import { runOutput } from './hypit-run.js'
import { assistantFail } from './errors.js'
import { digest } from './turn-key.js'
import { deniedMedia, fields, invalidMedia } from './media-fields.js'
import { videoSource, type MediaBase, type MediaRequest } from './media-action.js'

export type OutputContext = MediaBase & { route: AssistantRoute }
export function mediaKey(ctx: MediaBase, jobId: string): MediaKey {
  const { workspaceId, ownerNamespace, workbench, userId } = ctx.scope
  return { workspaceId, ownerNamespace, workbench, userId, canvasId: ctx.canvas.id, jobId }
}
async function checkProject(ctx: OutputContext, order: MediaOrder) {
  const p = await ctx.services.workbench.authorizeProjectScope(
    { ...ctx.route, projectId: order.projectId, action: 'assistant.media.confirm' },
    true,
  )
  if (
    p.project.id !== order.projectId ||
    p.userId !== order.userId ||
    p.workspaceId !== order.workspaceId ||
    p.workbench !== order.workbench ||
    p.ownerNamespace !== order.ownerNamespace
  )
    return deniedMedia()
}
export async function authorizeOutput(ctx: OutputContext, order: MediaOrder) {
  const { services, store, scope } = ctx
  const { grantId, canvasId, nodeId, projectId } = order
  await checkProject(ctx, order)
  const canvas = await services.openCanvas()
  if (canvas.id !== canvasId || canvas.version !== order.expectedVersion)
    return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
  const grant = await store.getGrant({ scope, grantId, canvasId })
  if (
    grant?.status !== 'active' ||
    grant.revision !== order.grantRevision ||
    !grant.allowedTools.includes(permissionFor(inspectName, order.action))
  )
    return deniedMedia()
  const source = await videoSource({
    canvas,
    scope: { ...scope, projectId },
    services,
    args: { nodeId },
    binding: { projectId, assets: [] },
    allowedNodeIds: grant.allowedNodeIds,
  })
  checkSource(source, order)
}
function checkSource(source: Awaited<ReturnType<typeof videoSource>>, order: MediaOrder) {
  if (
    source.assetId !== order.assetId ||
    source.versionId !== order.versionId ||
    source.byteSize !== order.byteSize ||
    source.sha256 !== order.sha256
  )
    return deniedMedia()
}
export async function prepareOutput(
  req: MediaRequest,
  grantRevision: number,
  profileKey: string,
  proposal: string,
) {
  const plan = outputPlan(req.args)
  if (fields(req.options, ['confirmedJobs']).confirmedJobs !== plan.maxJobs) return invalidMedia()
  const { ledger, runtime, platform, tiles } = req.services
  if (!ledger || !runtime || (plan.action === 'tiles' && !tiles)) return unavailable()
  const source = await videoSource(req)
  const { nodeId, action, maxJobs, maxPages } = plan
  const base = {
    ...mediaKey(req, req.key),
    ...source,
    projectId: req.scope.projectId,
    grantId: req.grantId,
    grantRevision,
    expectedVersion: req.expectedVersion,
    profileKey,
    nodeId,
    action,
    maxJobs,
    maxPages,
  }
  const order = { ...base, fingerprint: digest(['hypit-v1', base, proposal, plan]) }
  const authorize = () => authorizeOutput(req, order)
  await authorize()
  return async () => ({
    outcome: await runOutput({
      order,
      plan,
      authorize,
      ledger,
      platform,
      ...(tiles ? { tiles } : {}),
      runtime: runtime(source),
    }),
  })
}
