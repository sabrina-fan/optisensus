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

function normalizedHandoff(value: HypitPopostHandoff): HypitPopostHandoff {
  const sourceVersionId = nonEmpty(value.sourceVersionId)
  const sourceName = nonEmpty(value.sourceName)
  return {
    script: value.script.slice(0, HYPIT_POPOST_SCRIPT_LIMIT),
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
