import { asRecord, readJsonRecord } from '../../../lib/identity-client.ts'
import { manageCanvas } from '../../../lib/canvas-archive-client.ts'
import { readSession, readWorkbenchDetail } from '../../../lib/workspace-client.ts'
import { sessionAccountKey } from '../../../lib/workbench-session-identity.ts'
import { loadTextCapabilities, readDialog, runAssistant } from '../../../lib/ic/assistant/assistant-api.ts'
import { turnPayload } from '../../../lib/ic/assistant/reasoning.ts'
import { dialogSlot } from '../../ic-010/assistant-lab/request-scope.ts'

export type Origin = { actor: string; workspaceId: string }
type Draft = {
  text: string
  key: string
  canvasId?: string
  model?: { profileKey: string; modelId: string; configVersion: number; canvasVersion: number }
}
function slot(origin: Origin, id = '') {
  return 'ic-start:' + JSON.stringify([origin.actor, origin.workspaceId, id])
}
function readModel(raw: unknown) {
  const model = asRecord(raw)
  if (!model) return
  const { profileKey, modelId, configVersion, canvasVersion } = model
  if (
    typeof profileKey === 'string' &&
    typeof modelId === 'string' &&
    typeof configVersion === 'number' &&
    typeof canvasVersion === 'number'
  )
    return { profileKey, modelId, configVersion, canvasVersion }
  return undefined
}
function stored(key: string) {
  try {
    return asRecord(JSON.parse(sessionStorage.getItem(key) ?? 'null'))
  } catch {
    return undefined
  }
}
export function pending(origin: Origin, id = ''): Draft | undefined {
  const value = stored(slot(origin, id))
  if (!value || (value.canvasId ?? '') !== id) return
  const { key, text } = value
  if (typeof key !== 'string' || typeof text !== 'string' || !text.trim()) return
  if (value.model === undefined) return { key, text, canvasId: id }
  const model = readModel(value.model)
  if (!model) return
  return { key, text, canvasId: id, model }
}
export async function identity(workspaceId: string, signal?: AbortSignal) {
  const response = await readSession(signal)
  if (!response.ok) throw Error('请重新登录')
  const user = asRecord((await readJsonRecord(response))?.user)
  if (typeof user?.id !== 'string' || !user.id) throw Error('请重新登录')
  return { workspaceId, actor: sessionAccountKey(user.id) }
}
export async function writable(origin: Origin, signal?: AbortSignal) {
  const response = await readWorkbenchDetail(origin.workspaceId, 'ic', signal)
  if (!response.ok) return false
  const detail = await readJsonRecord(response)
  return asRecord(detail?.workspace)?.id === origin.workspaceId && detail?.canWrite === true
}
async function check(origin: Origin, signal: AbortSignal) {
  if ((await identity(origin.workspaceId, signal)).actor !== origin.actor)
    throw Error('账号已切换，请刷新页面')
  signal.throwIfAborted()
}
export async function start(origin: Origin, text: string, signal: AbortSignal) {
  if (!text.trim()) throw Error('请输入创作需求')
  await check(origin, signal)
  const prior = pending(origin)
  const draft = prior?.text === text ? prior : { key: crypto.randomUUID(), text }
  sessionStorage.setItem(slot(origin), JSON.stringify(draft))
  const result = await manageCanvas(origin.workspaceId, { kind: 'create', requestId: draft.key })
  if (!result.ok) throw Error(result.error.message)
  await check(origin, signal)
  const canvasId = result.value.id
  sessionStorage.setItem(slot(origin, canvasId), JSON.stringify({ ...draft, canvasId }))
  sessionStorage.removeItem(slot(origin))
  return canvasId
}

async function selectModel(workspaceId: string, draft: Draft) {
  const loaded = await loadTextCapabilities(workspaceId)
  if (!loaded.ok) throw Error(loaded.error.message)
  const profile = draft.model
    ? loaded.value.find(
        (p) =>
          p.profileKey === draft.model?.profileKey &&
          p.modelId === draft.model.modelId &&
          p.configVersion === draft.model.configVersion,
      )
    : loaded.value[0]
  if (!profile) throw Error('请先配置可用的文本模型。')
  return profile
}
async function received(
  workspaceId: string,
  canvasId: string,
  draft: Draft,
  signal: AbortSignal,
  retry: boolean,
) {
  if (!draft.model) return false
  const list = await readDialog(workspaceId, canvasId, draft.model, signal)
  if (!list.ok) throw Error(list.error.message)
  if (!Array.isArray(list.value.sessions)) throw Error('无法核对助手记录')
  const found = list.value.sessions.some((row) => asRecord(row)?.key === draft.key)
  if (!found && !retry) throw Error('尚未查到回执，请重试本轮。')
  return found
}
export async function deliver(
  origin: Origin,
  canvasId: string,
  canvasVersion: number,
  signal: AbortSignal,
  retry = false,
) {
  const draft = pending(origin, canvasId)
  if (!draft) return
  const { workspaceId } = origin
  const profile = await selectModel(workspaceId, draft)
  const selection = {
    profileKey: profile.profileKey,
    modelId: profile.modelId,
    configVersion: profile.configVersion,
    canvasVersion,
  }
  if (draft.model && draft.model.canvasVersion !== canvasVersion)
    throw Error('画布版本已变化，请核对助手记录。')
  await check(origin, signal)
  const found = await received(workspaceId, canvasId, draft, signal, retry)
  if (!found) {
    const payload = turnPayload(profile, '', draft.text, [], {
      previousTurnKey: undefined,
      reasoning: 'profile',
    })
    if (payload instanceof Error) throw payload
    await check(origin, signal)
    sessionStorage.setItem(slot(origin, canvasId), JSON.stringify({ ...draft, model: selection }))
    const response = await runAssistant(
      workspaceId,
      canvasId,
      { ...payload, turnScope: { mode: 'read' }, idempotencyKey: draft.key },
      signal,
    )
    if (!response.ok) throw Error(response.error.message)
  }
  await check(origin, signal)
  const thread = dialogSlot({
    workspaceId,
    canvasId,
    canvasVersion,
    profile,
    selectedGrantId: '',
    toolMode: 'native',
  })
  sessionStorage.setItem(thread, draft.key)
  sessionStorage.setItem('ica-choice:' + workspaceId + ':' + canvasId + ':', profile.profileKey)
  sessionStorage.removeItem(slot(origin, canvasId))
  return { ...selection, turnKey: draft.key }
}
export { readDialog }
