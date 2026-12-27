;(function () {
  'use strict'
  const { $, $$, esc, ico, toast, sheet, pick, input } = OS
  const { head, render, pages } = icWorkbench

  /* ─────────────── 三维导演台 ─────────────── */

  function stagePreset(name) {
    const [yaw, pitch, distance] = { 侧面: [84, 12, 4.6], 俯拍: [28, 56, 5.6], 正面: [0, 9, 4.6], 远景: [-24, 14, 8] }[name] || [0, 9, 4.6]
    return { name, yaw, pitch, distance, fov: 34 }
  }

  const stage = {
    cast: [{ name: '旅人', x: 0, z: 0, yaw: 18 }],
    cams: [stagePreset('正面')],
    actorIndex: 0,
    cameraIndex: 0,
  }

  const rad = Math.PI / 180

  function stageProjection(cam, w, h) {
    const sy = Math.sin(cam.yaw * rad)
    const cy = Math.cos(cam.yaw * rad)
    const sp = Math.sin(cam.pitch * rad)
    const cp = Math.cos(cam.pitch * rad)
    const f = h / 2 / Math.tan((cam.fov * rad) / 2)
    return function project([x, y, z]) {
      const side = cy * x - sy * z
      const depth = sy * x + cy * z
      const dy = y - 0.94
      const r = cam.distance - sp * dy - cp * depth
      return [w / 2 + (side * f) / r, h / 2 - ((cp * dy - sp * depth) * f) / r, r]
    }
  }

  function stagePainter(g) {
    return function paint(points, fill, stroke) {
      if (points.some((p) => p[2] < 0.05)) return
      g.beginPath()
      for (const [x, y] of points) g.lineTo(x, y)
      g.closePath()
      g.fillStyle = fill
      g.fill()
      if (stroke) {
        g.strokeStyle = stroke
        g.lineWidth = 0.75
        g.stroke()
      }
    }
  }

  function drawFloor(project, paint) {
    for (let i = -11; i < 11; i++)
      for (let j = -11; j < 11; j++) {
        const tile = [
          [i, 0, j],
          [i + 1, 0, j],
          [i + 1, 0, j + 1],
          [i, 0, j + 1],
        ].map(project)
        paint(tile, (i + j) % 2 ? '#deb38a' : '#e5bc96', '#a870483d')
      }
  }

  function mannequin(index, face) {
    function solid([cx, oy, cz], [rx, ry, rz], tint, tilt = 0) {
      const vertex = (i, j) => {
        const t = (i / 6 - 0.5) * Math.PI
        const angle = (j * Math.PI) / 5
        const y = ry * Math.sin(t)
        return [cx + rx * Math.cos(t) * Math.cos(angle) + tilt * y, oy + y, cz + rz * Math.cos(t) * Math.sin(angle)]
      }
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < 10; j++) {
          const pts = [vertex(i, j), vertex(i + 1, j), vertex(i + 1, j + 1), vertex(i, j + 1)]
          if (i === 5) pts.splice(1, 1)
          if (i === 0) pts.pop()
          face(pts, tint)
        }
    }
    const fabric = index % 2 ? [207, 89, 43] : [50, 99, 94]
    const skin = [223, 155, 113]
    const dark = [62, 49, 44]
    const pants = [76, 70, 67]
    solid([0, 1.26, 0], [0.24, 0.36, 0.15], fabric)
    solid([0, 1.03, 0], [0.207, 0.18, 0.15], fabric)
    solid([0, 1.57, 0], [0.082, 0.12, 0.078], skin)
    solid([0, 1.727, 0], [0.124, 0.155, 0.139], skin)
    solid([0, 1.82, -0.025], [0.136, 0.101, 0.152], dark)
    solid([0, 1.734, 0.137], [0.025, 0.032, 0.025], skin)
    for (const side of [-1, 1]) {
      solid([side * 0.109, 0.718, 0], [0.107, 0.302, 0.117], pants, -side * 0.05)
      solid([side * 0.131, 0.292, 0], [0.088, 0.268, 0.092], pants, -side * 0.045)
      solid([side * 0.14, 0.069, 0.038], [0.093, 0.071, 0.162], dark)
      solid([side * 0.254, 1.332, 0], [0.087, 0.208, 0.097], fabric, -side * 0.22)
      solid([side * 0.31, 1.02, 0.026], [0.066, 0.183, 0.075], fabric, -side * 0.08)
      solid([side * 0.327, 0.824, 0.04], [0.054, 0.087, 0.059], skin)
      solid([side * 0.045, 1.754, 0.13], [0.01, 0.012, 0.009], dark)
    }
  }

  function drawActor(a, index, project, paint, faces) {
    const ca = Math.cos(a.yaw * rad)
    const sa = Math.sin(a.yaw * rad)
    const world = ([x, y, z]) => [a.x + x * ca + z * sa, y, a.z + z * ca - x * sa]
    paint(
      Array.from({ length: 32 }, (_, k) => project(world([0.41 * Math.cos((k * Math.PI) / 16) + 0.13, 0, 0.22 * Math.sin((k * Math.PI) / 16) - 0.08]))),
      '#63331344',
    )
    function face(pts, color) {
      const t = pts.map(world)
      const p = t.map(project)
      if (p.some((v) => v[2] < 0.05)) return
      const [o, b, c] = t
      const u = b.map((v, i) => v - o[i])
      const v = c.map((n, i) => n - o[i])
      const x = u[1] * v[2] - u[2] * v[1]
      const y = u[2] * v[0] - u[0] * v[2]
      const z = u[0] * v[1] - u[1] * v[0]
      const light = 0.65 + 0.4 * Math.abs((-0.52 * x + 0.78 * y + 0.35 * z) / (Math.hypot(x, y, z) || 1))
      faces.push([p.reduce((n, t) => n + t[2], 0) / p.length, p, `rgb(${color.map((v) => Math.round(v * light)).join(',')})`])
    }
    if (a.mesh) {
      for (const tri of a.mesh) face(tri, [183, 87, 49])
    } else {
      mannequin(index, face)
    }
  }

  function drawStage(canvas) {
    if (!canvas) return
    const cam = stage.cams[stage.cameraIndex]
    const g = canvas.getContext('2d')
    const w = canvas.width
    const h = canvas.height
    const sky = g.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#bf8060')
    sky.addColorStop(0.45, '#ffe2b5')
    sky.addColorStop(1, '#dba874')
    g.fillStyle = sky
    g.fillRect(0, 0, w, h)
    const project = stageProjection(cam, w, h)
    const paint = stagePainter(g)
    drawFloor(project, paint)
    const faces = []
    for (const [index, a] of stage.cast.entries()) drawActor(a, index, project, paint, faces)
    faces.sort((a, b) => b[0] - a[0])
    for (const [, p, c] of faces) paint(p, c, c)
  }

  function stagePaint() {
    drawStage($('#stage3d'))
    drawStage($('#stagePreview'))
    const cap = $('#stageCaption')
    if (cap) cap.textContent = `机位 ${stage.cameraIndex + 1} · ${stage.cams[stage.cameraIndex].name}　/　${stage.cast.length} 个对象`
  }

  function axisSlider(label, key, value, [min, max, step]) {
    return `<label class="field"><span>${label} <output>${value}</output></span><input type="range" data-axis="${key}" aria-label="${label}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`
  }

  function directorPage() {
    const a = stage.cast[stage.actorIndex]
    const c = stage.cams[stage.cameraIndex]
    return (
      head('三维导演台', '进阶工具 / 无限画布', `<button type="button" class="btn" id="directSetBtn">${ico('users')}角色与机位</button><button type="button" class="btn primary" id="snapshotBtn">${ico('camera')}截图回写画布</button>`) +
      `<div class="stack"><div class="card"><h3>取景</h3><canvas id="stage3d" class="stage3d" width="1140" height="480" aria-label="三维导演台取景预览"></canvas><p class="lead" id="stageCaption" style="margin:8px 0 0"></p><small style="color:var(--os-color-text-subtle)">拖动画面环绕 · 滚轮推拉 · 回写 1908 × 802 PNG</small></div>` +
      `<div class="pair"><div class="card"><h3>角色与模型</h3>` +
      `<label class="field"><span>场景对象</span><select id="castSelect">${stage.cast.map((o, i) => `<option value="${i}"${i === stage.actorIndex ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select></label>` +
      (a ? axisSlider('左右位置', 'x', a.x, [-3, 3, 0.05]) + axisSlider('前后位置', 'z', a.z, [-2, 2, 0.05]) + axisSlider('对象朝向', 'yaw', a.yaw, [-180, 180, 1]) : '') +
      `<label class="field"><span>导入本机模型 · OBJ</span><input type="file" id="stageFile" accept=".obj"></label>` +
      `</div><div class="card"><h3>机位参数</h3>` +
      `<label class="field"><span>取景机位</span><select id="camSelect">${stage.cams.map((o, i) => `<option value="${i}"${i === stage.cameraIndex ? ' selected' : ''}>${i + 1} · ${esc(o.name)}</option>`).join('')}</select></label>` +
      axisSlider('环绕角', 'pan', c.yaw, [-180, 180, 1]) +
      axisSlider('俯角', 'pitch', c.pitch, [0, 85, 1]) +
      axisSlider('距离', 'distance', c.distance, [2.5, 12, 0.1]) +
      axisSlider('视野', 'fov', c.fov, [20, 80, 1]) +
      `<button type="button" class="btn" id="resetCam">重置机位</button>` +
      `</div></div></div>`
    )
  }

  function wireOrbit(main, cam) {
    const syncSliders = () => {
      const c = stage.cams[stage.cameraIndex]
      const a = stage.cast[stage.actorIndex]
      $$('[data-axis]', main).forEach((el) => {
        const k = el.dataset.axis
        const v = k === 'pan' ? c.yaw : k === 'pitch' ? c.pitch : k === 'distance' ? c.distance : k === 'fov' ? c.fov : a ? a[k] : 0
        if (v == null) return
        el.value = String(v)
        OS.syncRange(el)
        const out = el.closest('label').querySelector('output')
        if (out) out.textContent = String(Math.round(Number(v) * 100) / 100)
      })
    }
    const canvas = $('#stage3d', main)
    canvas.addEventListener('pointerdown', (e) => canvas.setPointerCapture(e.pointerId))
    canvas.addEventListener('pointermove', (e) => {
      if (!canvas.hasPointerCapture(e.pointerId)) return
      cam.yaw = ((cam.yaw + e.movementX + 540) % 360) - 180
      cam.pitch = Math.max(0, Math.min(85, cam.pitch + e.movementY))
      syncSliders()
      stagePaint()
    })
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        cam.distance = Math.max(2.5, Math.min(12, cam.distance + Math.sign(e.deltaY) * 0.3))
        syncSliders()
        stagePaint()
      },
      { passive: false },
    )
  }

  function wireDirector() {
    const main = $('#icMain')
    $('#castSelect', main).addEventListener('change', (e) => {
      stage.actorIndex = e.target.selectedIndex
      render()
    })
    $('#camSelect', main).addEventListener('change', (e) => {
      stage.cameraIndex = e.target.selectedIndex
      render()
    })
    $('#stageFile', main).addEventListener('change', (e) => importStage(e.target.files[0]))
    const cam = stage.cams[stage.cameraIndex]
    $$('[data-axis]', main).forEach((el) =>
      el.addEventListener('input', () => {
        const k = el.dataset.axis
        const target = ['x', 'z', 'yaw'].includes(k) ? stage.cast[stage.actorIndex] : cam
        target[k === 'pan' ? 'yaw' : k] = +el.value
        const out = el.closest('label').querySelector('output')
        if (out) out.textContent = el.value
        stagePaint()
      }),
    )
    wireOrbit(main, cam)
    $('#resetCam', main).addEventListener('click', () => {
      stage.cams[stage.cameraIndex] = stagePreset(stage.cams[stage.cameraIndex].name)
      render()
    })
    $('#directSetBtn', main).addEventListener('click', directSet)
    $('#snapshotBtn', main).addEventListener('click', directorSnapshot)
    stagePaint()
  }

  function directorSnapshot() {
    const c = document.createElement('canvas')
    c.width = 1908
    c.height = 802
    drawStage(c)
    const name = '机位 ' + (stage.cameraIndex + 1) + ' · ' + stage.cams[stage.cameraIndex].name
    const src = c.toDataURL('image/png')
    OS.openBoard('导演台视角', {
      nodes: [
        { id: 1, kind: 'director', name: '导演台', x: 0, y: 0 },
        { id: 2, kind: 'image', name, src, x: 420, y: 0 },
      ],
      edges: [[1, 2]],
    })
  }

  function directSet() {
    sheet({
      title: '角色与机位',
      overline: 'Stage',
      html:
        `<canvas id="stagePreview" class="stage3d" width="720" height="302" aria-label="角色与机位预览"></canvas>` +
        `<div class="row" style="margin:10px 0">${input('角色名', '旅人 ' + (stage.cast.length + 1), 'actorName')}<button type="button" class="btn" id="addActor">添加角色</button></div>` +
        `<div class="chip-row" style="margin-bottom:10px">${stage.cast.map((a, i) => `<button type="button" class="chip" data-del-actor="${i}">${esc(a.name)} ×</button>`).join('')}</div>` +
        `<div class="chip-row" style="margin-bottom:10px">${stage.cams.map((c, i) => `<button type="button" class="chip${i === stage.cameraIndex ? ' on' : ''}" data-pick-cam="${i}">${i + 1} · ${esc(c.name)}</button>`).join('')}</div>` +
        `<div class="row" style="margin-bottom:10px">${pick('视角', ['侧面', '俯拍', '正面', '远景'], 'viewAngle')}<button type="button" class="btn" id="addCam">添加机位</button></div>` +
        `<button type="button" class="btn primary" id="writeBack">当前机位回写画布</button>`,
      onOpen(dlg) {
        drawStage($('#stagePreview', dlg))
        $('#addActor', dlg).addEventListener('click', () => {
          stage.actorIndex = stage.cast.push({ name: $('#actorName', dlg).value.trim() || '旅人', x: (stage.cast.length % 5) * 0.78, z: 0, yaw: -18 }) - 1
          refreshSet()
        })
        $$('[data-del-actor]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            stage.cast.splice(Number(b.dataset.delActor), 1)
            stage.actorIndex = 0
            refreshSet()
          }),
        )
        $$('[data-pick-cam]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            stage.cameraIndex = Number(b.dataset.pickCam)
            refreshSet()
          }),
        )
        $('#addCam', dlg).addEventListener('click', () => {
          stage.cameraIndex = stage.cams.push(stagePreset($('#viewAngle', dlg).value)) - 1
          refreshSet()
        })
        $('#writeBack', dlg).addEventListener('click', directorSnapshot)
      },
    })
  }

  function refreshSet() {
    render()
    directSet()
  }

  function addFace(args, points, faces) {
    const ids = args.map((item) => {
      const i = Number(item.split('/')[0])
      return i < 0 ? points.length + i : i - 1
    })
    for (let j = 2; j < ids.length; j++) {
      if (faces.length >= 20000) throw new Error()
      faces.push([ids[0], ids[j - 1], ids[j]])
    }
  }

  function parseMesh(text) {
    const points = []
    const faces = []
    const min = [Infinity, Infinity, Infinity]
    const max = min.map(() => -Infinity)
    for (const line of text.split(/\r?\n/)) {
      const [op, ...args] = line.split('#')[0].trim().split(/\s+/)
      if (op === 'v') {
        const p = args.slice(0, 3).map(Number)
        if (p.length !== 3 || p.some((x) => !Number.isFinite(x))) throw new Error()
        p.forEach((x, i) => {
          min[i] = Math.min(min[i], x)
          max[i] = Math.max(max[i], x)
        })
        points.push(p)
      }
      if (op === 'f') addFace(args, points, faces)
    }
    const span = Math.max(...min.map((x, i) => max[i] - x))
    if (!faces.length || !(span > 0 && Number.isFinite(span))) throw new Error()
    const pts = points.map((p) => p.map((x, i) => 1.65 * ((x - min[i]) / span - (i === 1 ? 0 : (max[i] - min[i]) / (2 * span)))))
    return faces.map((tri) =>
      tri.map((i) => {
        if (!pts[i]) throw new Error()
        return pts[i]
      }),
    )
  }

  async function importStage(file) {
    if (!file) return
    try {
      if (file.size > 8 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.obj')) throw new Error()
      const mesh = parseMesh(await file.text())
      stage.actorIndex = stage.cast.push({ name: file.name, x: -1, z: 0, yaw: 0, mesh }) - 1
      render()
    } catch {
      toast('请使用有效 OBJ 网格，原型支持 8 MB 内、最多 2 万个三角面')
    }
  }

  Object.assign(pages, {
    director: [directorPage, wireDirector],
  })
})()
