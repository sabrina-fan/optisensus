;(function (app) {
  'use strict'

  const {
    surfaceEl,
    onPointerDown,
    onPointerMove,
    onPointerEnd,
    board,
    renderAll,
    openNodeMenu,
    disconnectEdge,
    findNode,
    openInspector,
    togglePlaying,
    pickUpload,
    updateNodeEl,
    $$,
    snapshot,
    renderSelection,
    pushHistory,
    state,
    openCreateMenu,
    closeMenu,
    scaleBy,
    applyMediaFile,
    addNode,
    syncRange,
  } = app

  /* ─────────────── 节点内事件委托 ─────────────── */

  let editBefore = null
  let editNodeId = null

  surfaceEl.addEventListener('pointerdown', onPointerDown)
  surfaceEl.addEventListener('pointermove', onPointerMove)
  surfaceEl.addEventListener('pointerup', onPointerEnd)
  surfaceEl.addEventListener('pointercancel', onPointerEnd)

  function showNodeMenu(e, btn, node) {
    e.stopPropagation()
    if (!node) return
    if (!board().selection.includes(node.id)) {
      board().selection = node.group
        ? board()
            .nodes.filter((n) => n.group === node.group)
            .map((n) => n.id)
        : [node.id]
      renderAll()
    }
    const r = btn.getBoundingClientRect()
    openNodeMenu(node, r.left - 180, r.bottom + 4, btn)
  }
  surfaceEl.addEventListener('click', (e) => {
    const disconnect = e.target.closest('[data-role="disconnect"]')
    if (disconnect) {
      disconnectEdge(Number(disconnect.dataset.edge))
      return
    }
    const btn = e.target.closest('button')
    if (!btn) return
    const el = btn.closest('article.node')
    const node = el ? findNode(el.dataset.id) : null
    const role = btn.dataset.role
    if (role === 'menu') return showNodeMenu(e, btn, node)
    if (role === 'director') return openInspector('director')
    if (!node) return
    if (role === 'play') togglePlaying(node)
    else if (role === 'shot-settings') openInspector('shot', { nodeId: node.id })
    else if (role === 'upload') pickUpload(node)
  })

  surfaceEl.addEventListener('input', (e) => {
    const el = e.target.closest('article.node')
    if (!el) return
    const node = findNode(el.dataset.id)
    if (!node) return
    if (e.target.matches('textarea.node-text')) node.text = e.target.value
    else if (e.target.matches('textarea.node-prompt')) node.prompt = e.target.value
    else if (e.target.matches('input.pano-range')) {
      node.pan = Number(e.target.value)
      updateNodeEl(node, el)
    } else if (e.target.matches('select[data-setting]')) {
      node.settings = $$('select[data-setting]', el).map((s) => s.value)
    }
  })

  surfaceEl.addEventListener('focusin', (e) => {
    const el = e.target.closest('article.node')
    if (!el) return
    const node = findNode(el.dataset.id)
    if (!node) return
    if (e.target.matches('textarea, input.pano-range, select[data-setting]')) {
      editBefore = snapshot()
      editNodeId = node.id
      const b = board()
      if (!b.selection.includes(node.id)) {
        b.selection = node.group ? b.nodes.filter((n) => n.group === node.group).map((n) => n.id) : [node.id]
        renderSelection()
      }
    }
  })

  surfaceEl.addEventListener('change', (e) => {
    const el = e.target.closest('article.node')
    if (!el) return
    const node = findNode(el.dataset.id)
    if (!node) return
    if (
      e.target.matches('textarea.node-text, textarea.node-prompt, input.pano-range, select[data-setting]')
    ) {
      if (editBefore && editNodeId === node.id && JSON.stringify(editBefore) !== JSON.stringify(snapshot()))
        pushHistory(editBefore)
      editBefore = snapshot()
      renderAll()
    }
  })

  surfaceEl.addEventListener('dblclick', (e) => {
    if (e.target.closest('article.node, button, input, textarea, select')) return
    if (state.boxMode) return
    const b = board()
    if (!b) return
    const rect = surfaceEl.getBoundingClientRect()
    const point = [
      (e.clientX - rect.left - b.view.x) / b.view.zoom,
      (e.clientY - rect.top - b.view.y) / b.view.zoom,
    ]
    openCreateMenu(e.clientX, e.clientY, null, point)
  })

  surfaceEl.addEventListener('contextmenu', (e) => {
    if (e.target.closest('textarea, input, video, audio, select')) return
    e.preventDefault()
    closeMenu(false)
    const b = board()
    if (!b) return
    const art = e.target.closest('article.node')
    if (art) {
      const node = findNode(art.dataset.id)
      if (!node) return
      if (!b.selection.includes(node.id)) {
        b.selection = node.group ? b.nodes.filter((n) => n.group === node.group).map((n) => n.id) : [node.id]
        renderSelection()
      }
      openNodeMenu(node, e.clientX, e.clientY, null)
    } else {
      const rect = surfaceEl.getBoundingClientRect()
      const point = [
        (e.clientX - rect.left - b.view.x) / b.view.zoom,
        (e.clientY - rect.top - b.view.y) / b.view.zoom,
      ]
      openCreateMenu(e.clientX, e.clientY, null, point)
    }
  })

  surfaceEl.addEventListener(
    'wheel',
    (e) => {
      if (e.target.closest('textarea, select, input, audio, video')) return
      e.preventDefault()
      const rect = surfaceEl.getBoundingClientRect()
      scaleBy(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top)
    },
    { passive: false },
  )

  /* 拖入本地文件 */
  surfaceEl.addEventListener('dragover', (e) => {
    e.preventDefault()
  })
  surfaceEl.addEventListener('drop', (e) => {
    e.preventDefault()
    if (!e.dataTransfer || !e.dataTransfer.files.length) return
    const b = board()
    const rect = surfaceEl.getBoundingClientRect()
    let i = 0
    for (const file of e.dataTransfer.files) {
      const point = [
        (e.clientX - rect.left - b.view.x) / b.view.zoom + i * 36,
        (e.clientY - rect.top - b.view.y) / b.view.zoom + i * 34,
      ]
      applyMediaFile(file, null, point)
      i++
    }
  })

  /* 剪贴板：内部节点优先，其次文件与文本 */
  document.addEventListener('paste', (e) => {
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return
    const cd = e.clipboardData
    if (!cd) return
    if (cd.files && cd.files.length) {
      let i = 0
      for (const f of cd.files) {
        applyMediaFile(f, null, null)
        i++
      }
      return
    }
    const text = cd.getData('text/plain')
    if (text) addNode('text', { text })
  })

  document.addEventListener('input', (e) => {
    if (e.target && e.target.type === 'range') syncRange(e.target)
  })
})(window.OptisensusCanvas)
