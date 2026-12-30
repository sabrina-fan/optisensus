import { captureNarrationAccess, narrationSession } from './narration-access.ts'
import { createNarrationTask, narrationProjectPath } from './narration-client.ts'
import type { NarrationCreatePayload } from './narration-types.ts'
import { sha256HexOf } from './upload-stream.ts'

function digest(value: unknown) {
  const text = JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  })
  return sha256HexOf(new TextEncoder().encode(text))
}

function slotOf(actor: string, project: string, kind: NarrationCreatePayload['kind']) {
  return 'jm:create:' + digest([actor, project, kind])
}

// 同标签刷新保留原意图。存储不可用或损坏时停止提交，不能猜测上次是否已受理。
function currentIntent(slot: string) {
  const saved = sessionStorage.getItem(slot)
  if (saved !== null) {
    if (!/^[a-f0-9-]{36}$/u.test(saved)) throw new Error('无法恢复创建标识，请先核对任务列表')
    return saved
  }
  const intent = crypto.randomUUID()
  sessionStorage.setItem(slot, intent)
  return intent
}

const submitting = new Set<string>()

type CreationScope = { workspaceId: string; projectId: string; actor?: string }

export function startTaskCreation(
  { workspaceId, projectId, actor }: Required<CreationScope>,
  kind: NarrationCreatePayload['kind'],
) {
  const project = narrationProjectPath(workspaceId, projectId)
  if (narrationSession(project)?.actorFingerprint !== actor) throw new Error('当前项目会话已结束')
  sessionStorage.removeItem(slotOf(actor, project, kind))
}

export function prepareTaskCreation(
  { workspaceId, projectId, actor: editorActor }: CreationScope,
  input: NarrationCreatePayload,
  intent?: string,
) {
  const project = narrationProjectPath(workspaceId, projectId)
  const ensureCurrent = captureNarrationAccess(project)
  const payload = structuredClone(input)
  let attempt: { id: string; key: string } | undefined
  return async () => {
    ensureCurrent()
    const actor = narrationSession(project)?.actorFingerprint ?? ''
    if (editorActor !== undefined && editorActor !== actor) throw new Error('当前项目会话已结束')
    const slot = slotOf(actor, project, payload.kind)
    if (!attempt) {
      const id = intent ?? currentIntent(slot)
      attempt = { id, key: digest([slot, id, payload]) }
    }
    const { id, key } = attempt
    function ensureIntent() {
      ensureCurrent()
      if (intent === undefined && sessionStorage.getItem(slot) !== id)
        throw new Error('已另建新稿，请核对原任务')
    }
    ensureIntent()
    if (submitting.has(key)) throw new Error('任务正在创建，请勿重复提交')
    submitting.add(key)
    try {
      const task = await createNarrationTask(workspaceId, projectId, { ...payload, idempotencyKey: key })
      ensureIntent()
      return task
    } finally {
      submitting.delete(key)
    }
  }
}
