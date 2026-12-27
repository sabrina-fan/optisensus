;(function (app) {
  'use strict'

  const {
    findNode,
    inspTitleEl,
    inspIconEl,
    inspBodyEl,
    esc,
    $,
    loadImage,
    nodeImageSrc,
    ART,
    toast,
    clamp,
    state,
    hint,
  } = app

  function renderCrop(insp) {
    const node = findNode(insp.nodeId)
    if (!node) return app.closeInspector()
    inspTitleEl.textContent = '裁剪'
    inspIconEl.setAttribute('href', '#i-crop')
    inspBodyEl.innerHTML =
      `<div class="edit-preview"><canvas id="cropCanvas" width="640" height="360" role="img" aria-label="裁剪预览"></canvas></div>` +
      `<label class="field">缩放比例<input type="range" id="cropScale" min="100" max="300" value="125"></label>` +
      `<label class="field">水平位置<input type="range" id="cropX" min="0" max="100" value="50"></label>` +
      `<div class="insp-actions"><button type="button" class="btn primary wide" id="cropApply">生成图片节点</button></div>` +
      `<small class="muted-note">在本地裁切示例画面，生成的新节点连接自 ${esc(node.name)}。</small>`
    const canvas = $('#cropCanvas')
    const ctx = canvas.getContext('2d')
    let img = null
    const paint = () => {
      if (!img) return
      const k = Number($('#cropScale').value) / 100
      const pos = Number($('#cropX').value) / 100
      const sw = img.width / k
      const sh = img.height / k
      const sx = (img.width - sw) * pos
      const sy = (img.height - sh) / 2
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
    }
    loadImage(nodeImageSrc(node) || ART.dune)
      .then((loaded) => {
        img = loaded
        paint()
      })
      .catch(() => toast('图片无法解码'))
    $('#cropScale').addEventListener('input', paint)
    $('#cropX').addEventListener('input', paint)
    $('#cropApply').addEventListener('click', () => {
      if (!img) return
      const src = canvas.toDataURL('image/jpeg', 0.92)
      const spot = app.findFreeSpotFrom(node.x + (node.w || 324) + 56, node.y, 324, 230)
      app.addNode('image', { name: node.name + ' · 裁剪', src, art: false }, node.id, spot)
      app.closeInspector()
      toast('已生成图片节点 · 本地示例')
    })
  }

  function renderMask(insp) {
    const node = findNode(insp.nodeId)
    if (!node) return app.closeInspector()
    inspTitleEl.textContent = '蒙版编辑'
    inspIconEl.setAttribute('href', '#i-brush')
    inspBodyEl.innerHTML =
      `<div class="edit-preview"><canvas id="maskCanvas" width="640" height="360" role="img" aria-label="蒙版画布，可拖动标记范围"></canvas></div>` +
      `<div class="insp-actions"><div class="row"><button type="button" class="btn" id="maskClear">清除蒙版</button><button type="button" class="btn primary" id="maskApply">生成图片节点</button></div></div>` +
      `<small class="muted-note">在预览上拖动画笔标记范围，生成的新节点连接自 ${esc(node.name)}。</small>`
    const canvas = $('#maskCanvas')
    const ctx = canvas.getContext('2d')
    let img = null
    const strokes = []
    let cur = null
    const accent =
      getComputedStyle(document.documentElement).getPropertyValue('--os-color-accent').trim() || '#895321'
    const redraw = () => drawMask(ctx, canvas, img, strokes, accent)
    loadImage(nodeImageSrc(node) || ART.dune)
      .then((loaded) => {
        img = loaded
        redraw()
      })
      .catch(() => toast('图片无法解码'))
    const pt = (e) => {
      const r = canvas.getBoundingClientRect()
      return [
        ((e.clientX - r.left) / r.width) * canvas.width,
        ((e.clientY - r.top) / r.height) * canvas.height,
      ]
    }
    canvas.addEventListener('pointerdown', (e) => {
      cur = [pt(e)]
      strokes.push(cur)
      canvas.setPointerCapture(e.pointerId)
      redraw()
    })
    canvas.addEventListener('pointermove', (e) => {
      if (!cur) return
      cur.push(pt(e))
      redraw()
    })
    const stop = () => {
      cur = null
    }
    canvas.addEventListener('pointerup', stop)
    canvas.addEventListener('pointercancel', stop)
    $('#maskClear').addEventListener('click', () => {
      strokes.length = 0
      redraw()
    })
    $('#maskApply').addEventListener('click', () => {
      if (!img) return
      redraw()
      const src = canvas.toDataURL('image/jpeg', 0.92)
      const spot = app.findFreeSpotFrom(node.x + (node.w || 324) + 56, node.y, 324, 230)
      app.addNode('image', { name: node.name + ' · 蒙版', src, art: false }, node.id, spot)
      app.closeInspector()
      toast('已生成图片节点 · 本地示例')
    })
  }

  function drawMask(ctx, canvas, img, strokes, accent) {
    if (!img) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 18
    ctx.strokeStyle = accent
    ctx.globalAlpha = 0.6
    for (const s of strokes) {
      if (s.length < 2) {
        ctx.beginPath()
        ctx.arc(s[0][0], s[0][1], 9, 0, Math.PI * 2)
        ctx.fillStyle = accent
        ctx.fill()
        continue
      }
      ctx.beginPath()
      ctx.moveTo(s[0][0], s[0][1])
      for (let i = 1; i < s.length; i++) ctx.lineTo(s[i][0], s[i][1])
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }

  function renderPrompt(insp) {
    const node = findNode(insp.nodeId)
    if (!node) return app.closeInspector()
    inspTitleEl.textContent = '反推提示词'
    inspIconEl.setAttribute('href', '#i-wand')
    inspBodyEl.innerHTML =
      `<label class="field">提示词<textarea id="promptOut" aria-label="提示词">逆光沙丘，暖色远景 · 示例提示词</textarea></label>` +
      `<div class="insp-actions"><button type="button" class="btn primary wide" id="promptApply">生成文本节点</button></div>` +
      `<small class="muted-note">本地示例文本，生成后连接自 ${esc(node.name)}。</small>`
    $('#promptApply').addEventListener('click', () => {
      const text = $('#promptOut').value.trim()
      if (!text) return toast('请填写提示词')
      const spot = app.findFreeSpotFrom(node.x + (node.w || 324) + 56, node.y, 324, 200)
      app.addNode('text', { name: '提示词', text }, node.id, spot)
      app.closeInspector()
      toast('已生成文本节点 · 本地示例')
    })
  }

  function renderTrim(insp) {
    const node = findNode(insp.nodeId)
    if (!node) return app.closeInspector()
    inspTitleEl.textContent = '裁剪'
    inspIconEl.setAttribute('href', '#i-scissors')
    const dur = Math.max(1, Number(node.duration) || 5)
    inspBodyEl.innerHTML =
      `<div class="trim-wave"><canvas id="trimCanvas" width="560" height="112" role="img" aria-label="示例波形"></canvas><span class="trim-region" id="trimRegion"></span></div>` +
      `<div class="trim-range"><label class="field">开始秒数<input type="number" id="trimStart" min="0" max="${dur}" step="0.1" value="0"></label><label class="field">结束秒数<input type="number" id="trimEnd" min="0" max="${dur}" step="0.1" value="${dur}"></label></div>` +
      `<div class="insp-actions"><div class="row"><button type="button" class="btn" id="trimPreview" aria-pressed="false">预览区间</button><button type="button" class="btn primary" id="trimApply">生成裁剪节点</button></div></div>` +
      `<small class="muted-note">本地示例波形，不转码、不调用模型。</small>`
    drawWaveform(node)
    const region = $('#trimRegion')
    const updateRegion = () => {
      const s = Number($('#trimStart').value) || 0
      const e = Number($('#trimEnd').value) || 0
      region.style.left = clamp((s / dur) * 100, 0, 100) + '%'
      region.style.width = clamp(((e - s) / dur) * 100, 0, 100) + '%'
    }
    ;['#trimStart', '#trimEnd'].forEach((sel) => $(sel).addEventListener('input', updateRegion))
    updateRegion()
    $('#trimPreview').addEventListener('click', (e) => {
      const btn = e.currentTarget
      const on = btn.getAttribute('aria-pressed') !== 'true'
      btn.setAttribute('aria-pressed', String(on))
      const wave = state.nodeEls.get(node.id)?.querySelector('.wave')
      if (wave) wave.classList.toggle('playing', on)
      hint(on ? '正在预览区间 · 本地示例' : '已停止预览')
    })
    $('#trimApply').addEventListener('click', () => {
      const s = Number($('#trimStart').value)
      const e = Number($('#trimEnd').value)
      if (!(s >= 0 && e > s && e <= dur)) return toast('请选择片长内的有效区间')
      const len = Math.round((e - s) * 10) / 10
      const spot = app.findFreeSpotFrom(
        node.x + 40,
        node.y + (state.nodeEls.get(node.id)?.offsetHeight || 140) + 40,
        420,
        140,
      )
      app.addNode(
        'audio',
        {
          name: '裁剪音频',
          art: true,
          file: (node.file || node.name) + ' · 裁剪.wav',
          duration: len,
          seed: (node.seed || 3) + 2,
        },
        node.id,
        spot,
      )
      app.closeInspector()
      toast('已生成裁剪节点 · 本地示例')
    })
  }

  function drawWaveform(node) {
    const cv = $('#trimCanvas')
    const ctx = cv.getContext('2d')
    const accent =
      getComputedStyle(document.documentElement).getPropertyValue('--os-color-accent').trim() || '#895321'
    ctx.clearRect(0, 0, cv.width, cv.height)
    ctx.fillStyle = accent
    ctx.globalAlpha = 0.62
    const n = 64
    const gap = 2
    const bw = (cv.width - gap * (n - 1)) / n
    for (let i = 0; i < n; i++) {
      const v = Math.abs(Math.sin(i * 3.43 + (node.seed || 3)) * Math.cos(i * 0.075) * Math.sin(i * 0.47))
      const h = 10 + v * 84
      const bh = (h / 100) * (cv.height - 12)
      ctx.fillRect(i * (bw + gap), (cv.height - bh) / 2, bw, bh)
    }
    ctx.globalAlpha = 1
  }

  Object.assign(app, { renderCrop, renderMask, renderPrompt, renderTrim })
})(window.OptisensusCanvas)
