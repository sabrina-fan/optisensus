CyStudio.batch = (function () {
  'use strict'
  const { sheet, pick, $, artBox, esc, $$, closeSheet, note, report } = OS
  const { state, openCut, uid, keepEditData, clone } = CyStudio

  function bookResult() {
    CyStudio.books.saveBook()
    const b = CyStudio.books.bookData()
    b.lastStyle = b.styles[0] || state.styles[0]
    if (state.bookMode === 2) {
      sheet({
        title: '分步确认',
        overline: 'Step',
        html: pick('排版', ['A · 图文', 'B · 跨页', 'C · 旁白'], 'proofLayout', b.proof) + `<button type="button" class="btn primary" id="confirmProof">确认排版</button>`,
        onOpen(dlg) {
          $('#confirmProof', dlg).addEventListener('click', () => {
            b.proof = $('#proofLayout', dlg).value
            CyStudio.books.saveBook()
            sheet({
              title: '样片审批',
              overline: 'Approve',
              html: artBox('样片预览') + `<div class="row" style="margin-top:10px"><button type="button" class="btn primary" id="approveSample">通过样片</button></div>`,
              onOpen(d2) {
                $('#approveSample', d2).addEventListener('click', approveBook)
              },
            })
          })
        },
      })
      return
    }
    if (!state.bookMode) {
      sheet({
        title: '一键出片',
        overline: 'Export',
        html:
          artBox('样例预览') +
          b.marks.map((m) => `<p class="lead" style="margin:4px 0">${esc(m.name)} · ${m.time} 秒</p>`).join('') +
          `<button type="button" class="btn primary" id="toEdit">加入工程剪辑</button>`,
        onOpen(dlg) {
          $('#toEdit', dlg).addEventListener('click', () => {
            state.jobIndex = -1
            openCut(1)
          })
        },
      })
      return
    }
    const items = state.batchFiles.length ? state.batchFiles : [{ file: { name: '旁白 01' } }, { file: { name: '旁白 02' } }]
    if (b.jobs && b.jobs.some((j) => ['排队中', '模拟失败'].includes(j.status))) return batchView()
    if (b.jobs && b.jobs.length) {
      sheet({
        title: '新建批次',
        html: `<p class="lead">开始新批次将替换当前批次列表，已加入的工程单独保留。</p><div class="row"><button type="button" class="btn" id="viewBatch">查看批次</button><button type="button" class="btn primary" id="confirmBatch">确认新建</button></div>`,
        onOpen(dlg) {
          $('#viewBatch', dlg).addEventListener('click', batchView)
          $('#confirmBatch', dlg).addEventListener('click', () => initBatch(items, b))
        },
      })
      return
    }
    initBatch(items, b)
  }

  function initBatch(items, b) {
    const id = uid()
    const auto = $('#autoProject') ? $('#autoProject').checked === true : false
    b.jobs = items.map((v, i) => ({
      id: id + '-' + i,
      name: v.file.name,
      copy: v.copy,
      style: b.styles[i % b.styles.length] || b.lastStyle,
      status: i === 0 ? '完成' : '排队中',
      auto,
      project: auto && i === 0,
      fail: !state.batchFiles.length && i === 1,
    }))
    keepEditData()
    batchView()
  }

  function advanceBatch() {
    const job = CyStudio.books.bookData().jobs.find((j) => j.status === '排队中')
    if (job) {
      job.status = job.fail ? '模拟失败' : '完成'
      job.project = job.auto && !job.fail
    }
    batchView()
  }

  function batchView() {
    const b = CyStudio.books.bookData()
    const jobs = b.jobs || []
    keepEditData()
    const waiting = jobs.some((j) => j.status === '排队中')
    const failed = jobs.some((j) => j.status === '模拟失败')
    const cells = jobs.map((j, i) => {
      const done = j.status.includes('完成')
      return (
        `<div class="card" style="margin-bottom:10px"><h3>${esc(j.name)}</h3>` +
        `<p class="lead">${esc(j.copy || '自动转写')} · ${esc(j.style)} · ${j.status}</p>` +
        (done
          ? `<div class="row"><button type="button" class="btn small" data-open-batch="${i}">${j.project ? '打开工程' : '加入工程剪辑'}</button><button type="button" class="btn small" data-dl-batch="${i}">下载样片</button></div>`
          : j.status === '模拟失败'
            ? `<button type="button" class="btn small" data-fix-batch="${i}">补稿</button>`
            : '') +
        `</div>`
      )
    })
    sheet({
      title: '批量出片',
      overline: 'Batch',
      html:
        `<p class="lead">已完成 ${jobs.filter((j) => j.status.includes('完成')).length} / ${jobs.length} · 离线演示，关闭后可继续</p>` +
        cells.join('') +
        `<div class="row" style="margin-top:10px">` +
        (waiting ? `<button type="button" class="btn primary" id="advanceBatch">继续批次</button>` : '') +
        (failed ? `<button type="button" class="btn" id="retryFailed">重试失败项</button>` : '') +
        (waiting || failed ? `<button type="button" class="btn" id="cancelBatch">取消剩余任务</button>` : '') +
        `</div>`,
      onOpen(dlg) {
        $$('[data-open-batch]', dlg).forEach((el) => el.addEventListener('click', () => openBatchProject(Number(el.dataset.openBatch))))
        $$('[data-dl-batch]', dlg).forEach((el) => el.addEventListener('click', (ev) => OS.recordDemo(ev.currentTarget)))
        $$('[data-fix-batch]', dlg).forEach((el) => el.addEventListener('click', () => supplement(Number(el.dataset.fixBatch))))
        const ab = $('#advanceBatch', dlg)
        if (ab) ab.addEventListener('click', advanceBatch)
        const rf = $('#retryFailed', dlg)
        if (rf)
          rf.addEventListener('click', () => {
            for (const j of CyStudio.books.bookData().jobs) if (j.status === '模拟失败') { j.status = '重试完成'; j.project = j.auto }
            batchView()
          })
        const cb = $('#cancelBatch', dlg)
        if (cb)
          cb.addEventListener('click', () => {
            for (const j of CyStudio.books.bookData().jobs) if (['排队中', '模拟失败'].includes(j.status)) { j.status = '已取消'; j.project = false }
            batchView()
          })
      },
    })
  }

  function openBatchProject(i) {
    const job = CyStudio.books.bookData().jobs[i]
    if (!job || !job.status.includes('完成')) return
    job.project = true
    keepEditData()
    state.jobIndex = i
    state.cut = 1
    closeSheet()
    if (location.hash === '#cy-edit') CyStudio.render()
    else location.hash = 'cy-edit'
  }

  function supplement(i) {
    const j = CyStudio.books.bookData().jobs[i]
    if (!j || j.status !== '模拟失败') return batchView()
    sheet({
      title: '补稿',
      html: note('', 'fixCopy', '补稿内容') + `<button type="button" class="btn primary" id="fixSubmit">补稿重提</button>`,
      onOpen(dlg) {
        $('#fixSubmit', dlg).addEventListener('click', () => {
          if (j !== CyStudio.books.bookData().jobs[i] || j.status !== '模拟失败') return batchView()
          const text = $('#fixCopy', dlg).value.trim()
          if (!text) return report('请填写补稿内容')
          j.copy = text
          j.status = '完成'
          j.project = j.auto
          batchView()
        })
      },
    })
  }

  function approveBook() {
    const b = CyStudio.books.bookData()
    b.approved = CyStudio.books.bookFingerprint(b)
    b.history = b.history || []
    b.history.push(clone({ text: b.text, layout: b.layout, styles: b.styles, marks: b.marks, proof: b.proof }))
    CyStudio.books.saveBook()
    state.jobIndex = -1
    openCut(1)
  }

  function reviewBook() {
    const b = CyStudio.books.bookData()
    sheet({
      title: '图书成片与审批',
      overline: 'Review',
      html:
        `<p class="lead">${b.approved === CyStudio.books.bookFingerprint(b) ? '版式已通过' : '待重新审批'}</p>` +
        `<div class="row" style="margin-bottom:10px"><button type="button" class="btn small" id="reapprove">重新审批</button>${b.jobs && b.jobs.length ? '<button type="button" class="btn small" id="viewBatchBtn">查看批次</button>' : ''}</div>` +
        ((b.history || [])
          .map(
            (h, i) =>
              `<div class="card" style="margin-bottom:10px"><h3>第 ${i + 1} 版</h3><p class="lead" style="white-space:pre-wrap">${esc(h.text)}</p><div class="row"><button type="button" class="btn small" data-reuse="${i}">沿用版式</button><button type="button" class="btn small" data-dl-hist="${i}">下载示例</button></div></div>`,
          )
          .join('') || '<p class="lead">暂无历史版本</p>'),
      onOpen(dlg) {
        $('#reapprove', dlg).addEventListener('click', () => {
          state.bookMode = 2
          dlg.close()
          CyStudio.render()
          bookResult()
        })
        const vb = $('#viewBatchBtn', dlg)
        if (vb) vb.addEventListener('click', batchView)
        $$('[data-reuse]', dlg).forEach((btn) =>
          btn.addEventListener('click', () => {
            const h = CyStudio.books.bookData().history[Number(btn.dataset.reuse)]
            b.layout = h.layout
            b.styles = [...h.styles]
            b.proof = h.proof
            CyStudio.books.saveBook()
            dlg.close()
            CyStudio.render()
          }),
        )
        $$('[data-dl-hist]', dlg).forEach((btn) => btn.addEventListener('click', (ev) => OS.recordDemo(ev.currentTarget)))
      },
    })
  }

  return { bookResult, reviewBook, batchView, openBatchProject }
})()
