;(function (app) {
  'use strict'

  const {
    board,
    KINDS,
    defaultsFor,
    freeSpotFor,
    mutate,
    hint,
    clone,
    state,
    findNode,
    toast,
    $$,
    DEFAULT_HINT,
    syncChrome,
  } = app

  function makeNodeRecord(kind, extra = {}, point = null) {
    const b = board()
    const id = b.nextId++
    const node = Object.assign({ id, kind, name: extra.name || KINDS[kind].label }, defaultsFor(kind), extra)
    const w = extra.w || (['video', 'audio'].includes(kind) ? 420 : 324)
    node.w = w
    if (point && Number.isFinite(point[0]) && Number.isFinite(point[1])) {
      node.x = Math.round(point[0])
      node.y = Math.round(point[1])
    } else {
      const spot = freeSpotFor(w, 220)
      node.x = spot[0]
      node.y = spot[1]
    }
    return node
  }

  function addNode(kind, extra = {}, originId = null, point = null, opts = {}) {
    if (!KINDS[kind]) return null
    let created = null
    mutate(() => {
      const b = board()
      created = makeNodeRecord(kind, extra, point)
      b.nodes.push(created)
      if (originId != null) b.edges.push([originId, created.id])
      if (!opts.keepSelection) b.selection = [created.id]
    })
    if (!opts.silent) hint(`已新建${KINDS[kind].label}节点`)
    return created
  }

  function removeSelection() {
    const b = board()
    if (!b.selection.length) return
    const ids = new Set(b.selection)
    const count = ids.size
    mutate(() => {
      b.nodes = b.nodes.filter((n) => !ids.has(n.id))
      b.edges = b.edges.filter(([a, c]) => !ids.has(a) && !ids.has(c))
      b.selection = []
    })
    hint(`已删除 ${count} 个节点`)
  }

  function cloneNode(n) {
    const c = clone(n)
    c.playing = false
    return c
  }

  function duplicate() {
    const b = board()
    const sel = b.nodes.filter((n) => b.selection.includes(n.id))
    if (!sel.length) return
    const ids = new Set(sel.map((n) => n.id))
    state.clipboard = {
      nodes: sel.map(cloneNode),
      edges: b.edges.filter(([a, c]) => ids.has(a) && ids.has(c)).map((e) => [...e]),
    }
    hint(`已复制 ${sel.length} 个节点`)
  }

  function paste() {
    if (!state.clipboard || !state.clipboard.nodes.length) {
      hint('剪贴板为空')
      return
    }
    const clip = state.clipboard
    mutate(() => {
      const b = board()
      const map = new Map()
      const groups = new Map()
      for (const n of clip.nodes) {
        const id = b.nextId++
        const copy = Object.assign(cloneNode(n), { id, x: n.x + 55, y: n.y + 50 })
        if (n.group) {
          if (!groups.has(n.group)) groups.set(n.group, String(b.nextGroup++))
          copy.group = groups.get(n.group)
        } else {
          delete copy.group
        }
        b.nodes.push(copy)
        map.set(n.id, id)
      }
      for (const [a, c] of clip.edges) {
        if (map.has(a) && map.has(c)) b.edges.push([map.get(a), map.get(c)])
      }
      b.selection = Array.from(map.values())
    })
    hint(`已粘贴 ${clip.nodes.length} 个节点`)
  }

  function group(ungroup = false) {
    const b = board()
    if (!ungroup && b.selection.length < 2) {
      hint('请先选择至少两个节点')
      return
    }
    if (!b.selection.length) return
    mutate(() => {
      if (ungroup) {
        for (const n of b.nodes) if (b.selection.includes(n.id)) delete n.group
      } else {
        const id = String(b.nextGroup++)
        for (const n of b.nodes) if (b.selection.includes(n.id)) n.group = id
      }
    })
    hint(ungroup ? '已取消分组' : '已分组 · 单击可整体移动')
  }

  function createsCycle(edges, fromNode, toNode) {
    const adj = new Map()
    for (const [a, c] of edges) {
      if (!adj.has(a)) adj.set(a, [])
      adj.get(a).push(c)
    }
    const seen = new Set([toNode.id])
    const queue = [toNode.id]
    while (queue.length) {
      const cur = queue.shift()
      for (const nx of adj.get(cur) || []) {
        if (!seen.has(nx)) {
          seen.add(nx)
          queue.push(nx)
        }
      }
    }
    return seen.has(fromNode.id)
  }
  function connectNodes(fromNode, toNode) {
    const b = board()
    if (!fromNode || !toNode) return false
    if (fromNode.id === toNode.id) {
      hint('不可连接到节点自身')
      return false
    }
    if (fromNode.kind === 'out') {
      hint('交付节点没有输出端口')
      return false
    }
    const duplicate = b.edges.some(([a, c]) => a === fromNode.id && c === toNode.id)
    if (duplicate || createsCycle(b.edges, fromNode, toNode)) {
      hint('不可重复连接或形成环路')
      return false
    }
    mutate(() => {
      b.edges.push([fromNode.id, toNode.id])
    })
    hint(`已连接 ${fromNode.name} → ${toNode.name}`)
    cancelLink(false)
    return true
  }

  function disconnectEdge(index) {
    const b = board()
    const edge = b.edges[index]
    if (!edge) return
    const from = findNode(edge[0])
    const to = findNode(edge[1])
    mutate(() => {
      b.edges.splice(index, 1)
    })
    hint('已断开连接')
    if (to) {
      const el = state.nodeEls.get(to.id)
      if (el) el.focus({ preventScroll: true })
    }
    if (from && to) toast(`已断开 ${from.name} 到 ${to.name} 的连接`)
  }

  function cancelLink(resetHint = true) {
    state.linkMode = false
    state.pendingSource = null
    $$('.link-source').forEach((el) => el.classList.remove('link-source'))
    $$('.link-target').forEach((el) => el.classList.remove('link-target'))
    if (resetHint) hint(DEFAULT_HINT)
    syncChrome()
  }

  function markLinkSource(id, on) {
    const el = state.nodeEls.get(id)
    if (el) el.classList.toggle('link-source', on)
  }

  function pickLinkTarget(node) {
    if (state.pendingSource == null) {
      if (node.kind === 'out') {
        hint('交付节点没有输出端口')
        return
      }
      state.pendingSource = node.id
      markLinkSource(node.id, true)
      hint(`已选「${node.name}」，请选择下游节点`)
      return
    }
    const src = findNode(state.pendingSource)
    markLinkSource(state.pendingSource, false)
    if (!src) {
      state.pendingSource = null
      return
    }
    const before = board().edges.length
    connectNodes(src, node)
    if (board().edges.length > before) state.pendingSource = null
    else if (state.pendingSource != null) markLinkSource(state.pendingSource, true)
  }

  Object.assign(app, {
    addNode,
    makeNodeRecord,
    duplicate,
    paste,
    group,
    removeSelection,
    cloneNode,
    pickLinkTarget,
    connectNodes,
    disconnectEdge,
    cancelLink,
  })
})(window.OptisensusCanvas)
