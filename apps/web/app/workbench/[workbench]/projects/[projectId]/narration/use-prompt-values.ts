import { useCallback, useState } from 'react'
import type { NarrationDraftPrompts } from '../../../../../../lib/narration-draft-types.ts'
import type { JmTaskPrompts, JmShootingMode } from '../../../../../../lib/narration-types.ts'

type Editor = NarrationDraftPrompts & {
  scope: string
  prompts: JmTaskPrompts | null
  restoring?: { id: string; version: number }
}

function empty(scope: string): Editor {
  return { scope, prompts: null, shootingMode: 'tripod', wardrobe: '', promptDrafts: {} }
}

function dirty(state: Editor) {
  const base = state.prompts
  if (!base) return !!state.restoring
  return (
    state.wardrobe !== base.wardrobe ||
    state.shootingMode !== base.shooting_mode ||
    base.segments.some((s) => (state.promptDrafts[s.index] ?? s.prompt) !== s.prompt)
  )
}

// 复核回执可能推进任务版本。只在同轮、同段且该字段基准未变时沿用本地修改。
function mergeRead(next: Editor, previous: Editor, data: JmTaskPrompts) {
  const base = previous.prompts
  if (
    !base ||
    base.task.id !== data.task.id ||
    base.task.round_key !== data.task.round_key ||
    base.task.version > data.task.version
  )
    return
  if (base.wardrobe === data.wardrobe) next.wardrobe = previous.wardrobe
  if (base.shooting_mode === data.shooting_mode) next.shootingMode = previous.shootingMode
  mergeSegments(next.promptDrafts, previous.promptDrafts, base, data)
}

function mergeSegments(
  drafts: Record<number, string>,
  edits: Record<number, string>,
  base: JmTaskPrompts,
  data: JmTaskPrompts,
) {
  const before = new Map(base.segments.map((segment) => [segment.index, segment]))
  for (const segment of data.segments) {
    const old = before.get(segment.index)
    const draft = edits[segment.index]
    if (
      segment.editable &&
      old?.text === segment.text &&
      old.prompt === segment.prompt &&
      draft !== undefined &&
      draft !== old.prompt
    )
      drafts[segment.index] = draft
  }
}

function loaded(previous: Editor, scope: string, data: JmTaskPrompts, source: 'read' | 'write'): Editor {
  const next: Editor = {
    scope,
    prompts: data,
    shootingMode: data.shooting_mode,
    wardrobe: data.wardrobe,
    promptDrafts: {},
  }
  for (const segment of data.segments) next.promptDrafts[segment.index] = segment.prompt
  if (scope !== previous.scope || source === 'write') return next
  const restore = previous.restoring
  if (restore?.id === data.task.id && restore.version === data.task.version)
    return {
      ...next,
      shootingMode: previous.shootingMode,
      wardrobe: previous.wardrobe,
      promptDrafts: { ...next.promptDrafts, ...previous.promptDrafts },
    }
  mergeRead(next, previous, data)
  return next
}

export function usePromptValues(scope: string, currentTask: JmTaskPrompts['task'] | null) {
  const [editor, setEditor] = useState(() => empty(scope))
  const receive = useCallback(
    (data: JmTaskPrompts, source: 'read' | 'write') => {
      setEditor((previous) => loaded(previous, scope, data, source))
    },
    [scope],
  )
  const resetValues = useCallback(() => setEditor(empty(scope)), [scope])
  const applyDraftSnapshot = useCallback(
    (id: string, version: number, draft: NarrationDraftPrompts) => {
      setEditor((previous) => {
        const task = previous.prompts?.task
        if (previous.scope === scope && task?.id === id && task.version === version)
          return { ...previous, ...draft }
        return { scope, ...draft, prompts: null, restoring: { id, version } }
      })
    },
    [scope],
  )
  const state = editor.scope === scope ? editor : empty(scope)
  const target = state.prompts?.task ?? state.restoring
  return {
    ...state,
    receive,
    resetValues,
    applyDraftSnapshot,
    dirty: target?.id === currentTask?.id && dirty(state),
    setShootingMode: (shootingMode: JmShootingMode) => setEditor((prev) => ({ ...prev, shootingMode })),
    setWardrobe: (wardrobe: string) => setEditor((prev) => ({ ...prev, wardrobe })),
    setPromptDraft: (index: number, value: string) =>
      setEditor((prev) => ({ ...prev, promptDrafts: { ...prev.promptDrafts, [index]: value } })),
  }
}
