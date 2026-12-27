;(function (app) {
  'use strict'

  const {
    $,
    state,
    board,
    leftPanelEl,
    $$,
    panelBodyEl,
    KINDS,
    esc,
    CREATE_ORDER,
    ico,
    ART,
    PROMPTS,
    leftResizeEl,
    fit,
    clamp,
    inspectorEl,
    renderAll,
    renderShot,
    renderCamera,
    renderCrop,
    renderMask,
    renderPrompt,
    renderTrim,
    renderAssistantPanel,
    inspBodyEl,
    findNode,
    inspTitleEl,
    inspIconEl,
    updateNodeEl,
    drawWires,
    syncChrome,
    renderMinimap,
  } = app

  const workspaceEl = $('#workspace')
  /* ─────────────── 画布面板（左） ─────────────── */

  function renderPanel() {
    if (!state.leftOpen) return
    const b = board()
    const tab = state.leftTab
    const tabsEl = $('.panel-tabs', leftPanelEl)
    if (tabsEl) tabsEl.style.setProperty('--tab-i', String(['elements', 'assets', 'prompts'].indexOf(tab)))
    $$('.panel-tab').forEach((t) => {
      const on = t.dataset.tab === tab
      t.setAttribute('aria-selected', String(on))
      t.tabIndex = on ? 0 : -1
    })
    panelBodyEl.setAttribute('aria-labelledby', 'tab-' + tab)
    if (tab === 'elements') {
      const list = b.nodes.length
        ? b.nodes
            .map((n) => {
              const cat = KINDS[n.kind].category
              return `<button type="button" data-action="locate" data-node="${n.id}"><span class="dot" style="background:var(--tone-${cat})" aria-hidden="true"></span><span class="list-name">${esc(n.name)}</span><small>${KINDS[n.kind].label}</small></button>`
            })
            .join('')
        : '<p class="list-empty">画布还没有节点</p>'
      panelBodyEl.innerHTML =
        `<p class="panel-section">新建节点</p><div class="kind-grid">` +
        CREATE_ORDER.map(
          (k) =>
            `<button type="button" class="kind-btn" data-action="add" data-kind="${k}" data-type="${KINDS[k].category}" aria-label="新建${KINDS[k].label}节点"><span class="node-icon" data-type="${KINDS[k].category}" aria-hidden="true"><svg><use href="#${KINDS[k].icon}"/></svg></span><span class="kind-label">${KINDS[k].label}</span></button>`,
        ).join('') +
        `</div><div class="panel-actions"><button type="button" class="btn ghost" data-action="edit-selected" aria-label="编辑选中节点">${ico('i-settings')}编辑选中</button>` +
        `<button type="button" class="btn ghost" data-action="toggle-minimap" aria-pressed="${state.minimap}" aria-label="小地图">${ico('i-map')}小地图</button></div>` +
        `<p class="panel-section">节点列表<em class="sec-count">${b.nodes.length}</em></p><div class="node-list">${list}</div>`
    } else if (tab === 'assets') {
      const folders = ['全部', ...new Set(state.assets.map((a) => a.folder))]
      if (!folders.includes(state.assetFolder)) state.assetFolder = '全部'
      const items = state.assets
        .map((a, i) => ({ a, i }))
        .filter(({ a }) => state.assetFolder === '全部' || a.folder === state.assetFolder)
      const cards = items.length
        ? items
            .map(({ a, i }) => {
              const src = a.src || ART.dune
              const style = `object-position:${a.pos || '50% 50%'};${a.filter && a.filter !== 'none' ? `filter:${a.filter}` : ''}`
              return `<button type="button" class="asset-card" data-action="place-asset" data-index="${i}"><span class="asset-shot"><img alt="" src="${src}" style="${style}" draggable="false"><span class="asset-folder" aria-hidden="true">${esc(a.folder)}</span></span><span class="meta"><b>${esc(a.name)}</b></span><span class="place-hint">＋ 放入画布</span></button>`
            })
            .join('')
        : '<p class="list-empty">这个分类还没有素材</p>'
      panelBodyEl.innerHTML =
        `<div class="asset-toolbar"><span class="asset-count">${items.length} 项素材</span><button type="button" class="btn small ghost" data-action="upload-asset" aria-label="上传素材">${ico('i-upload')}上传素材</button></div>` +
        `<div class="asset-filters">${folders.map((f) => `<button type="button" class="filter-chip" data-action="filter-asset" data-folder="${esc(f)}" aria-pressed="${f === state.assetFolder}" aria-label="筛选：${esc(f)}">${esc(f)}</button>`).join('')}</div>` +
        `<div class="asset-grid">${cards}</div>`
    } else {
      panelBodyEl.innerHTML =
        `<p class="panel-section">提示词<em class="sec-count">${PROMPTS.length}</em></p><div class="prompt-list">` +
        PROMPTS.map(
          (p, i) =>
            `<button type="button" class="prompt-card" data-action="place-prompt" data-index="${i}"><span class="prompt-top"><em class="prompt-no" aria-hidden="true">${String(i + 1).padStart(2, '0')}</em><b>${esc(p.name)}</b><span class="prompt-tag" aria-hidden="true">${esc(p.folder)}</span></span><p>${esc(p.body)}</p><small>点击放入画布</small></button>`,
        ).join('') +
        `</div>`
    }
    leftResizeEl.setAttribute('aria-valuenow', String(Math.round(leftPanelEl.offsetWidth || 288)))
  }

  function syncLeftVars() {
    workspaceEl.classList.toggle('has-left', state.leftOpen)
    workspaceEl.style.setProperty('--left-w', state.leftOpen ? leftPanelEl.offsetWidth + 'px' : '0px')
  }

  function openLeft(tab) {
    if (tab) state.leftTab = tab
    state.leftOpen = true
    renderPanel()
    leftPanelEl.classList.add('open')
    leftPanelEl.inert = false
    syncLeftVars()
    app.syncCmdStates()
    fit(true)
  }

  function closeLeft() {
    if (!state.leftOpen) return
    state.leftOpen = false
    leftPanelEl.classList.remove('open')
    leftPanelEl.inert = true
    syncLeftVars()
    app.syncCmdStates()
    fit(true)
  }

  function setLeftWidth(w) {
    const width = clamp(Math.round(w), 240, 380)
    leftPanelEl.style.width = width + 'px'
    leftResizeEl.setAttribute('aria-valuenow', String(width))
    syncLeftVars()
  }

  /* ─────────────── 检查器（右） ─────────────── */

  function syncRightVars() {
    const open = !!state.inspector
    workspaceEl.classList.toggle('has-right', open)
    workspaceEl.style.setProperty('--right-w', open ? inspectorEl.offsetWidth + 'px' : '0px')
  }

  function openInspector(mode, opts = {}) {
    state.inspector = { mode, ...opts }
    inspectorEl.classList.add('open')
    inspectorEl.inert = false
    renderInspector()
    syncRightVars()
    app.syncCmdStates()
    fit(true)
  }

  function closeInspector() {
    if (!state.inspector) return
    if (state.shotRaf) {
      cancelAnimationFrame(state.shotRaf)
      state.shotRaf = 0
    }
    state.shotLoop = null
    state.inspector = null
    inspectorEl.classList.remove('open')
    inspectorEl.inert = true
    syncRightVars()
    app.syncCmdStates()
    renderAll()
    fit(true)
  }

  const PLAY_SVG = ico('i-play')
  const PAUSE_SVG = ico('i-pause')

  function syncRange(el) {
    if (!el || el.type !== 'range') return
    const min = Number(el.min || 0)
    const max = Number(el.max || 100)
    const pct = max > min ? ((Number(el.value) - min) / (max - min)) * 100 : 0
    el.style.setProperty('--p', clamp(pct, 0, 100).toFixed(1) + '%')
  }

  const inspectors = new Map([
    ['shot', renderShot],
    ['camera', renderCamera],
    ['crop', renderCrop],
    ['mask', renderMask],
    ['prompt', renderPrompt],
    ['trim', renderTrim],
    ['info', renderInfo],
    ['director', renderDirector],
    ['assistant', renderAssistantPanel],
  ])
  function renderInspector() {
    const insp = state.inspector
    if (!insp) return
    const mode = insp.mode
    if (state.shotRaf) {
      cancelAnimationFrame(state.shotRaf)
      state.shotRaf = 0
    }
    state.shotLoop = null
    queueMicrotask(() => $$('input[type="range"]', inspBodyEl).forEach(syncRange))
    inspBodyEl.scrollTop = 0
    const render = inspectors.get(mode)
    if (render) render(insp)
    else closeInspector()
  }

  function renderInfo(insp) {
    const node = findNode(insp.nodeId)
    if (!node) return closeInspector()
    inspTitleEl.textContent = '节点信息'
    inspIconEl.setAttribute('href', '#i-info')
    const b = board()
    const inc = b.edges.filter(([, c]) => c === node.id).length
    const outgoing = b.edges.filter(([a]) => a === node.id).length
    const rows = [
      ['名称', node.name],
      ['类型', KINDS[node.kind].label],
      ['位置', `${Math.round(node.x)}, ${Math.round(node.y)}`],
      ['连线', `入 ${inc} · 出 ${outgoing}`],
      ['分组', node.group ? `组 ${node.group}` : '未分组'],
    ]
    if (node.camera)
      rows.push(['镜头', `${node.camera.focalLength} mm · f/${node.camera.aperture} · ${node.camera.mode}`])
    inspBodyEl.innerHTML = rows
      .map(([k, v]) => `<div class="info-row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`)
      .join('')
  }

  function renderDirector() {
    inspTitleEl.textContent = '导演台'
    inspIconEl.setAttribute('href', '#i-clapper')
    inspBodyEl.innerHTML =
      `<div class="camera-preview" id="dirPreview" role="img" aria-label="导演台取景模拟预览"><img id="dirImg" alt="" src="${ART.dune}" draggable="false"><span class="camera-frame" aria-hidden="true"></span><span class="camera-badge" id="dirBadge">机位 1 · 50 mm</span></div>` +
      `<div class="field-row" style="margin-bottom:10px">${['机位 1', '机位 2', '机位 3'].map((c, i) => `<button type="button" class="btn" data-cam="${i}" aria-pressed="${i === 0}" aria-label="切换${c}">${c}</button>`).join('')}</div>` +
      `<small class="muted-note">模拟取景，仅预览画面；独立导演台在后续阶段接入，不调用模型。</small>`
    const img = $('#dirImg')
    const badge = $('#dirBadge')
    const views = [
      { t: 'scale(1.15) translate(0%, 0%)', label: '机位 1 · 50 mm' },
      { t: 'scale(1.7) translate(12%, 8%)', label: '机位 2 · 85 mm' },
      { t: 'scale(1.35) translate(-14%, -6%)', label: '机位 3 · 35 mm' },
    ]
    $$('[data-cam]', inspBodyEl).forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = views[Number(btn.dataset.cam)]
        img.style.transform = v.t
        badge.textContent = v.label
        $$('[data-cam]', inspBodyEl).forEach((x) => x.setAttribute('aria-pressed', String(x === btn)))
      })
    })
  }
  function refreshNode(node) {
    const el = state.nodeEls.get(node.id)
    if (el) updateNodeEl(node, el)
    drawWires()
    syncChrome()
    renderMinimap()
  }

  function togglePlaying(node) {
    node.playing = !node.playing
    refreshNode(node)
    if (state.inspector && state.inspector.mode === 'shot' && state.inspector.nodeId === node.id) {
      const btn = $('#shotPreview')
      if (btn) btn.innerHTML = node.playing ? PAUSE_SVG + '暂停预览' : PLAY_SVG + '预览动效'
      const b = $('#shotBoard')
      if (b) {
        b.classList.toggle('playing', !!node.playing)
        if (state.shotLoop) state.shotLoop(!!node.playing)
      }
    }
  }

  Object.assign(app, {
    closeInspector,
    renderPanel,
    PAUSE_SVG,
    PLAY_SVG,
    refreshNode,
    togglePlaying,
    syncRightVars,
    openInspector,
    openLeft,
    syncRange,
    closeLeft,
    setLeftWidth,
  })
})(window.OptisensusCanvas)
