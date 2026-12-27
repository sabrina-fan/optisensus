import { authorizeOutput, mediaKey, type OutputContext } from './hypit-access.js'
import { fields, identifier, invalidMedia, deniedMedia } from './media-fields.js'
import { readArtifact } from './hypit-output.js'
import type { Progress, MediaOrder, MediaKey, MediaRun } from './hypit-ledger.js'
import { unavailable } from './hypit-runtime.js'
import { turnId } from './turn-key.js'
import { inspectName } from './hypit-policy.js'

function matches(order: MediaOrder, key: MediaKey) {
  return (Object.keys(key) as (keyof MediaKey)[]).every((k) => order[k] === key[k])
}
async function decision(ctx: OutputContext, order: MediaOrder) {
  const { scope, store } = ctx
  const { canvasId, jobId } = order
  const receipt = await store.readTurn({ scope, canvasId, id: turnId(scope, canvasId, jobId) })
  if (
    !receipt ||
    receipt.conversation.grantId !== order.grantId ||
    receipt.body.invocation.profileKey !== order.profileKey ||
    receipt.body.canvasVersion !== order.expectedVersion
  )
    return deniedMedia()
  return checkTool(receipt.body.toolResults.at(-1), order)
}
function checkTool(tool: { name: string; result: Record<string, unknown> } | undefined, order: MediaOrder) {
  const { jobId } = order
  if (
    tool?.name !== inspectName ||
    tool.result.status !== 'succeeded' ||
    tool.result.jobId !== jobId ||
    tool.result.nodeId !== order.nodeId ||
    tool.result.action !== order.action
  )
    return deniedMedia()
}
function metadata(progress: Progress, page: number) {
  const item = progress.pages[page - 1]
  if (!item) return invalidMedia()
  const { contentType, byteSize, sha256, width, height, indexes } = item
  const frames = indexes.map((index) => {
    const hit = progress.jobs[index]?.hit
    if (!hit || !progress.clock) return deniedMedia()
    const { firstPts, timeBaseNumerator, timeBaseDenominator } = progress.clock
    return { frameNumber: hit.frameNumber, pts: hit.pts, firstPts, timeBaseNumerator, timeBaseDenominator }
  })
  return { status: 'ok', file: { page, contentType, byteSize, sha256, width, height }, frames }
}
async function load(ctx: OutputContext, body: unknown): Promise<MediaRun & { page: number }> {
  const { turnKey, grantId, profileKey, page } = fields(body, ['turnKey', 'grantId', 'profileKey', 'page'])
  if (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1) return invalidMedia()
  const key = mediaKey(ctx, identifier(turnKey))
  const { ledger } = ctx.services
  if (!ledger) return unavailable()
  const run = await ledger.read(key)
  if (!run || run.state !== 'succeeded' || !matches(run.order, key)) return deniedMedia()
  if (run.order.grantId !== identifier(grantId) || run.order.profileKey !== profileKey) return deniedMedia()
  await decision(ctx, run.order)
  await authorizeOutput(ctx, run.order)
  return { ...run, page }
}
export async function readResult(ctx: OutputContext, body: unknown, action: 'file' | 'result') {
  const { order, progress, page } = await load(ctx, body)
  const item = progress.pages[page - 1]
  if (!item) return invalidMedia()
  const type = order.action === 'cut' ? 'video/mp4' : 'image/jpeg'
  if (item.versionId === order.versionId || item.contentType !== type) return deniedMedia()
  const caller = { ownerNamespace: order.ownerNamespace, actorId: order.userId }
  const bytes = await readArtifact(ctx.services.platform, caller, item).catch(() => deniedMedia())
  await authorizeOutput(ctx, order)
  if (action === 'result') return { status: 200, body: metadata(progress, page) }
  return { status: 200, body: bytes, contentType: type, headers: { 'X-Content-Type-Options': 'nosniff' } }
}
