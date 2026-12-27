;(function (app) {
  'use strict'

  const {
    $$,
    state,
    $,
    toggleTheme,
    openPalette,
    closeLibrary,
    openLibrary,
    openBoardMenu,
    openShortcuts,
    openInspector,
    openAssistant,
    openUndoAssistant,
    openMoreToolsMenu,
    closeInspector,
    openCamera,
    closeLeft,
    openLeft,
    openCreateMenu,
    syncChrome,
    hint,
    DEFAULT_HINT,
    cancelLink,
    group,
    removeSelection,
    undo,
    redo,
    setMinimap,
    fit,
    renderAll,
    CATEGORIES,
    scaleBy,
    miniCanvas,
    renderPanel,
    PROMPTS,
    addNode,
    toast,
    panelBodyEl,
    openEditSelectedMenu,
    board,
    findNode,
    visibleBox,
    reducedMotion,
    stageEl,
    applyView,
    leftResizeEl,
    leftPanelEl,
    setLeftWidth,
    createBlankBoard,
    boardGridEl,
    closeLibraryImmediate,
    switchBoard,
    importBoardFile,
    surfaceEl,
    applyMediaFile,
    syncRightVars,
    renderMinimap,
  } = app

  /* ─────────────── 静态按钮与委托 ─────────────── */

  function syncCmdStates() {
    $$('.commandbar [data-panel]').forEach((btn) => {
      const map = { elements: 'elements', assets: 'assets', prompts: 'prompts', camera: 'camera' }
      const tab = map[btn.dataset.panel]
      let on = false
      if (btn.dataset.panel === 'camera') on = !!(state.inspector && state.inspector.mode === 'camera')
      else if (state.leftOpen && tab) on = state.leftTab === tab
      btn.classList.toggle('is-current', on)
      btn.setAttribute('aria-pressed', String(on))
    })
    const ab = $('#assistantBtn')
    if (ab)
      ab.setAttribute('aria-pressed', String(!!(state.inspector && state.inspector.mode === 'assistant')))
  }

  $('#themeBtn').addEventListener('click', toggleTheme)
  $('#paletteBtn').addEventListener('click', openPalette)
  $('#brandBtn').addEventListener('click', () => {
    const role = (() => {
      try {
        return JSON.parse(sessionStorage.getItem('optisensus:role') || '""')
      } catch {
        return ''
      }
    })()
    location.href = role ? 'workspace.html#home' : 'workspace.html#login'
  })
  $$('.appbar .workbench-nav button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nav = btn.dataset.nav
      if (nav === 'canvas') {
        closeLibrary()
        return
      }
      if (nav === 'home') location.href = 'workspace.html#home'
      else if (nav === 'cy') location.href = 'cy.html#home'
      else if (nav === 'jm') location.href = 'jm.html'
    })
  })

  $('#libraryBtn').addEventListener('click', openLibrary)
  $('#boardMenuBtn').addEventListener('click', (e) => openBoardMenu(e.currentTarget))
  $('#shortcutsBtn').addEventListener('click', openShortcuts)
  $('#directorEntry').addEventListener('click', () => openInspector('director'))
  $('#assistantBtn').addEventListener('click', openAssistant)
  $('#undoAssistantBtn').addEventListener('click', openUndoAssistant)
  $('#moreToolsBtn').addEventListener('click', (e) => openMoreToolsMenu(e.currentTarget))
  $$('.commandbar [data-panel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const panel = btn.dataset.panel
      if (panel === 'camera') {
        if (state.inspector && state.inspector.mode === 'camera') closeInspector()
        else openCamera()
        return
      }
      if (panel === 'elements' || panel === 'assets' || panel === 'prompts') {
        if (state.leftOpen && state.leftTab === panel) closeLeft()
        else openLeft(panel)
      }
    })
  })

  $('#addNode').addEventListener('click', (e) => openCreateMenu(null, null, e.currentTarget, null))
  $('#emptyAdd').addEventListener('click', (e) => openCreateMenu(null, null, e.currentTarget, null))

  $('#boxselect').addEventListener('click', () => {
    state.boxMode = !state.boxMode
    syncChrome()
    hint(state.boxMode ? '框选已开启 · 在空白处拖动选择' : DEFAULT_HINT)
  })
  $('#linkTool').addEventListener('click', () => {
    if (state.linkMode) {
      cancelLink()
    } else {
      state.linkMode = true
      state.pendingSource = null
      syncChrome()
      hint('依次点选两个节点连线')
    }
  })
  $('#groupBtn').addEventListener('click', () => group(false))
  $('#deleteBtn').addEventListener('click', removeSelection)
  $('#undoBtn').addEventListener('click', undo)
  $('#redoBtn').addEventListener('click', redo)
  $('#mapToggle').addEventListener('click', () => setMinimap(!state.minimap))
  $('#fitBtn').addEventListener('click', () => {
    fit(true)
    hint('已适应窗口')
  })

  $$('.legend button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = btn.dataset.type
      state.filter = state.filter === cat ? '' : cat
      renderAll()
      if (state.filter) hint(`已高亮${CATEGORIES[cat].label}类节点 · Esc 退出`)
      else hint(DEFAULT_HINT)
    })
  })

  $('#zoomOut').addEventListener('click', () => scaleBy(0.85))
  $('#zoomIn').addEventListener('click', () => scaleBy(1 / 0.85))
  $('#fitDock').addEventListener('click', () => {
    fit(true)
    hint('已适应窗口')
  })

  miniCanvas.addEventListener('click', () => {
    fit(true)
    hint('已适应窗口')
  })

  /* 左侧面板 */
  $$('.panel-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.leftTab = tab.dataset.tab
      renderPanel()
    })
    tab.addEventListener('keydown', (e) => {
      const tabs = $$('.panel-tab')
      const i = tabs.indexOf(tab)
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
        state.leftTab = next.dataset.tab
        renderPanel()
        next.focus()
      }
    })
  })
  $('#leftCollapse').addEventListener('click', closeLeft)

  function handleAssetAction(act, btn) {
    if (act === 'upload-asset') {
      $('#assetUpload').value = ''
      $('#assetUpload').click()
    } else if (act === 'filter-asset') {
      state.assetFolder = btn.dataset.folder
      renderPanel()
    } else if (act === 'place-asset') {
      const a = state.assets[Number(btn.dataset.index)]
      if (a) placeAsset(a)
    } else if (act === 'place-prompt') {
      const p = PROMPTS[Number(btn.dataset.index)]
      if (p) {
        addNode('text', { text: p.body, name: p.name })
        toast('已放入画布')
      }
    }
  }
  panelBodyEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]')
    if (!btn) return
    const act = btn.dataset.action
    if (act === 'add') addNode(btn.dataset.kind)
    else if (act === 'edit-selected') openEditSelectedMenu()
    else if (act === 'toggle-minimap') setMinimap(!state.minimap)
    else if (act === 'locate') locateNode(Number(btn.dataset.node))
    else handleAssetAction(act, btn)
  })

  function placeAsset(a) {
    if (a.kind === 'text') {
      addNode('text', { name: a.name, text: a.body || a.text || '' })
    } else if (a.kind === 'audio') {
      addNode('audio', {
        name: a.name,
        src: a.src || '',
        art: !!a.art,
        file: a.name + '.wav',
        duration: 5,
        seed: 4,
      })
    } else if (a.kind === 'video') {
      addNode('video', {
        name: a.name,
        src: a.src || '',
        shot: !a.src,
        motion: '缓慢推进',
        motionDur: 5,
        clip: a.name,
      })
    } else {
      addNode('image', { name: a.name, src: a.src || '', art: !!a.art || !a.src })
    }
    toast('已放入画布')
  }

  function locateNode(id) {
    const b = board()
    const n = findNode(id)
    const el = state.nodeEls.get(id)
    if (!b || !n || !el) return
    b.selection = n.group ? b.nodes.filter((x) => x.group === n.group).map((x) => x.id) : [id]
    const { W, H, leftInset, rightInset } = visibleBox()
    const cx = (leftInset + (W - rightInset)) / 2
    const cy = H / 2
    const zoom = 1
    const next = {
      x: cx - (n.x + el.offsetWidth / 2) * zoom,
      y: cy - (n.y + el.offsetHeight / 2) * zoom,
      zoom,
    }
    const from = { ...b.view }
    b.view = next
    if (!reducedMotion()) {
      const anim = stageEl.animate(
        [
          { transform: `translate(${from.x}px, ${from.y}px) scale(${from.zoom})` },
          { transform: `translate(${next.x}px, ${next.y}px) scale(${next.zoom})` },
        ],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' },
      )
      anim.onfinish = () => applyView()
    }
    applyView()
    renderAll()
    hint(`已定位到「${n.name}」`)
  }

  /* 左侧面板拖宽 */
  let resizeDrag = null
  leftResizeEl.addEventListener('pointerdown', (e) => {
    resizeDrag = { startX: e.clientX, width: leftPanelEl.offsetWidth, id: e.pointerId }
    leftResizeEl.setPointerCapture(e.pointerId)
    e.preventDefault()
  })
  leftResizeEl.addEventListener('pointermove', (e) => {
    if (!resizeDrag) return
    setLeftWidth(resizeDrag.width + (e.clientX - resizeDrag.startX))
  })
  const endResize = () => {
    if (!resizeDrag) return
    resizeDrag = null
    fit(true)
  }
  leftResizeEl.addEventListener('pointerup', endResize)
  leftResizeEl.addEventListener('pointercancel', endResize)
  leftResizeEl.addEventListener('keydown', (e) => {
    const cur = leftPanelEl.offsetWidth
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      setLeftWidth(cur + (e.key === 'ArrowRight' ? 16 : -16))
      fit(true)
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      setLeftWidth(e.key === 'Home' ? 240 : 380)
      fit(true)
    }
  })

  /* 检查器关闭 */
  $('#inspClose').addEventListener('click', closeInspector)

  /* 画布库 */
  $('#newBoardBtn').addEventListener('click', createBlankBoard)
  $('#libraryBack').addEventListener('click', closeLibrary)
  $('#importBoardBtn').addEventListener('click', () => {
    $('#importFile').value = ''
    $('#importFile').click()
  })
  boardGridEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="new-board"]')) {
      createBlankBoard()
      return
    }
    const card = e.target.closest('[data-board]')
    if (!card) return
    const id = card.dataset.board
    closeLibraryImmediate()
    switchBoard(id, { silent: true })
    renderAll()
    fit(false)
    hint(board().nodes.length ? DEFAULT_HINT : '空白画布 · 点击 ＋ 添加节点')
  })
  $('#importFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0]
    if (f) void importBoardFile(f)
  })

  /* 媒体上传 */
  $('#mediaFiles').addEventListener('change', (e) => {
    const files = Array.from(e.target.files || [])
    const b = board()
    const rect = surfaceEl.getBoundingClientRect()
    let i = 0
    for (const f of files) {
      const point = [
        (rect.width / 2 - b.view.x) / b.view.zoom - 160 + i * 36,
        (rect.height / 2 - b.view.y) / b.view.zoom - 100 + i * 34,
      ]
      applyMediaFile(f, null, point)
      i++
    }
    e.target.value = ''
  })
  $('#nodeUpload').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0]
    const target = state.uploadTarget
    state.uploadTarget = null
    if (!f || !target) return
    if (target.nodeId) applyMediaFile(f, findNode(target.nodeId))
    else applyMediaFile(f, null, null)
    e.target.value = ''
  })
  $('#assetUpload').addEventListener('change', (e) => {
    for (const f of Array.from(e.target.files || [])) {
      const top = (f.type || '').split('/')[0]
      if (!['image', 'video', 'audio'].includes(top)) continue
      state.assets.push({
        name: f.name.replace(/\.[^.]+$/, ''),
        folder: '我的上传',
        kind: top === 'audio' ? 'audio' : top === 'video' ? 'video' : 'image',
        src: URL.createObjectURL(f),
        art: false,
      })
    }
    e.target.value = ''
    if (state.leftTab === 'assets') renderPanel()
    syncChrome()
    toast('已上传素材 · 仅保存在当前页面')
  })

  /* 窗口尺寸变化 */
  let resizeRaf = 0
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeRaf)
    resizeRaf = requestAnimationFrame(() => {
      if (!board()) return
      fit(false)
      if (state.leftOpen) setLeftWidth(leftPanelEl.offsetWidth)
      if (state.inspector) {
        syncRightVars()
        fit(false)
      }
      renderMinimap()
    })
  })

  Object.assign(app, { syncCmdStates })
})(window.OptisensusCanvas)
