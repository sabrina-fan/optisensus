import { useEffect, useRef, useState } from 'react'
import type { CanvasDocument, CanvasNode } from '../../../lib/canvas-archive-types.ts'
import {
  connect,
  createNode,
  frame,
  freePoint,
  groupNodes,
  removeNodes,
  type Kind,
  type Point,
  type Snapshot,
} from './board-model.ts'

type Link = { node: string; port: string; point: Point }
type Edit = { past: Snapshot[]; current: Snapshot; future: Snapshot[] }
function useHistory(initial: Snapshot, locked: boolean) {
  const [edit, set] = useState<Edit>({ past: [], current: initial, future: [] })
  const { past, current, future } = edit
  const focus = useRef<string | undefined>(undefined)
  const surface = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!focus.current) return
    const target = surface.current?.querySelector<HTMLElement>(
      '[data-node="' + CSS.escape(focus.current) + '"]',
    )
    ;(target ?? surface.current)?.focus({ preventScroll: true })
    focus.current = undefined
  }, [current])
  function append(node: CanvasNode) {
    if (locked) return
    focus.current = node.id
    set((prev) => ({
      past: [...prev.past.slice(-59), prev.current],
      current: { ...prev.current, nodes: [...prev.current.nodes, node], selection: [node.id] },
      future: [],
    }))
  }
  function commit(next: Snapshot) {
    if (locked || next === current) return
    focus.current = next.selection[0] ?? 'surface'
    set({ past: [...past.slice(-59), current], current: next, future: [] })
  }
  function travel(redo = false) {
    const next = redo ? future[0] : past.at(-1)
    if (locked || !next) return
    focus.current = next.selection[0] ?? 'surface'
    set(
      redo
        ? { past: [...past, current], current: next, future: future.slice(1) }
        : { past: past.slice(0, -1), current: next, future: [current, ...future] },
    )
  }
  function select(selection: string[]) {
    set((prev) => ({ ...prev, current: { ...prev.current, selection } }))
  }
  return {
    surface,
    current,
    append,
    commit,
    select,
    travel,
    canUndo: !!past.length,
    canRedo: !!future.length,
  }
}
export function useBoard(source: CanvasDocument, locked: boolean) {
  // Remounts on project or version change. A same-version refresh is not a user edit.
  const [doc] = useState(source)
  const history = useHistory({ nodes: doc.nodes, edges: doc.edges, selection: [] }, locked)
  const { current, commit, surface } = history
  const [view, setView] = useState(doc.viewport)
  const [background, setBackground] = useState(doc.backgroundMode)
  const links = useLinks(history)
  const size = () => ({ x: surface.current?.clientWidth ?? 800, y: surface.current?.clientHeight ?? 600 })
  const dirty =
    current.nodes !== doc.nodes ||
    current.edges !== doc.edges ||
    view !== doc.viewport ||
    background !== doc.backgroundMode
  const snapshot = {
    ...doc,
    nodes: current.nodes,
    edges: current.edges,
    viewport: view,
    backgroundMode: background,
  }
  function add(type: Kind, point?: Point, metadata: CanvasNode['metadata'] = {}, title?: string) {
    const node = createNode(type, point ?? freePoint(current.nodes, view, size()))
    node.metadata = metadata
    if (title) node.title = title
    const nodes = [...current.nodes, node]
    history.append(node)
    if (!point && (node.position.y + node.height) * view.k + view.y > size().y - 65)
      setView(frame(nodes, size()))
  }
  function patch(node: CanvasNode) {
    commit({
      ...current,
      nodes: current.nodes.map((n) => (n.id === node.id ? node : n)),
      selection: [node.id],
    })
  }
  return {
    ...history,
    view,
    setView,
    background,
    setBackground,
    ...links,
    add,
    patch,
    size,
    dirty,
    snapshot,
    locked,

    remove: () => commit(removeNodes(current)),
    group: () => commit(groupNodes(current)),
  }
}
export type Board = ReturnType<typeof useBoard>

function useLinks({ commit, current }: ReturnType<typeof useHistory>) {
  const [link, setLink] = useState<Link | null>(null)
  const [message, report] = useState('')
  function join(target: string, port: string) {
    if (!link) return
    setLink(null)
    try {
      const edge = connect(current, link.node, target, link.port, port)
      commit({ ...current, edges: [...current.edges, edge], selection: [target] })
      report('已连接')
    } catch (e) {
      report(String(e))
    }
  }
  return { link, setLink, join, message, report }
}
