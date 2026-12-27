;(function (app) {
  'use strict'

  const {
    state,
    inspectorEl,
    syncRightVars,
    resetNodeDom,
    renderAll,
    fit,
    hint,
    DEFAULT_HINT,
    libraryEl,
    surfaceEl,
    hideTip,
    KINDS,
    boardGridEl,
    esc,
  } = app

  /* ─────────────── 画布创建／切换／画布库 ─────────────── */

  let emptyCounter = 0
  function emptyBoard(name) {
    return {
      id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      name: name || '未命名画布 ' + ++emptyCounter,
      tag: '',
      nodes: [],
      edges: [],
      selection: [],
      view: { x: 0, y: 0, zoom: 1 },
      nextId: 1,
      nextGroup: 1,
      history: [],
      future: [],
    }
  }

  function switchBoard(id, opts = {}) {
    const target = state.boards.find((b) => b.id === id)
    if (!target) return
    if (state.inspector) {
      state.inspector = null
      inspectorEl.classList.remove('open')
      inspectorEl.inert = true
      syncRightVars()
    }
    state.activeId = id
    state.pendingSource = null
    state.linkMode = false
    state.boxMode = false
    state.filter = ''
    resetNodeDom()
    if (!state.libraryOpen) closeLibraryImmediate()
    renderAll()
    fit(!opts.silent)
    app.syncCmdStates()
    if (!opts.silent) hint(target.nodes.length ? DEFAULT_HINT : '空白画布 · 点击 ＋ 添加节点')
  }

  function closeLibraryImmediate() {
    state.libraryOpen = false
    libraryEl.classList.remove('open')
    libraryEl.inert = true
    surfaceEl.inert = false
  }

  function openLibrary() {
    state.libraryOpen = true
    renderLibrary()
    libraryEl.classList.add('open')
    libraryEl.inert = false
    surfaceEl.inert = true
    app.closeMenu(false)
    hideTip()
  }

  function closeLibrary() {
    if (!state.libraryOpen) return
    closeLibraryImmediate()
    renderAll()
    fit(false)
  }

  function thumbHtml(b) {
    if (!b.nodes.length) return '<span class="thumb-empty">空白画布</span>'
    let l = Infinity
    let t = Infinity
    let r = -Infinity
    let btm = -Infinity
    for (const n of b.nodes) {
      l = Math.min(l, n.x)
      t = Math.min(t, n.y)
      r = Math.max(r, n.x + (n.w || 324))
      btm = Math.max(btm, n.y + 180)
    }
    const bw = Math.max(1, r - l)
    const bh = Math.max(1, btm - t)
    const s = Math.min(0.86 / bw, 0.7 / bh)
    const rects = new Map()
    for (const n of b.nodes) {
      const cat = KINDS[n.kind].category
      rects.set(n.id, {
        cat,
        left: (0.07 + (n.x - l) * s) * 100,
        top: (0.16 + (n.y - t) * s) * 100,
        w: Math.max(4, (n.w || 324) * s * 100),
        h: Math.max(5, 110 * s * 100),
      })
    }
    const wires = b.edges
      .map(([from, to]) => {
        const a = rects.get(from)
        const c = rects.get(to)
        if (!a || !c) return ''
        const x1 = a.left + a.w
        const y1 = a.top + a.h / 2
        const x2 = c.left
        const y2 = c.top + c.h / 2
        const dx = Math.max(3, Math.abs(x2 - x1) * 0.55)
        return `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}" style="--tone:var(--tone-${a.cat})"></path>`
      })
      .join('')
    const bars = [...rects.values()]
      .slice(0, 14)
      .map(
        (n) =>
          `<i style="left:${n.left.toFixed(1)}%;top:${n.top.toFixed(1)}%;width:${n.w.toFixed(1)}%;height:${n.h.toFixed(1)}%;--tone:var(--tone-${n.cat})"></i>`,
      )
      .join('')
    return `<svg class="thumb-wires" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${wires}</svg>${bars}`
  }

  function renderLibrary() {
    boardGridEl.innerHTML =
      state.boards
        .map((b) => {
          return (
            `<li><button type="button" class="board-card" data-board="${esc(b.id)}"${b.id === state.activeId ? ' aria-current="true"' : ''}>` +
            (b.tag ? `<span class="card-tag">${esc(b.tag)}</span>` : '') +
            `<span class="board-thumb" aria-hidden="true">${thumbHtml(b)}<span class="card-open">打开画布<svg class="ico"><use href="#i-arrow-left" style="transform:rotate(180deg)"/></svg></span></span>` +
            `<span class="board-meta"><b>${esc(b.name)}</b><small>${b.nodes.length} 节点${b.edges.length ? ' · ' + b.edges.length + ' 连线' : ''}</small></span></button></li>`
          )
        })
        .join('') +
      `<li><button type="button" class="board-new" id="newBoardCard" data-action="new-board"><span class="board-new-glyph" aria-hidden="true"><svg class="ico"><use href="#i-plus"/></svg></span><span>新建空白画布</span><small>从零开始搭建分镜</small></button></li>`
  }

  function createBlankBoard() {
    const b = emptyBoard()
    state.boards.push(b)
    switchBoard(b.id, { silent: true })
    closeLibraryImmediate()
    renderAll()
    fit(false)
    hint('空白画布 · 点击 ＋ 添加节点')
  }

  Object.assign(app, {
    switchBoard,
    emptyBoard,
    openLibrary,
    closeLibraryImmediate,
    createBlankBoard,
    closeLibrary,
  })
})(window.OptisensusCanvas)
