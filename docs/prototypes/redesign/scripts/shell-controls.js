/* 工作台共用的 DOM、对话框与表单控件。 */
window.OptisensusShellControls = (function () {
  'use strict'

  const $ = (sel, root) => (root || document).querySelector(sel)
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel))
  const esc = (v) =>
    String(v == null ? '' : v)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  const ico = (name, cls) => `<svg class="${cls || 'ico'}" aria-hidden="true"><use href="#i-${name}"/></svg>`

  /* ─────────────── 提示 ─────────────── */

  let toastEl = null
  let toastTimer = 0
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div')
      toastEl.className = 'toast'
      toastEl.id = 'toast'
      toastEl.setAttribute('role', 'status')
      toastEl.setAttribute('aria-live', 'polite')
      document.body.append(toastEl)
    }
    toastEl.textContent = msg
    toastEl.classList.add('show')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400)
  }

  /* ─────────────── 抽屉与弹窗 ─────────────── */

  let sheetEl = null
  function ensureSheet() {
    if (sheetEl) return sheetEl
    sheetEl = document.createElement('dialog')
    sheetEl.className = 'sheet'
    sheetEl.id = 'osSheet'
    sheetEl.setAttribute('aria-labelledby', 'osSheetTitle')
    sheetEl.addEventListener('click', (e) => {
      if (e.target === sheetEl) sheetEl.close()
    })
    document.body.append(sheetEl)
    return sheetEl
  }

  function sheet(opts) {
    const dlg = ensureSheet()
    const o = typeof opts === 'string' ? { title: opts, html: arguments[1] || '' } : opts
    dlg.innerHTML =
      `<div class="sheet-head"><div class="titles"><span class="overline">${esc(o.overline || 'Details')}</span><h2 id="osSheetTitle">${esc(o.title || '')}</h2></div>` +
      `<button type="button" class="icon-btn" data-sheet-close aria-label="关闭">${ico('close')}</button></div>` +
      `<div class="sheet-body">${o.html || ''}</div>` +
      (o.foot ? `<div class="sheet-foot">${o.foot}</div>` : '')
    $('[data-sheet-close]', dlg).addEventListener('click', () => dlg.close())
    if (!dlg.open) dlg.showModal()
    dlg.scrollTop = 0
    if (typeof o.onOpen === 'function') o.onOpen(dlg)
    return dlg
  }

  function closeSheet() {
    if (sheetEl && sheetEl.open) sheetEl.close()
  }

  let popEl = null
  function ensurePop() {
    if (popEl) return popEl
    popEl = document.createElement('dialog')
    popEl.className = 'pop'
    popEl.id = 'osPop'
    popEl.setAttribute('aria-labelledby', 'osPopTitle')
    popEl.addEventListener('click', (e) => {
      if (e.target === popEl) popEl.close()
    })
    document.body.append(popEl)
    return popEl
  }

  function pop(opts) {
    const dlg = ensurePop()
    const o = typeof opts === 'string' ? { title: opts, html: arguments[1] || '' } : opts
    dlg.innerHTML =
      `<div class="pop-head"><h2 id="osPopTitle">${esc(o.title || '')}</h2><button type="button" class="icon-btn" data-pop-close aria-label="关闭">${ico('close')}</button></div>` +
      `<div class="pop-body">${o.html || ''}</div>`
    $('[data-pop-close]', dlg).addEventListener('click', () => dlg.close())
    if (!dlg.open) dlg.showModal()
    if (typeof o.onOpen === 'function') o.onOpen(dlg)
    return dlg
  }

  function info(title, text) {
    pop({ title, html: `<p class="lead" style="white-space:pre-wrap;margin:0">${esc(text)}</p>` })
  }

  function report(msg) {
    const body = sheetEl && sheetEl.open ? $('.sheet-body', sheetEl) : null
    if (!body) {
      toast(msg)
      return
    }
    let el = $('#formError', body)
    if (!el) {
      el = document.createElement('p')
      el.id = 'formError'
      el.className = 'form-error'
      el.setAttribute('role', 'alert')
      body.prepend(el)
    }
    el.textContent = msg
    el.scrollIntoView({ block: 'nearest' })
  }

  /* ─────────────── 通用片段 ─────────────── */

  function waves() {
    const bars = []
    for (let i = 0; i < 55; i++) {
      const h = 10 + 80 * Math.abs(Math.sin(i * 2.3) * Math.cos(i * 0.24))
      bars.push(`<i style="height:${h.toFixed(1)}%"></i>`)
    }
    return `<div class="waves" aria-hidden="true">${bars.join('')}</div>`
  }

  function artBox(label, pos, filter) {
    const p = pos || '50% 55%'
    const f = filter ? `filter:${filter};` : ''
    return `<div class="art" style="background-position:${p};${f}">${label ? `<span>${esc(label)}</span>` : ''}</div>`
  }

  function filePick(title, accept, extra) {
    return (
      `<label class="file-drop"><b>＋　${esc(title)}</b>` +
      `<input type="file" accept="${esc(accept || '')}"${extra || ''}>` +
      `<small>选择文件 · 仅本机读取，不上传</small></label>`
    )
  }

  function pick(label, choices, id, value) {
    return (
      `<label class="field"><span>${esc(label)}</span><select${id ? ` id="${esc(id)}"` : ''}>` +
      choices.map((x) => `<option${x === value ? ' selected' : ''}>${esc(x)}</option>`).join('') +
      `</select></label>`
    )
  }

  function input(label, value, id, type) {
    return (
      `<label class="field"><span>${esc(label)}</span><input type="${esc(type || 'text')}"${id ? ` id="${esc(id)}"` : ''} value="${esc(value || '')}"></label>`
    )
  }

  function note(text, id, label) {
    return `<label class="field"><span class="sr-only">${esc(label || '编辑内容')}</span><textarea${id ? ` id="${esc(id)}"` : ''} aria-label="${esc(label || '编辑内容')}">${esc(text || '')}</textarea></label>`
  }

  function checkBox(title, id, checked) {
    return `<label class="check"><input type="checkbox"${id ? ` id="${esc(id)}"` : ''}${checked ? ' checked' : ''}> ${esc(title)}</label>`
  }

  function syncRange(el) {
    if (!el || el.type !== 'range') return
    const min = Number(el.min || 0)
    const max = Number(el.max || 100)
    const val = Number(el.value)
    const p = max > min ? ((val - min) / (max - min)) * 100 : 0
    el.style.setProperty('--p', p.toFixed(1) + '%')
  }

  document.addEventListener('input', (e) => {
    if (e.target && e.target.matches && e.target.matches('input[type="range"]')) syncRange(e.target)
  })

  return {
    $,
    $$,
    esc,
    ico,
    toast,
    sheet,
    closeSheet,
    pop,
    info,
    report,
    waves,
    artBox,
    filePick,
    pick,
    input,
    note,
    checkBox,
    syncRange,
  }
})()
