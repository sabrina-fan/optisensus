import { useCallback, useState, type SetStateAction } from 'react'
import type { CanvasDocument } from '../../../lib/canvas-archive-types.ts'
import styles from './Board.module.css'

type View = CanvasDocument['viewport']
type ViewPair = { view: View; viewport: View }

// Focus follows the keyboard without editing the viewport recorded in the document.
export function useBoardFocus(initial: View) {
  const [{ view, viewport }, update] = useState<ViewPair & { focus?: ViewPair }>({
    view: initial,
    viewport: initial,
  })
  const setView = useCallback((action: SetStateAction<View>) => {
    update((current) => {
      const next = typeof action === 'function' ? action(current.view) : action
      if (next === current.view) return current
      // Esc restores the exact view object captured at pointer-down, including a temporary pan.
      const viewport = next === current.focus?.view ? current.focus.viewport : next
      return { ...current, view: next, viewport }
    })
  }, [])
  function reveal(surface: HTMLElement, node: HTMLElement, target?: HTMLElement) {
    if (target && !target.matches(':focus-visible')) return
    const { x, y } = offset(surface, node, target ?? node)
    if (!x && !y) return
    update(({ view, viewport }) => {
      const focus = { view: { ...view, x: view.x + x, y: view.y + y }, viewport }
      return { ...focus, focus }
    })
  }
  return { view, viewport, setView, reveal }
}

function visibleArea(surface: HTMLElement) {
  const rect = surface.getBoundingClientRect()
  const legend = surface.querySelector('.' + styles.legend)?.getBoundingClientRect()
  const rail = surface.querySelector('.' + styles.rail)?.getBoundingClientRect()
  const vertical = rail && rail.height > rail.width
  const bottom = [styles.zoom, styles.map, styles.hint].map(
    (name) => surface.querySelector('.' + name)?.getBoundingClientRect().top ?? rect.bottom,
  )
  const gap = 8
  return {
    left: Math.max(0, vertical ? rail.right : rect.left) + gap,
    right: Math.min(innerWidth, rect.right) - gap,
    top: Math.max(0, legend?.bottom ?? rect.top) + gap,
    bottom: Math.min(innerHeight, rect.bottom, ...bottom, !vertical && rail ? rail.top : rect.bottom) - gap,
  }
}

// Prefer keeping the whole node together. At high zoom follow just the active control.
type Interval = [number, number]
function shift([min, max]: Interval, [start, end]: Interval, [near, far]: Interval) {
  if (near >= min && far <= max) return 0
  const available = max - min
  if (end - start <= available) return Math.max(min - start, Math.min(0, max - end))
  if (far - near > available) return (min + max - near - far) / 2
  if (near < min) return Math.min(min - start, max - far)
  return Math.max(max - end, min - near)
}

function offset(surface: HTMLElement, node: HTMLElement, target: HTMLElement) {
  const area = visibleArea(surface)
  const focus = target.getBoundingClientRect()
  const parts = [node, ...node.querySelectorAll('button, a')].map((el) => el.getBoundingClientRect())
  const left = Math.min(...parts.map((r) => r.left))
  const right = Math.max(...parts.map((r) => r.right))
  const top = Math.min(...parts.map((r) => r.top))
  const bottom = Math.max(...parts.map((r) => r.bottom))
  return {
    x: shift([area.left, area.right], [left, right], [focus.left, focus.right]),
    y: shift([area.top, area.bottom], [top, bottom], [focus.top, focus.bottom]),
  }
}
