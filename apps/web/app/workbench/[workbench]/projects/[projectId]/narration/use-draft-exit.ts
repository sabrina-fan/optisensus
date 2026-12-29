import { draftNavigation, type Draft } from './draft-navigation.ts'
import type { BeforeProjectChange } from './project-change.ts'
import { useCallback, useEffect, useRef } from 'react'
import { emptyNarrationForm, type NarrationForm } from '../../../../../../lib/narration-form.ts'
import type { EditorContext } from './use-editor-core.ts'
type Kind = NarrationForm['kind']

function hasChanges({ form, wardrobe, shootingMode }: Draft) {
  const initial = { ...emptyNarrationForm(), kind: form.kind }
  return wardrobe !== '' || shootingMode !== 'tripod' || JSON.stringify(form) !== JSON.stringify(initial)
}

export function useDraftExit(
  context: EditorContext,
  drafts: React.RefObject<Map<Kind, Draft>>,
): BeforeProjectChange {
  const { returnScope, form, currentTask, promptsState, setForm } = context
  const { wardrobe, shootingMode, setWardrobe, setShootingMode } = promptsState
  const navigation = useRef<ReturnType<typeof draftNavigation> | null>(null)
  useEffect(() => {
    if (!returnScope || navigation.current) return
    navigation.current = draftNavigation(returnScope, context.workspaceId, context.projectId)
    const snapshot = navigation.current.take()
    if (!snapshot || !Array.isArray(snapshot.others)) return
    for (const draft of snapshot.others) drafts.current.set(draft.form.kind, draft)
    const active = snapshot.active
    if (!active) return
    setForm(active.form)
    setWardrobe(active.wardrobe)
    setShootingMode(active.shootingMode)
  }, [returnScope, context.workspaceId, context.projectId, drafts, setForm, setWardrobe, setShootingMode])
  const pending = useCallback(() => {
    const draft = { form, wardrobe, shootingMode }
    return {
      active: !currentTask && hasChanges(draft) ? draft : null,
      others: Array.from(drafts.current.values()).filter(hasChanges),
    }
  }, [currentTask, drafts, form, shootingMode, wardrobe])
  useEffect(() => {
    const route = navigation.current
    if (!returnScope || !route) return
    function warn(event: BeforeUnloadEvent) {
      const snapshot = pending()
      if (!snapshot.active && !snapshot.others.length) return
      event.preventDefault()
      event.returnValue = true
    }
    const save = () => route.store(pending())
    window.navigation?.addEventListener('navigate', route.navigate)
    window.addEventListener('beforeunload', warn)
    window.addEventListener('pagehide', save)
    return () => {
      window.navigation?.removeEventListener('navigate', route.navigate)
      window.removeEventListener('beforeunload', warn)
      window.removeEventListener('pagehide', save)
    }
  }, [pending, returnScope])
  return ({ currentProjectId, projectId }) => {
    if (currentProjectId !== context.projectId || context.busy) return false
    if (!returnScope || projectId === currentProjectId) return true
    const snapshot = pending()
    if (!snapshot.active && !snapshot.others.length) return true
    if (!window.confirm('有尚未保存的新稿。切换项目后，可在此标签页切回继续编辑。确认切换？')) return false
    if (!navigation.current?.store(snapshot)) throw new Error('无法暂存新稿，请先保存后再切换项目。')
    return true
  }
}
