import { prepareLibrarySelection } from '../../../../../../lib/library-client.ts'
import type { LibraryItem, SelectionSceneInput } from '../../../../../../lib/library-types.ts'

export type SceneDraft = {
  id: string
  kind: string
  text: string
  from: string
  to: string
  speechText: string
}

export function newSceneDraft(): SceneDraft {
  return { id: crypto.randomUUID(), kind: 'book', text: '翻页', from: '0', to: '30', speechText: '' }
}

export type SelectionFormState = {
  bookId: string
  fps: string
  purpose: string
  batchId: string
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string }

export type SelectionInput = {
  bookId: string
  fps: number
  scenes: SelectionSceneInput[]
}

function parseScene(scene: SceneDraft, index: number): ParseResult<SelectionSceneInput> {
  const kind = scene.kind.trim()
  if (kind.length === 0) return { ok: false, error: `场景 ${index + 1} 缺少类型` }
  const from = Number(scene.from)
  const to = Number(scene.to)
  const validRange = Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 0 && to > from
  if (!validRange) return { ok: false, error: `场景 ${index + 1} 的帧范围不合法` }
  const speech = scene.speechText.trim()
  return {
    ok: true,
    value: {
      kind,
      text: scene.text,
      from,
      to,
      ...(speech.length > 0 ? { speechText: speech } : {}),
    },
  }
}

function parseScenes(scenes: readonly SceneDraft[]): ParseResult<SelectionSceneInput[]> {
  if (scenes.length === 0) return { ok: false, error: '至少需要一个场景' }
  const result: SelectionSceneInput[] = []
  for (const [index, scene] of scenes.entries()) {
    const parsed = parseScene(scene, index)
    if (!parsed.ok) return parsed
    result.push(parsed.value)
  }
  return { ok: true, value: result }
}

export function validateSelectionInput(
  form: SelectionFormState,
  scenes: readonly SceneDraft[],
): ParseResult<SelectionInput> {
  const bookId = form.bookId.trim()
  if (!/^[0-9a-f]{16}$/u.test(bookId)) return { ok: false, error: '图书编号应为 16 位小写十六进制' }
  const fps = Number(form.fps)
  if (!Number.isInteger(fps) || fps < 1 || fps > 240) {
    return { ok: false, error: '帧率应为 1-240 的整数' }
  }
  const parsedScenes = parseScenes(scenes)
  if (!parsedScenes.ok) return parsedScenes
  return { ok: true, value: { bookId, fps, scenes: parsedScenes.value } }
}

export async function prepareTask(base: string, form: SelectionFormState, input: SelectionInput) {
  return prepareLibrarySelection(base, {
    bookId: input.bookId,
    fps: input.fps,
    scenes: input.scenes,
    batchId: form.batchId.trim(),
    purpose: form.purpose,
  })
}

function hasValidMedia(item: LibraryItem): boolean {
  if (item.corrupt || item.durationMs === null || item.durationMs < 500) return false
  if (item.width === null || item.width < 300) return false
  return item.height !== null && item.height >= 300
}

export function isSelectableItem(item: LibraryItem, bookId: string, purpose: string): boolean {
  if (!hasValidMedia(item) || item.purpose !== purpose) return false
  return item.bookId === null || item.bookId === bookId
}

export function friendlyMessage(problem: unknown, fallback: string): string {
  return problem instanceof Error ? problem.message : fallback
}
