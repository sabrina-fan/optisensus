import type { BeforeProjectChange } from './project-change.ts'
import { useCallback, useEffect, useRef } from 'react'
import { emptyNarrationForm, type NarrationForm } from '../../../../../../lib/narration-form.ts'
import type { EditorContext } from './use-editor-core.ts'
type Kind = NarrationForm['kind']
export type Draft = Pick<EditorContext['promptsState'], 'wardrobe' | 'shootingMode'> & { form: NarrationForm }

function hasChanges({ form, wardrobe, shootingMode }: Draft) {
  const initial = { ...emptyNarrationForm(), kind: form.kind }
  return wardrobe !== '' || shootingMode !== 'tripod' || JSON.stringify(form) !== JSON.stringify(initial)
}

type Snapshot = { active: Draft | null; others: Draft[] }

// 选择器每次切换都创建新历史条目。首页沿用项目槽，独立制作台与任务深链仍按条目隔离。
function isProjectHome() {
  return location.pathname === '/workbench/jm' && !new URLSearchParams(location.search).get('taskId')
}

function slot(scope: string) {
  const entry = isProjectHome() ? 'picker' : (window.navigation?.currentEntry?.key ?? location.href)
  return 'jm-new:' + scope + ':' + entry
}

function take(scope: string): Snapshot | null {
  try {
    const key = slot(scope)
    const raw = sessionStorage.getItem(key)
    if (!raw) return null
    sessionStorage.removeItem(key)
    const [visit] = performance.getEntriesByType('navigation')
    if (!isProjectHome() && !(visit && 'type' in visit && visit.type === 'back_forward')) return null
    const parsed = JSON.parse(raw) as Snapshot
    return Array.isArray(parsed.others) ? parsed : null
  } catch {
    return null
  }
}

function store(scope: string, snapshot: Snapshot) {
  try {
    const key = slot(scope)
    if (snapshot.active || snapshot.others.length) sessionStorage.setItem(key, JSON.stringify(snapshot))
    else sessionStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

export function useDraftExit(
  context: EditorContext,
  drafts: React.RefObject<Map<Kind, Draft>>,
): BeforeProjectChange {
  const { returnScope, form, currentTask, promptsState, setForm } = context
  const { wardrobe, shootingMode, setWardrobe, setShootingMode } = promptsState
  const checked = useRef(false)
  useEffect(() => {
    if (!returnScope || checked.current) return
    checked.current = true
    const snapshot = take(returnScope)
    if (!snapshot) return
    for (const draft of snapshot.others) drafts.current.set(draft.form.kind, draft)
    const active = snapshot.active
    if (!active) return
    setForm(active.form)
    setWardrobe(active.wardrobe)
    setShootingMode(active.shootingMode)
  }, [returnScope, drafts, setForm, setWardrobe, setShootingMode])
  const pending = useCallback(() => {
    const draft = { form, wardrobe, shootingMode }
    return {
      active: !currentTask && hasChanges(draft) ? draft : null,
      others: Array.from(drafts.current.values()).filter(hasChanges),
    }
  }, [currentTask, drafts, form, shootingMode, wardrobe])
  useEffect(() => {
    if (!returnScope) return
    function warn(event: BeforeUnloadEvent) {
      const snapshot = pending()
      if (!snapshot.active && !snapshot.others.length) return
      event.preventDefault()
      event.returnValue = true
    }
    const save = () => store(returnScope, pending())
    window.addEventListener('beforeunload', warn)
    window.addEventListener('pagehide', save)
    return () => {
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
    if (!store(returnScope, snapshot)) throw new Error('无法暂存新稿，请先保存后再切换项目。')
    return true
  }
}
