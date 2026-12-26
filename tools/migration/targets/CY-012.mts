import { runAdapter } from '../adapter.mts'
import assert from 'node:assert/strict'
import { BookError } from '../../../apps/api/src/books/errors.ts'
import { alignScript } from '../../../apps/api/src/books/studio.ts'
import type { CreationSourceSnapshot, CreationRequest } from '../../../apps/api/src/books/creation-types.ts'
import {
  normalizeCreationRequest,
  listCreationStyles,
  resolveCreationPlan,
  remapFollowScenes,
  validateFreeFragmentBody,
} from '../../../apps/api/src/books/creation.ts'

type Follow = {
  previous: Pick<CreationSourceSnapshot, 'layout' | 'styleId' | 'rhythm'>
  pageRefs: number[]
  duration: number
  script: string
  words: { text: string; beginMs: number; endMs: number }[]
}
type Input =
  | { code: string }
  | ({
      request: Omit<CreationRequest, 'original'>
      candidates?: string[]
      batchUsed?: string[]
      contextText?: string
    } & (Follow | { previous?: never }))

function historySource(input: Follow, exportId: string): CreationSourceSnapshot {
  const style = listCreationStyles().find((entry) => entry.id === input.previous.styleId)
  assert(style)
  const film = {
    title: '旧片',
    styleName: style.name,
    layoutName: style.layoutName,
    layout: input.previous.layout,
    styleId: style.id,
  }
  return {
    ...film,
    exportId,
    draftId: 'old',
    rhythm: input.previous.rhythm,
    summary: { ...film, scenes: 2, frames: 120, duration: 4, fps: 30, sha256: 'a'.repeat(64) },
  }
}
await runAdapter((input: Input) => {
  try {
    if ('code' in input) return validateFreeFragmentBody(input.code).check.exports
    const request = normalizeCreationRequest(input.request)
    const plan = resolveCreationPlan({
      request,
      seedSource: 'park',
      contextText: input.contextText ?? '',
      batchUsed: input.batchUsed ?? [],
      styles: listCreationStyles().filter(
        (style) => !input.candidates || input.candidates.includes(style.id),
      ),
      ...(input.previous ? { source: historySource(input, input.request.sourceExportId ?? '') } : {}),
    })
    if (!input.previous) return plan.styleId
    assert(plan.source)
    const alignment = alignScript(input.script, { sentences: [{ words: input.words }] }, input.duration)
    assert(alignment.ok)
    const locked = {
      ...alignment.value,
      scriptHash: 'b'.repeat(64),
      audioHash: 'c'.repeat(64),
      audio: 'voice-new',
      duration: input.duration,
      fps: 30,
      revision: 1,
      created: '2026-01-01T00:00:00Z',
    }
    const scenes = remapFollowScenes(plan.source, locked, input.pageRefs)
    return {
      style: plan.styleId,
      layout: plan.layout,
      shots: scenes.map(({ from, to, page, text }) => [from, to, page, text]),
    }
  } catch (error) {
    if (
      error instanceof BookError &&
      [
        'BOOK_CREATION_STYLE_INVALID',
        'BOOK_CREATION_SOURCE_UNAVAILABLE',
        'BOOK_CREATION_AST_REJECTED',
      ].includes(error.code)
    )
      return { error: error.code }
    throw error
  }
})
