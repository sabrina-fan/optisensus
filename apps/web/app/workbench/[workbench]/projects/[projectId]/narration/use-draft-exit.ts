import { useEffect, useRef } from 'react'
import { emptyNarrationForm, type NarrationForm } from '../../../../../../lib/narration-form.ts'
import type { EditorContext } from './use-editor-core.ts'
type Kind = NarrationForm['kind']
export type Draft = Pick<EditorContext['promptsState'], 'wardrobe' | 'shootingMode'> & { form: NarrationForm }

function hasChanges({ form, wardrobe, shootingMode }: Draft) {
  const initial = { ...emptyNarrationForm(), kind: form.kind }
  return wardrobe !== '' || shootingMode !== 'tripod' || JSON.stringify(form) !== JSON.stringify(initial)
}

type Snapshot = { active: Draft | null; others: Draft[] }

// 仅在原标签页后退或前进时取回。取消离开不会触发 pagehide。
function slot(scope: string) {
  return 'jm-new:' + scope + ':' + (window.navigation?.currentEntry?.key ?? location.href)
}

function take(scope: string): Snapshot | null {
  try {
    const key = slot(scope)
    const raw = sessionStorage.getItem(key)
    if (!raw) return null
    sessionStorage.removeItem(key)
    const [visit] = performance.getEntriesByType('navigation')
    if (!(visit && 'type' in visit && visit.type === 'back_forward')) return null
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
  } catch {
    // 浏览器禁止临时存储时仍保留离开确认。
  }
}

export function useDraftExit(context: EditorContext, drafts: React.RefObject<Map<Kind, Draft>>) {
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
  useEffect(() => {
    if (!returnScope) return
    function pending() {
      const draft = { form, wardrobe, shootingMode }
      return {
        active: !currentTask && hasChanges(draft) ? draft : null,
        others: Array.from(drafts.current.values()).filter(hasChanges),
      }
    }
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
  }, [currentTask, drafts, form, returnScope, shootingMode, wardrobe])
}
