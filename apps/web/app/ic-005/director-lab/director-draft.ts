import { asRecord, requestJson } from '../../../lib/canvas-archive-wire.ts'
import { applyDirectorProject, projectOf } from './document.ts'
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
  return { time: Date.now(), version, project: projectOf(next), nodes, edges, ports }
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

function latest(prefix: string) {
  let best: { key: string; raw: string; draft: Draft } | undefined
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(prefix)) continue
    const raw = localStorage.getItem(key)
    if (!raw) continue
    const draft = JSON.parse(raw) as Draft
    if (!Number.isSafeInteger(draft.version) || draft.version < 1) throw new Error('本地版本无效')
    if (!best || draft.time > best.draft.time) best = { key, raw, draft }
  }
  return best
}

// 每个窗口只清除自己确认过的快照，不让迟到回执清掉另一窗口的修改。
export function openDraft(initial: LabDocument, scope: string[]) {
  const prefix = 'ic-director:' + JSON.stringify([...scope, initial.directorId]) + ':'
  const key = prefix + crypto.randomUUID()
  let current: { key: string; raw: string } | undefined
  function clear() {
    if (current && localStorage.getItem(current.key) === current.raw) localStorage.removeItem(current.key)
    current = undefined
  }
  function save(next: LabDocument, version: number) {
    try {
      const raw = JSON.stringify(changes(initial, next, version))
      localStorage.setItem(key, raw)
      if (current?.key !== key) clear()
      current = { key, raw }
      return true
    } catch {
      return false
    }
  }
  const store = { save, clear }
  try {
    const entry = latest(prefix)
    if (entry) {
      const document = restore(initial, entry.draft)
      current = entry
      return { ...store, document, base: entry.draft.version, warning: '' }
    }
  } catch {
    return { ...store, document: initial, base: undefined, warning: '本地草稿无法读取，原记录已保留' }
  }
  return { ...store, document: initial, base: undefined, warning: '' }
}

export type DirectorDraft = ReturnType<typeof openDraft>
