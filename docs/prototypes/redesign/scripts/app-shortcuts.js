;(function (app) {
  'use strict'

  const {
    popupEl,
    closeMenu,
    dialogEl,
    hideTip,
    state,
    removeTempWire,
    $$,
    cancelLink,
    closeInspector,
    board,
    hint,
    DEFAULT_HINT,
    renderAll,
    renderSelection,
    openPalette,
    duplicate,
    paste,
    group,
    redo,
    undo,
    removeSelection,
    showTip,
  } = app

  /* ─────────────── 键盘 ─────────────── */

  function escapeCanvas() {
    if (!popupEl.hidden) {
      closeMenu(true)
      return
    }
    if (dialogEl.open) return
    hideTip()
    if (state.drag?.kind === 'link-drag') {
      state.drag = null
      removeTempWire()
      $$('.link-target').forEach((el) => el.classList.remove('link-target'))
    }
    state.filter = ''
    cancelLink(false)
    if (state.inspector) closeInspector()
    state.boxMode = false
    if (board() && board().selection.length) {
      board().selection = []
    }
    hint(DEFAULT_HINT)
    renderAll()
  }

  function editingField(target) {
    return target.closest && target.closest('input, textarea, select, [contenteditable]')
  }

  function isSpace(e) {
    return e.key === ' ' || e.code === 'Space'
  }

  function holdSpace(e) {
    e.preventDefault()
    if (
      document.activeElement &&
      document.activeElement !== document.body &&
      document.activeElement.matches('button')
    ) {
      document.activeElement.blur()
    }
    state.space = true
  }

  function selectAll() {
    const b = board()
    b.selection = b.nodes.map((n) => n.id)
    renderSelection()
  }

  const commands = new Map([
    ['k', openPalette],
    ['a', selectAll],
    ['c', duplicate],
    [
      'v',
      () => {
        if (state.clipboard) paste()
      },
    ],
    ['g', (shift) => group(shift)],
    ['z', (shift) => (shift ? redo() : undo())],
    ['y', redo],
  ])
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return escapeCanvas()
    if (editingField(e.target)) return
    if (e.isComposing) return
    const k = e.key.toLowerCase()
    const mod = e.ctrlKey || e.metaKey
    if (isSpace(e)) {
      return holdSpace(e)
    }
    if (k === 'delete' || k === 'backspace') {
      e.preventDefault()
      removeSelection()
      return
    }
    if (!mod) return
    const command = commands.get(k)
    if (!command) return
    e.preventDefault()
    command(e.shiftKey)
  })

  document.addEventListener('keyup', (e) => {
    if (isSpace(e)) {
      e.preventDefault()
      state.space = false
    }
  })
  window.addEventListener('blur', () => {
    state.space = false
  })

  /* 全局点击：关闭菜单、触发 data-* 动作 */
  document.addEventListener('pointerdown', (e) => {
    if (!popupEl.hidden && !e.target.closest('#popup')) closeMenu(false)
    if (state.tipTarget && !e.target.closest('[data-tip]')) hideTip()
  })

  popupEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-menu-index]')
    if (!btn) return
    const m = state.menu
    if (!m) return
    const item = m.items[Number(btn.dataset.menuIndex)]
    closeMenu(false)
    if (item && item.action) item.action()
  })

  popupEl.addEventListener('keydown', (e) => {
    const items = $$('[role="menuitem"]', popupEl)
    if (!items.length) return
    const idx = items.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      items[(idx + 1 + items.length) % items.length].focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      items[(idx - 1 + items.length) % items.length].focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      items[0].focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      items[items.length - 1].focus()
    } else if (e.key === 'Tab') {
      closeMenu(false)
    }
  })

  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]')
    if (el) showTip(el)
  })
  document.addEventListener('pointerout', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]')
    if (el && !el.contains(e.relatedTarget)) hideTip()
  })
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]')
    if (el) showTip(el)
    else if (state.tipTarget) hideTip()
  })
  document.addEventListener('focusout', () => hideTip())
})(window.OptisensusCanvas)
