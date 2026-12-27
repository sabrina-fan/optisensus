CyStudio.code = (function () {
  'use strict'
  const { esc, filePick, checkBox, artBox, pick, $$, $, sheet, store } = OS
  const { state, uid, cyTop, POS, wireTop, openCut, swapCut, view } = CyStudio

  /* ─────────────── 代码动画 ─────────────── */

  const sampleJob = { id: 'sample', file: { name: '沙丘之上.mp4' }, copy: '沙丘之上.txt' }

  function codeJob(i) {
    const item = state.pairings[i || 0] || sampleJob
    return (item.job ??= { id: item.id || uid(), step: 0, text: '沿着山脊，走进日落。', styles: [], frames: [], images: [], selected: [], layout: 'A · 海报', pause: false })
  }

  function codeTasksHtml() {
    return (state.pairings.length ? state.pairings : [sampleJob])
      .map((v, i) => {
        const j = codeJob(i)
        return (
          `<div class="cy-queue-row${i === state.codeIndex ? ' on' : ''}">` +
          `<span class="cy-queue-no">0${i + 1}</span><b class="grow">${esc(v.file.name)}</b>` +
          `<span class="tag">${['待提交', '待确认', '待审批', '已通过'][j.step]}</span>` +
          (i === state.codeIndex ? '<small class="cy-queue-cur">当前编辑</small>' : `<button type="button" class="cy-mini" data-code-switch="${i}">切换任务</button>`) +
          `<button type="button" class="cy-mini" data-code-history="${i}">暂停与历史</button>` +
          (j.step === 3 ? `<button type="button" class="cy-mini primary" data-code-cut="${i}">进入剪辑</button>` : '') +
          `</div>`
        )
      })
      .join('')
  }

  function codePage() {
    const steps = ['提交剪辑', '确认排版', '通过样片', '进入工程剪辑']
    const j = codeJob(state.codeIndex)
    const pairs = state.pairings.length
      ? state.pairings
          .map(
            (v, i) =>
              `<div class="cy-pair${i === state.codeIndex ? ' on' : ''}"><span class="cy-pair-no">0${i + 1}</span><b>${esc(v.file.name)}</b><span aria-hidden="true">↔</span><b>${esc(v.copy)}</b></div>`,
          )
          .join('')
      : `<div class="cy-pair on"><span class="cy-pair-no">01</span><b>沙丘之上.mp4</b><span aria-hidden="true">↔</span><b>沙丘之上.txt</b></div>`
    return (
      `<section class="cy-page">` +
      cyTop('代码动画') +
      `<div class="cy-code-grid">` +
      `<section class="cy-script">` +
      `<div class="cy-panel-head"><span class="overline">Script / 01</span><h2>口播原片与文案配对</h2></div>` +
      `<div class="cy-drops">${filePick('口播视频', 'video/*')}${filePick('文案', '.txt,.md')}</div>` +
      `<div class="cy-pairs">${pairs}</div>` +
      `<label class="field"><span>文案</span><textarea id="codeText" aria-label="文案">${esc(j.text)}</textarea></label>` +
      `<div class="cy-chip-row"><button type="button" class="cy-mini" id="pairingBtn">手动配对</button><button type="button" class="cy-mini" id="stylesBtn">风格图鉴</button><button type="button" class="cy-mini" id="referenceBtn">参考片研究</button><button type="button" class="cy-mini" id="pairingBatchBtn">批量配对</button><button type="button" class="cy-mini" id="silenceBtn">缩短停顿</button></div>` +
      `<div style="margin-top:10px">${checkBox('标记长气口', 'longPause', j.pause)}</div>` +
      `</section>` +
      `<section class="cy-preview">` +
      `<div class="cy-panel-head"><span class="overline">Preview / 0${j.step + 1}</span><h2>${['参考片与风格提案', '选择排版', '样片审批', '已通过 · 样例'][j.step]}</h2><small>样片 · 00:05</small></div>` +
      `<div class="cy-screen-frame">${artBox('样片 · 00:05')}<span class="cy-screen-glow" aria-hidden="true"></span></div>` +
      `<ol class="cy-steps">${steps.map((s, i) => `<li class="${i === j.step ? 'on' : i < j.step ? 'done' : ''}"><span>0${i + 1}</span>${s}</li>`).join('')}</ol>` +
      (j.step === 1
        ? j.selected.length === 3
          ? `<div class="shelf" style="margin-bottom:10px">${j.selected.map((idx) => `<div class="tile">${j.images?.[idx] ? `<img class="art" src="${j.images[idx]}" alt="已选关键帧" style="object-fit:cover">` : artBox(j.frames[idx] + ' ms', POS[idx % POS.length])}</div>`).join('')}</div>`
          : pick('排版', ['A · 海报', 'B · 电影', 'C · 图文'], 'codeLayout', j.layout)
        : '') +
      `<div class="cy-preview-actions"><button type="button" class="cy-btn primary" id="stepBtn">${steps[j.step]}</button>${j.step ? '<button type="button" class="cy-btn" id="backStep">退回修改</button>' : ''}</div>` +
      `</section>` +
      `</div>` +
      `<div class="cy-queue"><div class="cy-panel-head"><span class="overline">Queue</span><h2>当前任务</h2></div>${codeTasksHtml()}</div>` +
      `</section>`
    )
  }

  function wireCode() {
    wireTop()
    const j = codeJob(state.codeIndex)
    wireCodeInputs(j)
    const cl = $('#codeLayout')
    if (cl) cl.addEventListener('change', (e) => (j.layout = e.target.value))
    $('#pairingBtn').addEventListener('click', () => CyStudio.reference.pairing(false))
    $('#pairingBatchBtn').addEventListener('click', () => CyStudio.reference.pairing(false))
    $('#stylesBtn').addEventListener('click', CyStudio.media.stylesPanel)
    $('#referenceBtn').addEventListener('click', CyStudio.reference.referencePanel)
    $('#silenceBtn').addEventListener('click', CyStudio.reference.silence)
    $('#stepBtn').addEventListener('click', () => {
      if (j.step === 3) openCut(0)
      else {
        j.step++
        code()
      }
    })
    const bs = $('#backStep')
    if (bs)
      bs.addEventListener('click', () => {
        j.step--
        code()
      })
    $$('[data-code-switch]').forEach((b) =>
      b.addEventListener('click', () => {
        state.codeIndex = Number(b.dataset.codeSwitch)
        code()
      }),
    )
    $$('[data-code-history]').forEach((b) =>
      b.addEventListener('click', () => {
        state.codeIndex = Number(b.dataset.codeHistory)
        code()
        state.cut = 0
        swapCut()
        CyStudio.history.historyPanel()
      }),
    )
    $$('[data-code-cut]').forEach((b) =>
      b.addEventListener('click', () => {
        state.codeIndex = Number(b.dataset.codeCut)
        openCut(0)
      }),
    )
  }

  function wireCodeInputs(j) {
    const inputs = $$('#view .file-drop input[type="file"]')
    const onFile = () => {
      const video = inputs[0].files[0]
      const doc = inputs[1].files[0]
      if (!video) return
      const item = CyStudio.reference.matches([video, ...(doc ? [doc] : [])])[0]
      if (doc) item.copy = doc.name
      state.pairings[state.codeIndex] = item
      code()
    }
    inputs.forEach((el) => el.addEventListener('change', onFile))
    const ct = $('#codeText')
    ct.addEventListener('input', (e) => {
      j.text = e.target.value
      if (j.step) {
        const pos = e.target.selectionStart
        j.step = 0
        code()
        const el = $('#codeText')
        if (el) {
          el.focus()
          el.setSelectionRange(pos, pos)
        }
      }
    })
    $('#longPause').addEventListener('change', (e) => {
      j.pause = e.target.checked
      j.step = 0
      code()
    })
  }

  function code() {
    const steps = ['提交剪辑', '确认排版', '通过样片', '进入工程剪辑']
    const j = codeJob(state.codeIndex)
    view.innerHTML = codePage()
    wireCode()
    void steps
    void j
  }

  function supplier() {
    sheet({
      title: '供应商设置',
      overline: 'Provider',
      html:
        pick('模型档案', ['演示模型 A', '演示模型 B'], 'providerName', store.get('profile', '演示模型 A')) +
        `<p class="lead" id="mockLink">离线演示，不发送请求。</p>` +
        `<div class="row"><button type="button" class="btn small" id="fetchModels">获取模型列表</button><button type="button" class="btn small" id="testConn">测试连接</button><button type="button" class="btn small" id="clearConn">清除连接</button><button type="button" class="btn small primary" id="saveProvider">保存设置</button></div>`,
      onOpen(dlg) {
        $('#fetchModels', dlg).addEventListener('click', () => ($('#mockLink', dlg).textContent = '示例 · 文案、视觉、视频'))
        $('#testConn', dlg).addEventListener('click', () => ($('#mockLink', dlg).textContent = '模拟连接可用'))
        $('#clearConn', dlg).addEventListener('click', () => {
          store.del('profile')
          $('#mockLink', dlg).textContent = '已清除演示设置'
        })
        $('#saveProvider', dlg).addEventListener('click', () => {
          store.set('profile', $('#providerName', dlg).value)
          dlg.close()
        })
      },
    })
  }

  return { supplier, codeJob, codePage, wireCode, code }
})()
