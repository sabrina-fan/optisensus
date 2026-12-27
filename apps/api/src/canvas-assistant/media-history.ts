import type { MediaBase } from './media-action.js'
import { readResult } from './hypit-result.js'
import { checkVersion } from './dialog-history.js'
import type { WorkbenchAccessService } from '../workbench-access.service.js'
import type { AssistantRoute } from '../canvas-assistant-http.js'
import { authorizeHistory, digest, turnId } from './media-dialog.js'
import { confirmMedia, parseConfirmation, rejectMedia } from './media-confirm.js'
import { fields, deniedMedia, identifier, isMediaTool } from './media.js'

type Request = MediaBase & { workbench: WorkbenchAccessService; route: AssistantRoute }
export async function mediaRequest(
  ctx: Request,
  body: unknown,
  action: 'reject' | 'confirm' | 'history' | 'result' | 'file',
) {
  if (action === 'result' || action === 'file') return readResult(ctx, body, action)
  if (action === 'reject') return rejectMedia(ctx, body)
  if (action === 'history') return history(ctx, body)
  const input = parseConfirmation(body)
  const route = { ...ctx.route, projectId: input.projectId }
  await ctx.workbench.authorizeProjectScope({ ...route, action: 'assistant.media.confirm' }, true)
  return confirmMedia({ ...ctx, route }, input)
}

async function history(ctx: Request, body: unknown) {
  const { store, scope, canvas } = ctx
  const { turnKey, grantId, profileKey } = fields(body, ['turnKey', 'grantId', 'profileKey'])
  const canvasId = canvas.id
  const grant = await store.getGrant({ scope, canvasId, grantId: identifier(grantId) })
  if (grant?.status !== 'active' || !grant.allowedTools.some(isMediaTool)) return deniedMedia()
  const key = identifier(turnKey)
  const origin = turnId(scope, canvasId, key)
  const decision = 'media-' + digest(origin)
  const read = (id: string) => store.readTurn({ scope, canvasId, id })
  const saved = await read(turnId(scope, canvasId, decision))
  const receipt: Awaited<ReturnType<typeof read>> = saved ?? (await read(origin))
  if (!receipt) return deniedMedia()
  return {
    status: 200,
    body: {
      status: 'ok',
      turnKey: saved ? decision : key,
      turns: await collect(ctx, grant, profileKey, receipt),
    },
  }
}
type Receipt = NonNullable<Awaited<ReturnType<MediaBase['store']['readTurn']>>>
async function collect(
  ctx: Request,
  grant: import('./types.js').AssistantGrantRecord,
  profileKey: unknown,
  first: Receipt,
) {
  const { store, scope, canvas, route, workbench, services } = ctx
  const canvasId = canvas.id
  let receipt: Receipt | null = first
  const turns = []
  const access = { route, workbench, assets: services.assets }
  let budget = 192000
  while (receipt && turns.length < 120) {
    const conversation: Receipt['conversation'] = receipt.conversation
    checkVersion(receipt, canvas.version)
    const result = receipt.body
    if (conversation.grantId !== grant.id || result.invocation.profileKey !== profileKey) return deniedMedia()
    const analysis = await authorizeHistory({ scope, store, grant, access, deps: { canvasId } }, conversation)
    const question = conversation.messages[0]?.content
    const tool = result.toolResults[0]
    const item = {
      question,
      analysis,
      reply: result.reply,
      tool,
      canvasVersion: result.canvasVersion,
      change: result.change,
    }
    budget -= Buffer.byteLength(JSON.stringify(item))
    if (budget < 0 && turns.length) break
    turns.push(item)
    receipt = conversation.previousId
      ? await store.readTurn({ scope, canvasId, id: conversation.previousId })
      : null
  }
  return turns.reverse()
}
