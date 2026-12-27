;(function (app) {
  'use strict'

  const {
    $,
    board,
    state,
    $$,
    findNode,
    KINDS,
    surfaceEl,
    syncNodeDom,
    undoAssistantBtn,
    miniCanvas,
    nodeBounds,
    nodeSize,
    hint,
  } = app

  const selCountEl = $('#selCount')
  const emptyEl = $('#empty')
  const minimapWrapEl = $('#minimapWrap')
  const wiresEl = $('#wires')
  const svgNS = 'http://www.w3.org/2000/svg'
  /* ─────────────── 连线与端口 ─────────────── */

  function drawWires() {
    const b = board()
    if (!b) return
    wiresEl.innerHTML = ''
    for (const el of state.nodeEls.values()) $$('.port.in', el).forEach((p) => p.remove())
    const incoming = new Map()
    b.edges.forEach(([a, c], i) => {
      if (!incoming.has(c)) incoming.set(c, [])
      incoming.get(c).push({ from: a, index: i })
    })
    b.edges.forEach((edge, i) => drawWire(edge, i, incoming))
    if (state.drag && state.drag.kind === 'link-drag') ensureTempWire()
  }

  function wirePath(na, nb, ea, eb, incoming) {
    const aw = na.w || 324
    const ah = ea.offsetHeight
    const bw = nb.w || 324
    const bh = eb.offsetHeight
    const ax = na.x
    const ay = na.y
    const bx = nb.x
    const by = nb.y
    const down = nb.kind === 'out'
    let d
    let iy
    let inTop = false
    if (down) {
      d = `M${ax + aw / 2} ${ay + ah} L${bx + bw / 2} ${by}`
      iy = by
      inTop = true
    } else {
      const list = incoming.get(nb.id) || []
      const idx = list.findIndex((e) => e.from === na.id)
      const frac = (idx + 1) / (list.length + 1)
      const x1 = ax + aw
      const y1 = ay + ah / 2
      const x2 = bx
      const y2 = by + bh * frac
      const dx = Math.max(48, Math.abs(x2 - x1) * 0.5 + 20)
      d = `M${x1} ${y1} C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`
      iy = y2
    }
    return { d, iy, inTop }
  }

  function drawWire([a, c], i, incoming) {
    const na = findNode(a)
    const nb = findNode(c)
    const ea = state.nodeEls.get(a)
    const eb = state.nodeEls.get(c)
    if (!na || !nb || !ea || !eb) return
    const { d, iy, inTop } = wirePath(na, nb, ea, eb, incoming)
    const cat = KINDS[na.kind].category
    const path = document.createElementNS(svgNS, 'path')
    path.setAttribute('d', d)
    path.setAttribute('data-edge', String(i))
    path.setAttribute('data-from', String(a))
    path.setAttribute('data-to', String(c))
    path.style.stroke = `var(--tone-${cat})`
    if (state.filter && state.filter !== cat) path.classList.add('dim')
    wiresEl.append(path)

    const port = document.createElement('button')
    port.type = 'button'
    port.className = 'port in' + (inTop ? ' top' : '')
    port.dataset.role = 'disconnect'
    port.dataset.edge = String(i)
    port.setAttribute('aria-label', `断开 ${na.name} 到 ${nb.name} 的连接`)
    port.style.setProperty('--tone', `var(--tone-${cat})`)
    if (!inTop) port.style.top = iy - nb.y + 'px'
    eb.append(port)
  }
  function ensureTempWire() {
    let p = wiresEl.querySelector('path.temp')
    if (!p) {
      p = document.createElementNS(svgNS, 'path')
      p.classList.add('temp')
      p.setAttribute('d', 'M0 0')
      wiresEl.append(p)
    }
    return p
  }

  function removeTempWire() {
    const p = wiresEl.querySelector('path.temp')
    if (p) p.remove()
  }

  function updateTempWire(cx, cy) {
    if (!state.drag || state.drag.kind !== 'link-drag') return
    const rect = surfaceEl.getBoundingClientRect()
    const b = board()
    const sx = state.drag.startWorld.x
    const sy = state.drag.startWorld.y
    const wx = (cx - rect.left - b.view.x) / b.view.zoom
    const wy = (cy - rect.top - b.view.y) / b.view.zoom
    const dx = Math.max(40, Math.abs(wx - sx) * 0.5 + 20)
    ensureTempWire().setAttribute('d', `M${sx} ${sy} C${sx + dx} ${sy} ${wx - dx} ${wy} ${wx} ${wy}`)
  }

  /* ─────────────── 渲染 ─────────────── */

  function renderAll() {
    const b = board()
    if (!b) return
    syncNodeDom()
    drawWires()
    syncChrome()
    if (state.leftOpen) app.renderPanel()
    renderMinimap()
  }

  function syncChrome() {
    const b = board()
    if (!b) return
    $('#boardName').textContent = b.name
    const tagEl = $('#demoTag')
    tagEl.hidden = !b.tag
    tagEl.textContent = b.tag || ''
    $('#boardStats').textContent = `${b.nodes.length} 节点 · ${b.edges.length} 连线`
    $('#undoBtn').disabled = !b.history.length
    $('#redoBtn').disabled = !b.future.length
    $('#deleteBtn').disabled = !b.selection.length
    $('#groupBtn').disabled = b.selection.length < 2
    $('#boxselect').setAttribute('aria-pressed', String(state.boxMode))
    $('#linkTool').setAttribute('aria-pressed', String(state.linkMode))
    $('#mapToggle').setAttribute('aria-pressed', String(state.minimap))
    minimapWrapEl.hidden = !state.minimap
    const padToggle = $('#panelBody [data-action="toggle-minimap"]')
    if (padToggle) padToggle.setAttribute('aria-pressed', String(state.minimap))
    const n = b.selection.length
    selCountEl.textContent = n ? `已选 ${n} / ${b.nodes.length}` : `${b.nodes.length} 个节点`
    emptyEl.hidden = b.nodes.length > 0
    undoAssistantBtn.hidden = !state.assistant.created
    $$('.legend button').forEach((btn) =>
      btn.setAttribute('aria-pressed', String(state.filter === btn.dataset.type)),
    )
  }

  function renderSelection() {
    const b = board()
    if (!b) return
    for (const node of b.nodes) {
      const el = state.nodeEls.get(node.id)
      if (el) el.classList.toggle('selected', b.selection.includes(node.id))
    }
    drawWires()
    syncChrome()
  }

  /* 小地图 */
  function renderMinimap() {
    if (!state.minimap) return
    const b = board()
    if (!b) return
    const ctx = miniCanvas.getContext('2d')
    const W = miniCanvas.width
    const H = miniCanvas.height
    ctx.clearRect(0, 0, W, H)
    if (!b.nodes.length) return
    const { l, t, r, btm } = nodeBounds(b)
    const pad = 18
    const s = Math.min((W - pad * 2) / (r - l), (H - pad * 2) / (btm - t))
    const ox = (W - (r - l) * s) / 2 - l * s
    const oy = (H - (btm - t) * s) / 2 - t * s
    const css = getComputedStyle(document.documentElement)
    for (const n of b.nodes) {
      const { nw, nh } = nodeSize(n)
      const cat = KINDS[n.kind].category
      ctx.fillStyle = css.getPropertyValue(`--tone-${cat}`).trim() || '#895321'
      ctx.globalAlpha = 0.86
      const x = ox + n.x * s
      const y = oy + n.y * s
      const w = Math.max(4, nw * s)
      const h = Math.max(3, nh * s)
      if (ctx.roundRect) {
        ctx.beginPath()
        ctx.roundRect(x, y, w, h, 3)
        ctx.fill()
      } else {
        ctx.fillRect(x, y, w, h)
      }
    }
    ctx.globalAlpha = 1
    // 当前视口
    const v = b.view
    const vx = ox + (-v.x / v.zoom) * s
    const vy = oy + (-v.y / v.zoom) * s
    const vw = (surfaceEl.clientWidth / v.zoom) * s
    const vh = (surfaceEl.clientHeight / v.zoom) * s
    ctx.strokeStyle = css.getPropertyValue('--os-color-accent').trim() || '#895321'
    ctx.lineWidth = 2
    ctx.strokeRect(vx, vy, vw, vh)
  }

  function setMinimap(on) {
    state.minimap = on
    syncChrome()
    renderMinimap()
    hint(on ? '小地图已打开 · 点击适应窗口' : '小地图已关闭')
  }

  Object.assign(app, {
    renderAll,
    renderMinimap,
    drawWires,
    syncChrome,
    ensureTempWire,
    updateTempWire,
    renderSelection,
    removeTempWire,
    setMinimap,
  })
})(window.OptisensusCanvas)
