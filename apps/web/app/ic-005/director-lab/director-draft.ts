import { asRecord, requestJson } from '../../../lib/canvas-archive-wire.ts'
import { allowed, recoveryKey, rememberWriter, markDraft, prepareOffline } from './director-offline.ts'
import { applyDirectorProject, directorNodeOf, projectOf } from './document.ts'
import type { LabDocument } from './model.ts'
import { parseDirectorProject } from './validation.ts'
import { PROP_FIXTURE } from './fixtures.ts'

export async function directorUser() {
  const response = await fetch('/api/auth/get-session', {
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(6000),
  })
  if (response.status === 401) return null
  // 无会话时 auth 返回空 JSON，经代理可能是 502。仅接受受保护入口明确的 401。
  if (response.status === 502) {
    const access = await fetch('/api/workbench/workbenches', {
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
    })
    if (access.status === 401) return null
  }
  if (!response.ok) throw new Error('无法确认当前账号，请联网重试')
  const session: unknown = await response.json()
  const id = asRecord(asRecord(session)?.user)?.id
  return typeof id === 'string' ? id : null
}

export async function directorWriter(workspaceId: string) {
  return rememberWriter(workspaceId, await checkWriter(workspaceId))
}

export async function checkWriter(workspaceId: string) {
  const reply = await requestJson('/api/workbench/workbenches', { signal: AbortSignal.timeout(6000) })
  if (!reply.ok) {
    if ([401, 403].includes(reply.error.status)) return null
    throw new Error('暂时无法核对导演台权限')
  }
  const spaces = reply.payload.workspaces
  const space = Array.isArray(spaces) && spaces.map(asRecord).find((w) => w?.id === workspaceId)
  const entries = space && space.workbenches
  if (
    !Array.isArray(entries) ||
    !entries.map(asRecord).some((e) => e?.workbench === 'ic' && e.canWrite === true)
  )
    return null
  return directorUser()
}

export function validateFixtures(document: LabDocument) {
  for (const asset of projectOf(document).assets) {
    if (asset.source === 'fixture' && asset.sourceRef !== PROP_FIXTURE.path)
      throw new Error('该工程引用了非本机合成模型，已阻止加载')
  }
}

function changes(initial: LabDocument, next: LabDocument, version: number) {
  const target = next.nodes.find((n) => n.id === next.directorId)!
  const nodes = next.nodes.filter(
    (n) => n.type === 'panorama' && !initial.nodes.some((old) => old.id === n.id),
  )
  const edges = next.edges.filter(
    (e) => e.toNodeId === next.directorId && nodes.some((n) => n.id === e.fromNodeId),
  )
  const ports = target.ports.filter((p) => p.id.startsWith('panorama-in-'))
  const node = { ...directorNodeOf(initial), metadata: { status: 'success' } }
  return { node, time: Date.now(), version, project: projectOf(next), nodes, edges, ports }
}

type Draft = ReturnType<typeof changes>
function restore(initial: LabDocument, draft: Draft) {
  const project = parseDirectorProject(draft.project)
  const added = draft.nodes.filter(
    (n) => n.type === 'panorama' && !initial.nodes.some((old) => old.id === n.id),
  )
  const edges = draft.edges.filter(
    (e) => e.toNodeId === initial.directorId && added.some((n) => n.id === e.fromNodeId),
  )
  const nodes = initial.nodes.map((n) => {
    if (n.id !== initial.directorId) return n
    const ports = draft.ports.filter(
      (p) => p.direction === 'input' && p.mediaType === 'image' && !n.ports.some((old) => old.id === p.id),
    )
    return { ...n, ports: [...n.ports, ...ports] }
  })
  const next = applyDirectorProject(
    { ...initial, nodes: [...nodes, ...added], edges: [...initial.edges, ...edges] },
    project,
  )
  validateFixtures(next)
  return next
}

// 锁随页面销毁自动释放。只接手已关闭窗口的记录，两个窗口同时恢复时也不会共写。
function claim(key: string) {
  return new Promise<(() => void) | undefined>((resolve, reject) => {
    void navigator.locks
      .request(key, { ifAvailable: true }, (lock) => {
        if (!lock) return resolve(undefined)
        return new Promise<void>((release) => resolve(release))
      })
      .catch(reject)
  })
}

function store(initial: LabDocument, key: string, unlock: () => void, raw?: string) {
  let released = false
  function release() {
    released = true
    unlock()
  }
  function clear() {
    if (!released && raw && localStorage.getItem(key) === raw) localStorage.removeItem(key)
    raw = undefined
  }
  function save(next: LabDocument, version: number) {
    if (released) return false
    try {
      const value = JSON.stringify(changes(initial, next, version))
      localStorage.setItem(key, value)
      raw = value
      return true
    } catch {
      return false
    }
  }
  function merge(next: LabDocument, remote: LabDocument) {
    const director = directorNodeOf(initial)
    const nodes = remote.nodes.some((n) => n.id === director.id) ? remote.nodes : [...remote.nodes, director]
    return restore({ ...remote, nodes, directorId: director.id }, changes(initial, next, 1))
  }
  return { key, save, clear, release, merge }
}

function readDraft(initial: LabDocument, key: string, release: () => void) {
  const raw = localStorage.getItem(key)
  if (!raw) return
  const draft = JSON.parse(raw) as Draft
  if (!Number.isSafeInteger(draft.version) || draft.version < 1) throw new Error('本地版本无效')
  return {
    ...store(initial, key, release, raw),
    document: restore(initial, draft),
    base: draft.version,
    warning: '',
  }
}

async function openDraft(initial: LabDocument, scope: string[], exact?: string) {
  const prefix = 'ic-director:' + JSON.stringify([...scope, initial.directorId]) + ':'
  const fresh = prefix + crypto.randomUUID()
  let warning = ''
  try {
    const keys = Object.keys(localStorage).filter(
      (key) => key.startsWith(prefix) && (!exact || exact === key),
    )
    const time = (key: string) => (JSON.parse(localStorage.getItem(key) ?? '{}') as Draft).time
    const preferred = recoveryKey()
    keys.sort((a, b) => Number(b === preferred) - Number(a === preferred) || time(b) - time(a))
    for (const key of keys) {
      const release = await claim(key)
      if (!release) continue
      try {
        const result = readDraft(initial, key, release)
        if (result) return result
      } catch {
        warning = '本地草稿无法读取，原记录已保留'
      }
      release()
    }
  } catch {
    warning = '本地草稿无法读取，原记录已保留'
  }
  if (exact) throw new Error('草稿不可用或已在其他窗口打开')
  const release = await claim(fresh)
  if (!release) throw new Error('无法创建独立草稿')
  return { ...store(initial, fresh, release), document: initial, base: undefined, warning }
}

export type DirectorDraft = Awaited<ReturnType<typeof openDraft>>

function readScope(key: string) {
  const scope: unknown = JSON.parse(key.slice('ic-director:'.length, key.lastIndexOf(':')))
  if (!Array.isArray(scope) || scope.length !== 4 || !scope.every((v) => typeof v === 'string')) return
  return scope as [string, string, string, string]
}

function offlineScope() {
  const key = recoveryKey()
  if (!key || navigator.onLine) return
  const scope = readScope(key)
  if (!scope) return
  const [userId, workspaceId, id, directorId] = scope
  if (!allowed(workspaceId, userId)) return
  return { key, userId, workspaceId, id, directorId }
}

export async function enterDraft(initial: LabDocument, workspace: string, canvasId: string) {
  if (!navigator.onLine) {
    const saved = offlineScope()
    if (
      !saved ||
      saved.workspaceId !== workspace ||
      saved.id !== canvasId ||
      saved.directorId !== initial.directorId
    )
      throw new Error('请联网核对当前导演台权限')
    return {
      userId: saved.userId,
      draft: await openDraft(initial, [saved.userId, workspace, canvasId], saved.key),
    }
  }
  const userId = await directorWriter(workspace)
  if (!userId) return null
  const ready = await prepareOffline()
  const draft = await openDraft(initial, [userId, workspace, canvasId])
  if (ready) markDraft(draft.key)
  return { userId, draft }
}

export async function resumeDraft() {
  const saved = offlineScope()
  if (!saved) return
  const { key, userId, workspaceId, id, directorId } = saved
  const record = JSON.parse(localStorage.getItem(key) ?? 'null') as Draft
  if (record.node?.type !== 'director' || record.node.id !== directorId) return
  const initial = { directorId, nodes: [record.node], edges: [], media: [] }
  const draft = await openDraft(initial, [userId, workspaceId, id], key)
  return { userId, workspaceId, draft, canvas: { id, version: record.version } }
}
