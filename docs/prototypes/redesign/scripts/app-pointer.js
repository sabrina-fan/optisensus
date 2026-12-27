;(function (app) {
  'use strict'

  const {
    $,
    surfaceEl,
    state,
    board,
    ensureTempWire,
    updateTempWire,
    hint,
    findNode,
    renderSelection,
    pickLinkTarget,
    snapshot,
    $$,
    drawWires,
    renderMinimap,
    applyView,
    removeTempWire,
    connectNodes,
    DEFAULT_HINT,
    renderAll,
    pushHistory,
    syncChrome,
  } = app

  const marqueeEl = $('#marquee')
  /* ─────────────── 指针交互 ─────────────── */

  function capturePointer(e) {
    try {
      surfaceEl.setPointerCapture(e.pointerId)
    } catch {
      /* 忽略 */
    }
  }

  function startLinkDrag(node, e) {
    const el = state.nodeEls.get(node.id)
    const port = el ? el.querySelector('.port.out') : null
    const b = board()
    if (!port) return
    const r = port.getBoundingClientRect()
    const canvasRect = surfaceEl.getBoundingClientRect()
    state.drag = {
      kind: 'link-drag',
      fromNode: node,
      pointerId: e.pointerId,
      startWorld: {
        x: (r.left + r.width / 2 - canvasRect.left - b.view.x) / b.view.zoom,
        y: (r.top + r.height / 2 - canvasRect.top - b.view.y) / b.view.zoom,
      },
    }
    capturePointer(e)
    ensureTempWire()
    updateTempWire(e.clientX, e.clientY)
    hint('拖到目标节点完成连线 · Esc 取消')
  }

  function beginPortDrag(portOut, e) {
    const el = portOut.closest('article.node')
    const node = el ? findNode(el.dataset.id) : null
    if (node) {
      e.preventDefault()
      startLinkDrag(node, e)
    }
  }

  function selectFieldNode(e, b) {
    const el = e.target.closest('article.node')
    if (el && e.target.matches('textarea, select, input')) {
      const node = findNode(el.dataset.id)
      if (node && !b.selection.includes(node.id)) {
        b.selection = node.group ? b.nodes.filter((n) => n.group === node.group).map((n) => n.id) : [node.id]
        renderSelection()
      }
    }
  }

  function selectBatch(node, b, multi) {
    const batch = node.group ? b.nodes.filter((n) => n.group === node.group) : [node]
    if (multi) {
      const ids = new Set(batch.map((n) => n.id))
      const already = batch.every((n) => b.selection.includes(n.id))
      b.selection = already
        ? b.selection.filter((x) => !ids.has(x))
        : Array.from(new Set([...b.selection, ...ids]))
    } else if (!b.selection.includes(node.id)) {
      b.selection = batch.map((n) => n.id)
    }
    renderSelection()
  }

  function beginNodeMove(art, e, b) {
    const id = Number(art.dataset.id)
    const node = findNode(id)
    if (!node) return
    if (state.linkMode) {
      pickLinkTarget(node)
      return
    }
    if (e.button !== 0) return
    const multi = e.shiftKey || e.metaKey || e.ctrlKey
    selectBatch(node, b, multi)
    const items = b.nodes.filter((n) => b.selection.includes(n.id)).map((n) => ({ node: n, x: n.x, y: n.y }))
    state.drag = {
      kind: 'move',
      startX: e.clientX,
      startY: e.clientY,
      items,
      before: snapshot(),
      moved: false,
      pointerId: e.pointerId,
    }
    capturePointer(e)
    e.preventDefault()
  }

  function beginCanvasDrag(e, b) {
    const multi = e.shiftKey || e.metaKey || e.ctrlKey
    if (state.boxMode || multi) {
      state.drag = {
        kind: 'box',
        startX: e.clientX,
        startY: e.clientY,
        existing: multi ? [...b.selection] : [],
        pointerId: e.pointerId,
      }
      capturePointer(e)
      e.preventDefault()
      return
    }
    if (b.selection.length) {
      b.selection = []
      renderSelection()
    }
    state.drag = {
      kind: 'pan',
      startX: e.clientX,
      startY: e.clientY,
      vx: b.view.x,
      vy: b.view.y,
      pointerId: e.pointerId,
      moved: false,
    }
    capturePointer(e)
  }

  function routePointer(e, b) {
    const portOut = e.target.closest('[data-role="link-out"]')
    if (portOut && e.button === 0) return beginPortDrag(portOut, e)
    if (e.target.closest('button, select, textarea, input, video, audio, a, label'))
      return selectFieldNode(e, b)
    const art = e.target.closest('article.node')
    if (state.space || e.button === 1) {
      const b0 = board()
      state.drag = {
        kind: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        vx: b0.view.x,
        vy: b0.view.y,
        pointerId: e.pointerId,
        moved: false,
      }
      capturePointer(e)
      e.preventDefault()
      return
    }
    if (art) return beginNodeMove(art, e, b)
    beginCanvasDrag(e, b)
  }
  function onPointerDown(e) {
    const b = board()
    if (!b) return
    if (e.target.closest('#popup')) return
    if (e.button !== 0 && e.button !== 1) return
    routePointer(e, b)
  }

  function moveLink(e) {
    updateTempWire(e.clientX, e.clientY)
    const targetEl = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('article.node')
    $$('.link-target').forEach((el) => {
      if (el !== targetEl) el.classList.remove('link-target')
    })
    if (targetEl && targetEl !== state.nodeEls.get(state.drag.fromNode.id))
      targetEl.classList.add('link-target')
  }

  function moveNodes(e, b) {
    const dx = (e.clientX - state.drag.startX) / b.view.zoom
    const dy = (e.clientY - state.drag.startY) / b.view.zoom
    if (!state.drag.moved && Math.hypot(e.clientX - state.drag.startX, e.clientY - state.drag.startY) < 3)
      return
    state.drag.moved = true
    const moving = new Set(state.drag.items.map((it) => it.node.id))
    const others = b.nodes.filter((n) => !moving.has(n.id))
    const snap = (val, axis) => {
      if (e.altKey) return val
      for (const n of others) {
        const ref = axis === 'x' ? n.x : n.y
        if (Math.abs(val - ref) * b.view.zoom < 6) return ref
      }
      return Math.round(val / 8) * 8
    }
    for (const it of state.drag.items) {
      it.node.x = snap(it.x + dx, 'x')
      it.node.y = snap(it.y + dy, 'y')
      const el = state.nodeEls.get(it.node.id)
      if (el) {
        el.style.left = it.node.x + 'px'
        el.style.top = it.node.y + 'px'
      }
    }
    drawWires()
    renderMinimap()
  }

  function panView(e, b) {
    const dx = e.clientX - state.drag.startX
    const dy = e.clientY - state.drag.startY
    if (Math.abs(dx) + Math.abs(dy) > 2) state.drag.moved = true
    b.view.x = state.drag.vx + dx
    b.view.y = state.drag.vy + dy
    applyView()
  }

  function moveBox(e, b) {
    const rect = surfaceEl.getBoundingClientRect()
    const left = Math.min(state.drag.startX, e.clientX)
    const top = Math.min(state.drag.startY, e.clientY)
    const w = Math.abs(e.clientX - state.drag.startX)
    const h = Math.abs(e.clientY - state.drag.startY)
    marqueeEl.hidden = false
    marqueeEl.style.left = left - rect.left + 'px'
    marqueeEl.style.top = top - rect.top + 'px'
    marqueeEl.style.width = w + 'px'
    marqueeEl.style.height = h + 'px'
    const sel = new Set(state.drag.existing)
    const mx2 = left + w
    const my2 = top + h
    for (const n of b.nodes) {
      const el = state.nodeEls.get(n.id)
      if (!el) continue
      const r = el.getBoundingClientRect()
      if (r.left < mx2 && r.right > left && r.top < my2 && r.bottom > top) sel.add(n.id)
    }
    b.selection = Array.from(sel)
    renderSelection()
  }
  function onPointerMove(e) {
    if (!state.drag) return
    const b = board()
    if (!b) return
    if (state.drag.kind === 'link-drag') return moveLink(e)
    if (state.drag.kind === 'move') return moveNodes(e, b)
    if (state.drag.kind === 'pan') return panView(e, b)
    if (state.drag.kind === 'box') moveBox(e, b)
  }

  function endLink(e, d) {
    removeTempWire()
    $$('.link-target').forEach((el) => el.classList.remove('link-target'))
    const targetEl = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('article.node')
    if (targetEl) {
      const t = findNode(targetEl.dataset.id)
      if (t && t.id !== d.fromNode.id) connectNodes(d.fromNode, t)
      else hint('不可连接到节点自身')
    } else {
      hint(DEFAULT_HINT)
    }
    renderAll()
  }
  function onPointerEnd(e) {
    if (!state.drag) return
    const d = state.drag
    state.drag = null
    try {
      surfaceEl.releasePointerCapture(d.pointerId)
    } catch {
      /* 忽略 */
    }
    if (d.kind === 'move') {
      if (d.moved) {
        pushHistory(d.before)
        syncChrome()
      }
      renderAll()
    } else if (d.kind === 'box') {
      marqueeEl.hidden = true
      renderAll()
    } else if (d.kind === 'link-drag') {
      endLink(e, d)
    } else if (d.kind === 'pan') {
      renderMinimap()
    }
  }

  Object.assign(app, { onPointerDown, onPointerMove, onPointerEnd })
})(window.OptisensusCanvas)
