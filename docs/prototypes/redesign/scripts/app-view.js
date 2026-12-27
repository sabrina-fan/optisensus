;(function (app) {
  'use strict'

  const {
    $,
    state,
    htmlEl,
    reducedMotion,
    DEFAULT_HINT,
    esc,
    clamp,
    clone,
    board,
    stageEl,
    surfaceEl,
    leftPanelEl,
    inspectorEl,
  } = app

  const percentEl = $('#percent')
  const noteEl = $('#note')
  const tipEl = $('#tip')
  const toastEl = $('#toast')
  /* ─────────────── 主题 ─────────────── */

  function applyTheme(theme, save) {
    state.theme = theme === 'dark' ? 'dark' : 'light'
    htmlEl.setAttribute('data-theme', state.theme)
    const label = state.theme === 'dark' ? '浅色' : '深色'
    $('#themeLabel').textContent = label
    $('#themeBtn').setAttribute('aria-label', '切换主题：' + label)
    $('#themeIcon use').setAttribute('href', state.theme === 'dark' ? '#i-sun' : '#i-moon')
    if (save) {
      try {
        localStorage.setItem('optisensus-theme', state.theme)
      } catch {
        /* file:// 下存储不可用时忽略 */
      }
    }
  }

  function toggleTheme() {
    if (!reducedMotion()) htmlEl.classList.add('theme-switching')
    applyTheme(state.theme === 'dark' ? 'light' : 'dark', true)
    setTimeout(() => htmlEl.classList.remove('theme-switching'), 240)
    app.renderAll()
  }

  function initTheme() {
    let stored = ''
    try {
      stored = localStorage.getItem('optisensus-theme') || ''
    } catch {
      stored = ''
    }
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    applyTheme(stored || (prefersDark ? 'dark' : 'light'), false)
  }

  /* ─────────────── 提示与轻提示 ─────────────── */

  let toastTimer = 0
  function toast(text) {
    toastEl.textContent = text
    toastEl.classList.add('show')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600)
  }

  function hint(text) {
    noteEl.textContent = text || DEFAULT_HINT
  }

  /* 自绘工具提示（独立元素，不污染按钮可访问名称） */
  function showTip(el) {
    const text = el.getAttribute('data-tip')
    if (!text) return
    state.tipTarget = el
    tipEl.innerHTML = `<span>${esc(text)}</span>${el.dataset.kbd ? `<kbd>${esc(el.dataset.kbd)}</kbd>` : ''}`
    tipEl.classList.add('show')
    const r = el.getBoundingClientRect()
    const tr = tipEl.getBoundingClientRect()
    const rail = el.closest('.tool-rail')
    let left
    let top
    if (rail && window.innerWidth > 640) {
      left = r.right + 10
      top = r.top + r.height / 2 - tr.height / 2
    } else {
      left = r.left + r.width / 2 - tr.width / 2
      top = r.top - tr.height - 8
      if (top < 8) top = r.bottom + 8
    }
    tipEl.style.left = clamp(left, 8, window.innerWidth - tr.width - 8) + 'px'
    tipEl.style.top = top + 'px'
  }
  function hideTip() {
    state.tipTarget = null
    tipEl.classList.remove('show')
  }

  /* ─────────────── 历史 ─────────────── */

  function snapshotOf(b) {
    return clone({
      nodes: b.nodes,
      edges: b.edges,
      selection: b.selection,
      nextId: b.nextId,
      nextGroup: b.nextGroup,
    })
  }
  const snapshot = () => snapshotOf(board())

  function pushHistory(snap) {
    const b = board()
    if (!b) return
    b.history.push(snap)
    if (b.history.length > 80) b.history.shift()
    b.future = []
  }

  function restoreSnapshot(snap) {
    const b = board()
    if (!b) return
    const data = clone(snap)
    b.nodes = data.nodes
    b.edges = data.edges
    b.selection = data.selection
    b.nextId = data.nextId
    b.nextGroup = data.nextGroup
    if (state.inspector && state.inspector.nodeId && !b.nodes.some((n) => n.id === state.inspector.nodeId))
      app.closeInspector()
    app.renderAll()
  }

  function undo() {
    const b = board()
    if (!b || !b.history.length) return
    const cur = snapshot()
    const prev = b.history.pop()
    b.future.push(cur)
    restoreSnapshot(prev)
    hint('已撤销')
  }

  function redo() {
    const b = board()
    if (!b || !b.future.length) return
    const cur = snapshot()
    const next = b.future.pop()
    b.history.push(cur)
    restoreSnapshot(next)
    hint('已重做')
  }

  function mutate(fn) {
    const before = snapshot()
    fn()
    pushHistory(before)
    app.renderAll()
  }

  /* ─────────────── 视图 ─────────────── */

  function applyView() {
    const b = board()
    const v = b ? b.view : { x: 0, y: 0, zoom: 1 }
    stageEl.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`
    surfaceEl.style.setProperty('--pan-x', v.x + 'px')
    surfaceEl.style.setProperty('--pan-y', v.y + 'px')
    surfaceEl.style.setProperty('--zoom', String(v.zoom))
    percentEl.textContent = Math.round(v.zoom * 100) + '%'
    app.renderMinimap()
  }

  function visibleBox() {
    const W = surfaceEl.clientWidth
    const H = surfaceEl.clientHeight
    const leftInset = state.leftOpen ? leftPanelEl.offsetWidth + 24 : 0
    const rightInset = state.inspector ? inspectorEl.offsetWidth + 24 : 0
    return { W, H, leftInset, rightInset }
  }

  function computeFit() {
    const b = board()
    if (!b) return { x: 0, y: 0, zoom: 1 }
    if (!b.nodes.length) return { x: 0, y: 0, zoom: 1 }
    const { W, H } = visibleBox()
    const narrow = W <= 640
    const leftInset = state.leftOpen ? leftPanelEl.offsetWidth + 24 : 0
    const rightInset = state.inspector ? inspectorEl.offsetWidth + 24 : 0
    const padL = narrow ? 12 : leftInset + 74
    const padR = narrow ? 12 : Math.max(24, rightInset + 16)
    const padTop = 60
    const padBottom = narrow ? 122 : 62
    const w = Math.max(120, W - padL - padR)
    const h = Math.max(120, H - padTop - padBottom)
    const { l, t, r, btm } = nodeBounds(b)
    const zoom = clamp(Math.min(w / (r - l + 24), h / (btm - t + 24), 1.2), 0.18, 2.2)
    return {
      x: padL + w / 2 - (zoom * (l + r)) / 2,
      y: padTop + h / 2 - (zoom * (t + btm)) / 2,
      zoom,
    }
  }

  function fit(animate) {
    const b = board()
    if (!b) return
    const from = { ...b.view }
    const next = computeFit()
    b.view = next
    if (
      animate &&
      !reducedMotion() &&
      Math.abs(from.zoom - next.zoom) + Math.abs(from.x - next.x) + Math.abs(from.y - next.y) > 2
    ) {
      const to = `translate(${next.x}px, ${next.y}px) scale(${next.zoom})`
      const anim = stageEl.animate(
        [{ transform: `translate(${from.x}px, ${from.y}px) scale(${from.zoom})` }, { transform: to }],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' },
      )
      anim.onfinish = () => applyView()
    }
    applyView()
  }

  function scaleBy(factor, cx, cy) {
    const b = board()
    if (!b) return
    const v = b.view
    const x = cx == null ? surfaceEl.clientWidth / 2 : cx
    const y = cy == null ? surfaceEl.clientHeight / 2 : cy
    const nz = clamp(v.zoom * factor, 0.18, 2.2)
    v.x = x - ((x - v.x) * nz) / v.zoom
    v.y = y - ((y - v.y) * nz) / v.zoom
    v.zoom = nz
    applyView()
  }

  function nodeSize(n) {
    const el = state.nodeEls.get(n.id)
    const nw = el ? el.offsetWidth : n.w || 324
    const nh = el ? el.offsetHeight : 200
    return { nw, nh }
  }

  function nodeBounds(b) {
    let l = Infinity
    let t = Infinity
    let r = -Infinity
    let btm = -Infinity
    for (const n of b.nodes) {
      const { nw, nh } = nodeSize(n)
      l = Math.min(l, n.x)
      t = Math.min(t, n.y)
      r = Math.max(r, n.x + nw)
      btm = Math.max(btm, n.y + nh)
    }
    return { l, t, r, btm }
  }

  Object.assign(app, {
    nodeBounds,
    nodeSize,
    hint,
    snapshot,
    pushHistory,
    toast,
    fit,
    hideTip,
    visibleBox,
    mutate,
    toggleTheme,
    applyView,
    scaleBy,
    redo,
    undo,
    showTip,
    initTheme,
  })
})(window.OptisensusCanvas)
