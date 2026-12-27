CyStudio.books = (function () {
  'use strict'
  const { $, esc, $$, sheet, filePick, input, report, checkBox, pick, artBox } = OS
  const { state, keepEditData, cyTop, POS, wireTop, uid } = CyStudio

  /* ─────────────── 图书 ─────────────── */

  function bookData() {
    if (!state.books[state.activeBook]) {
      state.books[state.activeBook] = { text: '风过沙丘，黄昏里留下细长的影子。', marks: [], turns: {}, cover: 1, pages: 3, styles: [] }
    }
    return state.books[state.activeBook]
  }

  function bookFingerprint(b) {
    return JSON.stringify([b.text, b.layout, b.mode, b.styles, b.reference, b.marks, b.turns, b.cover, b.mix, b.proof])
  }

  function saveBook() {
    const el = $('#bookCopy')
    if (el) {
      const b = bookData()
      b.text = el.value
      if (b.approved !== bookFingerprint(b)) b.approved = null
    }
    keepEditData()
  }

  function bookshelfPage() {
    return (
      `<section class="cy-page">` +
      cyTop('图书剪辑', `<button type="button" class="cy-btn-primary" id="addPdfBtn">＋ 导入 PDF</button>`) +
      `<div class="cy-shelf-head"><span class="overline">Bookshelf</span><h2>选择要制作的书</h2><small>${state.titles.length} 本样书</small></div>` +
      `<div class="cy-books">` +
      state.titles
        .map(
          (n, i) =>
            `<button type="button" class="cy-book" data-book="${i}" style="--i:${i}">` +
            `<span class="cy-book-cover" style="background-position:${POS[i % POS.length]};filter:hue-rotate(${i * 76}deg)" aria-hidden="true"><span class="cy-book-ribbon"></span></span>` +
            `<span class="cy-book-meta"><b>${esc(n)}</b><small>${(state.books[state.bookIds[i]]?.pages || 3)} 页 · 样书</small></span></button>`,
        )
        .join('') +
      `</div></section>`
    )
  }

  function wireBookshelf() {
    wireTop()
    $('#addPdfBtn').addEventListener('click', addPdf)
    $$('[data-book]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.book)
        state.bookTitle = state.titles[i]
        state.activeBook = state.bookIds[i]
        state.batchFiles = []
        state.jobIndex = -1
        keepEditData()
        if (location.hash === '#cy-book') CyStudio.render()
        else location.hash = 'cy-book'
      }),
    )
  }

  function pdfPageCount(source) {
    return (source.match(/\/Type\s*\/Page\b/g) || []).length || Number((source.match(/\/Count\s+(\d+)/) || [])[1]) || 1
  }

  function addPdf() {
    sheet({
      title: '导入 PDF',
      overline: 'PDF',
      html: filePick('选择图书', '.pdf') + input('页数（无法识别时填写）', '', 'pageCount', 'number') + `<button type="button" class="btn primary" id="addPdfGo">加入书架</button>`,
      onOpen(dlg) {
        $('#addPdfGo', dlg).addEventListener('click', async () => {
          const file = $('input[type="file"]', dlg).files[0]
          if (!file) return report('请选择 PDF')
          const source = new TextDecoder('latin1').decode(await file.arrayBuffer())
          if (!source.startsWith('%PDF-')) return report('无法读取 PDF')
          const count = Number($('#pageCount', dlg).value) || pdfPageCount(source)
          if (!Number.isSafeInteger(count) || count < 1) return report('请核对页数')
          const id = uid()
          const title = file.name.slice(0, -4)
          state.titles.unshift(title)
          state.bookIds.unshift(id)
          state.activeBook = id
          state.bookTitle = title
          bookData().pages = count
          keepEditData()
          dlg.close()
          if (location.hash === '#cy-2') CyStudio.render()
          else location.hash = 'cy-2'
        })
      },
    })
  }

  function showPage(i) {
    const b = bookData()
    const pageNo = i == null ? b.cover : i
    if (!(pageNo >= 1 && pageNo <= b.pages)) return report('超出页码')
    sheet({
      title: '管理书页',
      overline: 'Pages',
      html:
        `<div class="art" style="display:grid;place-items:center;background-image:none;background:var(--os-color-surface-muted);aspect-ratio:auto;height:240px;transform:rotate(${b.turns[pageNo] || 0}deg)"><span style="position:static;background:transparent;color:var(--os-color-text)">第 ${pageNo} 页 · 样书</span></div>` +
        `<div class="row" style="margin:10px 0;justify-content:space-between"><button type="button" class="btn small" id="prevPage">上一页</button><span class="tag">${pageNo} / ${b.pages}</span><button type="button" class="btn small" id="nextPage">下一页</button></div>` +
        `<div class="row"><button type="button" class="btn small" id="rotatePage">旋转 90°</button><button type="button" class="btn small" id="setCover">${pageNo === b.cover ? '当前封面' : '设为封面'}</button></div>`,
      onOpen(dlg) {
        $('#prevPage', dlg).addEventListener('click', () => showPage(pageNo - 1))
        $('#nextPage', dlg).addEventListener('click', () => showPage(pageNo + 1))
        $('#rotatePage', dlg).addEventListener('click', () => {
          b.turns[pageNo] = ((b.turns[pageNo] || 0) + 90) % 360
          saveBook()
          showPage(pageNo)
        })
        $('#setCover', dlg).addEventListener('click', () => {
          b.cover = pageNo
          saveBook()
          showPage(pageNo)
        })
      },
    })
  }

  function switchBookMode(i) {
    saveBook()
    state.bookMode = i
    keepEditData()
    CyStudio.render()
  }

  function bookPage() {
    const b = bookData()
    return (
      `<section class="cy-page">` +
      cyTop('图书剪辑', `<a class="cy-ghost" href="#cy-2">换一本书</a>`) +
      `<div class="cy-book-head"><div><span class="overline">Manuscript</span><h2>${esc(state.bookTitle)}</h2></div><button type="button" class="cy-ghost" id="managePages">管理书页</button></div>` +
      `<div class="cy-book-bar"><div class="seg" role="radiogroup" aria-label="图书创作模式">${['一键出片', '批量出片', '分步确认'].map((n, i) => `<label><input type="radio" name="bookMode" value="${i}"${state.bookMode === i ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div><span class="cy-book-mode-note">${['单本快速成片', '多条配音批量', '逐步确认排版'][state.bookMode]}</span></div>` +
      `<div class="cy-book-grid">` +
      `<section class="cy-manuscript">` +
      `<div class="cy-panel-head"><span class="overline">Copy / 01</span><h2>文案配音</h2></div>` +
      filePick(state.bookMode === 1 ? '选择多条配音' : '选择配音', 'audio/*', state.bookMode === 1 ? 'multiple' : '') +
      (state.bookMode === 1
        ? `<div class="cy-chip-row" style="margin-bottom:10px"><button type="button" class="cy-mini" id="batchPair">批量配稿</button><button type="button" class="cy-mini" id="clearBatch">清空列表</button>${checkBox('自动加入工程', 'autoProject')}<span class="tag">${state.batchFiles.length ? state.batchFiles.length + ' 条' : '示例 · 2 条'}</span></div>`
        : '') +
      `<label class="field"><span>图书文案</span><textarea id="bookCopy" aria-label="图书文案">${esc(b.text)}</textarea></label>` +
      `<div class="cy-chip-row"><button type="button" class="cy-mini" id="importCopyBtn">导入文案</button><button type="button" class="cy-mini" id="clearCopy">清空文案</button><button type="button" class="cy-mini" id="proofreadBtn">原稿校对</button><button type="button" class="cy-mini" id="insertShotBtn">添加截图</button></div>` +
      `<div style="margin-top:12px">${pick('画面风格', ['智能匹配', '全库随机', '指定风格', '爆款延续', '自由创作'], 'styleBook', b.mode)}</div>` +
      `<div class="cy-style-row"><small id="styleChoice">${esc(b.styles.join(' → ') || '未选择风格')}</small><button type="button" class="cy-mini" id="stylesBtn">风格图鉴</button><button type="button" class="cy-mini" id="soundMixBtn">动作音效与配乐</button></div>` +
      `</section>` +
      `<section class="cy-proof">` +
      `<div class="cy-panel-head"><span class="overline">Proof / 02</span><h2>画面预览</h2></div>` +
      `<div class="cy-screen-frame">${artBox('图书示意')}<span class="cy-screen-glow" aria-hidden="true"></span></div>` +
      pick('版式', ['书页', '讲解', '画中画'], 'layoutBook', b.layout) +
      `<div class="cy-proof-status"><button type="button" class="cy-mini" id="reviewBookBtn">历史与审批</button><span class="tag ${b.approved === bookFingerprint(b) ? 'ok' : 'warn'}">${b.approved === bookFingerprint(b) ? '已通过' : '待审批'}</span></div>` +
      `<div class="row" id="batchTaskRow" style="margin-bottom:10px"></div>` +
      `<button type="button" class="cy-btn-primary wide" id="makeBtn">开始制作</button>` +
      `</section>` +
      `</div></section>`
    )
  }

  function wireBook() {
    wireTop()
    const b = bookData()
    $$('input[name="bookMode"]').forEach((r) => r.addEventListener('change', () => switchBookMode(Number(r.value))))
    $('#bookCopy').addEventListener('input', saveBook)
    const firstFile = $('#icMain, #view').querySelector('.file-drop input[type="file"]')
    if (firstFile && state.bookMode === 1)
      firstFile.addEventListener('change', () => {
        state.batchFiles = CyStudio.reference.matches([...firstFile.files])
        CyStudio.render()
      })
    const bp = $('#batchPair')
    if (bp) bp.addEventListener('click', () => CyStudio.reference.pairing(true))
    const cb = $('#clearBatch')
    if (cb)
      cb.addEventListener('click', () => {
        state.batchFiles = []
        CyStudio.render()
      })
    $('#importCopyBtn').addEventListener('click', CyStudio.reference.importCopy)
    $('#clearCopy').addEventListener('click', () => {
      $('#bookCopy').value = ''
      saveBook()
    })
    $('#proofreadBtn').addEventListener('click', CyStudio.reference.proofread)
    $('#insertShotBtn').addEventListener('click', CyStudio.media.insertShot)
    $('#styleBook').addEventListener('change', (e) => {
      b.mode = e.target.value
      b.approved = null
      saveBook()
    })
    $('#layoutBook').addEventListener('change', (e) => {
      b.layout = e.target.value
      b.approved = null
      saveBook()
    })
    $('#stylesBtn').addEventListener('click', CyStudio.media.stylesPanel)
    $('#soundMixBtn').addEventListener('click', CyStudio.media.soundMix)
    $('#managePages').addEventListener('click', () => showPage())
    $('#reviewBookBtn').addEventListener('click', CyStudio.batch.reviewBook)
    $('#makeBtn').addEventListener('click', CyStudio.batch.bookResult)
    $('#batchTaskRow').innerHTML = saveBatchTask()
    $('#batchTaskRow [data-batch-view]')?.addEventListener('click', CyStudio.batch.batchView)
    $$('#batchTaskRow [data-project-index]').forEach((btn) => {
      btn.addEventListener('click', () => CyStudio.batch.openBatchProject(Number(btn.dataset.projectIndex)))
    })
  }

  function saveBatchTask() {
    const jobs = bookData().jobs || []
    return (
      (jobs.length ? `<button type="button" class="btn small" data-batch-view>查看批次</button>` : '') +
      jobs.map((j, i) => (j.project && j.status.includes('完成') ? `<button type="button" class="btn small" data-project-index="${i}">${esc(j.name)} · 打开工程</button>` : '')).join('')
    )
  }

  return { bookshelfPage, wireBookshelf, bookPage, wireBook, bookData, saveBook, bookFingerprint }
})()
