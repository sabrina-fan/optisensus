/* Optisensus · CY·Studio：创作工作台 / 工程剪辑 / 代码动画 / 图书剪辑 / 取帧批注 */
;(function () {
  'use strict'
  const { $, $$, esc, ico, store, toast, sheet, closeSheet, report, pick, input, note, checkBox, artBox, filePick, waves } = OS

  const view = $('#view')
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2))
  const clone = (v) => JSON.parse(JSON.stringify(v))
  const POS = ['50% 55%', '82% 30%', '18% 72%', '62% 42%']
  const tempFiles = new Map()

  /* ─────────────── 状态 ─────────────── */

  const state = {
    cut: 0,
    cutVersion: store.get('cyCutVersion', 1),
    annotations: store.get('cyAnnotations', [
      { id: 'n1', version: 'sample', frame: 86, text: '雾气再收一点，远处山脊的轮廓会更清楚。', stamp: '14:32' },
      { id: 'n2', version: 'final', frame: 152, text: '转场略快，这里多留两三帧，让情绪落稳。', stamp: '14:18' },
      { id: 'n3', version: 'history', frame: 48, text: '旧版整体偏灰，暗部层次比现在弱一档。', stamp: '昨天' },
    ]),
    pendingStills: [],
    edits: new Map(Object.entries(store.get('cyEdits', {}))),
    histories: new Map(Object.entries(store.get('cyHistories', {}))),
    currentKey: '',
    cutSources: ['代码动画', '图书'],
    bookMode: store.get('cyBookMode', 0),
    bookTitle: store.get('cyBookTitle', '荒漠来信'),
    activeBook: store.get('activeBook', 'sample-0'),
    jobIndex: -1,
    batchFiles: [],
    pairings: [],
    codeIndex: 0,
    books: store.get('books', {}),
    titles: store.get('titles', ['荒漠来信', '沙丘之上', '远方的风']),
    bookIds: store.get('bookIds', ['sample-0', 'sample-1', 'sample-2']),
    styles: store.get('styles', ['电影感', '复古胶片', '极简留白']),
    localShots: ['开场', '远景', '翻书', '细节'].map((name) => ({ name })),
    styleFile: '',
    codeLayout: 'A · 海报',
    proposal: null,
    frameSeek: store.get('cyFrameSeek', null),
  }

  function keepEditData() {
    if (state.currentKey) state.histories.set(state.currentKey, { annotations: state.annotations, cutVersion: state.cutVersion })
    store.set('cyEdits', Object.fromEntries(state.edits))
    store.set('cyHistories', Object.fromEntries(state.histories))
    store.set('cyAnnotations', state.annotations)
    store.set('cyCutVersion', state.cutVersion)
    store.set('books', state.books)
    store.set('titles', state.titles)
    store.set('styles', state.styles)
    store.set('bookIds', state.bookIds)
    store.set('activeBook', state.activeBook)
    store.set('cyBookMode', state.bookMode)
    store.set('cyBookTitle', state.bookTitle)
  }

  /* ─────────────── 路由 ─────────────── */

  let player = { run: false, start: 0, raf: 0 }

  function stopPlayer() {
    player.run = false
    cancelAnimationFrame(player.raf)
  }

  function cyTop(name, extra) {
    return (
      `<header class="cy-top">` +
      `<a class="cy-back" href="#home">${ico('arrow-left')}创作工作台</a>` +
      `<div class="cy-top-title"><span class="overline">CY · Studio</span><h1>${esc(name)}</h1></div>` +
      `<div class="cy-top-actions"><button type="button" class="cy-ghost" id="historyTopBtn">历史任务</button><button type="button" class="cy-ghost" id="supplierBtn">供应商设置</button>${extra || ''}</div>` +
      `</header>`
    )
  }

  function wireTop() {
    const h = $('#historyTopBtn')
    if (h) h.addEventListener('click', () => historyPanel())
    const s = $('#supplierBtn')
    if (s) s.addEventListener('click', supplier)
  }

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
    $('#finishedBtn').addEventListener('click', () => historyPanel(true))
    $('#tasksBtn').addEventListener('click', () => historyPanel(false))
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

  function openCut(i) {
    state.cut = i
    closeSheet()
    stopPlayer()
    if (location.hash === '#cy-edit') render()
    else location.hash = 'cy-edit'
  }

  /* ─────────────── 工程剪辑 ─────────────── */

  function swapCut() {
    const k = state.cut ? state.activeBook + ':' + state.jobIndex : '代码动画:' + codeJob().id
    if (k === state.currentKey) return
    state.pendingStills = []
    if (state.currentKey) state.histories.set(state.currentKey, { annotations: state.annotations, cutVersion: state.cutVersion })
    state.currentKey = k
    state.annotations = state.histories.get(k)?.annotations || state.annotations
    state.cutVersion = state.histories.get(k)?.cutVersion || 1
  }

  function editState() {
    if (!state.edits.has(state.currentKey)) state.edits.set(state.currentKey, { caption: '风吹过山脊', tracks: [{}, {}, {}], versions: [], removed: false, paused: false })
    const e = state.edits.get(state.currentKey)
    if (!e.versions.some((x) => x.v === state.cutVersion)) e.versions.push(snapshot(e, state.cutVersion))
    return e
  }

  function snapshot(e, v) {
    return clone({ caption: e.caption, tracks: e.tracks, annotations: state.annotations, v })
  }

  const trackNo = () => Math.min(2, Math.floor(Number($('#seek')?.value || 0) / 1800))
  const trackLength = (i) => (i === 2 ? 1.4 : 1.8)

  function editDeskPage() {
    swapCut()
    const e = editState()
    const title = state.cut ? state.bookTitle : '沙丘之上'
    return (
      `<section class="cy-desk">` +
      `<header class="cy-desk-head">` +
      `<a class="cy-back" href="#cy-0">${ico('arrow-left')}工程分类</a>` +
      `<div class="cy-desk-title"><span class="overline">CY · Studio / 工程剪辑</span><h1>${esc(title)}</h1></div>` +
      `<span class="cy-desk-chip">16:9 · 00:05</span>` +
      `<div class="cy-desk-tools"><button type="button" class="cy-btn" id="saveProjectBtn">${ico('save')}保存工程</button><button type="button" class="cy-btn-primary" id="deliverBtn">导出成片</button></div>` +
      `</header>` +
      `<div class="cy-desk-body">` +
      `<aside class="cy-bin" aria-label="素材与轨道">` +
      `<div class="cy-bin-head"><span class="overline">Media</span><h2>本地素材</h2></div>` +
      `<div class="cy-bin-tools"><button type="button" class="cy-mini" id="localMediaBtn">素材库</button><button type="button" class="cy-mini" id="selectShotsBtn">自动选镜</button></div>` +
      `<div class="cy-bin-grid">${['开场', '远景', '翻书', '细节'].map((n, i) => `<button type="button" class="cy-bin-tile" data-filter="${i}" style="background-position:${POS[i]}" aria-label="${n}"><span>${n}</span></button>`).join('')}</div>` +
      `<div class="cy-bin-sub"><span class="overline">口播镜头</span></div>` +
      `<div class="cy-seek-row"><button type="button" class="cy-chip" data-seek="0">01　开场</button><button type="button" class="cy-chip" data-seek="2500">02　远景</button></div>` +
      `<div class="cy-bin-sub"><span class="overline">轨道</span></div>` +
      `<div class="cy-tracks">${[0, 1, 2].map((i) => `<button type="button" class="track-tab" data-track="${i}">0${i + 1}　${['开场', '旅人', '落日'][i]}</button>`).join('')}</div>` +
      `</aside>` +
      `<div class="cy-stage">` +
      `<div class="cy-monitor">` +
      `<div class="movie" id="movie"><div class="scene" id="scene"></div><span class="cy-corner tl" aria-hidden="true"></span><span class="cy-corner tr" aria-hidden="true"></span><span class="cy-corner bl" aria-hidden="true"></span><span class="cy-corner br" aria-hidden="true"></span><span class="movie-badge" id="movieBadge">镜头 1 · 开场</span><div class="subtitle" id="movieSub">${esc(e.caption)}</div></div>` +
      `</div>` +
      `<div class="cy-transport">` +
      `<button type="button" class="play-btn" id="playBtn" aria-label="播放">${ico('play')}</button>` +
      `<span class="cy-time" id="time">0.0s</span>` +
      `<input type="range" id="seek" min="0" max="5000" value="0" aria-label="预览进度">` +
      `<button type="button" class="cy-mini" id="checkTime">查看当前时间</button>` +
      `</div>` +
      `<div class="cy-lanes">` +
      `<div class="cy-lane-head"><span class="overline">Timeline</span><select id="ratio" class="cy-ratio" aria-label="画面比例"><option>16:9</option><option>9:16</option><option>1:1</option></select></div>` +
      `<div class="cy-progress" aria-hidden="true"><i id="laneHead"></i></div>` +
      `<div class="timeline-bar"><span class="name" style="--tone:var(--tone-video)">画面</span><span class="grow" id="barName">画面　·　${esc(title)}</span><span class="cy-lane-dur">5s</span></div>` +
      `<div class="timeline-bar"><span class="name" style="--tone:var(--tone-audio)">音频</span><div class="grow">${waves()}</div></div>` +
      `<div class="cy-lane-actions"><button type="button" class="cy-mini" id="pauseBtn">暂停续作</button><button type="button" class="cy-mini" id="annHistoryBtn">改片记录</button><button type="button" class="cy-mini" id="deliverBtn2">字幕与工程交接</button></div>` +
      `</div>` +
      `</div>` +
      `<aside class="cy-insp" aria-label="画面调整">` +
      `<div class="cy-insp-head"><span class="overline">镜头</span><b id="trackName">开场</b></div>` +
      `<label class="field"><span>缩放 <output id="zoomVal">100%</output></span><input type="range" id="zoomCut" min="100" max="150" value="100" aria-label="缩放"></label>` +
      `<label class="field"><span>字幕</span><textarea id="cutText" aria-label="字幕">${esc(e.caption)}</textarea></label>` +
      `<div class="cy-insp-actions"><button type="button" class="cy-btn" id="trackPanelBtn">替换镜头与音效</button><button type="button" class="cy-btn" id="undoReplace" hidden>取消替换</button><button type="button" class="cy-btn primary" id="annotateBtn">${ico('target')}取帧批注</button><button type="button" class="cy-btn" id="versionsBtn">历史版本</button></div>` +
      `</aside>` +
      `</div>` +
      `</section>`
    )
  }

  function previewTrack(host, t) {
    host.replaceChildren()
    host.style.filter = ''
    host.style.backgroundImage = ''
    const live = t.src && tempFiles.has(t.src)
    if (live) {
      const media = document.createElement(t.image ? 'img' : 'video')
      media.src = t.src
      media.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block'
      media.style.objectPosition = `${t.x ?? 50}% ${t.y ?? 50}%`
      if (!t.image) {
        media.muted = true
        media.playsInline = true
        media.preload = 'auto'
        media.onloadedmetadata = () => {
          media.currentTime = t.start || 0
        }
      }
      host.append(media)
    } else if (t.name) host.style.filter = `hue-rotate(${(t.name.length % 5 + 1) * 22}deg)`
    host.style.backgroundPosition = `${t.x ?? 50}% ${t.y ?? 50}%`
    host.style.transformOrigin = `${t.x ?? 50}% ${t.y ?? 50}%`
  }

  function showTrack(i) {
    const e = editState()
    const t = e.tracks[i]
    const scene = $('#scene')
    if (!scene) return
    previewTrack(scene, t)
    scene.style.scale = String((t.zoom || 100) / 100)
    const badge = $('#movieBadge')
    if (badge) badge.textContent = `镜头 ${i + 1} · ${t.name || ['开场', '旅人', '落日'][i]}${t.src && !tempFiles.has(t.src) ? '（需重新关联）' : ''}`
    const zoom = $('#zoomCut')
    if (zoom) {
      zoom.value = t.zoom || 100
      OS.syncRange(zoom)
      const out = $('#zoomVal')
      if (out) out.textContent = (t.zoom || 100) + '%'
    }
    const undo = $('#undoReplace')
    if (undo) undo.hidden = !t.name
    const tn = $('#trackName')
    if (tn) tn.textContent = t.name || ['开场', '旅人', '落日'][i]
    $$('.track-tab').forEach((b, j) => b.classList.toggle('on', j === i))
    const bar = $('#barName')
    if (bar) bar.textContent = `画面　·　${t.name || (state.cut ? state.bookTitle : '沙丘之上')}`
    const sub = $('#movieSub')
    if (sub) sub.textContent = e.caption
  }

  function pos() {
    const seek = $('#seek')
    if (!seek) return
    const v = Number(seek.value) / 5000
    const time = $('#time')
    if (time) time.textContent = (5 * v).toFixed(1) + 's'
    const head = $('#laneHead')
    if (head) head.style.left = (v * 100).toFixed(2) + '%'
    const scene = $('#scene')
    if (scene) scene.style.transform = `scale(${(1 + v * 0.24).toFixed(4)})`
    const i = trackNo()
    const t = editState().tracks[i]
    const media = scene ? scene.querySelector('video') : null
    if (media && media.readyState >= 1) {
      const target = (t.start || 0) + Number(seek.value) / 1000 - i * 1.8
      if (Math.abs(media.currentTime - target) > 0.06 && !media.seeking) media.currentTime = Math.max(0, Math.min(target, media.duration || target))
    }
  }

  function updatePlayLabel() {
    const btn = $('#playBtn')
    if (!btn) return
    btn.innerHTML = ico(player.run ? 'pause' : 'play')
    btn.setAttribute('aria-label', player.run ? '暂停' : '播放')
  }

  function tick(t) {
    if (!player.run || !$('#movie')) return
    const seek = $('#seek')
    seek.value = Math.min(t - player.start, 5000)
    pos()
    if (+seek.value >= 5000) {
      player.run = false
      updatePlayLabel()
    } else player.raf = requestAnimationFrame(tick)
  }

  function togglePlay() {
    const seek = $('#seek')
    if (!seek) return
    player.run = !player.run
    updatePlayLabel()
    if (player.run) {
      if (+seek.value >= 5000) seek.value = 0
      player.start = performance.now() - Number(seek.value)
      player.raf = requestAnimationFrame(tick)
    }
  }

  function seekTo(t) {
    const seek = $('#seek')
    if (!seek) return
    seek.value = t
    seek.dispatchEvent(new Event('input'))
  }

  function wireEditDesk() {
    swapCut()
    const seek = $('#seek')
    seek.addEventListener('input', () => {
      player.start = performance.now() - Number(seek.value)
      pos()
    })
    $('#playBtn').addEventListener('click', togglePlay)
    $('#checkTime').addEventListener('click', () => info('当前画面', '定位时间 ' + $('#time').textContent + ' · 离线预览'))
    $('#ratio').addEventListener('change', (ev) => {
      const m = $('#movie')
      m.style.aspectRatio = ev.target.value.replace(':', '/')
      m.style.maxHeight = '44vh'
      m.style.width = 'auto'
      m.style.margin = 'auto'
    })
    $$('[data-filter]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.filter)
        const scene = $('#scene')
        if (scene) scene.style.filter = i ? `hue-rotate(${i * 28}deg)` : ''
      }),
    )
    $$('[data-seek]').forEach((b) => b.addEventListener('click', () => seekTo(Number(b.dataset.seek))))
    $$('[data-track]').forEach((b) =>
      b.addEventListener('click', () => {
        showTrack(Number(b.dataset.track))
        seekTo(Number(b.dataset.track) * 1800)
      }),
    )
    $('#zoomCut').addEventListener('input', (ev) => {
      const i = trackNo()
      editState().tracks[i].zoom = +ev.target.value
      $('#zoomVal').textContent = ev.target.value + '%'
      OS.syncRange(ev.target)
      const scene = $('#scene')
      if (scene) scene.style.scale = String(Number(ev.target.value) / 100)
    })
    $('#cutText').addEventListener('input', (ev) => {
      editState().caption = ev.target.value
      const sub = $('#movieSub')
      if (sub) sub.textContent = ev.target.value
    })
    $('#saveProjectBtn').addEventListener('click', () => {
      rememberCut()
      showTrack(trackNo())
    })
    $('#deliverBtn').addEventListener('click', deliver)
    $('#deliverBtn2').addEventListener('click', deliver)
    $('#pauseBtn').addEventListener('click', () => historyPanel())
    $('#annHistoryBtn').addEventListener('click', annotationHistory)
    $('#trackPanelBtn').addEventListener('click', trackPanel)
    $('#undoReplace').addEventListener('click', () => restoreShot(trackNo()))
    $('#annotateBtn').addEventListener('click', goFrame)
    $('#versionsBtn').addEventListener('click', versions)
    $('#localMediaBtn').addEventListener('click', localMedia)
    $('#selectShotsBtn').addEventListener('click', () => selectShots())
    showTrack(trackNo())
    pos()
  }

  function rememberCut() {
    const e = editState()
    if (e.baseVersion != null && e.baseVersion !== state.cutVersion) return cutConflict(e)
    delete e.baseVersion
    delete e.beforeDraft
    const text = $('#cutText')
    if (text) e.caption = text.value
    e.versions.push(snapshot(e, ++state.cutVersion))
    keepEditData()
    toast('保存成功 · 版本 ' + state.cutVersion)
  }

  function cutExportReady() {
    const e = editState()
    if (e.baseVersion != null && e.baseVersion !== state.cutVersion) {
      cutConflict(e)
      return false
    }
    const latest = e.versions.find((v) => v.v === state.cutVersion)
    if (!latest || e.caption !== latest.caption || JSON.stringify(e.tracks) !== JSON.stringify(latest.tracks)) {
      sheet({
        title: '请先保存工程',
        html: `<p class="lead">未保存的修改不能作为已保存版本导出。</p><div class="row"><button type="button" class="btn" id="keepEdit">继续编辑</button><button type="button" class="btn primary" id="saveExport">保存并导出</button></div>`,
        onOpen(dlg) {
          $('#keepEdit', dlg).addEventListener('click', () => dlg.close())
          $('#saveExport', dlg).addEventListener('click', () => {
            rememberCut()
            deliver()
          })
        },
      })
      return false
    }
    return true
  }

  function deliver() {
    if (!cutExportReady()) return
    const caption = $('#cutText') ? $('#cutText').value : '风吹过山脊'
    sheet({
      title: '成片、字幕与工程交接',
      overline: 'Export',
      html:
        artBox('本地样片 · 无原声') +
        pick('成片规格', ['1080p', '720p'], 'exportSpec') +
        `<div class="row" style="margin-top:12px">` +
        `<button type="button" class="btn" id="exportSrt">导出字幕</button>` +
        `<button type="button" class="btn" id="recordBtn">下载示例视频</button>` +
        `<button type="button" class="btn" id="projectZip">工程 ZIP</button>` +
        `<button type="button" class="btn" id="projectJson">工程草稿</button>` +
        `<button type="button" class="btn primary" id="handoff">交接至工程</button>` +
        `</div>`,
      onOpen(dlg) {
        $('#exportSrt', dlg).addEventListener('click', () => {
          OS.download('字幕.srt', '1\n00:00:00,000 --> 00:00:05,000\n' + caption, 'text/plain')
          toast('已导出字幕')
        })
        $('#recordBtn', dlg).addEventListener('click', (ev) => OS.recordDemo(ev.currentTarget))
        $('#projectZip', dlg).addEventListener('click', exportProject)
        $('#projectJson', dlg).addEventListener('click', () => {
          OS.download('工程.json', JSON.stringify({ cut: state.cut, cutVersion: state.cutVersion, annotations: state.annotations, caption }))
          toast('已导出工程草稿')
        })
        $('#handoff', dlg).addEventListener('click', () => {
          dlg.close()
          openCut(state.cut)
        })
      },
    })
  }

  function exportProject() {
    if (!cutExportReady()) return
    const e = editState()
    const data = { cutVersion: state.cutVersion, caption: e.caption, tracks: e.tracks, annotations: state.annotations, versions: e.versions, book: state.cut ? bookData() : null }
    const blob = OS.zipStore([
      ['工程.json', JSON.stringify(data)],
      ['字幕.srt', '1\n00:00:00,000 --> 00:00:05,000\n' + e.caption],
    ])
    OS.download('工程-V' + state.cutVersion + '.zip', blob, 'application/zip')
    toast('已导出工程 ZIP')
  }

  function cutConflict(e) {
    const latest = e.versions.find((x) => x.v === state.cutVersion)
    sheet({
      title: '版本冲突',
      overline: 'Conflict',
      html:
        `<div class="card"><h3>当前草稿 · V${e.baseVersion}</h3><p class="lead">${esc(e.caption)}</p></div>` +
        `<div class="card" style="margin-top:10px"><h3>最新保存 · V${state.cutVersion}</h3><p class="lead">${esc(latest ? latest.caption : '')}</p></div>` +
        `<p class="lead">旧修订无法覆盖新版。可下载草稿，或放弃当前修改并回到最新版本。</p>` +
        `<div class="row"><button type="button" class="btn" id="keepDraft">保留草稿</button><button type="button" class="btn" id="downloadDraft">下载草稿</button><button type="button" class="btn primary" id="loadLatest">载入最新版本</button></div>`,
      onOpen(dlg) {
        $('#keepDraft', dlg).addEventListener('click', () => dlg.close())
        $('#downloadDraft', dlg).addEventListener('click', () => OS.download('本地草稿.json', JSON.stringify(snapshot(e, e.baseVersion))))
        $('#loadLatest', dlg).addEventListener('click', () => {
          Object.assign(e, clone({ caption: latest.caption, tracks: latest.tracks }))
          delete e.beforeDraft
          delete e.baseVersion
          dlg.close()
          keepEditData()
          render()
        })
      },
    })
  }

  function historyPanel(finished) {
    if (!state.currentKey) swapCut()
    const e = editState()
    sheet({
      title: finished ? '历史成片' : '历史任务',
      overline: 'History',
      html:
        (e.removed ? '<p class="lead">暂无活动成片</p>' : artBox((state.cut ? state.bookTitle : '沙丘之上') + ' · 第 ' + state.cutVersion + ' 版')) +
        `<div class="row" style="margin:10px 0"><span class="tag">${e.paused ? '已暂停' : '可编辑'}</span><span class="grow"></span>` +
        `<button type="button" class="btn small" id="resumeEdit">恢复编辑</button>` +
        `<button type="button" class="btn small" id="openVersions">版本历史</button>` +
        `<button type="button" class="btn small" id="togglePause">${e.paused ? '继续任务' : '暂停续作'}</button>` +
        `<button type="button" class="btn small" id="moveRemoved">移入已删除</button></div>` +
        `<button type="button" class="btn small" id="openRemoved">已删除</button>`,
      onOpen(dlg) {
        $('#resumeEdit', dlg).addEventListener('click', () => {
          e.paused = false
          keepEditData()
          dlg.close()
          if (location.hash === '#cy-edit') render()
          else location.hash = 'cy-edit'
        })
        $('#openVersions', dlg).addEventListener('click', versions)
        $('#togglePause', dlg).addEventListener('click', () => {
          e.paused = !e.paused
          keepEditData()
          historyPanel(finished)
        })
        $('#moveRemoved', dlg).addEventListener('click', () => {
          sheet({
            title: '移入已删除',
            html: `<p class="lead">移入后可在保留期内恢复。</p><div class="row"><button type="button" class="btn" id="cancelRemove">取消</button><button type="button" class="btn danger" id="confirmRemove">确认删除</button></div>`,
            onOpen(d2) {
              $('#cancelRemove', d2).addEventListener('click', () => historyPanel(finished))
              $('#confirmRemove', d2).addEventListener('click', () => {
                e.removed = true
                keepEditData()
                historyPanel(finished)
              })
            },
          })
        })
        $('#openRemoved', dlg).addEventListener('click', () => {
          sheet({
            title: '已删除',
            html:
              `<p class="lead">已删除成片保留 60 天，可在保留期内恢复。原型仅演示恢复流程。</p>` +
              (e.removed
                ? artBox('已删除 · 版本 ' + state.cutVersion) + `<div class="row" style="margin-top:10px"><button type="button" class="btn primary" id="restoreRemoved">恢复</button></div>`
                : '<p class="lead">暂无已删除成片</p>'),
            onOpen(d2) {
              const r = $('#restoreRemoved', d2)
              if (r)
                r.addEventListener('click', () => {
                  e.removed = false
                  keepEditData()
                  historyPanel(finished)
                })
            },
          })
        })
      },
    })
  }

  function versions() {
    const e = editState()
    sheet({
      title: '历史版本',
      overline: 'Versions',
      html:
        [...e.versions]
          .reverse()
          .map(
            (v) =>
              `<div class="table-row" style="margin-bottom:6px"><div class="cell"><b>版本 ${v.v}</b><small>${esc((v.caption || '').slice(0, 20))}</small></div><button type="button" class="btn small" data-view-cut="${v.v}">查看</button></div>`,
          )
          .join('') || '<p class="lead">暂无版本</p>',
      onOpen(dlg) {
        $$('[data-view-cut]', dlg).forEach((b) => b.addEventListener('click', () => viewCut(Number(b.dataset.viewCut))))
      },
    })
  }

  function viewCut(v) {
    const e = editState()
    const data = e.versions.find((x) => x.v === v) || { v: state.cutVersion, tracks: e.tracks, caption: e.caption, annotations: state.annotations }
    sheet({
      title: '版本 ' + v,
      overline: 'Version',
      html:
        artBox('版本预览') +
        note(data.caption, 'oldCaption', '版本字幕') +
        `<div class="row" style="margin-top:10px"><button type="button" class="btn" id="dlOld">下载旧版示例</button><button type="button" class="btn" id="exportOld">导出版本</button><button type="button" class="btn" id="editOld">基于此版编辑</button><button type="button" class="btn" id="backVersions">返回历史</button></div>`,
      onOpen(dlg) {
        $('#dlOld', dlg).addEventListener('click', (ev) => OS.recordDemo(ev.currentTarget))
        $('#exportOld', dlg).addEventListener('click', () => OS.download('工程-V' + v + '.json', JSON.stringify(data)))
        $('#editOld', dlg).addEventListener('click', () => openCutRevision(v))
        $('#backVersions', dlg).addEventListener('click', versions)
      },
    })
  }

  function openCutRevision(v) {
    const e = editState()
    const old = e.versions.find((x) => x.v === v)
    if (!old) return report('未找到工程版本')
    if (e.baseVersion == null) e.beforeDraft = { caption: e.caption, tracks: clone(e.tracks) }
    e.baseVersion = v
    e.caption = old.caption
    e.tracks = clone(old.tracks)
    closeSheet()
    if (location.hash === '#cy-edit') render()
    else location.hash = 'cy-edit'
    toast('正编辑 V' + v + ' 的副本')
  }

  /* ─────────────── 替换镜头与音效 ─────────────── */

  function setTrack(i, next) {
    const tracks = editState().tracks
    const old = tracks[i]
    tracks[i] = next
    for (const m of state.localShots) if (m.name === old?.name && m.src === old.src && !Object.values(tracks).some((v) => v.name === m.name && v.src === m.src)) m.used = false
    closeSheet()
    showTrack(i)
  }

  function restoreShot(i, all) {
    const t = editState().tracks[i]
    setTrack(i, all ? {} : { muted: t.muted, zoom: t.zoom })
    toast(all ? '已还原镜头' : '已取消替换，保留音效和缩放')
  }

  function trackPanel() {
    if (player.run) togglePlay()
    const i = trackNo()
    const t = { ...editState().tracks[i] }
    const seconds = trackLength(i)
    sheet({
      title: '镜头 ' + (i + 1),
      overline: 'Shot',
      html:
        `<div id="focusFrame" class="art" style="margin-bottom:10px"><span id="trackLabel"></span></div>` +
        filePick('替换画面', 'video/*,image/*') +
        `<div class="pair"><label class="field"><span>横向焦点 <output id="focusXVal">${t.x ?? 50}%</output></span><input type="range" id="focusX" min="0" max="100" value="${t.x ?? 50}" aria-label="横向焦点"></label>` +
        `<label class="field"><span>纵向焦点 <output id="focusYVal">${t.y ?? 50}%</output></span><input type="range" id="focusY" min="0" max="100" value="${t.y ?? 50}" aria-label="纵向焦点"></label></div>` +
        `<div id="trimPane" hidden><label class="field"><span>素材片段起点 · 秒</span><input type="number" id="sourceIn" step="0.01" min="0" value="${Number(t.start || 0)}"></label>` +
        `<label class="field"><span>重新选段</span><input type="range" id="trimSlider" min="0" max="0" step="0.01" value="0" aria-label="重新选段"></label><small id="trimText" style="color:var(--os-color-text-muted)"></small>` +
        `<div class="row" style="margin-bottom:10px"><button type="button" class="btn small" id="focusIn">重新选段</button><button type="button" class="btn small trimPreview" id="trimPreview">预览选段</button></div></div>` +
        checkBox('启用本镜音效', 'shotSound', !t.muted) +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn primary" id="applyShot">应用镜头</button>${t.name ? '<button type="button" class="btn" id="cancelShot">取消替换</button>' : ''}<button type="button" class="btn" id="resetShot">还原镜头</button></div>`,
      onOpen(dlg) {
        const panel = $('#focusFrame', dlg)
        const start = $('#sourceIn', dlg)
        const slider = $('#trimSlider', dlg)
        const ok = $('#applyShot', dlg)
        const focus = () => {
          t.x = +$('#focusX', dlg).value
          t.y = +$('#focusY', dlg).value
          $('#focusXVal', dlg).textContent = t.x + '%'
          $('#focusYVal', dlg).textContent = t.y + '%'
          panel.style.backgroundPosition = `${t.x}% ${t.y}%`
          if (panel.firstChild) panel.firstChild.style.objectPosition = `${t.x}% ${t.y}%`
        }
        $('#focusX', dlg).addEventListener('input', focus)
        $('#focusY', dlg).addEventListener('input', focus)
        const load = () => {
          $('#formError', dlg)?.remove()
          previewTrack(panel, t)
          focus()
          $('#trackLabel', dlg).textContent = (t.name || '原画面') + ' · 镜头 ' + seconds.toFixed(1) + ' 秒'
          const video = panel.querySelector('video')
          $('#trimPane', dlg).hidden = !video
          ok.disabled = !!video
          if (!video) return
          video.onerror = () => {
            if (panel.isConnected && video.isConnected) report('视频无法读取，请换一份素材')
          }
          video.onloadedmetadata = () => {
            if (!video.isConnected) return
            const limit = video.duration - seconds
            if (!Number.isFinite(limit) || limit < -0.001) return report('素材时长不足或无法定位，请更换视频')
            slider.max = String(Math.max(0, Math.floor(limit * 100) / 100))
            start.max = slider.max
            const position = () => {
              video.pause()
              const n = start.valueAsNumber
              ok.disabled = !(n >= 0 && n <= +slider.max)
              $('#trimText', dlg).textContent = ok.disabled ? '起点应在 0 至 ' + slider.max + ' 秒之间' : `${n.toFixed(2)} – ${(n + seconds).toFixed(2)} 秒 / ${video.duration.toFixed(2)} 秒`
              if (!ok.disabled) {
                t.start = n
                slider.value = n
                video.currentTime = n
              }
            }
            start.addEventListener('input', position)
            slider.addEventListener('input', () => {
              start.value = slider.value
              position()
            })
            start.value = String(t.start || 0)
            position()
            video.ontimeupdate = () => {
              if (video.currentTime >= t.start + seconds) video.pause()
            }
            $('#trimPreview', dlg).addEventListener('click', () => {
              if (!ok.disabled) {
                video.currentTime = t.start
                video.play().catch(() => report('无法播放选段'))
              }
            })
            $('#focusIn', dlg).addEventListener('click', () => {
              start.focus()
              start.select()
            })
          }
        }
        $('input[type="file"]', dlg).addEventListener('change', (e) => {
          const f = e.target.files[0]
          if (!f) return
          if (!/^(image|video)\//.test(f.type)) return report('请选择图片或视频')
          Object.assign(t, { src: URL.createObjectURL(f), name: f.name, image: f.type.startsWith('image/'), start: 0 })
          tempFiles.set(t.src, f)
          load()
        })
        ok.addEventListener('click', () => {
          t.muted = !$('#shotSound', dlg).checked
          setTrack(i, t)
        })
        const cancel = $('#cancelShot', dlg)
        if (cancel) cancel.addEventListener('click', () => restoreShot(i))
        $('#resetShot', dlg).addEventListener('click', () => restoreShot(i, true))
        load()
      },
    })
  }

  /* ─────────────── 本地素材 / 自动选镜 ─────────────── */

  function localMedia() {
    sheet({
      title: '本地素材库',
      overline: 'Local',
      html:
        filePick('选择文件', 'video/*,image/*', 'multiple') +
        `<div class="row" style="margin-bottom:10px"><label class="btn small" style="position:relative;overflow:hidden">连接文件夹<input type="file" id="folderPick" webkitdirectory multiple style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>${pick('分类', ['全部', '开场', '翻书', '内页', '远景'], 'libraryGroup')}</div>` +
        `<div id="localList" class="row"></div>`,
      onOpen(dlg) {
        const host = $('#localList', dlg)
        const group = $('#libraryGroup', dlg)
        const show = () => {
          host.innerHTML =
            state.localShots
              .map((x, i) => (group.value === '全部' || (x.category || x.name) === group.value ? `<button type="button" class="btn small" data-use-local="${i}">${esc(x.name)}${x.error ? ' · 无法读取' : ''}</button>` : ''))
              .join('') || '<p class="lead">暂无素材</p>'
          $$('[data-use-local]', host).forEach((b) => b.addEventListener('click', () => useLocal(Number(b.dataset.useLocal))))
        }
        group.addEventListener('change', show)
        $('input[type="file"]', dlg).addEventListener('change', (e) => {
          const category = group.value
          for (const f of Array.from(e.target.files || [])) {
            if (!/^(video|image)\//.test(f.type)) continue
            const m = { name: f.name, category, src: URL.createObjectURL(f), image: f.type.startsWith('image/') }
            tempFiles.set(m.src, f)
            state.localShots.push(m)
            if (!m.image) {
              const v = document.createElement('video')
              v.preload = 'metadata'
              v.onloadedmetadata = () => {
                m.duration = v.duration
                show()
              }
              v.onerror = () => {
                m.error = true
                show()
              }
              v.src = m.src
            }
          }
          e.target.value = ''
          show()
        })
        const folder = $('#folderPick', dlg)
        if (folder)
          folder.addEventListener('change', (e) => {
            for (const f of Array.from(e.target.files || [])) {
              if (!/^(video|image)\//.test(f.type) || (f.webkitRelativePath || f.name).split('/').some((n) => n.startsWith('.'))) continue
              const m = { name: f.name, category: '全部', src: URL.createObjectURL(f), image: f.type.startsWith('image/') }
              tempFiles.set(m.src, f)
              state.localShots.push(m)
            }
            show()
          })
        show()
      },
    })
  }

  function allowedShot(m) {
    return !m.skip && !m.error && !m.pending && (!m.duration || m.duration >= 1.8)
  }

  function useLocal(i) {
    const j = trackNo()
    const m = state.localShots[i]
    if (!allowedShot(m)) return report('素材已排除、时长不足或不可读取')
    m.used = true
    setTrack(j, { ...editState().tracks[j], src: m.src, name: m.name, image: m.image, start: 0 })
    toast('已选择 ' + m.name)
  }

  function selectShots(usage) {
    sheet({
      title: '自动选镜',
      overline: 'Auto',
      html:
        pick('用途', ['开场', '翻书', '内页', '远景'], 'usage', usage || '开场') +
        `<p class="lead">仅匹配当前工程及通用素材 · 优先使用未占用镜头</p>` +
        state.localShots
          .map(
            (m, i) =>
              `<div class="table-row" style="margin-bottom:6px"><div class="cell"><b>${esc(m.name)}</b><small>${m.error ? '无法读取' : m.skip ? '排除' : !allowedShot(m) ? '时长不足' : m.used ? '占用中' : '可用'}</small></div>` +
              `<button type="button" class="btn small" data-skip="${i}">${m.skip ? '重新纳入' : '排除'}</button>` +
              (m.used ? `<button type="button" class="btn small" data-release="${i}">释放</button>` : '') +
              `</div>`,
          )
          .join('') +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn primary" id="matchShot">应用选镜</button></div>`,
      onOpen(dlg) {
        $$('[data-skip]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const m = state.localShots[Number(b.dataset.skip)]
            m.skip = !m.skip
            selectShots($('#usage', dlg).value)
          }),
        )
        $$('[data-release]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            state.localShots[Number(b.dataset.release)].used = false
            selectShots($('#usage', dlg).value)
          }),
        )
        $('#matchShot', dlg).addEventListener('click', matchShot)
      },
    })
  }

  function matchShot() {
    const allowed = state.localShots.filter(allowedShot)
    const ready = allowed.filter((m) => !m.used)
    const pool = ready.length ? ready : allowed
    const order = [...new Set([$('#usage').value, '翻书', '内页', '开场', '远景'])]
    const m = order.map((k) => pool.find((v) => (v.category || v.name) === k)).find(Boolean) || pool[0]
    if (!m) return report('没有可用素材，请检查文件、时长与排除状态')
    useLocal(state.localShots.indexOf(m))
    toast('已选择 ' + m.name)
  }

  /* ─────────────── 风格图鉴 / 参考片 / 配对 / 校对 / 配乐 ─────────────── */

  function styleOwner() {
    return $('#codeText') ? codeJob() : bookData()
  }

  function stylesPanel() {
    const owner = styleOwner()
    sheet({
      title: '风格图鉴',
      overline: 'Styles',
      html:
        `<label class="field"><span class="sr-only">搜索我的风格</span><input type="search" id="findStyle" placeholder="搜索我的风格" aria-label="搜索我的风格"></label>` +
        `<div class="shelf" id="styleShelf">${state.styles.map((name, i) => `<button type="button" class="tile" data-style="${i}">${artBox('', POS[i % POS.length])}<div class="meta"><b>${esc(name)}</b><small>${owner.styles.includes(name) ? '已选' : '点击选择'}</small></div></button>`).join('')}</div>` +
        `<div style="margin:10px 0">${checkBox('批量轮换多款风格', 'cycleStyle')}</div>` +
        filePick('绑定参考片', 'video/*') +
        input('模板名称', '', 'styleName') +
        `<div class="row" style="margin-bottom:10px"><button type="button" class="btn small" id="saveStyle">保存为模板</button><button type="button" class="btn small" id="reuseLayout">沿用历史版式</button><button type="button" class="btn small" id="pickFinished">从历史成片选择</button></div>` +
        `<small id="chosenStyles" style="color:var(--os-color-text-muted)">${esc(owner.styles.join(' → '))}</small>`,
      onOpen(dlg) {
        $('#findStyle', dlg).addEventListener('input', (e) => {
          $$('[data-style]', dlg).forEach((el) => (el.hidden = !el.textContent.includes(e.target.value)))
        })
        $$('[data-style]', dlg).forEach((b) => b.addEventListener('click', () => chooseStyle(Number(b.dataset.style))))
        $('#saveStyle', dlg).addEventListener('click', () => {
          const n = $('#styleName', dlg).value.trim()
          if (n) {
            state.styles.push(n)
            keepEditData()
            stylesPanel()
          } else $('#styleName', dlg).focus()
        })
        $('#reuseLayout', dlg).addEventListener('click', reuseLayout)
        $('#pickFinished', dlg).addEventListener('click', () => historyPanel(true))
      },
    })
  }

  function chooseStyle(i) {
    const b = styleOwner()
    const name = state.styles[i]
    const file = $('#osSheet input[type="file"]')?.files[0]
    if (file) b.reference = file.name
    const cycle = $('#cycleStyle')
    if (cycle && cycle.checked) {
      b.styles = b.styles.includes(name) ? b.styles.filter((n) => n !== name) : [...b.styles, name]
      const chosen = $('#chosenStyles')
      if (chosen) chosen.textContent = b.styles.join(' → ')
    } else {
      b.styles = [name]
      closeSheet()
    }
    const choice = $('#styleChoice')
    if (choice) choice.textContent = b.styles.join(' → ')
    if ($('#codeText')) {
      b.step = 0
      code()
    } else saveBook()
  }

  function reuseLayout() {
    const b = styleOwner()
    b.reuse = true
    b.styles = [b.lastStyle || state.styles[0]]
    closeSheet()
    if ($('#codeText')) {
      b.step = 0
      code()
    } else {
      saveBook()
      render()
    }
  }

  function referencePanel() {
    let frames = []
    let images = []
    sheet({
      title: '参考片研究',
      overline: 'Reference',
      html:
        filePick('上传参考片', 'video/*') +
        `<video id="refVideo" hidden controls muted style="width:100%;max-height:200px;border-radius:10px;margin-bottom:8px"></video>` +
        `<small id="refLength" style="color:var(--os-color-text-muted)">示例片长 5 秒</small>` +
        `<div class="pair">${input('开始时间', '0', 'refFrom', 'number')}${input('结束时间', '5', 'refTo', 'number')}</div>` +
        `<div class="row"><button type="button" class="btn primary" id="analyzeRef">分析示例区间</button><button type="button" class="btn" id="toStyles">风格图鉴</button></div>`,
      onOpen(dlg) {
        const video = $('#refVideo', dlg)
        const file = $('input[type="file"]', dlg)
        file.addEventListener('change', () => {
          const f = file.files[0]
          if (!f) return
          video.hidden = false
          video.src = URL.createObjectURL(f)
          video.onloadedmetadata = () => {
            $('#refLength', dlg).textContent = f.name + ' · ' + video.duration.toFixed(3) + ' 秒'
            $('#refFrom', dlg).value = 0
            $('#refTo', dlg).value = String(Math.floor(video.duration * 1000) / 1000)
          }
        })
        $('#toStyles', dlg).addEventListener('click', stylesPanel)
        $('#analyzeRef', dlg).addEventListener('click', async () => {
          const x = Number($('#refFrom', dlg).value)
          const y = Number($('#refTo', dlg).value)
          const duration = video.src && video.duration ? video.duration : 5
          if (!(x >= 0 && y - x >= 0.5 && y <= duration)) return report('请选择片长内至少 0.5 秒的区间')
          frames = Array.from({ length: 4 }, (_, i) => Math.round(1000 * (x + ((y - x) * i) / 4)))
          images = []
          if (video.src && video.duration) {
            const c = document.createElement('canvas')
            const scale = Math.min(1, 640 / Math.max(video.videoWidth || 640, video.videoHeight || 360))
            c.width = Math.max(1, Math.round((video.videoWidth || 640) * scale))
            c.height = Math.max(1, Math.round((video.videoHeight || 360) * scale))
            for (const ms of frames) {
              await new Promise((res) => {
                video.onseeked = res
                video.currentTime = ms / 1000
                setTimeout(res, 600)
              })
              c.getContext('2d').drawImage(video, 0, 0, c.width, c.height)
              images.push(c.toDataURL('image/jpeg', 0.88))
            }
          } else {
            images = frames.map(() => OS.art)
          }
          state.proposal = { frames, images, selected: [] }
          sheet({
            title: '风格提案',
            overline: 'Proposal',
            html:
              `<p class="lead">${video.src ? '本地参考片' : '示例'} · ${x} – ${y} 秒 · 请选择三张不同关键帧</p>` +
              `<div class="shelf" id="propShelf">${images.map((src, i) => `<button type="button" class="tile" data-frame="${i}" aria-pressed="false"><img class="art" src="${src}" alt="参考帧 ${i + 1}" style="object-fit:cover"><div class="meta"><b>${frames[i]} ms</b><small>关键帧 ${i + 1}</small></div></button>`).join('')}</div>` +
              `<p class="lead" id="approvedCount" style="margin-top:8px">已选 0 / 3</p>` +
              `<button type="button" class="btn primary" id="useProposal">采用提案</button>`,
            onOpen(d2) {
              const sel = state.proposal.selected
              $$('[data-frame]', d2).forEach((b) =>
                b.addEventListener('click', () => {
                  const i = Number(b.dataset.frame)
                  if (sel.includes(i)) sel.splice(sel.indexOf(i), 1)
                  else if (sel.length < 3) sel.push(i)
                  $$('[data-frame]', d2).forEach((el) => el.setAttribute('aria-pressed', String(sel.includes(Number(el.dataset.frame)))))
                  $('#approvedCount', d2).textContent = '已选 ' + sel.length + ' / 3'
                }),
              )
              $('#useProposal', d2).addEventListener('click', () => {
                if (sel.length !== 3) return report('需要三张关键帧')
                Object.assign(codeJob(), state.proposal)
                codeJob().step = 1
                d2.close()
                if (location.hash === '#cy-1') render()
                else location.hash = 'cy-1'
              })
            },
          })
        })
      },
    })
  }

  function matches(files) {
    const unique = [...new Map(files.map((f) => [f.name, f])).values()]
    const texts = unique.filter((f) => /\.(txt|md|docx)$/i.test(f.name))
    const base = (f) => f.name.replace(/\.\w+$/, '')
    const number = (f) => (base(f).match(/\d+/) || [])[0]
    return unique
      .filter((f) => !texts.includes(f))
      .slice(0, 30)
      .map((f) => {
        let candidates = texts.filter((t) => base(t) === base(f))
        if (!candidates.length && number(f)) candidates = texts.filter((t) => number(t) === number(f))
        return { file: f, options: texts, copy: candidates.length === 1 ? candidates[0].name : candidates.length ? '需手动确认' : '不使用文案' }
      })
  }

  function pairing(isBook) {
    sheet({
      title: isBook ? '配音与原稿' : '口播与文案配对',
      overline: 'Pairing',
      html:
        filePick('多选媒体和文案', (isBook ? 'audio/*' : 'video/*') + ',.txt,.md,.docx', 'multiple') +
        `<p class="lead">同名优先，按编号匹配。重复文件跳过，最多 30 条。</p>` +
        `<div id="matches"></div>` +
        `<button type="button" class="btn primary" id="confirmPair">确认配对</button>`,
      onOpen(dlg) {
        const inp = $('input[type="file"]', dlg)
        let rows = isBook ? state.batchFiles : state.pairings
        const view_ = () => {
          $('#matches', dlg).innerHTML = rows
            .map(
              (v, i) =>
                `<label class="field"><span>${esc(v.file.name)}</span><select data-pair="${i}">${['需手动确认', '不使用文案', ...v.options.map((t) => t.name)].map((o) => `<option${o === v.copy ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`,
            )
            .join('')
        }
        view_()
        inp.addEventListener('change', () => {
          rows = matches([...inp.files])
          view_()
        })
        $('#confirmPair', dlg).addEventListener('click', () => {
          const next = rows.map((v, i) => ({ ...v, copy: $(`[data-pair="${i}"]`, dlg).value }))
          if (!next.length || next.some((v) => v.copy === '需手动确认')) return report('请补全配对')
          if (isBook) state.batchFiles = next
          else {
            state.pairings = next
            state.codeIndex = 0
          }
          dlg.close()
          if (isBook) render()
          else code()
        })
      },
    })
  }

  function silence() {
    sheet({
      title: '缩短停顿',
      overline: 'Silence',
      html: waves() + input('标记超过（秒）', '0.8', 'silA', 'number') + input('保留停顿（秒）', '0.3', 'silB', 'number') + pick('处理范围', ['仅长气口', '全片'], 'silRange') + `<button type="button" class="btn primary" id="applySil">预览调整</button>`,
      onOpen(dlg) {
        $('#applySil', dlg).addEventListener('click', () => {
          dlg.close()
          toast('已更新预览')
        })
      },
    })
  }

  function proofread() {
    const t = $('#bookCopy')
    const value = t ? t.value : bookData().text
    sheet({
      title: '原稿校对',
      overline: 'Proofread',
      html: note(value, 'copyedit', '原稿校对') + `<button type="button" class="btn primary" id="applyProof">应用修改</button>`,
      onOpen(dlg) {
        $('#applyProof', dlg).addEventListener('click', () => {
          const el = $('#bookCopy')
          if (el) el.value = $('#copyedit', dlg).value
          saveBook()
          dlg.close()
        })
      },
    })
  }

  function importCopy() {
    sheet({
      title: '导入文案',
      overline: 'Import',
      html: filePick('原稿', '.docx,.txt,.md') + `<button type="button" class="btn primary" id="loadCopy">读取原稿</button>`,
      onOpen(dlg) {
        $('#loadCopy', dlg).addEventListener('click', async () => {
          try {
            const f = $('input[type="file"]', dlg).files[0]
            const text = await manuscript(f)
            const el = $('#bookCopy')
            if (el) el.value = text
            saveBook()
            dlg.close()
          } catch (e) {
            report(e.message)
          }
        })
      },
    })
  }

  async function manuscript(file) {
    if (!file) throw new Error('请选择原稿')
    if (file.size > 10485760) throw new Error('离线原稿不能超过 10 MB')
    let text = ''
    if (/\.docx$/i.test(file.name)) {
      const pack = await unzipStore(file)
      const xml = pack.get('word/document.xml')
      if (!xml) throw new Error('文档内容缺失')
      const d = new DOMParser().parseFromString(new TextDecoder().decode(xml), 'application/xml')
      text = [...d.getElementsByTagNameNS('*', 'p')].map((p) => p.textContent).join('\n')
    } else text = await file.text()
    if (!text.trim() || text.length > 100000) throw new Error('原稿为空或过长')
    return text
  }

  async function unzipStore(file) {
    const buf = new Uint8Array(await file.arrayBuffer())
    const dv = new DataView(buf.buffer)
    let e = buf.length - 22
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--
    if (e < 0) throw new Error('归档损坏')
    const count = dv.getUint16(e + 10, true)
    let pos = dv.getUint32(e + 16, true)
    const out = new Map()
    for (let k = 0; k < count; k++) {
      if (dv.getUint32(pos, true) !== 0x02014b50) throw new Error('目录损坏')
      const method = dv.getUint16(pos + 10, true)
      const size = dv.getUint32(pos + 20, true)
      const nameLen = dv.getUint16(pos + 28, true)
      const extraLen = dv.getUint16(pos + 30, true)
      const commentLen = dv.getUint16(pos + 32, true)
      const local = dv.getUint32(pos + 42, true)
      const name = new TextDecoder().decode(buf.subarray(pos + 46, pos + 46 + nameLen))
      if (method !== 0) throw new Error('仅支持未压缩归档')
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true)
      out.set(name, buf.subarray(start, start + size))
      pos += 46 + nameLen + extraLen + commentLen
    }
    return out
  }

  function insertShot() {
    const b = bookData()
    sheet({
      title: '添加截图',
      overline: 'Stills',
      html:
        filePick('图片', 'image/*') +
        input('出现时间（秒）', '0.75', 'stamp', 'number') +
        `<button type="button" class="btn primary" id="insertStill">插入截图</button>` +
        `<div style="margin-top:10px">${b.marks.map((m, i) => `<div class="table-row" style="margin-bottom:6px"><div class="cell"><b>${esc(m.name)}</b><small>${m.time} 秒 · 第 ${Math.ceil(m.time * 30)} 帧</small></div><button type="button" class="btn small" data-rm-mark="${i}">移除</button></div>`).join('')}</div>`,
      onOpen(dlg) {
        $('#insertStill', dlg).addEventListener('click', () => {
          const file = $('input[type="file"]', dlg).files[0]
          const time = Number($('#stamp', dlg).value)
          if (!file || !file.type.startsWith('image/') || !(time >= 0 && Number.isFinite(time))) return report('请选择图片并核对时间')
          b.marks.push({ name: file.name, time, bytes: file.size, src: URL.createObjectURL(file) })
          saveBook()
          insertShot()
        })
        $$('[data-rm-mark]', dlg).forEach((btn) =>
          btn.addEventListener('click', () => {
            b.marks.splice(Number(btn.dataset.rmMark), 1)
            saveBook()
            insertShot()
          }),
        )
      },
    })
  }

  function soundMix() {
    const b = bookData()
    const m = b.mix || {}
    sheet({
      title: '动作音效与配乐',
      overline: 'Sound',
      html:
        pick('音效', ['自然', '轻柔', '关闭'], 'fx', m.fx) +
        pick('背景音乐', ['关闭', '从素材库选择', '本地音乐'], 'music', m.music) +
        filePick('选择配乐', 'audio/*') +
        `<label class="field"><span>音量 <output id="mixVol">${Number(m.volume ?? 60)}%</output></span><input type="range" id="volume" min="0" max="100" value="${Number(m.volume ?? 60)}" aria-label="音量"></label>` +
        waves() +
        `<button type="button" class="btn primary" id="applyMix">应用</button>`,
      onOpen(dlg) {
        $('#volume', dlg).addEventListener('input', (e) => {
          $('#mixVol', dlg).textContent = e.target.value + '%'
          OS.syncRange(e.target)
        })
        OS.syncRange($('#volume', dlg))
        $('#applyMix', dlg).addEventListener('click', () => {
          b.mix = { fx: $('#fx', dlg).value, music: $('#music', dlg).value, volume: $('#volume', dlg).value, file: $('input[type="file"]', dlg).files[0]?.name || b.mix?.file }
          saveBook()
          dlg.close()
        })
      },
    })
  }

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
        if (location.hash === '#cy-book') render()
        else location.hash = 'cy-book'
      }),
    )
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
          const count = Number($('#pageCount', dlg).value) || (source.match(/\/Type\s*\/Page\b/g) || []).length || Number((source.match(/\/Count\s+(\d+)/) || [])[1]) || 1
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
          if (location.hash === '#cy-2') render()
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
    render()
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
        state.batchFiles = matches([...firstFile.files])
        render()
      })
    const bp = $('#batchPair')
    if (bp) bp.addEventListener('click', () => pairing(true))
    const cb = $('#clearBatch')
    if (cb)
      cb.addEventListener('click', () => {
        state.batchFiles = []
        render()
      })
    $('#importCopyBtn').addEventListener('click', importCopy)
    $('#clearCopy').addEventListener('click', () => {
      $('#bookCopy').value = ''
      saveBook()
    })
    $('#proofreadBtn').addEventListener('click', proofread)
    $('#insertShotBtn').addEventListener('click', insertShot)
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
    $('#stylesBtn').addEventListener('click', stylesPanel)
    $('#soundMixBtn').addEventListener('click', soundMix)
    $('#managePages').addEventListener('click', () => showPage())
    $('#reviewBookBtn').addEventListener('click', reviewBook)
    $('#makeBtn').addEventListener('click', bookResult)
    $('#batchTaskRow').innerHTML = saveBatchTask()
    $('#batchTaskRow [data-batch-view]')?.addEventListener('click', batchView)
    $$('#batchTaskRow [data-project-index]').forEach((btn) => {
      btn.addEventListener('click', () => openBatchProject(Number(btn.dataset.projectIndex)))
    })
  }

  function saveBatchTask() {
    const jobs = bookData().jobs || []
    return (
      (jobs.length ? `<button type="button" class="btn small" data-batch-view>查看批次</button>` : '') +
      jobs.map((j, i) => (j.project && j.status.includes('完成') ? `<button type="button" class="btn small" data-project-index="${i}">${esc(j.name)} · 打开工程</button>` : '')).join('')
    )
  }

  function bookResult() {
    saveBook()
    const b = bookData()
    b.lastStyle = b.styles[0] || state.styles[0]
    if (state.bookMode === 2) {
      sheet({
        title: '分步确认',
        overline: 'Step',
        html: pick('排版', ['A · 图文', 'B · 跨页', 'C · 旁白'], 'proofLayout', b.proof) + `<button type="button" class="btn primary" id="confirmProof">确认排版</button>`,
        onOpen(dlg) {
          $('#confirmProof', dlg).addEventListener('click', () => {
            b.proof = $('#proofLayout', dlg).value
            saveBook()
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
    const job = bookData().jobs.find((j) => j.status === '排队中')
    if (job) {
      job.status = job.fail ? '模拟失败' : '完成'
      job.project = job.auto && !job.fail
    }
    batchView()
  }

  function batchView() {
    const b = bookData()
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
            for (const j of bookData().jobs) if (j.status === '模拟失败') { j.status = '重试完成'; j.project = j.auto }
            batchView()
          })
        const cb = $('#cancelBatch', dlg)
        if (cb)
          cb.addEventListener('click', () => {
            for (const j of bookData().jobs) if (['排队中', '模拟失败'].includes(j.status)) { j.status = '已取消'; j.project = false }
            batchView()
          })
      },
    })
  }

  function openBatchProject(i) {
    const job = bookData().jobs[i]
    if (!job || !job.status.includes('完成')) return
    job.project = true
    keepEditData()
    state.jobIndex = i
    state.cut = 1
    closeSheet()
    if (location.hash === '#cy-edit') render()
    else location.hash = 'cy-edit'
  }

  function supplement(i) {
    const j = bookData().jobs[i]
    if (!j || j.status !== '模拟失败') return batchView()
    sheet({
      title: '补稿',
      html: note('', 'fixCopy', '补稿内容') + `<button type="button" class="btn primary" id="fixSubmit">补稿重提</button>`,
      onOpen(dlg) {
        $('#fixSubmit', dlg).addEventListener('click', () => {
          if (j !== bookData().jobs[i] || j.status !== '模拟失败') return batchView()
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
    const b = bookData()
    b.approved = bookFingerprint(b)
    b.history = b.history || []
    b.history.push(clone({ text: b.text, layout: b.layout, styles: b.styles, marks: b.marks, proof: b.proof }))
    saveBook()
    state.jobIndex = -1
    openCut(1)
  }

  function reviewBook() {
    const b = bookData()
    sheet({
      title: '图书成片与审批',
      overline: 'Review',
      html:
        `<p class="lead">${b.approved === bookFingerprint(b) ? '版式已通过' : '待重新审批'}</p>` +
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
          render()
          bookResult()
        })
        const vb = $('#viewBatchBtn', dlg)
        if (vb) vb.addEventListener('click', batchView)
        $$('[data-reuse]', dlg).forEach((btn) =>
          btn.addEventListener('click', () => {
            const h = bookData().history[Number(btn.dataset.reuse)]
            b.layout = h.layout
            b.styles = [...h.styles]
            b.proof = h.proof
            saveBook()
            dlg.close()
            render()
          }),
        )
        $$('[data-dl-hist]', dlg).forEach((btn) => btn.addEventListener('click', (ev) => OS.recordDemo(ev.currentTarget)))
      },
    })
  }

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
    const inputs = $$('#view .file-drop input[type="file"]')
    const onFile = () => {
      const video = inputs[0].files[0]
      const doc = inputs[1].files[0]
      if (!video) return
      const item = matches([video, ...(doc ? [doc] : [])])[0]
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
    const cl = $('#codeLayout')
    if (cl) cl.addEventListener('change', (e) => (j.layout = e.target.value))
    $('#pairingBtn').addEventListener('click', () => pairing(false))
    $('#pairingBatchBtn').addEventListener('click', () => pairing(false))
    $('#stylesBtn').addEventListener('click', stylesPanel)
    $('#referenceBtn').addEventListener('click', referencePanel)
    $('#silenceBtn').addEventListener('click', silence)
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
        historyPanel()
      }),
    )
    $$('[data-code-cut]').forEach((b) =>
      b.addEventListener('click', () => {
        state.codeIndex = Number(b.dataset.codeCut)
        openCut(0)
      }),
    )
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

  /* ─────────────── 取帧批注（CY-007 增强） ─────────────── */

  const FPS = 24
  const TOTAL = 240
  const VERSIONS = {
    sample: { name: '样片 v3', file: 'CY-042_sample_v3.mp4', watermark: '样片 · 仅供校对', subtitle: '“等雾散了，我们就启程。”', color: '#f3b563' },
    final: { name: '成片 v4', file: 'CY-042_final_v4.mp4', watermark: '成片 · v4', subtitle: '', color: '#72dfc0' },
    history: { name: '历史输出 v2', file: 'CY-042_export_v2.mp4', watermark: '历史输出 · 12-18', subtitle: '', color: '#b39bff' },
  }
  const frameState = { version: 'sample', frame: 86, playing: false, zoom: 100, panX: 0, panY: 0, expanded: false }
  let frameRaf = 0
  let frameLast = 0

  const pad2 = (n) => String(n).padStart(2, '0')
  const timecode = (f) => {
    const t = Math.floor(f / FPS)
    return `${pad2(Math.floor(t / 3600))}:${pad2(Math.floor(t / 60) % 60)}:${pad2(t % 60)}:${pad2(f % FPS)}`
  }
  const sec3 = (f) => (f / FPS).toFixed(3)
  const sec2 = (f) => (f / FPS).toFixed(2)
  const curFrame = () => Math.max(0, Math.min(TOTAL - 1, Math.round(frameState.frame)))

  function buildFrame() {
    if (state.frameSeek != null) {
      frameState.frame = Math.max(0, Math.min(TOTAL - 1, Math.round((Number(state.frameSeek) / 1000) * FPS)))
      state.frameSeek = null
      store.del('cyFrameSeek')
    }
    view.innerHTML =
      `<div class="frame-workspace" id="frameWorkspace">` +
      `<section class="frame-left">` +
      `<div class="frame-bar">` +
      `<a class="icon-btn" href="#cy-edit" aria-label="返回剪辑">${ico('arrow-left')}</a>` +
      `<span class="tag accent">CY-007</span><h1>取帧批注</h1><span class="frame-desc">沙丘之上 · 第二集</span>` +
      `<div class="zoom-tools" role="group" aria-label="预览缩放">` +
      `<button type="button" id="zoomOut" aria-label="缩小画面">−</button><button type="button" id="zoomReset" aria-label="恢复原始比例">100%</button><button type="button" id="zoomIn" aria-label="放大画面">＋</button>` +
      `<button type="button" id="expand" aria-label="展开预览" aria-pressed="false">${ico('expand')}</button></div>` +
      `<div class="version-switch" role="tablist" aria-label="视频版本">` +
      Object.entries(VERSIONS).map(([k, v]) => `<button type="button" class="version-tab" role="tab" aria-selected="${k === frameState.version}" data-version="${k}">${v.name}</button>`).join('') +
      `</div></div>` +
      `<div class="frame-stage"><div class="stage-inner">` +
      `<div class="frame-scene" id="frameScene">` +
      `<span class="watermark" id="watermark"></span>` +
      `<span class="subtitle" id="frameSubtitle"></span>` +
      `<div class="hud"><span id="hudTc"></span><span id="hudFrame"></span><span id="hudSec"></span></div>` +
      `<button type="button" class="frame-bigplay" id="bigPlay" aria-label="播放">${ico('play')}</button>` +
      `</div></div></div>` +
      `<section class="timeline-panel" aria-label="播放控制与时间轴">` +
      `<div class="timeline-transport">` +
      `<button type="button" class="icon-btn" id="prevFrame" aria-label="上一帧">${ico('skip-back')}</button>` +
      `<button type="button" class="play-btn" id="playToggle" aria-label="播放">${ico('play')}</button>` +
      `<button type="button" class="icon-btn" id="nextFrame" aria-label="下一帧">${ico('skip-forward')}</button>` +
      `<span class="tc" id="tcMain"></span><span class="tc-sub"><span id="secMain"></span> · <span id="frameMain"></span></span>` +
      `<span class="fps-chip">24 fps · 0.041667 s / 帧</span>` +
      `</div>` +
      `<div class="scrub-wrap">` +
      `<div class="scrub" id="scrub" role="slider" tabindex="0" aria-label="时间轴，拖动或按左右键逐帧" aria-valuemin="0" aria-valuemax="${TOTAL - 1}" aria-valuenow="86">` +
      `<div class="filmstrip" id="filmstrip" aria-hidden="true"></div>` +
      `<div class="playhead" id="playhead"></div>` +
      `<div class="ruler" aria-hidden="true"><span>00:00</span><span>00:02</span><span>00:04</span><span>00:06</span><span>00:08</span><span>00:10</span></div>` +
      `</div>` +
      `<div class="markers" id="markers"></div>` +
      `</div></section></section>` +
      `<aside class="frame-side" aria-label="批注面板">` +
      `<div class="side-head"><h2>批注</h2><span class="tag" id="noteCount">0 条</span></div>` +
      `<div class="side-body">` +
      `<div class="source-card" id="sourceCard"><span class="dot" id="sourceDot"></span><div class="grow"><b id="sourceName"></b><small id="sourceFile"></small></div></div>` +
      `<div class="compose">` +
      `<div class="row" style="justify-content:space-between"><span class="overline">当前帧</span><small id="composePos" style="color:var(--os-color-text-muted)"></small></div>` +
      `<div class="frame-thumb" id="previewThumb"><span class="badge" id="previewBadge"></span></div>` +
      `<p class="lead" id="attachLabel" style="margin:6px 0"></p>` +
      `<textarea id="noteInput" maxlength="200" placeholder="这一帧有什么问题，或希望怎么改？" aria-label="批注内容"></textarea>` +
      `<div class="foot"><span><span id="charCount">0</span> / 200</span><span>⌘ + Enter</span></div>` +
      `<div class="quick-row" aria-label="快捷批注"><button type="button" data-quick="字幕上移">字幕上移</button><button type="button" data-quick="色调暖一点">色调暖一点</button><button type="button" data-quick="放慢节奏">放慢节奏</button></div>` +
      `<button type="button" class="btn primary wide" id="submitBtn" disabled>提交批注</button>` +
      `</div>` +
      `<div class="row" style="justify-content:space-between"><h3 style="margin:0">批注记录</h3><button type="button" class="btn small" id="annHistoryBtn">改片记录</button></div>` +
      `<div id="noteList" class="stack" style="gap:6px" aria-live="polite"></div>` +
      `</div></aside></div>`

    const strip = $('#filmstrip')
    strip.innerHTML = Array.from({ length: 15 }, (_, i) => `<div class="film-cell" style="background-position:${((i / 14) * 100).toFixed(1)}% 50%"></div>`).join('')
    wireFrame()
    updateFrame()
  }

  function applyZoom() {
    const scene = $('#frameScene')
    if (!scene) return
    scene.style.transform = `translate(${frameState.panX}px, ${frameState.panY}px) scale(${frameState.zoom / 100})`
    const reset = $('#zoomReset')
    if (reset) reset.textContent = frameState.zoom + '%'
  }

  function updateFrame() {
    const v = VERSIONS[frameState.version]
    const frame = curFrame()
    const p = frame / TOTAL
    const tc = timecode(frame)
    const s3 = sec3(frame)
    const scene = $('#frameScene')
    if (!scene) return
    scene.dataset.version = frameState.version
    scene.style.backgroundPosition = `${(p * 100).toFixed(1)}% 50%`
    const wm = $('#watermark')
    if (wm) wm.textContent = v.watermark
    const sub = $('#frameSubtitle')
    if (sub) {
      sub.textContent = v.subtitle
      sub.hidden = !v.subtitle
    }
    $('#hudTc').textContent = tc
    $('#hudFrame').textContent = '帧 ' + String(frame).padStart(4, '0')
    $('#hudSec').textContent = s3 + ' s'
    $('#tcMain').textContent = tc
    $('#secMain').textContent = s3 + ' s'
    $('#frameMain').textContent = '帧 ' + String(frame).padStart(4, '0') + ' / ' + TOTAL
    const playhead = $('#playhead')
    if (playhead) playhead.style.left = (p * 100).toFixed(3) + '%'
    const scrub = $('#scrub')
    scrub.setAttribute('aria-valuenow', String(frame))
    scrub.setAttribute('aria-valuetext', `${tc}，${s3} 秒，帧 ${String(frame).padStart(4, '0')}`)
    $('#sourceName').textContent = v.name
    $('#sourceFile').textContent = v.file
    $('#sourceDot').style.setProperty('--dot', v.color)
    $('#composePos').textContent = '帧 ' + String(frame).padStart(4, '0') + ' · ' + tc
    $('#previewBadge').textContent = sec2(frame) + ' s'
    $('#attachLabel').textContent = v.file + ' · ' + sec2(frame) + ' s'
    $('#previewThumb').style.backgroundPosition = `${(p * 100).toFixed(1)}% 50%`
    $('#playToggle').setAttribute('aria-label', frameState.playing ? '暂停' : '播放')
    $('#playToggle').innerHTML = ico(frameState.playing ? 'pause' : 'play')
    $('#bigPlay').innerHTML = ico(frameState.playing ? 'pause' : 'play')
    $('#bigPlay').classList.toggle('playing', frameState.playing)
    $$('.version-tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.version === frameState.version)))
    applyZoom()
    renderMarkers()
    syncNoteStates()
  }

  function renderNotes() {
    const list = $('#noteList')
    if (!list) return
    list.innerHTML =
      state.annotations
        .map((a) => {
          const v = VERSIONS[a.version] || VERSIONS.sample
          return (
            `<article class="note-card" data-id="${esc(a.id)}"><button type="button" class="note-main" aria-label="回看 ${esc(v.name)} 帧 ${a.frame} 批注">` +
            `<span class="note-top"><span class="v-badge" style="--dot:${v.color}">${esc(v.name)}</span><span>${sec2(a.frame)} s</span><span>#${String(a.frame).padStart(4, '0')}</span></span>` +
            `<span class="note-body" style="display:block">${esc(a.text)}</span></button></article>`
          )
        })
        .join('') || '<p class="lead">还没有批注，写下第一条吧。</p>'
    $$('.note-main', list).forEach((b) => b.addEventListener('click', () => focusAnnotation(b.closest('.note-card').dataset.id)))
    const count = $('#noteCount')
    if (count) count.textContent = state.annotations.length + ' 条'
  }

  function renderMarkers() {
    const host = $('#markers')
    if (!host) return
    host.innerHTML = state.annotations
      .map((a) => {
        const v = VERSIONS[a.version] || VERSIONS.sample
        const tip = `${v.name} · ${timecode(a.frame)} · ${sec2(a.frame)} s`
        return `<button type="button" class="marker" data-id="${esc(a.id)}" style="left:${(a.frame / TOTAL) * 100}%;--mc:${v.color}" title="${esc(tip)}" aria-label="回看批注：${esc(tip)}"></button>`
      })
      .join('')
    $$('.marker', host).forEach((m) =>
      m.addEventListener('click', (e) => {
        e.stopPropagation()
        focusAnnotation(m.dataset.id)
      }),
    )
  }

  function syncNoteStates() {
    const f = curFrame()
    $$('.note-card').forEach((card) => {
      const a = state.annotations.find((x) => x.id === card.dataset.id)
      card.classList.toggle('is-current', !!a && a.version === frameState.version && a.frame === f)
    })
    $$('.marker').forEach((m) => {
      const a = state.annotations.find((x) => x.id === m.dataset.id)
      m.classList.toggle('is-active', !!a && a.version === frameState.version && a.frame === f)
    })
  }

  function focusAnnotation(id) {
    const a = state.annotations.find((x) => x.id === id)
    if (!a) return
    stopFramePlay()
    frameState.version = a.version
    frameState.frame = a.frame
    updateFrame()
  }

  function stopFramePlay() {
    if (!frameState.playing) return
    frameState.playing = false
    cancelAnimationFrame(frameRaf)
  }

  function toggleFramePlay() {
    frameState.playing = !frameState.playing
    if (frameState.playing) {
      if (curFrame() >= TOTAL - 1) frameState.frame = 0
      frameLast = performance.now()
      frameRaf = requestAnimationFrame(tickFrame)
    } else cancelAnimationFrame(frameRaf)
    updateFrame()
  }

  function tickFrame(now) {
    if (!frameState.playing) return
    const dt = now - frameLast
    frameLast = now
    frameState.frame = Math.min(TOTAL - 1, frameState.frame + (dt / 1000) * FPS)
    if (frameState.frame >= TOTAL - 1) {
      frameState.playing = false
      frameState.frame = TOTAL - 1
      updateFrame()
      return
    }
    updateFrame()
    frameRaf = requestAnimationFrame(tickFrame)
  }

  function stepFrame(d) {
    stopFramePlay()
    frameState.frame = Math.max(0, Math.min(TOTAL - 1, curFrame() + d))
    updateFrame()
  }

  function setZoom(z) {
    frameState.zoom = Math.max(50, Math.min(400, z))
    if (frameState.zoom <= 100) {
      frameState.panX = 0
      frameState.panY = 0
    }
    applyZoom()
  }

  function toggleExpand(force) {
    frameState.expanded = force != null ? force : !frameState.expanded
    const ws = $('#frameWorkspace')
    if (ws) ws.classList.toggle('expanded', frameState.expanded)
    const ex = $('#expand')
    if (ex) ex.setAttribute('aria-pressed', String(frameState.expanded))
  }

  function addAnnotation() {
    const ta = $('#noteInput')
    const text = ta.value.trim()
    if (!text) return
    state.annotations.push({ id: 'n' + Date.now().toString(36), version: frameState.version, frame: curFrame(), text, stamp: '刚刚' })
    store.set('cyAnnotations', state.annotations)
    ta.value = ''
    $('#charCount').textContent = '0'
    $('#submitBtn').disabled = true
    renderNotes()
    updateFrame()
    toast('批注已记录（仅本页）')
  }

  function wireFrame() {
    $('#zoomIn').addEventListener('click', () => setZoom(frameState.zoom + 25))
    $('#zoomOut').addEventListener('click', () => setZoom(frameState.zoom - 25))
    $('#zoomReset').addEventListener('click', () => {
      frameState.panX = 0
      frameState.panY = 0
      setZoom(100)
    })
    $('#expand').addEventListener('click', () => toggleExpand())
    $$('.version-tab').forEach((t) =>
      t.addEventListener('click', () => {
        stopFramePlay()
        frameState.version = t.dataset.version
        updateFrame()
      }),
    )
    $('#bigPlay').addEventListener('click', toggleFramePlay)
    $('#playToggle').addEventListener('click', toggleFramePlay)
    $('#prevFrame').addEventListener('click', () => stepFrame(-1))
    $('#nextFrame').addEventListener('click', () => stepFrame(1))
    const scrub = $('#scrub')
    const seekAt = (e) => {
      const r = scrub.getBoundingClientRect()
      const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
      stopFramePlay()
      frameState.frame = Math.round(ratio * (TOTAL - 1))
      updateFrame()
    }
    scrub.addEventListener('pointerdown', (e) => {
      scrub.setPointerCapture(e.pointerId)
      seekAt(e)
    })
    scrub.addEventListener('pointermove', (e) => {
      if (scrub.hasPointerCapture(e.pointerId)) seekAt(e)
    })
    scrub.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        stepFrame(-1)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        stepFrame(1)
      }
    })
    const ta = $('#noteInput')
    ta.addEventListener('input', () => {
      $('#charCount').textContent = String(ta.value.length)
      $('#submitBtn').disabled = !ta.value.trim()
    })
    $$('[data-quick]').forEach((b) =>
      b.addEventListener('click', () => {
        ta.value = b.dataset.quick
        ta.dispatchEvent(new Event('input'))
        ta.focus()
      }),
    )
    $('#submitBtn').addEventListener('click', addAnnotation)
    $('#annHistoryBtn').addEventListener('click', annotationHistory)
    const scene = $('#frameScene')
    let drag = null
    scene.addEventListener('pointerdown', (e) => {
      if (frameState.zoom <= 100) return
      drag = { x: e.clientX, y: e.clientY, px: frameState.panX, py: frameState.panY, id: e.pointerId }
      scene.setPointerCapture(e.pointerId)
      scene.classList.add('dragging')
      e.preventDefault()
    })
    scene.addEventListener('pointermove', (e) => {
      if (!drag) return
      frameState.panX = drag.px + (e.clientX - drag.x)
      frameState.panY = drag.py + (e.clientY - drag.y)
      applyZoom()
    })
    const end = () => {
      if (!drag) return
      drag = null
      scene.classList.remove('dragging')
    }
    scene.addEventListener('pointerup', end)
    scene.addEventListener('pointercancel', end)
    renderNotes()
  }

  document.addEventListener('keydown', (e) => {
    if (!document.body.classList.contains('frame-mode')) return
    const tag = (e.target.tagName || '').toLowerCase()
    const typing = tag === 'textarea' || tag === 'input' || e.target.isContentEditable
    if (e.key === 'Escape' && frameState.expanded) {
      toggleExpand(false)
      return
    }
    if (typing) {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        addAnnotation()
      }
      return
    }
    if (e.key === ' ') {
      e.preventDefault()
      toggleFramePlay()
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      stepFrame(-1)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      stepFrame(1)
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault()
      setZoom(frameState.zoom + 25)
    } else if (e.key === '-') {
      e.preventDefault()
      setZoom(frameState.zoom - 25)
    }
  })

  function goFrame() {
    const seek = $('#seek')
    if (seek) store.set('cyFrameSeek', Number(seek.value))
    closeSheet()
    stopPlayer()
    if (location.hash === '#cy-frame') {
      buildFrame()
    } else location.hash = 'cy-frame'
  }

  function annotationHistory() {
    const rows = state.annotations
      .map((a, i) => {
        const ms = Math.round((a.frame / FPS) * 1000)
        const v = a.version === 'final' ? 'V4' : a.version === 'history' ? 'V2' : 'V3'
        return (
          `<div class="card" style="margin-bottom:10px"><h3>${v} · ${ms} ms</h3><p class="lead">${esc(a.text)}</p>` +
          (a.applied ? `<span class="tag ok">已采用 · V${a.applied.v}</span>` : `<button type="button" class="btn small primary" data-compare="${i}">对照 / 模拟执行改片</button>`) +
          `</div>`
        )
      })
      .join('') || '<p class="lead">暂无批注记录</p>'
    sheet({
      title: '改片记录',
      overline: 'Notes',
      html: rows + `<div class="row" style="margin-top:10px"><button type="button" class="btn" id="goFrameBtn">继续批注</button></div>`,
      onOpen(dlg) {
        $$('[data-compare]', dlg).forEach((b) => b.addEventListener('click', () => compareEdit(Number(b.dataset.compare))))
        $('#goFrameBtn', dlg).addEventListener('click', () => {
          dlg.close()
          goFrame()
        })
      },
    })
  }

  function compareEdit(i) {
    const entry = state.annotations[i]
    if (!entry) return
    const ms = Math.round((entry.frame / FPS) * 1000)
    const e = editState()
    const track = Math.min(2, Math.floor(ms / 1800))
    const base = e.tracks[track].zoom || 100
    const proposed = entry.applied || { zoom: base >= 150 ? 140 : Math.min(150, base + 10), caption: e.caption }
    sheet({
      title: '改片前后对照',
      overline: 'Compare',
      html:
        `<div class="card"><h3>${entry.version === 'final' ? 'V4' : entry.version === 'history' ? 'V2' : 'V3'} · 镜头 ${track + 1} · ${ms} ms</h3><p class="lead">${esc(entry.text)}</p></div>` +
        `<div class="pair" style="margin:10px 0"><div class="art"><span>原片 · ${base}%</span></div><div class="art" id="candidateArt"><span>试改</span></div></div>` +
        (entry.applied
          ? `<div class="card"><h3>已采用 · V${entry.applied.v}</h3><p class="lead">${esc(entry.applied.caption)} · ${entry.applied.zoom}%</p></div>`
          : `<label class="field"><span>试改缩放 <output id="candidatePct">${proposed.zoom}%</output></span><input type="range" id="candidateZoom" min="100" max="150" value="${proposed.zoom}" aria-label="试改缩放"></label>` +
            `<label class="field"><span>试改字幕</span><input type="text" id="candidateText" value="${esc(proposed.caption)}"></label>`) +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn" id="backNotes">返回记录</button>${entry.applied ? '' : '<button type="button" class="btn primary" id="applyCompare">采用并保存新版</button>'}</div>`,
      onOpen(dlg) {
        const cand = $('#candidateArt', dlg)
        if (cand) cand.style.transform = `scale(${(proposed.zoom / 100).toFixed(2)})`
        const zoom = $('#candidateZoom', dlg)
        if (zoom) {
          OS.syncRange(zoom)
          zoom.addEventListener('input', () => {
            $('#candidatePct', dlg).textContent = zoom.value + '%'
            OS.syncRange(zoom)
            cand.style.transform = `scale(${Number(zoom.value) / 100})`
          })
        }
        $('#backNotes', dlg).addEventListener('click', annotationHistory)
        const apply = $('#applyCompare', dlg)
        if (apply)
          apply.addEventListener('click', () => {
            const z = Number($('#candidateZoom', dlg).value)
            e.tracks[track].zoom = z
            e.caption = $('#candidateText', dlg).value
            entry.applied = { zoom: z, caption: e.caption, v: state.cutVersion + 1 }
            keepEditData()
            rememberCut()
            dlg.close()
            annotationHistory()
          })
      },
    })
  }

  /* ─────────────── 渲染 ─────────────── */

  const ROUTES = {
    home: [homePage, wireHome],
    'cy-0': [chooseProjectPage, wireChoose],
    'cy-1': [codePage, wireCode],
    'cy-2': [bookshelfPage, wireBookshelf],
    'cy-book': [bookPage, wireBook],
    'cy-edit': [editDeskPage, wireEditDesk],
  }

  function runAction(a) {
    if (a === 'localMedia') localMedia()
    else if (a === 'history') historyPanel()
    else if (a === 'deliver') deliver()
    else if (a === 'pairing') pairing(false)
    else if (a === 'reference') referencePanel()
    else if (a === 'approve')
      sheet({
        title: '截图与样片审批',
        overline: 'Approve',
        html: artBox('审批流程示例') + `<div class="row" style="margin-top:10px"><button type="button" class="btn" id="viewLayoutBtn">查看排版</button></div>`,
        onOpen(dlg) {
          $('#viewLayoutBtn', dlg).addEventListener('click', () => {
            sheet({ title: '样例排版', html: artBox('截图预览') + `<div class="row" style="margin-top:10px"><button type="button" class="btn primary" id="pickLayout">选择样例排版</button></div>`, onOpen(d2) { $('#pickLayout', d2).addEventListener('click', () => { codeJob().step = 1; d2.close(); if (location.hash === '#cy-1') render(); else location.hash = 'cy-1' }) } })
          })
        },
      })
    else if (a === 'styles') stylesPanel()
    else if (a === 'proofread') proofread()
    else if (a === 'soundMix') soundMix()
    else if (a === 'book0') {
      state.bookMode = 0
      render()
      bookResult()
    } else if (a === 'book1') {
      state.bookMode = 1
      render()
      bookResult()
    }
  }

  function render() {
    let k = location.hash.slice(1) || 'home'
    if (k !== 'cy-frame' && !ROUTES[k]) k = 'home'
    stopPlayer()
    stopFramePlay()
    document.body.classList.toggle('locked', k === 'cy-frame')
    document.body.classList.toggle('frame-mode', k === 'cy-frame')
    OS.mountTopbar('cy')
    OS.closeSheet()
    if (k === 'cy-frame') {
      buildFrame()
      return
    }
    const [build, wire] = ROUTES[k]
    view.innerHTML = build()
    wire()
    const action = OS.takeAction('cy')
    if (action) runAction(action)
  }

  window.addEventListener('hashchange', () => {
    render()
  })
  render()
})()
