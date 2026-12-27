;(function (app) {
  'use strict'

  const {
    popupEl,
    esc,
    state,
    clamp,
    CREATE_ORDER,
    KINDS,
    addNode,
    $,
    takeShot,
    REPLACE_LABEL,
    pickUpload,
    saveAsset,
    separateAudio,
    runImageTool,
    openInspector,
    downloadNode,
    board,
    MOD,
    duplicate,
    paste,
    findFreeSpotFrom,
    group,
    removeSelection,
    surfaceEl,
    openLeft,
    openUndoAssistant,
    openLibrary,
    fit,
    toggleTheme,
    dialogEl,
    toast,
  } = app

  /* ─────────────── 菜单 ─────────────── */

  function openMenu(items, x, y, trigger) {
    closeMenu(false)
    let actionIndex = -1
    popupEl.innerHTML = items
      .map((it) => {
        if (it.separator) return '<hr role="separator" />'
        if (it.heading) return `<div class="menu-label" role="presentation">${esc(it.heading)}</div>`
        actionIndex++
        const tone = it.tone ? ` data-type="${it.tone}"` : ''
        return (
          `<button type="button" class="menu-item${it.danger ? ' danger' : ''}" role="menuitem"${tone} data-menu-index="${actionIndex}">` +
          `<span class="menu-ico${it.tone ? '' : ' plain'}" aria-hidden="true"><svg><use href="#${it.icon || 'i-plus'}"/></svg></span>` +
          `<span>${esc(it.label)}</span>${it.shortcut ? `<kbd aria-hidden="true">${esc(it.shortcut)}</kbd>` : ''}</button>`
        )
      })
      .join('')
    popupEl.hidden = false
    popupEl.tabIndex = -1
    state.menu = {
      items: items.filter((i) => !i.separator && !i.heading),
      trigger: trigger || null,
      returnFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    }
    if (trigger) trigger.setAttribute('aria-expanded', 'true')
    const r = popupEl.getBoundingClientRect()
    popupEl.style.left = clamp(x, 8, window.innerWidth - r.width - 8) + 'px'
    popupEl.style.top = clamp(y, 8, window.innerHeight - r.height - 8) + 'px'
    popupEl.focus({ preventScroll: true })
  }

  function closeMenu(returnFocus) {
    if (popupEl.hidden) return
    popupEl.hidden = true
    popupEl.innerHTML = ''
    const m = state.menu
    state.menu = null
    if (m && m.trigger) m.trigger.setAttribute('aria-expanded', 'false')
    if (returnFocus && m && m.returnFocus && document.contains(m.returnFocus))
      m.returnFocus.focus({ preventScroll: true })
  }

  function openCreateMenu(x, y, trigger, point) {
    const items = [{ heading: '新建节点' }]
    for (const k of CREATE_ORDER) {
      items.push({
        label: '新建' + KINDS[k].label,
        icon: KINDS[k].icon,
        tone: KINDS[k].category,
        action: () => {
          addNode(k, {}, null, point || null)
        },
      })
    }
    items.push({ separator: true })
    items.push({
      label: '上传素材',
      icon: 'i-upload',
      action: () => {
        $('#mediaFiles').value = ''
        $('#mediaFiles').click()
      },
    })
    if (x == null || y == null) {
      const r = trigger.getBoundingClientRect()
      if (trigger.closest('.tool-rail') && window.innerWidth > 640) {
        x = r.right + 10
        y = r.top - 6
      } else {
        x = r.left
        y = r.bottom + 8
      }
    }
    openMenu(items, x, y, trigger)
  }

  function appendMediaActions(items, node) {
    const k = node.kind
    if (k === 'video') {
      items.push({ separator: true })
      for (const label of ['截取首帧', '截取当前帧', '截取尾帧'])
        items.push({ label, icon: 'i-frame', action: () => takeShot(node, label) })
    }
    if (['image', 'video', 'audio', 'panorama'].includes(k)) {
      items.push({ separator: true })
      items.push({
        label: '替换' + (REPLACE_LABEL[k] || KINDS[k].label),
        icon: 'i-upload',
        action: () => pickUpload(node, true),
      })
      items.push({ label: '存素材', icon: 'i-save', action: () => saveAsset(node) })
      if (k === 'video') items.push({ label: '分离音频', icon: 'i-music', action: () => separateAudio(node) })
      if (k === 'image' || k === 'panorama') {
        items.push({ label: '裁剪', icon: 'i-crop', action: () => runImageTool(node, 'crop') })
        items.push({ label: '蒙版编辑', icon: 'i-brush', action: () => runImageTool(node, 'mask') })
        items.push({ label: '切图', icon: 'i-grid', action: () => runImageTool(node, 'split') })
        items.push({ label: '放大', icon: 'i-maximize', action: () => runImageTool(node, 'upscale') })
        items.push({ label: '反推提示词', icon: 'i-wand', action: () => runImageTool(node, 'prompt') })
      } else {
        items.push({
          label: '裁剪',
          icon: 'i-scissors',
          action: () => openInspector('trim', { nodeId: node.id }),
        })
      }
      items.push({ label: '下载', icon: 'i-download', action: () => downloadNode(node) })
    }
  }
  function openNodeMenu(node, x, y, trigger) {
    const b = board()
    const items = []
    items.push({ label: '复制', icon: 'i-copy', shortcut: MOD + 'C', action: duplicate })
    items.push({
      label: '复制并粘贴',
      icon: 'i-clipboard',
      action: () => {
        duplicate()
        paste()
      },
    })
    items.push({
      label: '复制生成配置',
      icon: 'i-config',
      tone: 'text',
      action: () =>
        addNode(
          'config',
          { name: '生成配置' },
          node.id,
          findFreeSpotFrom(node.x + (node.w || 324) + 48, node.y, 324, 150),
        ),
    })
    if (b.selection.length > 1) {
      items.push({ separator: true })
      items.push({ label: '创建组', icon: 'i-group', shortcut: MOD + 'G', action: () => group(false) })
      items.push({ label: '取消分组', icon: 'i-group', shortcut: MOD + '⇧G', action: () => group(true) })
    }
    appendMediaActions(items, node)
    items.push({ separator: true })
    items.push({ label: '信息', icon: 'i-info', action: () => openInspector('info', { nodeId: node.id }) })
    items.push({ label: '删除', icon: 'i-trash', danger: true, shortcut: 'Del', action: removeSelection })
    openMenu(items, x, y, trigger)
  }

  function openEditSelectedMenu() {
    const b = board()
    const first = b.nodes.find((n) => b.selection.includes(n.id))
    if (!first) {
      const r = surfaceEl.getBoundingClientRect()
      openCreateMenu(r.left + r.width / 2 - 90, r.top + r.height / 2 - 140, null, null)
      return
    }
    const el = state.nodeEls.get(first.id)
    const r = el ? el.getBoundingClientRect() : { left: surfaceEl.clientWidth / 2, bottom: 140 }
    openNodeMenu(first, r.left + 24, r.bottom + 6, null)
  }

  function openBoardMenu(trigger) {
    const r = trigger.getBoundingClientRect()
    openMenu(
      [
        { label: '重命名', icon: 'i-text', action: app.renameBoardDialog },
        { label: '导出画布', icon: 'i-download', action: app.exportBoardJson },
        { label: '导出完整 ZIP', icon: 'i-file-plus', action: app.exportBoardZip },
        { separator: true },
        { label: '删除此画布', icon: 'i-trash', danger: true, action: app.deleteBoardDialog },
      ],
      r.left,
      r.bottom + 6,
      trigger,
    )
  }

  function openMoreToolsMenu(trigger) {
    const r = trigger.getBoundingClientRect()
    openMenu(
      [
        { heading: '画布工具' },
        { label: '画布元素', icon: 'i-nodes', action: () => openLeft('elements') },
        { label: '摄像机与全景', icon: 'i-camera', action: openCamera },
        { label: '导演台', icon: 'i-clapper', action: () => openInspector('director') },
        { label: '画布助手', icon: 'i-sparkles', action: openAssistant },
        { separator: true },
        { label: '资产', icon: 'i-assets', action: () => openLeft('assets') },
        { label: '提示词库', icon: 'i-prompt', action: () => openLeft('prompts') },
        { label: '快捷键', icon: 'i-keyboard', action: app.openShortcuts },
        ...(state.assistant.created
          ? [{ label: '撤销助手创作', icon: 'i-rotate-ccw', action: openUndoAssistant }]
          : []),
      ],
      r.right - 200,
      r.bottom + 6,
      trigger,
    )
  }
  /* 功能导航（命令面板） */
  function openPalette() {
    const entries = [
      ...CREATE_ORDER.map((k) => ({
        label: '新建' + KINDS[k].label + '节点',
        icon: KINDS[k].icon,
        run: () => addNode(k),
      })),
      { label: '打开画布库', icon: 'i-layers', run: openLibrary },
      { label: '画布元素面板', icon: 'i-nodes', run: () => openLeft('elements') },
      { label: '资产面板', icon: 'i-assets', run: () => openLeft('assets') },
      { label: '提示词面板', icon: 'i-prompt', run: () => openLeft('prompts') },
      { label: '摄像机与全景', icon: 'i-camera', run: openCamera },
      { label: '画布助手', icon: 'i-sparkles', run: openAssistant },
      { label: '适应窗口', icon: 'i-fit', run: () => fit(true) },
      { label: '切换主题', icon: 'i-moon', run: toggleTheme },
      { label: '快捷键', icon: 'i-keyboard', run: app.openShortcuts },
      { label: '前往工作空间', icon: 'i-layers', run: () => (location.href = 'workspace.html#home') },
      { label: '前往 CY·Studio', icon: 'i-play', run: () => (location.href = 'cy.html#home') },
      { label: '前往即梦工作台', icon: 'i-sparkles', run: () => (location.href = 'jm.html') },
    ]
    void app.openDialog({
      label: '功能导航',
      title: '功能导航',
      html:
        `<input type="search" class="palette-input" id="paletteSearch" aria-label="搜索功能" placeholder="搜索画布功能，如新建、助手、全景…" />` +
        `<div class="palette-list" id="paletteList" role="list">${entries
          .map(
            (e, i) =>
              `<button type="button" class="palette-item" data-palette="${i}"><span class="menu-ico" aria-hidden="true"><svg><use href="#${e.icon}"/></svg></span><span>${esc(e.label)}</span></button>`,
          )
          .join('')}</div>` +
        `<p>画布与本地工作台之间可直接跳转；跨页仅通过当前标签页传递示例数据。</p>`,
      actions: [{ label: '关闭', value: 'close', cls: 'ghost' }],
      onOpen: (d) => {
        const input = d.querySelector('#paletteSearch')
        const list = d.querySelector('#paletteList')
        input.focus()
        input.addEventListener('input', () => {
          const q = input.value.trim().toLowerCase()
          Array.from(list.children).forEach((btn, i) => {
            btn.hidden = q && !entries[i].label.toLowerCase().includes(q)
          })
        })
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            const first = Array.from(list.children).find((b) => !b.hidden)
            if (first) first.click()
          }
        })
        list.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-palette]')
          if (!btn) return
          const entry = entries[Number(btn.dataset.palette)]
          dialogEl.close('pick')
          setTimeout(() => entry.run(), 0)
        })
      },
    })
  }

  /* ─────────────── 相机 / 助手入口 ─────────────── */

  function openCamera() {
    const b = board()
    if (!b.nodes.length) {
      toast('请先添加节点')
      return
    }
    const target = b.nodes.find((n) => b.selection.includes(n.id)) || b.nodes[0]
    openInspector('camera', { nodeId: target.id })
  }

  function openAssistant() {
    state.assistant.step = 1
    openInspector('assistant')
  }

  Object.assign(app, {
    closeMenu,
    openAssistant,
    openCamera,
    openNodeMenu,
    openCreateMenu,
    openPalette,
    openBoardMenu,
    openMoreToolsMenu,
    openEditSelectedMenu,
  })
})(window.OptisensusCanvas)
