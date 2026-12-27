;(function (app) {
  'use strict'

  const {
    findNode,
    inspTitleEl,
    inspIconEl,
    inspBodyEl,
    esc,
    nodeImageSrc,
    ico,
    $,
    state,
    $$,
    snapshot,
    pushHistory,
    hint,
    board,
    toast,
    ART,
    clamp,
  } = app

  function renderShot(insp) {
    const node = findNode(insp.nodeId)
    if (!node || node.kind !== 'video') return app.closeInspector()
    inspTitleEl.textContent = '镜头设置'
    inspIconEl.setAttribute('href', '#i-settings')
    const motion = node.motion || '缓慢推进'
    const dur = node.motionDur || 5
    const motions = [
      ['缓慢推进', 'i-maximize'],
      ['平稳横移', 'i-frame'],
      ['固定镜头', 'i-eye'],
    ]
    const durs = [5, 8, 10]
    const fmt = (v) => {
      const s = Math.max(0, Math.min(dur, v))
      return `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`
    }
    const total = fmt(dur)
    inspBodyEl.innerHTML =
      `<div class="shot-board${node.playing ? ' playing' : ''}" id="shotBoard" data-motion="${esc(motion)}" style="--shot-dur:${dur}s">` +
      `<div class="shot-stage"><img id="shotImg" alt="" src="${nodeImageSrc(node)}" draggable="false"><span class="shot-rule" aria-hidden="true"></span><span class="shot-live" aria-hidden="true"><i></i>示例动效</span></div>` +
      `<div class="shot-ruler" aria-hidden="true"><span class="shot-progress"></span>${[0, 1, 2, 3, 4].map((i) => `<span class="shot-tick" style="left:${i * 25}%">${((dur * i) / 4).toFixed(dur % 4 ? 1 : 0)}s</span>`).join('')}</div>` +
      `</div>` +
      `<p class="shot-meta"><span class="shot-tc" id="shotTc">${fmt(0)} / ${total}</span><span class="shot-sep" aria-hidden="true"></span><span class="shot-who">${esc(node.name)}${node.clip ? ' · ' + esc(node.clip) : ''}</span></p>` +
      `<fieldset class="seg-field"><legend>镜头运动</legend><div class="seg">` +
      motions
        .map(
          ([label, icon]) =>
            `<label><input type="radio" name="shotMove" value="${label}" ${label === motion ? 'checked' : ''}><span class="seg-btn">${ico(icon)}<span>${label}</span></span></label>`,
        )
        .join('') +
      `</div></fieldset>` +
      `<fieldset class="seg-field"><legend>单程时长</legend><div class="seg seg-num">` +
      durs
        .map(
          (v) =>
            `<label><input type="radio" name="shotDuration" value="${v}" ${v === dur ? 'checked' : ''}><span class="seg-btn"><span>${v} s</span></span></label>`,
        )
        .join('') +
      `</div></fieldset>` +
      `<div class="insp-dock"><button type="button" class="btn primary wide" id="shotPreview">${node.playing ? app.PAUSE_SVG + '暂停预览' : app.PLAY_SVG + '预览动效'}</button><small class="muted-note">示例动效在本地预览，不调用模型。</small></div>`
    const boardEl = $('#shotBoard')
    const loop = startShotClock(node, dur, fmt, total)
    bindShotControls(node, boardEl, loop)
  }

  function startShotClock(node, dur, fmt, total) {
    const tcEl = $('#shotTc')
    let t0 = 0
    const loop = (on) => {
      if (state.shotRaf) {
        cancelAnimationFrame(state.shotRaf)
        state.shotRaf = 0
      }
      t0 = 0
      if (!on) {
        tcEl.textContent = `${fmt(0)} / ${total}`
        return
      }
      const tick = (now) => {
        if (!t0) t0 = now
        tcEl.textContent = `${fmt(((now - t0) / 1000) % dur)} / ${total}`
        state.shotRaf = requestAnimationFrame(tick)
      }
      state.shotRaf = requestAnimationFrame(tick)
    }
    state.shotLoop = loop
    loop(!!node.playing)
    return loop
  }

  function bindShotControls(node, boardEl, loop) {
    $$('input[name="shotMove"]', inspBodyEl).forEach((input) =>
      input.addEventListener('change', () => {
        if (!input.checked) return
        const before = snapshot()
        node.motion = input.value
        pushHistory(before)
        app.refreshNode(node)
        boardEl.dataset.motion = node.motion
        if (node.playing) {
          boardEl.classList.remove('playing')
          void boardEl.offsetWidth
          boardEl.classList.add('playing')
          loop(true)
        }
        hint(`镜头运动：${node.motion}`)
      }),
    )
    $$('input[name="shotDuration"]', inspBodyEl).forEach((input) =>
      input.addEventListener('change', () => {
        if (!input.checked) return
        const before = snapshot()
        node.motionDur = Number(input.value)
        pushHistory(before)
        app.refreshNode(node)
        boardEl.style.setProperty('--shot-dur', node.motionDur + 's')
        if (node.playing) {
          boardEl.classList.remove('playing')
          void boardEl.offsetWidth
          boardEl.classList.add('playing')
        }
        loop(!!node.playing)
        hint(`单程时长：${node.motionDur} s`)
      }),
    )
    $('#shotPreview').addEventListener('click', () => app.togglePlaying(node))
  }

  function renderCamera(insp) {
    const node =
      findNode(insp.nodeId) ||
      (board().selection.length ? findNode(board().selection[0]) : null) ||
      board().nodes[0]
    if (!node) {
      app.closeInspector()
      toast('请先添加节点')
      return
    }
    insp.nodeId = node.id
    inspTitleEl.textContent = '摄像机与全景'
    inspIconEl.setAttribute('href', '#i-camera')
    const cam = node.camera || {
      enabled: false,
      focalLength: 50,
      aperture: 4,
      yaw: 50,
      zoom: 100,
      mode: '摄像机',
    }
    inspBodyEl.innerHTML =
      `<div class="camera-preview" id="camPreview" role="img" aria-label="取景预览，可拖动调整水平转向"><img id="camImg" alt="" src="${ART.dune}" draggable="false"><span class="camera-frame" aria-hidden="true"></span><span class="camera-badge" id="camBadge"></span></div>` +
      `<p class="lead">作用于：${esc(node.name)}</p>` +
      `<label class="field">模式<select id="camMode"><option ${cam.mode === '摄像机' ? 'selected' : ''}>摄像机</option><option ${cam.mode === '720° 全景' ? 'selected' : ''}>720° 全景</option></select></label>` +
      `<label class="check"><input type="checkbox" id="camOn" ${cam.enabled ? 'checked' : ''}> 启用摄像机</label>` +
      `<div class="field-row"><label class="field">焦距 mm<input type="number" id="camFocal" min="8" max="300" step="1" value="${esc(cam.focalLength)}"></label><label class="field">光圈 f/<input type="number" id="camAperture" min="0.7" max="32" step="0.1" value="${esc(cam.aperture)}"></label></div>` +
      `<label class="field">水平转向<input type="range" id="camYaw" min="0" max="100" value="${esc(cam.yaw)}"></label>` +
      `<label class="field">全景缩放<input type="range" id="camZoom" min="100" max="300" value="${esc(cam.zoom)}"></label>` +
      `<div class="insp-actions"><button type="button" class="btn primary wide" id="camApply">确认视角</button></div>` +
      `<small class="muted-note">示例取景，仅写入当前节点的镜头参数。</small>`
    bindCameraPreview()
    $('#camApply').addEventListener('click', () => {
      const focal = Number($('#camFocal').value)
      const aperture = Number($('#camAperture').value)
      if (!(focal > 0) || !(aperture > 0)) {
        toast('请填写有效镜头参数')
        return
      }
      const before = snapshot()
      node.camera = {
        enabled: $('#camOn').checked,
        focalLength: focal,
        aperture,
        yaw: Number($('#camYaw').value),
        zoom: Number($('#camZoom').value),
        mode: $('#camMode').value,
      }
      pushHistory(before)
      app.closeInspector()
      toast('已更新视角参数')
    })
  }

  function bindCameraPreview() {
    const img = $('#camImg')
    const badge = $('#camBadge')
    const update = () => {
      const yaw = Number($('#camYaw').value)
      const zoom = Number($('#camZoom').value)
      const focal = Number($('#camFocal').value) || 0
      const ap = Number($('#camAperture').value) || 0
      img.style.transform = `translateX(${(yaw - 50) * 0.9}%) scale(${(zoom / 100) * 1.25})`
      badge.textContent = `${yaw}° · ${focal}mm f/${ap} · ${zoom}%`
    }
    ;['#camYaw', '#camZoom', '#camFocal', '#camAperture'].forEach((sel) =>
      $(sel).addEventListener('input', update),
    )
    update()
    const preview = $('#camPreview')
    let cd = null
    preview.addEventListener('pointerdown', (e) => {
      cd = { x: e.clientX, yaw: Number($('#camYaw').value), id: e.pointerId }
      preview.setPointerCapture(e.pointerId)
    })
    preview.addEventListener('pointermove', (e) => {
      if (!cd) return
      const yaw = clamp(Math.round(cd.yaw - (e.clientX - cd.x) / 3), 0, 100)
      $('#camYaw').value = String(yaw)
      update()
    })
    const endDrag = () => {
      cd = null
    }
    preview.addEventListener('pointerup', endDrag)
    preview.addEventListener('pointercancel', endDrag)
  }

  Object.assign(app, { renderShot, renderCamera })
})(window.OptisensusCanvas)
