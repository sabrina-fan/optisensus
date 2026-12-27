;(function () {
  'use strict'
  const { $, $$, esc, store, toast, sheet, closeSheet, pick, input, note, artBox, filePick } = OS
  const { state, POS, uid, head, render, pages } = icWorkbench

  /* ─────────────── Hypit ─────────────── */

  function hypitPage() {
    return (
      head('模型生成 · Hypit', '进阶工具 / 无限画布', `<a class="btn" href="#remake">视频复刻</a>`) +
      `<div class="split"><div class="card"><h3>参考视频</h3>` +
      filePick('上传视频', 'video/*') +
      input('视频链接', '', 'videoLink') +
      note('沙丘上的旅人，逆光，远景。镜头缓缓推近。', 'brief', '提示词') +
      icWorkbench.creation.refsHtml('hypit') +
      `<div class="row"><button type="button" class="btn" id="mediaCheckBtn">媒体检查</button><button type="button" class="btn primary" id="startBtn">开始复刻</button></div>` +
      `</div><div class="stack"><div class="card"><h3>画面预览</h3>${artBox('媒体检查示意')}<div class="row" style="margin-top:10px"><button type="button" class="btn" id="shotsBtn">查看示例分镜</button></div></div></div></div>`
    )
  }

  function wireHypit() {
    const main = $('#icMain')
    state.sceneOwner = 'hypit'
    if (!state.shotsMeta.length) state.shotsMeta = state.sequence.map(() => ({}))
    $$('[data-refs]', main).forEach((b) => b.addEventListener('click', () => icWorkbench.creation.refsPanel(b.dataset.refs)))
    $('#mediaCheckBtn', main).addEventListener('click', mediaAnalysis)
    $('#startBtn', main).addEventListener('click', icWorkbench.scenes.sceneEditor)
    $('#shotsBtn', main).addEventListener('click', icWorkbench.scenes.sceneEditor)
  }

  function mediaAnalysis() {
    sheet({
      title: 'Hypit · 媒体检查',
      overline: 'Inspect',
      html:
        artBox('示例 · 5 秒 · 25 fps') +
        `<div class="row" style="margin:10px 0"><button type="button" class="btn small" id="detectCut">检测切点</button><button type="button" class="btn small" id="grabFrames">取帧</button><button type="button" class="btn small" id="collage">拼图</button></div>` +
        note('轨道 1 · 山脊\n轨道 2 · 落日', 'trackNote', '轨道说明') +
        `<button type="button" class="btn primary" id="svmlBtn">SVML 编译预览</button>`,
      onOpen(dlg) {
        $('#detectCut', dlg).addEventListener('click', icWorkbench.scenes.sceneEditor)
        $('#grabFrames', dlg).addEventListener('click', () => {
          sheet({
            title: '关键帧',
            html: `<div class="shelf">${['0.00 s', '1.20 s', '3.20 s'].map((t, i) => `<button type="button" class="tile" data-frame="${i}">${artBox(t, POS[i])}<div class="meta"><b>${t}</b><small>点击预览和导出</small></div></button>`).join('')}</div>`,
            onOpen(d2) {
              $$('[data-frame]', d2).forEach((b) => b.addEventListener('click', icWorkbench.scenes.mediaExport))
            },
          })
        })
        $('#collage', dlg).addEventListener('click', () => {
          sheet({ title: '镜头拼图', html: `<div class="pair">${artBox('01', POS[0])}${artBox('02', POS[1])}</div>` })
        })
        $('#svmlBtn', dlg).addEventListener('click', icWorkbench.scenes.mediaExport)
      },
    })
  }

  /* ─────────────── 深度捕捉 ─────────────── */

  const depthModes = ['正常完成', '中途断网', '无可用前景轨迹', '处理失败']

  function depthStatusText(j) {
    return j.cancelled ? '已取消' : j.lost ? '连接中断 · 等待核对' : j.pending ? '正在捕捉' : j.failed ? j.scenario : '捕捉完成'
  }

  function depthProgressHtml(j) {
    return (
      `<p class="lead" style="margin:0 0 6px"><strong style="color:var(--os-color-text)">${esc(depthStatusText(j))}</strong></p>` +
      `<p class="lead" style="margin:0 0 8px">${esc(j.target)} · ${j.frames} 帧 · ${(j.frames / 30).toFixed(2)} 秒 · #${esc(j.id)}</p>` +
      `<div class="meter" style="margin-bottom:8px"><i style="width:${j.progress}%"></i></div>` +
      (j.failed ? `<p class="lead">深度复刻已停止，未改用普通复刻。请检查参考片。</p>` : '') +
      `<div class="row">` +
      (j.lost ? `<button type="button" class="btn small primary" id="queryJob">查询原任务</button>` : '') +
      (j.pending ? `<button type="button" class="btn small" id="cancelJob">取消任务</button>` : '') +
      (j.failed || j.cancelled ? `<button type="button" class="btn small" id="retryJob">调整后重试</button>` : '') +
      (!j.pending && !j.failed && !j.cancelled ? `<button type="button" class="btn small primary" id="viewTrack">查看轨迹</button>` : '') +
      `</div>`
    )
  }

  function paintDepth(j) {
    const host = $('#depthProgress') || $('#depthLive')
    if (!host) return
    host.innerHTML = `<div class="card" style="padding:12px">${depthProgressHtml(j)}</div>`
    const query = $('#queryJob', host)
    if (query)
      query.addEventListener('click', () => {
        if (!state.depthJob) return
        state.depthJob.lost = false
        tickDepth(state.depthJob)
      })
    const cancel = $('#cancelJob', host)
    if (cancel)
      cancel.addEventListener('click', () => {
        if (!state.depthJob) return
        state.depthJob.pending = false
        state.depthJob.lost = false
        state.depthJob.cancelled = true
        store.set('depth', state.depthJob)
        showDepth()
      })
    const retry = $('#retryJob', host)
    if (retry)
      retry.addEventListener('click', () => {
        closeSheet()
        const el = $('#depthScenario')
        if (el) el.focus()
      })
    const view = $('#viewTrack', host)
    if (view) view.addEventListener('click', depthView)
  }

  function tickDepth(job) {
    if (state.depthJob !== job || !job.pending) return
    job.progress += 10
    if (job.progress === 50 && job.scenario === '中途断网') job.lost = true
    if (job.progress === 100) {
      job.pending = false
      job.failed = ['无可用前景轨迹', '处理失败'].includes(job.scenario)
    }
    store.set('depth', job)
    if (job.progress === 10) showDepth()
    paintDepth(job)
    if (job.pending && !job.lost) setTimeout(() => tickDepth(job), 250)
  }

  function showDepth() {
    if (!state.depthJob) return toast('请先开始捕捉')
    sheet({ title: '深度任务 · 离线演示', overline: 'Depth', html: `<div id="depthProgress" aria-live="polite"></div>` })
    paintDepth(state.depthJob)
  }

  function depthView() {
    if (state.depthJob && (state.depthJob.pending || state.depthJob.failed || state.depthJob.cancelled)) return showDepth()
    sheet({
      title: '深度捕捉 · 示意',
      overline: 'Depth',
      html:
        `<div class="art" style="filter:grayscale(1) contrast(1.6)"><span>深度预览</span></div>` +
        `<svg viewBox="0 0 350 110" style="width:100%;height:90px;margin:8px 0" aria-hidden="true"><path d="M0 89 Q60 20 120 55T235 32T350 63" stroke="var(--tone-audio)" stroke-width="3" fill="none"/><path d="M0 69 Q70 110 140 50T350 94" stroke="var(--tone-image)" fill="none" stroke-width="2"/></svg>` +
        `<div class="row"><button type="button" class="btn" id="exportTrack">导出示例轨迹</button><button type="button" class="btn primary" id="backScenes">返回分镜</button></div>`,
      onOpen(dlg) {
        $('#exportTrack', dlg).addEventListener('click', () => {
          OS.download('轨迹示例.json', JSON.stringify({ sample: true, frames: state.depthJob ? state.depthJob.frames : 90, fps: 30, track: [[0, 89], [120, 55], [235, 32], [350, 63]] }))
        })
        $('#backScenes', dlg).addEventListener('click', backToScenes)
      },
    })
  }

  function enterDepth() {
    state.depthOrigin = { target: state.sceneOwner || 'remake' }
    closeSheet()
    if (location.hash === '#depth') render()
    else location.hash = 'depth'
  }

  function backToScenes() {
    closeSheet()
    const target = state.depthOrigin ? state.depthOrigin.target : 'remake'
    if (location.hash === '#' + target) {
      render()
      icWorkbench.scenes.sceneEditor()
    } else location.hash = target
  }

  function startDepth() {
    const raw = $('#depthCount').value
    const frames = Number(raw)
    if (!/^\d+$/.test(String(raw).trim()) || !Number.isInteger(frames) || frames < 1 || frames > 5400) {
      $('#depthHint').textContent = '请填 1–5400 的整数，未提交'
      return
    }
    if (state.depthJob && state.depthJob.pending) return showDepth()
    state.depthJob = { frames, target: $('#depthTarget').value, scenario: $('#depthScenario').value, id: uid().slice(0, 8), pending: true, progress: 0 }
    store.set('depth', state.depthJob)
    tickDepth(state.depthJob)
  }

  function depthPage() {
    const j = state.depthJob
    return (
      head('深度捕捉', '进阶工具 / 无限画布', `<a class="btn" href="#remake">返回分镜</a>`) +
      `<div class="split"><div class="card"><h3>捕捉参数</h3>` +
      artBox('深度轨迹 · 离线样片') +
      pick('捕捉对象', ['人物动作', '空间关系'], 'depthTarget', j ? j.target : undefined) +
      input('工作时间轴 · 30 fps（1–5400 帧）', String((j && j.frames) || 90), 'depthCount', 'number') +
      pick('模拟结果', depthModes, 'depthScenario', j ? j.scenario : undefined) +
      `<p class="lead" id="depthHint" role="status">最长 3 分钟 · 不调用云端</p>` +
      `<div class="row"><button type="button" class="btn primary" id="startDepthBtn">开始捕捉</button><button type="button" class="btn" id="showDepthBtn">任务进度</button><button type="button" class="btn" id="depthViewBtn">轨迹示例</button></div>` +
      `</div><div class="stack"><div class="card"><h3>任务进度</h3><div id="depthLive">${j ? depthProgressHtml(j) : '<p class="lead" style="margin:0">尚未开始捕捉</p>'}</div></div></div></div>`
    )
  }

  function wireDepth() {
    const main = $('#icMain')
    $('#startDepthBtn', main).addEventListener('click', startDepth)
    $('#showDepthBtn', main).addEventListener('click', showDepth)
    $('#depthViewBtn', main).addEventListener('click', depthView)
    if (state.depthJob && state.depthJob.pending && !state.depthJob.lost) {
      paintDepth(state.depthJob)
      setTimeout(() => tickDepth(state.depthJob), 250)
    } else if (state.depthJob) {
      paintDepth(state.depthJob)
    }
  }

  Object.assign(pages, {
    hypit: [hypitPage, wireHypit],
    depth: [depthPage, wireDepth],
  })

  icWorkbench.enterDepth = enterDepth
})()
