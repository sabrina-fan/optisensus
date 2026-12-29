import { projectHref } from '../../../../project-links.ts'
import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import type { EditorContext } from './use-editor-core.ts'

export type Draft = Pick<EditorContext['promptsState'], 'wardrobe' | 'shootingMode'> & { form: NarrationForm }

type Snapshot = { active: Draft | null; others: Draft[] }
type Stored = Snapshot & { source?: string; studio?: string }

function home() {
  return location.pathname === '/workbench/jm' && !new URLSearchParams(location.search).get('taskId')
}

function entry() {
  return window.navigation?.currentEntry?.key ?? location.href
}

// 标签页暂存的旧稿没有币种，不能沿用旧数或补入新稿的人民币默认值。
function restoreBudgets(snapshot: Snapshot) {
  for (const draft of [snapshot.active, ...snapshot.others]) {
    if (!draft) continue
    const form: NarrationForm & { budget?: unknown } = draft.form
    delete form.budget
    if (typeof form.budgetCny !== 'string') form.budgetCny = ''
  }
  return snapshot
}

function takeHistory(key: string): Snapshot | null {
  const raw = sessionStorage.getItem(key)
  if (!raw) return null
  sessionStorage.removeItem(key)
  const [visit] = performance.getEntriesByType('navigation')
  if (!(visit && 'type' in visit && visit.type === 'back_forward')) return null
  return JSON.parse(raw) as Snapshot
}

// 带 opener 的新标签可能复制 sessionStorage，但不会继承来源页的历史条目。
function sameTab(saved: Stored) {
  return !saved.source || window.navigation?.entries().some((e) => e.key === saved.source)
}

function arrivesFromHome(saved: Stored, target: string) {
  const activation = window.navigation?.activation
  if (location.href !== target || !saved.source || saved.source !== activation?.from?.key) return false
  if (activation.navigationType === 'push') return saved.studio === 'open'
  return activation.navigationType === 'traverse' && saved.studio === entry()
}

// 首页与从它明确打开的制作台共用一份新稿。普通深链、其他历史条目各用自己的槽。
export function draftNavigation(scope: string, workspaceId: string, projectId: string) {
  const prefix = 'jm-new:' + scope + ':'
  const picker = prefix + 'picker'
  const target = location.origin + projectHref('jm', workspaceId, projectId)
  let linked = false
  let studio: string | undefined
  let opening = false

  function navigate(event: NavigateEvent) {
    opening =
      home() &&
      event.navigationType === 'push' &&
      event.sourceElement instanceof HTMLAnchorElement &&
      event.destination.url === target
  }

  function take(): Snapshot | null {
    try {
      const local = home() ? null : takeHistory(prefix + entry())
      if (local) return restoreBudgets(local)
      const raw = sessionStorage.getItem(picker)
      if (!raw) return null
      const saved = JSON.parse(raw) as Stored
      if (home()) {
        if (!sameTab(saved)) return null
        studio = saved.studio === 'open' ? undefined : saved.studio
      } else {
        if (!arrivesFromHome(saved, target)) return null
        linked = true
      }
      sessionStorage.removeItem(picker)
      return restoreBudgets(saved)
    } catch {
      return null
    }
  }

  function destination(snapshot: Snapshot) {
    if (linked) return entry()
    return opening && snapshot.active ? 'open' : studio
  }

  function store(snapshot: Snapshot) {
    try {
      const key = home() || linked ? picker : prefix + entry()
      if (snapshot.active || snapshot.others.length) {
        const saved = {
          ...snapshot,
          source: window.navigation?.currentEntry?.key,
          studio: destination(snapshot),
        }
        sessionStorage.setItem(key, JSON.stringify(saved))
      } else sessionStorage.removeItem(key)
      return true
    } catch {
      return false
    }
  }
  return { take, store, navigate }
}
