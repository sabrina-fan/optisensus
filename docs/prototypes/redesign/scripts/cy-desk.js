CyStudio.desk = (function () {
  'use strict'
  const { ico, esc, waves, $, $$, closeSheet, toast, sheet, filePick, checkBox, report, info } = OS
  const { swapCut, editState, state, POS, tempFiles, trackNo, player, trackLength } = CyStudio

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
    host.querySelector(':scope > img, :scope > video')?.remove()
    host.style.filter = ''
    host.style.backgroundImage = ''
    const focus = `${t.x ?? 50}% ${t.y ?? 50}%`
    const live = t.src && tempFiles.has(t.src)
    if (live) {
      const media = document.createElement(t.image ? 'img' : 'video')
      media.src = t.src
      media.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block'
      media.style.objectPosition = focus
      if (!t.image) {
        media.muted = true
        media.playsInline = true
        media.preload = 'auto'
        media.onloadedmetadata = () => {
          media.currentTime = t.start || 0
        }
      }
      host.prepend(media)
    } else if (t.name) host.style.filter = `hue-rotate(${(t.name.length % 5 + 1) * 22}deg)`
    host.style.backgroundPosition = focus
    host.style.transformOrigin = focus
  }

  function showTrack(i) {
    const e = editState()
    const t = e.tracks[i]
    const scene = $('#scene')
    if (!scene) return
    previewTrack(scene, t)
    scene.style.scale = String((t.zoom || 100) / 100)
    const name = t.name || ['开场', '旅人', '落日'][i]
    const badge = $('#movieBadge')
    if (badge) badge.textContent = `镜头 ${i + 1} · ${name}${t.src && !tempFiles.has(t.src) ? '（需重新关联）' : ''}`
    syncTrackControls(i, t, name)
    const sub = $('#movieSub')
    if (sub) sub.textContent = e.caption
  }

  function syncTrackControls(i, t, name) {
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
    if (tn) tn.textContent = name
    $$('.track-tab').forEach((b, j) => b.classList.toggle('on', j === i))
    const bar = $('#barName')
    if (bar) bar.textContent = `画面　·　${t.name || (state.cut ? state.bookTitle : '沙丘之上')}`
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
    syncTrackVideo(scene, seek)
  }

  function syncTrackVideo(scene, seek) {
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
      CyStudio.history.rememberCut()
      showTrack(trackNo())
    })
    $('#deliverBtn').addEventListener('click', CyStudio.history.deliver)
    $('#deliverBtn2').addEventListener('click', CyStudio.history.deliver)
    $('#pauseBtn').addEventListener('click', () => CyStudio.history.historyPanel())
    $('#annHistoryBtn').addEventListener('click', CyStudio.history.annotationHistory)
    $('#trackPanelBtn').addEventListener('click', trackPanel)
    $('#undoReplace').addEventListener('click', () => restoreShot(trackNo()))
    $('#annotateBtn').addEventListener('click', CyStudio.frame.goFrame)
    $('#versionsBtn').addEventListener('click', CyStudio.history.versions)
    $('#localMediaBtn').addEventListener('click', CyStudio.media.localMedia)
    $('#selectShotsBtn').addEventListener('click', () => CyStudio.media.selectShots())
    showTrack(trackNo())
    pos()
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
      onOpen: (dlg) => wireShotPanel(dlg, i, t, seconds),
    })
  }

  function wireShotPanel(dlg, i, t, seconds) {
    const panel = $('#focusFrame', dlg)
    const ok = $('#applyShot', dlg)
    const focus = () => {
      t.x = +$('#focusX', dlg).value
      t.y = +$('#focusY', dlg).value
      $('#focusXVal', dlg).textContent = t.x + '%'
      $('#focusYVal', dlg).textContent = t.y + '%'
      panel.style.backgroundPosition = `${t.x}% ${t.y}%`
      const media = panel.querySelector('img, video')
      if (media) media.style.objectPosition = `${t.x}% ${t.y}%`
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
      wireTrim({ dlg, video, t, seconds, panel, ok })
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
  }

  function wireTrim({ dlg, video, t, seconds, panel, ok }) {
    const start = $('#sourceIn', dlg)
    const slider = $('#trimSlider', dlg)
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

  return { editDeskPage, wireEditDesk, setTrack }
})()
