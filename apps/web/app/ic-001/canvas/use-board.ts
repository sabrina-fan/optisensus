import { useBoardFocus } from './use-board-focus.ts'
import { copyMetadata } from './board-copy.ts'
import { useEffect, useRef, useState } from 'react'
import type { CanvasDocument, CanvasNode, CanvasPersonalImport } from '../../../lib/canvas-archive-types.ts'
import type { PersonalAssetEntryView } from '../../../lib/personal-assets-model.ts'
import {
  connect,
  createNode,
  frame,
  freePoint,
  groupNodes,
  removeNodes,
  type Kind,
  type Point,
  type Snapshot as GraphSnapshot,
} from './board-model.ts'

type Snapshot = GraphSnapshot & { showImageInfo?: boolean }
type Link = { node: string; port: string; point: Point }
type Edit = { past: Snapshot[]; current: Snapshot; future: Snapshot[] }
function sameViewport(a: CanvasDocument['viewport'], b: CanvasDocument['viewport']) {
  return a.x === b.x && a.y === b.y && a.k === b.k
}
function travelEdit(prev: Edit, redo: boolean) {
  const next = redo ? prev.future[0] : prev.past.at(-1)
  if (!next) return null
  const action = redo ? '已重做' : '已撤销'
  const count = next.edges.length
  return {
    next,
    message: count === prev.current.edges.length ? action : `${action} · 当前 ${count} 条连线`,
    edit: redo
      ? { past: [...prev.past, prev.current], current: next, future: prev.future.slice(1) }
      : { past: prev.past.slice(0, -1), current: next, future: [prev.current, ...prev.future] },
  }
}
function useHistoryFocus(current: Snapshot) {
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
  return { focus, surface }
}

// Transfer only to the exact document acknowledged by this save or append.
const appended = new WeakMap<
  CanvasDocument,
  {
    clipboard?: boolean
    mediaKeys: Set<string>
    past: Snapshot[]
    selection: string[]
    authorize: () => Promise<void>
  }
>()
function useTravel({
  locked,
  latest,
  focus,
  surface,
  report,
  update,
  authorize,
}: ReturnType<typeof useHistoryFocus> & {
  locked: boolean
  latest: React.RefObject<Edit>
  report: (s: string) => void
  update: (s: Edit) => void
  authorize: (() => Promise<void>) | undefined
}) {
  const nowLocked = useRef(locked)
  nowLocked.current = locked
  const checking = useRef(false)
  const stale = (prev: Edit) => nowLocked.current || latest.current !== prev || !surface.current
  return async function travel(redo = false) {
    const prev = latest.current
    const step = travelEdit(prev, redo)
    if (locked || !step || checking.current) return
    if (authorize) {
      checking.current = true
      try {
        await authorize()
      } catch {
        report('账号或写入权限已变化，无法恢复历史')
        return
      } finally {
        checking.current = false
      }
      if (stale(prev)) return
    }
    focus.current = step.next.selection[0] ?? 'surface'
    update(step.edit)
    report(step.message)
  }
}
function addedKeys(document: CanvasDocument, selection: string[], previous: Set<string> | undefined) {
  const mediaKeys = new Set(previous)
  const ids = new Set(selection)
  for (const n of document.nodes) {
    const key = n.metadata.storageKey
    if (ids.has(n.id) && typeof key === 'string') mediaKeys.add(key)
  }
  return mediaKeys
}
function inheritHistory({ past, current }: Edit, mediaKeys: Set<string> | undefined) {
  return function inherit(
    document: CanvasDocument,
    selection: string[],
    authorize: () => Promise<void>,
    clipboard = false,
  ) {
    appended.set(document, {
      clipboard,
      mediaKeys: addedKeys(document, selection, mediaKeys),
      past: selection.length ? [...past.slice(-59), current] : past,
      selection,
      authorize,
    })
  }
}
function initialSnapshot(doc: CanvasDocument, selection: string[] = []): Snapshot {
  return {
    showImageInfo: doc.showImageInfo,
    nodes: doc.nodes,
    edges: doc.edges,
    selection: selection,
  }
}
function useHistory(doc: CanvasDocument, locked: boolean) {
  const [transfer] = useState(() => (locked ? undefined : appended.get(doc)))
  useEffect(() => {
    appended.delete(doc)
  }, [doc])
  const initial = initialSnapshot(doc, transfer?.selection)
  const [message, report] = useState('')
  const [edit, set] = useState<Edit>({ past: transfer?.past ?? [], current: initial, future: [] })
  const { past, current, future } = edit
  const latest = useRef(edit)
  latest.current = edit
  const { focus, surface } = useHistoryFocus(current)
  useEffect(() => {
    if (transfer?.clipboard) surface.current?.focus({ preventScroll: true })
  }, [surface, transfer])
  function update(next: Edit) {
    latest.current = next
    set(next)
  }
  function append(node: CanvasNode) {
    if (locked) return
    const prev = latest.current
    focus.current = node.id
    update({
      past: [...prev.past.slice(-59), prev.current],
      current: { ...prev.current, nodes: [...prev.current.nodes, node], selection: [node.id] },
      future: [],
    })
  }
  function commit(next: Snapshot) {
    const prev = latest.current
    if (locked || next === prev.current) return
    focus.current = next.selection[0] ?? 'surface'
    update({
      past: [...prev.past.slice(-59), prev.current],
      current: { ...prev.current, ...next },
      future: [],
    })
  }
  const travel = useTravel({ locked, latest, focus, surface, report, update, authorize: transfer?.authorize })
  function select(selection: string[]) {
    const prev = latest.current
    update({ ...prev, current: { ...prev.current, selection } })
  }
  return {
    surface,
    current,
    append,
    commit,
    select,
    travel: (redo = false) => void travel(redo),
    message,
    report,
    mediaKeys: transfer?.mediaKeys,
    inherit: inheritHistory(edit, transfer?.mediaKeys),
    canUndo: !!past.length,
    canRedo: !!future.length,
  }
}
function copyNode(node: CanvasNode): CanvasNode {
  const metadata = copyMetadata(node, new Map())
  return {
    ...node,
    id: crypto.randomUUID(),
    position: { x: node.position.x + 40, y: node.position.y + 40 },
    title: node.title.slice(0, 1995) + ' · 副本',
    metadata,
  }
}

// Remove only this editing session's appended originals when their last node is undone.
// Imported files can be intentionally unreferenced and must remain in the archive.
function mediaFor(media: CanvasDocument['media'], keys: Set<string> | undefined, nodes: CanvasNode[]) {
  if (!keys?.size) return media
  const used = new Set(nodes.map((n) => n.metadata.storageKey))
  return media.filter((m) => !keys.has(m.storageKey) || used.has(m.storageKey))
}
function useBoardView(history: ReturnType<typeof useHistory>, doc: CanvasDocument) {
  const { current, surface } = history
  const { view, viewport, setView, reveal } = useBoardFocus(doc.viewport)
  const [background, setBackground] = useState(doc.backgroundMode)
  const size = () => ({ x: surface.current?.clientWidth ?? 800, y: surface.current?.clientHeight ?? 600 })
  const showImageInfo = current.showImageInfo ?? doc.showImageInfo
  const dirty =
    showImageInfo !== doc.showImageInfo ||
    current.nodes !== doc.nodes ||
    current.edges !== doc.edges ||
    !sameViewport(viewport, doc.viewport) ||
    background !== doc.backgroundMode
  return {
    view,
    setView,
    reveal,
    background,
    setBackground,
    size,
    dirty,
    snapshot: {
      ...doc,
      showImageInfo,
      media: mediaFor(doc.media, history.mediaKeys, current.nodes),
      nodes: current.nodes,
      edges: current.edges,
      viewport,
      backgroundMode: background,
    },
  }
}

function usePersonalImports(nodes: readonly CanvasNode[]) {
  const [pendingImports, setPendingImports] = useState<CanvasPersonalImport[]>([])
  function queue(nodeId: string, entryId: string) {
    setPendingImports((imports) => [...imports, { nodeId, entryId, requestId: crypto.randomUUID() }])
  }
  return {
    queue,
    visible: pendingImports.filter((item) => nodes.some((node) => node.id === item.nodeId)),
  }
}

function useBoardMutations(
  history: ReturnType<typeof useHistory>,
  viewState: ReturnType<typeof useBoardView>,
  locked: boolean,
) {
  const { current, commit, append } = history
  const { view, setView, size } = viewState
  const imports = usePersonalImports(current.nodes)
  function add(
    type: Kind,
    point?: Point,
    metadata: CanvasNode['metadata'] = {},
    title?: string,
  ): CanvasNode | undefined {
    if (locked) return undefined
    const node = createNode(type, point ?? freePoint(current.nodes, view, size(), type))
    node.metadata = metadata
    if (title) node.title = title
    const nodes = [...current.nodes, node]
    append(node)
    if (
      !point &&
      ((node.position.y + node.height) * view.k + view.y > size().y - 65 ||
        (node.position.x + node.width) * view.k + view.x > size().x - 24)
    )
      setView(frame(nodes, size()))
    return node
  }
  function insertPersonal(entry: PersonalAssetEntryView) {
    if (entry.kind === 'model') return undefined
    if (locked) return undefined
    const node = add(entry.kind, undefined, {}, entry.title)
    if (!node) return undefined
    imports.queue(node.id, entry.id)
    return node
  }
  function patch(node: CanvasNode) {
    commit({
      ...current,
      nodes: current.nodes.map((n) => (n.id === node.id ? node : n)),
      selection: [node.id],
    })
  }
  return {
    add,
    insertPersonal,
    pendingImports: imports.visible,
    patch,
    duplicate: (node: CanvasNode) => append(copyNode(node)),
    remove: () => commit(removeNodes(current)),
    group: () => commit(groupNodes(current)),
  }
}

export function useBoard(source: CanvasDocument, locked: boolean) {
  // Remounts on project or version change. A same-version refresh is not a user edit.
  const [doc] = useState(source)
  const history = useHistory(doc, locked)
  const viewState = useBoardView(history, doc)
  const links = useLinks(history, locked)
  const mutations = useBoardMutations(history, viewState, locked)
  const [info, showInfo] = useState(false)
  const [highlight, mark] = useState<string>()
  return {
    ...history,
    ...viewState,
    ...links,
    ...mutations,
    info,
    showInfo,
    highlight,
    mark,
    locked,
  }
}
export type Board = ReturnType<typeof useBoard>

function useLinks({ commit, current, report }: ReturnType<typeof useHistory>, locked: boolean) {
  const [link, setLink] = useState<Link | null>(null)
  const [pending, offer] = useState<{ source: Link; anchor: Point } | null>(null)
  useEffect(() => {
    if (locked) {
      setLink(null)
      offer(null)
    }
  }, [locked])
  function join(target: string, port?: string, node?: CanvasNode) {
    const source = node ? pending?.source : link
    if (!source || locked) return false
    setLink(null)
    offer(null)
    const nodes = node ? [...current.nodes, node] : current.nodes
    try {
      const edge = connect({ nodes, edges: current.edges }, source.node, target, source.port, port)
      commit({ nodes, edges: [...current.edges, edge], selection: [target] })
      report('已连接')
      return true
    } catch (e) {
      report(String(e))
      return false
    }
  }
  function createLinked(type: Kind) {
    if (!pending) return
    const node = createNode(type, pending.source.point)
    join(node.id, undefined, node)
  }
  return { link, setLink, join, pending, offer, createLinked }
}
// Keep an explicit fit active across reflows until a manual pan or zoom changes the view.
export function useFit({ current, surface, setView }: Board) {
  const fitView = useRef<Board['view'] | null>(null)
  const { nodes } = current
  const latest = useRef(nodes)
  useEffect(() => {
    latest.current = nodes
  }, [nodes])
  function fit() {
    const el = surface.current
    if (!el) return
    const next = frame(nodes, { x: el.clientWidth, y: el.clientHeight })
    fitView.current = next
    setView(next)
  }
  useEffect(() => {
    const el = surface.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      const prior = fitView.current
      if (!prior) return
      const next = frame(latest.current, { x: el.clientWidth, y: el.clientHeight })
      fitView.current = next
      setView((view) => (view === prior ? next : view))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [setView, surface])
  return fit
}
