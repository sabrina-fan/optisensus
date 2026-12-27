CyStudio.frame = (function () {
  'use strict'
  const { store, ico, $, $$, esc, toast, closeSheet } = OS
  const { state, view, stopPlayer } = CyStudio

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

  function frameMarkup() {
    return (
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
    )
  }

  function buildFrame() {
    if (state.frameSeek != null) {
      frameState.frame = Math.max(0, Math.min(TOTAL - 1, Math.round((Number(state.frameSeek) / 1000) * FPS)))
      state.frameSeek = null
      store.del('cyFrameSeek')
    }
    view.innerHTML = frameMarkup()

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
    wireScrub()
    wireNoteInput()
    wireFramePan()
    renderNotes()
  }

  function wireScrub() {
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
  }

  function wireNoteInput() {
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
    $('#annHistoryBtn').addEventListener('click', CyStudio.history.annotationHistory)
  }

  function wireFramePan() {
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
  }

  document.addEventListener('keydown', (e) => {
    if (!document.body.classList.contains('frame-mode')) return
    if (e.key === 'Escape' && frameState.expanded) {
      toggleExpand(false)
      return
    }
    if (isTyping(e.target)) {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        addAnnotation()
      }
      return
    }
    handleFrameKey(e)
  })

  function isTyping(target) {
    const tag = (target.tagName || '').toLowerCase()
    return tag === 'textarea' || tag === 'input' || target.isContentEditable
  }

  function handleFrameKey(e) {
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
  }

  function goFrame() {
    const seek = $('#seek')
    if (seek) store.set('cyFrameSeek', Number(seek.value))
    closeSheet()
    stopPlayer()
    if (location.hash === '#cy-frame') {
      buildFrame()
    } else location.hash = 'cy-frame'
  }

  return { stopFramePlay, buildFrame, goFrame, FPS }
})()
