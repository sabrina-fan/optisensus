import { defaultDraft } from './popost-model.ts'
import type { PopostDraft } from './popost-types.ts'

const HYPIT_POPOST_SCRIPT_LIMIT = 4000
const HYPIT_POPOST_SCENE_LIMIT = 600

export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export type HypitPopostScope = { workspaceId: string; projectId: string; session: string; handoff: string }
export type HypitPopostHandoff = {
  script: string
  sourceVersionId?: string
  sourceName?: string
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined
}

export function hypitPopostHandoffKey(scope: HypitPopostScope): string {
  return ['hypit', 'popost', scope.workspaceId, scope.projectId, scope.session, scope.handoff]
    .map(encodeURIComponent)
    .join(':')
}

function draftText(text: string) {
  if (
    /(?:blob:|data:[^,]*;base64,|https?:\/\/\S*[?@]|(?:signature|access_token|authorization|session_token)\s*[:=]|bearer\s+\S+)/iu.test(
      text,
    )
  ) {
    throw new Error('交接文案含临时链接或敏感内容')
  }
  return text
}

function normalizedHandoff(value: HypitPopostHandoff): HypitPopostHandoff {
  const sourceVersionId = nonEmpty(value.sourceVersionId)
  const sourceName = nonEmpty(value.sourceName)
  if (sourceName) draftText(sourceName)
  return {
    script: draftText(value.script).slice(0, HYPIT_POPOST_SCRIPT_LIMIT),
    ...(sourceVersionId ? { sourceVersionId } : {}),
    ...(sourceName ? { sourceName } : {}),
  }
}

export function saveHypitPopostHandoff(
  storage: KeyValueStorage,
  scope: HypitPopostScope,
  handoff: HypitPopostHandoff,
): void {
  if (!scope.session || !scope.handoff) return
  try {
    storage.setItem(hypitPopostHandoffKey(scope), JSON.stringify(normalizedHandoff(handoff)))
  } catch {
    // 本地存储不可用时仍允许打开 Popost。
  }
}

export function readHypitPopostHandoff(
  storage: KeyValueStorage,
  scope: HypitPopostScope,
): HypitPopostHandoff | null {
  if (!scope.session || !scope.handoff) return null
  try {
    const raw = record(JSON.parse(storage.getItem(hypitPopostHandoffKey(scope)) ?? 'null'))
    if (!raw || typeof raw.script !== 'string') return null
    return normalizedHandoff({
      script: raw.script,
      ...(typeof raw.sourceVersionId === 'string' ? { sourceVersionId: raw.sourceVersionId } : {}),
      ...(typeof raw.sourceName === 'string' ? { sourceName: raw.sourceName } : {}),
    })
  } catch {
    return null
  }
}

export function consumeHypitPopostHandoff(
  storage: KeyValueStorage,
  scope: HypitPopostScope,
): HypitPopostHandoff | null {
  const handoff = readHypitPopostHandoff(storage, scope)
  if (handoff) storage.removeItem(hypitPopostHandoffKey(scope))
  return handoff
}

export function draftFromHypitHandoff(handoff: HypitPopostHandoff): PopostDraft {
  const draft = defaultDraft()
  const script = handoff.script.slice(0, HYPIT_POPOST_SCRIPT_LIMIT)
  const scenes = draft.spec.scenes.map((scene, index) =>
    index === 0
      ? {
          ...scene,
          body: script.slice(0, HYPIT_POPOST_SCENE_LIMIT),
          visualVersionId: handoff.sourceVersionId ?? scene.visualVersionId,
        }
      : scene,
  )
  return {
    ...draft,
    spec: {
      ...draft.spec,
      script: script.length > 0 ? script : null,
      scenes,
    },
  }
}

// 只恢复交接文案与原片版本。显示名每次由获准的项目素材重新取得。
export function pendingPopostDraft(storage: KeyValueStorage, scope: HypitPopostScope) {
  const key = hypitPopostHandoffKey(scope)
  const slot = 'popost:draft:' + key
  if (!scope.session || !scope.handoff || !scope.projectId || !scope.workspaceId) return null
  const incoming = storage.getItem(key)
  const saved = storage.getItem(slot)
  const raw = incoming ?? saved
  if (!raw) return null
  const { draft, version } = readCandidate(raw, incoming !== null, key)
  let expected = saved
  function persist(next: PopostDraft) {
    const value = JSON.stringify({
      scope: key,
      script: draftText(next.spec.script ?? ''),
      body: draftText(next.spec.scenes[0]?.body ?? ''),
      sourceVersionId: version,
    })
    if (storage.getItem(slot) !== expected) throw new Error('交接草稿已变化，请重新加载')
    if (value !== expected) storage.setItem(slot, value)
    expected = value
  }
  function accept() {
    if (storage.getItem(key) !== incoming) throw new Error('交接已变化，请重新加载')
    persist(draft)
    if (incoming) storage.removeItem(key)
  }
  function clear() {
    if (storage.getItem(slot) === expected) storage.removeItem(slot)
  }
  return { draft, version, accept, clear, persist }
}

function readCandidate(raw: string, incoming: boolean, key: string) {
  const data = record(JSON.parse(raw))
  if (!data || typeof data.script !== 'string' || (!incoming && data.scope !== key))
    throw new Error('交接草稿无效')
  const version = readVersion(data.sourceVersionId)
  const script = data.script.slice(0, HYPIT_POPOST_SCRIPT_LIMIT)
  const body =
    !incoming && typeof data.body === 'string'
      ? data.body.slice(0, HYPIT_POPOST_SCENE_LIMIT)
      : script.slice(0, HYPIT_POPOST_SCENE_LIMIT)
  const handoff = { script, ...(version ? { sourceVersionId: version } : {}) }
  const draft = draftFromHypitHandoff(handoff)
  const first = draft.spec.scenes[0]
  if (first) first.body = body

  return { draft, version }
}

function readVersion(version: unknown) {
  if (version === undefined) return undefined
  if (typeof version !== 'string' || !/^[A-Za-z0-9_.:-]{1,256}$/u.test(version))
    throw new Error('交接来源无效')
  return version
}
