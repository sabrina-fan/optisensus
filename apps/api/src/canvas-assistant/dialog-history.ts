import { validMode } from './tool-mode.js'
import { dialogView } from './dialog-interaction.js'
import type { CanvasAssistantStore } from '../canvas-assistant-store/index.js'
import type { AssistantScope } from './types.js'
import { assistantFail } from './errors.js'
import { fields, identifier, isMediaTool } from './media.js'
import { turnId } from './turn-key.js'

type Receipt = NonNullable<Awaited<ReturnType<CanvasAssistantStore['readTurn']>>>
type Context = {
  checkQueries: (data: object, grantId: string | null) => Promise<void>
  scope: AssistantScope
  canvasId: string
  store: CanvasAssistantStore
  version: number
}
type Selection = {
  toolMode: unknown
  grantId: string | null
  profileKey: string
  modelId: unknown
  configVersion: unknown
}
type Session = { key: string; title: string }
type Turn = { number: number; question: string; answer: string }
function denied(): never {
  return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '对话不在当前授权范围')
}
export function checkVersion(receipt: Receipt, version: number) {
  if (receipt.body.canvasVersion !== version) assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
}
export function savedModel(receipt: Receipt) {
  const configVersion: unknown = Reflect.get(receipt.conversation, 'configVersion')
  if (typeof configVersion !== 'number') return undefined
  return { modelId: receipt.body.invocation.modelId, configVersion }
}
function matches(r: Receipt, s: Selection) {
  const model = savedModel(r)
  return (
    Reflect.get(r.conversation, 'toolMode') === s.toolMode &&
    r.conversation.grantId === s.grantId &&
    r.body.invocation.profileKey === s.profileKey &&
    model !== undefined &&
    model.modelId === s.modelId &&
    model.configVersion === s.configVersion
  )
}
async function recent(ctx: Context, s: Selection) {
  const { scope, canvasId, store } = ctx
  const records = await store.listAudit({
    scope,
    canvasId,
    action: 'assistant.run',
    outcome: 'ok',
    limit: 100,
  })
  const previous = new Set<string>()
  const sessions = new Map<string, Session>()
  const related = records.filter(
    (row) => row.grantId === s.grantId && row.details.profileKey === s.profileKey,
  )
  for (const row of related) {
    const r = await store.readTurn({ scope, canvasId, id: row.id })
    if (!r || r.body.canvasVersion !== ctx.version || !matches(r, s)) continue
    if (r.conversation.previousId) previous.add(r.conversation.previousId)
    const key: unknown = Reflect.get(r.conversation, 'turnKey')
    const title: unknown = Reflect.get(r.conversation, 'title')
    if (typeof key === 'string' && typeof title === 'string') sessions.set(row.id, { key, title })
  }
  for (const id of previous) sessions.delete(id)
  return [...sessions.values()]
}
function coverage(r: Receipt) {
  return {
    checkpointThrough: Number(Reflect.get(r.body, 'checkpointThrough') ?? 0),
    contextStart: Number(Reflect.get(r.body, 'contextStart') ?? 1),
  }
}
async function page(ctx: Context, s: Selection, key: string) {
  const { scope, canvasId, store } = ctx
  const turns: Turn[] = []
  let window = { contextStart: 1, checkpointThrough: 0 }
  let remaining = 192000
  let earlier: string | undefined
  let cursor: string | null = turnId(scope, canvasId, key)
  while (cursor) {
    const r: Receipt | null = await store.readTurn({ scope, canvasId, id: cursor })
    if (!r || !matches(r, s)) return denied()
    checkVersion(r, ctx.version)
    if (!turns.length) await ctx.checkQueries(r.conversation, s.grantId)
    const question: unknown = Reflect.get(r.conversation, 'question')
    if (typeof question !== 'string') return denied()
    if (!turns.length) window = { ...coverage(r), ...dialogView(r.body, r.closed) }
    const item = { number: Number(Reflect.get(r.conversation, 'number')), question, answer: r.body.reply }
    remaining -= Buffer.byteLength(JSON.stringify(item))
    if (turns.length && (remaining < 0 || turns.length >= 24)) {
      earlier = identifier(Reflect.get(r.conversation, 'turnKey'))
      break
    }
    turns.push(item)
    cursor = r.conversation.previousId
  }
  return { turns: turns.reverse(), earlier, ...window }
}
async function historyGrant(ctx: Context, value: unknown) {
  const { scope, canvasId, store } = ctx
  const grantId = value === undefined ? null : identifier(value)
  if (grantId) {
    const grant = await store.getGrant({ scope, canvasId, grantId })
    if (grant?.status !== 'active' || grant.allowedTools.some(isMediaTool)) return denied()
  }
  return grantId
}
export async function dialogHistory(ctx: Context, body: unknown) {
  const data = fields(body, [
    'grantId',
    'profileKey',
    'modelId',
    'configVersion',
    'canvasVersion',
    'turnKey',
    'toolMode',
  ])
  const grantId = await historyGrant(ctx, data.grantId)
  if (ctx.version !== data.canvasVersion) return assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
  if (data.toolMode !== undefined && !validMode(data.toolMode)) return denied()
  const selection = {
    toolMode: data.toolMode === 'native' ? undefined : data.toolMode,
    grantId,
    profileKey: identifier(data.profileKey),
    modelId: data.modelId,
    configVersion: data.configVersion,
  }
  if (data.turnKey !== undefined) {
    const result = await page(ctx, selection, identifier(data.turnKey))
    return { status: 200, body: { status: 'ok', ...result } }
  }
  return { status: 200, body: { status: 'ok', sessions: await recent(ctx, selection) } }
}
