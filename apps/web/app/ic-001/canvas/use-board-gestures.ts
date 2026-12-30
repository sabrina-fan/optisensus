import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { panViewport, screenToWorld, wheelZoomViewport } from '../../ic-002/canvas-lab/viewport.ts'
import type { AlignmentGuides } from '../../ic-002/canvas-lab/alignment.ts'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import { movement, type Point } from './board-model.ts'
import type { Board } from './use-board.ts'

type SurfaceEvent = PointerEvent<HTMLDivElement>
type Drag = {
  origin: Point
  pointer: number
  moved?: boolean
  update: (delta: Point, finish: boolean) => void
  revert?: () => void
}
type LinkGesture = { pointer: number; x: number; y: number; moved: boolean }
function local(element: HTMLElement, e: { clientX: number; clientY: number }) {
  const rect = element.getBoundingClientRect()
  return { x: e.clientX - rect.left, y: e.clientY - rect.top }
}
type Box = { left: number; top: number; width: number; height: number }
function rectangle(origin: Point, delta: Point): Box {
  return {
    left: origin.x + Math.min(delta.x, 0),
    top: origin.y + Math.min(delta.y, 0),
    width: Math.abs(delta.x),
    height: Math.abs(delta.y),
  }
}
function inside(box: Box, b: Board) {
  const p = screenToWorld(b.view, { x: box.left, y: box.top })
  return b.current.nodes
    .filter(
      (n) =>
        n.position.x + n.width >= p.x &&
        n.position.x <= p.x + box.width / b.view.k &&
        n.position.y + n.height >= p.y &&
        n.position.y <= p.y + box.height / b.view.k,
    )
    .map((n) => n.id)
}

function commands(e: KeyboardEvent, b: Board) {
  const key = e.key.toLowerCase()
  if (e.metaKey || e.ctrlKey) {
    if (key === 'z') b.travel(e.shiftKey)
    else if (key === 'y') b.travel(true)
    else if (key === 'g') b.group()
    else if (key === 'a') b.select(b.current.nodes.map((n) => n.id))
    else return
  } else if ((key === 'delete' || key === 'backspace') && b.current.selection.length) b.remove()
  else return
  e.preventDefault()
}

// macOS 会在 Ctrl + 主键按下后另发 contextmenu，避免菜单覆盖正在进行的扩选。
function keepPrimaryGesture(event: MouseEvent) {
  if (event.button !== 0 || !event.ctrlKey) return
  event.preventDefault()
  event.stopPropagation()
}

function useSurfaceEvents(b: Board) {
  const { surface, setView } = b
  useEffect(() => {
    const element = surface.current
    if (!element) return
    function zoom(e: WheelEvent) {
      if (
        !element ||
        !(e.target instanceof Element) ||
        e.target.closest('dialog,select,textarea,input,[data-panel]')
      )
        return
      e.preventDefault()
      const point = local(element, e)
      setView((v) => wheelZoomViewport(v, point, e.deltaY))
    }
    element.addEventListener('wheel', zoom, { passive: false })
    element.addEventListener('contextmenu', keepPrimaryGesture)
    return () => {
      element.removeEventListener('wheel', zoom)
      element.removeEventListener('contextmenu', keepPrimaryGesture)
    }
  }, [surface, setView])
}

function pickNode(b: Board, node: string, extend: boolean) {
  const before = b.current.selection
  if (!extend) return before.includes(node) ? before : [node]
  return before.includes(node) ? before.filter((n) => n !== node) : [...before, node]
}

type Preview = { nodes: CanvasNode[]; guides: AlignmentGuides }
type GestureView = {
  drag: { current: Drag | null }
  link: { current: LinkGesture | null }
  show: (value: Preview | null) => void
  showBox: (value: Box | null) => void
  wiring: boolean
  stopWiring: () => void
  setMenu: (value: (Point & { node?: string; edge?: string }) | null) => void
}
function useQuickAdd(b: Board, view: GestureView, pan: boolean, space: { current: boolean }) {
  const unavailable = b.locked || pan || view.wiring || b.link || b.pending
  const blankClick = useRef(false)
  const moved = useRef(false)
  const menuClick = useRef(false)
  return {
    click: (e: ReactMouseEvent<HTMLDivElement>) => {
      // A menu item can disappear between clicks, exposing the new node underneath.
      if (e.detail === 1) blankClick.current = e.target === e.currentTarget && !moved.current
      if (e.detail === 1)
        menuClick.current = !!(e.target instanceof Element && e.target.closest('[data-panel]'))
    },
    preventMenuRepeat: (e: ReactMouseEvent) => {
      if (menuClick.current) e.stopPropagation()
    },
    doubleClick: (e: ReactMouseEvent<HTMLDivElement>) => {
      if (
        e.target !== e.currentTarget ||
        !blankClick.current ||
        moved.current ||
        e.button !== 0 ||
        unavailable ||
        space.current
      )
        return
      view.setMenu(local(e.currentTarget, e))
    },
    up: (e: SurfaceEvent) => {
      moved.current = !!view.drag.current?.moved
      endGesture(view, b, e)
    },
  }
}
export function useGestures(b: Board) {
  useSurfaceEvents(b)
  const drag = useRef<Drag | null>(null)
  const linkGesture = useRef<LinkGesture | null>(null)
  const space = useRef(false)
  const [wiring, setWiring] = useState(false)
  const [pan, setPan] = useState(false)
  const [box, showBox] = useState<Box | null>(null)
  const [preview, show] = useState<Preview | null>(null)
  const [menu, setMenu] = useState<(Point & { node?: string; edge?: string }) | null>(null)
  const view: GestureView = {
    drag,
    link: linkGesture,
    show,
    showBox,
    wiring,
    stopWiring: () => setWiring(false),
    setMenu,
  }
  const quickAdd = useQuickAdd(b, view, pan, space)
  const cancel = () => cancelGesture(b, view)
  function escape() {
    // 正在操作时先恢复手势开始前的选择，空闲时才清选。
    if (!drag.current && !b.link && !menu && !wiring) b.select([])
    cancel()
    b.surface.current?.focus({ preventScroll: true })
  }
  function mode(link: boolean, panMode: boolean) {
    cancel()
    setPan(panMode)
    setWiring(link)
  }
  const down = pointerStart(
    b,
    drag,
    { show, showBox, cancel },
    (button) => pan !== space.current || button === 1,
  )
  return {
    pan,
    wiring,
    wire: () => mode(!wiring, false),
    togglePan: () => mode(false, !pan),
    box,
    preview,
    menu,
    setMenu,
    cancel,
    down: (e: SurfaceEvent) => beginGesture(b, view, down, e),
    move: (e: SurfaceEvent) => moveGesture(view, b, e),
    ...quickAdd,
    key: (e: KeyboardEvent) => keyAction(e, b, space, escape),
    release: () => {
      space.current = false
    },
  }
}

function cancelGesture(b: Board, view: GestureView) {
  const active = view.drag.current
  view.drag.current = null
  view.link.current = null
  active?.revert?.()
  view.stopWiring()
  view.show(null)
  view.showBox(null)
  b.setLink(null)
  view.setMenu(null)
}
function beginGesture(b: Board, view: GestureView, down: (e: SurfaceEvent) => void, e: SurfaceEvent) {
  if (e.button === 0 && e.target instanceof Element && e.target.closest('[data-output]'))
    view.link.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
  if (view.wiring && e.button === 0 && nodeLink(e, b, view.stopWiring)) return
  down(e)
}
function moveGesture(view: GestureView, b: Board, e: SurfaceEvent) {
  const gesture = view.link.current
  if (
    gesture &&
    gesture.pointer === e.pointerId &&
    Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 3
  )
    gesture.moved = true
  movePointer(e, view.drag.current, b)
}
function endGesture(view: GestureView, b: Board, e: SurfaceEvent) {
  const gesture = view.link.current
  view.link.current = null
  const hit = document.elementFromPoint(e.clientX, e.clientY)
  if (gesture?.moved && gesture.pointer === e.pointerId && hit?.closest('[data-output]')) {
    view.drag.current = null
    view.show(null)
    view.showBox(null)
    b.setLink(null)
    return
  }
  if (
    !view.wiring ||
    view.drag.current ||
    (e.target instanceof Element && e.target.closest('[data-output],[data-input]'))
  )
    finishPointer(e, view.drag.current, b, view.stopWiring)
  view.drag.current = null
  view.show(null)
  view.showBox(null)
}

function movePointer(e: SurfaceEvent, drag: Drag | null, b: Board) {
  const point = local(e.currentTarget, e)
  if (b.link) b.setLink({ ...b.link, point: screenToWorld(b.view, point) })
  if (!drag || e.pointerId !== drag.pointer) return
  const delta = { x: point.x - drag.origin.x, y: point.y - drag.origin.y }
  if (Math.hypot(delta.x, delta.y) <= 3) return
  if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId)
  drag.moved = true
  drag.update(delta, false)
}
function finishPointer(e: SurfaceEvent, drag: Drag | null, b: Board, connected?: () => void) {
  endLink(e, b, connected)
  if (!drag || drag.pointer !== e.pointerId) return
  const point = local(e.currentTarget, e)
  const delta = { x: point.x - drag.origin.x, y: point.y - drag.origin.y }
  if (Math.hypot(delta.x, delta.y) > 3) drag.update(delta, true)
}

function pointerStart(
  b: Board,
  drag: { current: Drag | null },
  { show, showBox, cancel }: { show: (v: Preview) => void; showBox: (v: Box) => void; cancel: () => void },
  panning: (button: number) => boolean,
) {
  function nodeDrag(node: string, e: SurfaceEvent) {
    const extend = e.shiftKey || e.ctrlKey || e.metaKey
    // 默认聚焦会触发节点的键盘选择，将刚取消的节点重新选中。
    if (extend) {
      e.preventDefault()
      e.currentTarget.focus({ preventScroll: true })
    }

    const selection = pickNode(b, node, extend)
    b.select(selection)
    const move = movement(b.current.nodes, selection)
    return (delta: Point, finish: boolean) => {
      if (b.locked || !selection.includes(node)) return
      const next = move(delta, b.view.k)
      if (finish) b.commit({ ...b.current, nodes: next.nodes, selection })
      else show(next)
    }
  }
  function marquee(origin: Point, extend: boolean) {
    const initial = extend ? b.current.selection : []
    if (!extend) b.select([])
    return (delta: Point, finish: boolean) => {
      const area = rectangle(origin, delta)
      if (finish) b.select([...new Set([...initial, ...inside(area, b)])])
      else showBox(area)
    }
  }
  return (e: SurfaceEvent) => {
    if (
      !(e.target instanceof Element) ||
      e.target.closest('button,input,textarea,a,select,[data-panel],video,audio')
    )
      return
    if (e.button === 2 || drag.current) return
    const origin = local(e.currentTarget, e)
    const node = e.target.closest<HTMLElement>('[data-node]')?.dataset.node
    const previous = b.current.selection
    let update: Drag['update']
    let revert: (() => void) | undefined
    if (panning(e.button)) {
      const start = b.view
      update = (delta: Point) => b.setView(panViewport(start, delta))
      revert = () => b.setView(start)
    } else if (node) {
      update = nodeDrag(node, e)
      revert = () => b.select(previous)
    } else {
      update = marquee(origin, e.shiftKey)
      revert = () => b.select(previous)
    }
    cancel()
    // Preserve the native click target until movement makes this a drag.
    const target = node ? e.target : e.currentTarget
    target.setPointerCapture(e.pointerId)
    drag.current = { origin, pointer: e.pointerId, update, revert }
  }
}

function dropOnPort(port: DOMStringMap, b: Board, link: NonNullable<Board['link']>) {
  if (port.input && port.owner) return b.join(port.owner, port.input)
  if (port.owner !== link.node || port.output !== link.port) b.setLink(null)
  return false
}
function dropOnElement(hit: Element, b: Board, link: NonNullable<Board['link']>) {
  const port = hit.closest<HTMLElement>('[data-input],[data-output]')
  if (port) return dropOnPort(port.dataset, b, link)
  const node = hit.closest<HTMLElement>('[data-node]')?.dataset.node
  if (node) return b.join(node)
  b.setLink(null)
  return false
}
function endLink(e: SurfaceEvent, b: Board, connected?: () => void) {
  if (!b.link || b.locked || !(e.target instanceof Element) || !e.target.closest('[data-output]')) return
  const hit = document.elementFromPoint(e.clientX, e.clientY)
  if (!hit || !e.currentTarget.contains(hit)) return b.setLink(null)
  if (hit !== e.currentTarget) {
    if (dropOnElement(hit, b, b.link)) connected?.()
    return
  }
  b.setLink(null)
  const point = screenToWorld(b.view, local(e.currentTarget, e))
  b.offer({ source: { ...b.link, point }, anchor: { x: e.clientX, y: e.clientY } })
}

function ownsKeyboardInput(e: KeyboardEvent) {
  return (
    e.defaultPrevented ||
    e.nativeEvent.isComposing ||
    e.nativeEvent.keyCode === 229 ||
    (e.target instanceof Element &&
      !!e.target.closest('input,textarea,select,[contenteditable],dialog,[data-panel]'))
  )
}

function keyAction(e: KeyboardEvent, b: Board, space: { current: boolean }, escape: () => void) {
  if (ownsKeyboardInput(e)) return
  if (e.key === 'Escape') {
    e.preventDefault()
    escape()
    return
  }
  if (e.key === ' ' && e.target === e.currentTarget) {
    space.current = true
    e.preventDefault()
  } else if (!e.altKey) commands(e, b)
}
function nodeLink(e: SurfaceEvent, b: Board, done: () => void) {
  if (!(e.target instanceof Element) || e.target.closest('button,a,video,audio')) return false
  const id = e.target.closest<HTMLElement>('[data-node]')?.dataset.node
  const node = b.current.nodes.find((n) => n.id === id)
  if (!node) return false
  e.preventDefault()
  const port = node.ports.find((p) => p.direction === (b.link ? 'input' : 'output'))
  if (!port) b.report('节点缺少可用端口')
  else if (b.link) {
    if (b.join(node.id, port.id)) done()
  } else {
    b.select([node.id])
    b.setLink({ node: node.id, port: port.id, point: screenToWorld(b.view, local(e.currentTarget, e)) })
  }
  return true
}
