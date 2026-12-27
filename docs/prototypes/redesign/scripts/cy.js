/* Optisensus · CY·Studio：创作工作台 / 工程剪辑 / 代码动画 / 图书剪辑 / 取帧批注 */
;(function () {
  'use strict'
  const { ico, $, $$, sheet, artBox } = OS
  const { POS, cyTop, wireTop, openCut, state, stopPlayer, view } = CyStudio

  /* ─────────────── 首页 ─────────────── */

  function homePage() {
    const mods = [
      ['工程剪辑', 'clapper', 'edit', 'cy-0', 0, '镜头、字幕与成片导出'],
      ['代码动画', 'code', 'video', 'cy-1', 1, '口播配对、排版与样片'],
      ['图书剪辑', 'book', 'text', 'cy-2', 2, '书架、配音与批量出片'],
    ]
    return (
      `<section class="cy-cover">` +
      `<div class="cy-cover-glow" aria-hidden="true"></div>` +
      `<header class="cy-cover-head">` +
      `<div><span class="overline">CY · Studio — 创作工作台</span><h1>把素材，<em>剪成</em>作品。</h1></div>` +
      `<div class="cy-cover-tools"><button type="button" class="cy-ghost" id="finishedBtn">历史成片</button><button type="button" class="cy-ghost" id="tasksBtn">任务记录</button></div>` +
      `</header>` +
      `<div class="cy-cover-body">` +
      `<a class="cy-reel" href="#cy-edit"><span class="cy-reel-art" aria-hidden="true"></span>` +
      `<span class="cy-reel-meta"><span class="overline">最近工程 · 01</span><b>沙丘之上</b><small>工程剪辑　·　00:05　·　16:9</small></span>` +
      `<span class="cy-reel-cta">继续剪辑 <span aria-hidden="true">→</span></span></a>` +
      `<nav class="cy-mods" aria-label="创作模块">` +
      mods
        .map(
          ([name, icon, tone, hash, i, desc]) =>
            `<a class="cy-mod" href="#${hash}" style="--tone:var(--tone-${tone});--i:${i}">` +
            `<span class="cy-mod-no">0${i + 1}</span>` +
            `<span class="cy-mod-art" style="background-position:${POS[i]}" aria-hidden="true"></span>` +
            `<span class="cy-mod-text"><b>${name}</b><small>${desc}</small></span>` +
            `<span class="cy-mod-ico">${ico(icon)}</span>` +
            `<span class="cy-mod-go" aria-hidden="true">↗</span></a>`,
        )
        .join('') +
      `</nav>` +
      `</div>` +
      `</section>`
    )
  }

  function wireHome() {
    $('#finishedBtn').addEventListener('click', () => CyStudio.history.historyPanel(true))
    $('#tasksBtn').addEventListener('click', () => CyStudio.history.historyPanel(false))
  }

  /* ─────────────── 选择工程分类 ─────────────── */

  function chooseProjectPage() {
    return (
      `<section class="cy-page">` +
      cyTop('工程剪辑') +
      `<div class="cy-gates">` +
      [['代码动画工程', 0, 'clapper', 'video'], ['图书工程', 1, 'book', 'text']]
        .map(
          ([name, i, icon, tone]) =>
            `<button type="button" class="cy-gate" data-cut="${i}" style="--i:${i};--tone:var(--tone-${tone})">` +
            `<span class="cy-gate-art art" style="background-position:${POS[i]}" aria-hidden="true"></span>` +
            `<span class="cy-gate-num" aria-hidden="true">0${i + 1}</span>` +
            `<span class="cy-gate-copy"><span class="cy-gate-ico">${ico(icon)}</span><b>${name}</b><small>进入剪辑台 →</small></span></button>`,
        )
        .join('') +
      `</div></section>`
    )
  }

  function wireChoose() {
    wireTop()
    $$('[data-cut]').forEach((b) => b.addEventListener('click', () => openCut(Number(b.dataset.cut))))
  }

  /* ─────────────── 渲染 ─────────────── */

  const ROUTES = {
    home: [homePage, wireHome],
    'cy-0': [chooseProjectPage, wireChoose],
    'cy-1': [CyStudio.code.codePage, CyStudio.code.wireCode],
    'cy-2': [CyStudio.books.bookshelfPage, CyStudio.books.wireBookshelf],
    'cy-book': [CyStudio.books.bookPage, CyStudio.books.wireBook],
    'cy-edit': [CyStudio.desk.editDeskPage, CyStudio.desk.wireEditDesk],
  }

  function approveLayout() {
    sheet({
      title: '截图与样片审批',
      overline: 'Approve',
      html: artBox('审批流程示例') + `<div class="row" style="margin-top:10px"><button type="button" class="btn" id="viewLayoutBtn">查看排版</button></div>`,
      onOpen(dlg) {
        $('#viewLayoutBtn', dlg).addEventListener('click', () => {
          sheet({ title: '样例排版', html: artBox('截图预览') + `<div class="row" style="margin-top:10px"><button type="button" class="btn primary" id="pickLayout">选择样例排版</button></div>`, onOpen(d2) { $('#pickLayout', d2).addEventListener('click', () => { CyStudio.code.codeJob().step = 1; d2.close(); if (location.hash === '#cy-1') render(); else location.hash = 'cy-1' }) } })
        })
      },
    })
  }

  function openBookResult(mode) {
    state.bookMode = mode
    render()
    CyStudio.batch.bookResult()
  }

  const actions = new Map([
    ['localMedia', CyStudio.media.localMedia],
    ['history', CyStudio.history.historyPanel],
    ['deliver', CyStudio.history.deliver],
    ['pairing', () => CyStudio.reference.pairing(false)],
    ['reference', CyStudio.reference.referencePanel],
    ['approve', approveLayout],
    ['styles', CyStudio.media.stylesPanel],
    ['proofread', CyStudio.reference.proofread],
    ['soundMix', CyStudio.media.soundMix],
    ['book0', () => openBookResult(0)],
    ['book1', () => openBookResult(1)],
  ])

  function render() {
    let k = location.hash.slice(1) || 'home'
    if (k !== 'cy-frame' && !ROUTES[k]) k = 'home'
    stopPlayer()
    CyStudio.frame.stopFramePlay()
    document.body.classList.toggle('locked', k === 'cy-frame')
    document.body.classList.toggle('frame-mode', k === 'cy-frame')
    OS.mountTopbar('cy')
    OS.closeSheet()
    if (k === 'cy-frame') {
      CyStudio.frame.buildFrame()
      return
    }
    const [build, wire] = ROUTES[k]
    view.innerHTML = build()
    wire()
    const action = OS.takeAction('cy')
    if (action) actions.get(action)?.()
  }

  CyStudio.render = render
  window.addEventListener('hashchange', () => {
    render()
  })
  render()
})()
