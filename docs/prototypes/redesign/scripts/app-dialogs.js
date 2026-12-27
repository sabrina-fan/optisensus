;(function (app) {
  'use strict'

  const { dialogEl, esc, MOD, state, $, toast, renderAssistant, board, renderAll, emptyBoard, switchBoard } =
    app

  /* ─────────────── 对话框 ─────────────── */

  function openDialog({ label, title, html, actions, onOpen }) {
    return new Promise((resolve) => {
      dialogEl.returnValue = ''
      dialogEl.setAttribute('aria-label', label || title)
      dialogEl.innerHTML =
        `<div class="dialog-inner"><h2>${esc(title)}</h2>${html}<div class="dialog-actions">` +
        actions
          .map(
            (a) =>
              `<button type="button" class="btn ${a.cls || ''}" data-dialog="${esc(a.value)}" aria-label="${esc(a.label)}">${esc(a.label)}</button>`,
          )
          .join('') +
        `</div></div>`
      const onBackdrop = (e) => {
        if (e.target === dialogEl) dialogEl.close('cancel')
      }
      dialogEl.addEventListener('click', onBackdrop)
      dialogEl.addEventListener(
        'close',
        () => {
          dialogEl.removeEventListener('click', onBackdrop)
          resolve(dialogEl.returnValue || 'cancel')
        },
        { once: true },
      )
      dialogEl.querySelectorAll('[data-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => dialogEl.close(btn.dataset.dialog))
      })
      dialogEl.showModal()
      if (onOpen) onOpen(dialogEl)
    })
  }

  function openShortcuts() {
    const rows = [
      ['拖动标题移动节点', '拖'],
      ['滚轮缩放（以指针为中心）', '滚轮'],
      ['多选节点', 'Shift'],
      ['平移画布', '空格'],
      ['暂停吸附', 'Alt'],
      ['创建组 / 取消分组', MOD + 'G'],
      ['复制 / 粘贴', MOD + 'C / V'],
      ['撤销 / 重做', MOD + 'Z'],
      ['删除选中节点', 'Del'],
      ['更多节点操作', '右键'],
    ]
    void openDialog({
      label: '快捷键',
      title: '快捷键',
      html: `<ul class="shortcut-list">${rows.map(([a, b]) => `<li><span>${esc(a)}</span><kbd>${esc(b)}</kbd></li>`).join('')}</ul>`,
      actions: [{ label: '关闭', value: 'close', cls: 'primary' }],
      onOpen: (d) => d.querySelector('[data-dialog]').focus(),
    })
  }

  function openGrantDialog() {
    const names = ['创建文本节点', '创建图片节点', '创建视频节点']
    void openDialog({
      label: 'MCP 授权',
      title: 'MCP 授权',
      html:
        `<p>仅当前画布 · 本次浏览器会话 · 离线模拟</p>` +
        names
          .map(
            (n, i) =>
              `<label class="check"><input type="checkbox" id="grant${i}" ${state.grant[i] ? 'checked' : ''}> ${n}</label>`,
          )
          .join(''),
      actions: [
        { label: '取消', value: 'cancel', cls: 'ghost' },
        { label: '保存授权', value: 'ok', cls: 'primary' },
      ],
      onOpen: (d) => d.querySelector('input')?.focus(),
    }).then((res) => {
      if (res !== 'ok') return
      state.grant = names.map((_, i) => !!$('#grant' + i) && $('#grant' + i).checked)
      const n = state.grant.filter(Boolean).length
      if (n) toast(`已授权 ${n} 项工具 · 本次会话`)
      if (state.inspector && state.inspector.mode === 'assistant') renderAssistant()
    })
  }

  function renameBoardDialog() {
    const b = board()
    void openDialog({
      label: '重命名画布',
      title: '重命名画布',
      html: `<label class="dialog-field">画布名称<input id="dialogInput" type="text" aria-label="画布名称" maxlength="40" value="${esc(b.name)}" /></label>`,
      actions: [
        { label: '取消', value: 'cancel', cls: 'ghost' },
        { label: '保存', value: 'ok', cls: 'primary' },
      ],
      onOpen: (d) => {
        const input = d.querySelector('#dialogInput')
        input.focus()
        input.select()
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            dialogEl.close('ok')
          }
        })
      },
    }).then((res) => {
      if (res !== 'ok') return
      const v = ($('#dialogInput')?.value || '').trim()
      if (v) b.name = v.slice(0, 40)
      renderAll()
      toast('已重命名画布')
    })
  }

  function deleteBoardDialog() {
    const b = board()
    void openDialog({
      label: '删除画布',
      title: '删除此画布',
      html: `<p>将移除「${esc(b.name)}」及其 ${b.nodes.length} 个节点、${b.edges.length} 条连线。此操作仅作用于当前页面。</p>`,
      actions: [
        { label: '取消', value: 'cancel', cls: 'ghost' },
        { label: '确认删除', value: 'ok', cls: 'danger' },
      ],
    }).then((res) => {
      if (res !== 'ok') return
      const idx = state.boards.findIndex((x) => x.id === b.id)
      state.boards.splice(idx, 1)
      if (!state.boards.length) state.boards.push(emptyBoard('未命名画布'))
      const next = state.boards[Math.min(idx, state.boards.length - 1)]
      switchBoard(next.id, { silent: true })
      toast('已删除画布')
    })
  }

  Object.assign(app, { openGrantDialog, openDialog, renameBoardDialog, deleteBoardDialog, openShortcuts })
})(window.OptisensusCanvas)
