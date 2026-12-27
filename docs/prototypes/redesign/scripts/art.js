/*
 * 本地合成的沙丘暮色样片（Canvas 绘制，非外部素材）。
 * 仅在页面启动时生成一次 data URL，供图片、视频预览、时间轴胶片与裁剪工具复用。
 */
(function () {
  'use strict'

  function rng(seed) {
    let s = seed % 2147483647
    if (s <= 0) s += 2147483646
    return function () {
      s = (s * 16807) % 2147483647
      return s / 2147483647
    }
  }

  function drawSky(g) {
    // 天空
    let sky = g.createLinearGradient(0, 0, 0, 260)
    sky.addColorStop(0, '#8f8b85')
    sky.addColorStop(0.45, '#cfb596')
    sky.addColorStop(0.82, '#f3d2a0')
    sky.addColorStop(1, '#ffe3b6')
    g.fillStyle = sky
    g.fillRect(0, 0, 800, 450)

    // 落日光晕
    const glow = g.createRadialGradient(520, 132, 4, 520, 132, 210)
    glow.addColorStop(0, 'rgba(255, 247, 207, 0.85)')
    glow.addColorStop(0.35, 'rgba(255, 224, 165, 0.35)')
    glow.addColorStop(1, 'rgba(255, 221, 161, 0)')
    g.fillStyle = glow
    g.fillRect(280, 0, 500, 330)
    g.beginPath()
    g.arc(520, 132, 33, 0, Math.PI * 2)
    g.fillStyle = '#fffada'
    g.fill()
  }

  function fillPath(g, path, stops) {
    const p = new Path2D(path)
    if (stops.length > 1) {
      const grad = g.createLinearGradient(stops[0], stops[1], stops[2], stops[3])
      const colors = stops.slice(4)
      colors.forEach(function (c, i) {
        grad.addColorStop(colors.length > 1 ? i / (colors.length - 1) : 0, c)
      })
      g.fillStyle = grad
    } else {
      g.fillStyle = stops[0]
    }
    g.fill(p)
  }

  function drawTerrain(g, rand) {
    function ridge({ base, amp, freq, phase, bob, jitter }) {
      let d = 'M0 450 L0 ' + (base + phase)
      for (let x = 0; x <= 800; x += 4) {
        const y = base + amp * Math.sin(x * freq + phase) + bob * Math.sin(x * freq * 2.4 + phase * 0.6) + rand() * jitter
        d += ' L' + x + ' ' + y.toFixed(1)
      }
      return d + ' L800 450 Z'
    }

    const fill = (path, stops) => fillPath(g, path, stops)
    // 远山
    const farRidge = ridge({ base: 206, amp: 8, freq: 0.012, phase: 0.4, bob: 4, jitter: 1.5 })
    fill(farRidge, [399, 0, 399, 450, '#d4b596', '#c39a78', '#b48561', '#966a4e'])
    const nearRidge = ridge({ base: 232, amp: 10, freq: 0.0105, phase: 2.1, bob: 5, jitter: 1.8 })
    fill(nearRidge, [399, 0, 399, 450, '#cfab8a', '#bd9270', '#a97c59', '#8a5d45'])

    // 左侧受光的大沙脊
    fill('M0 170 Q108 180 226 232 T800 300 L800 450 L0 450 Z', [
      120, 180, 60, 400, '#ffe1ad', '#e2a366', '#b26d3c', '#7a482d',
    ])

    // 右侧背光的暗面
    fill('M800 150 C700 158 640 238 388 278 L0 356 L0 450 L800 450 Z', [
      600, 170, 760, 380, '#e9b67f', '#b3703f', '#6d3d26', '#2b1f1a',
    ])
    fill('M800 150 C712 168 772 218 524 276 S416 314 0 396 L0 450 L800 450 Z', [
      760, 150, 790, 420, '#5c3623', '#35221a', '#181616',
    ])

    // 中景受光坡面
    fill('M0 280 Q102 222 216 214 C390 222 338 330 800 362 L800 450 L0 450 Z', [
      130, 208, 180, 430, '#ffd791', '#d28a4b', '#87452a',
    ])

    // 脊线暗部与前景
    fill('M216 214 C410 234 228 330 738 396 L800 406 L800 360 C368 330 402 224 216 214 Z', [
      392, 246, 356, 350, '#dd964c', '#7a452c', '#2a201b',
    ])
    fill('M0 442 C198 360 390 350 526 308 Q616 318 800 396 L800 450 L0 450 Z', [
      412, 310, 456, 446, '#ffc778', '#c8713a', '#6a3823',
    ])
    fill('M526 308 C578 362 266 404 268 450 L800 450 L800 396 C688 374 596 318 526 308 Z', [
      566, 312, 552, 452, '#66371f', '#2a1c17', '#101314',
    ])
    fill('M0 338 Q154 366 312 450 L0 450 Z', [0, 350, 164, 449, '#a85b2b', '#46251a'])

    // 沙面细光
    for (let i = 0; i < 90; i++) {
      const x = rand() * 430
      const y = 392 + rand() * 54
      g.fillStyle = 'rgba(255, 240, 181, 0.13)'
      g.fillRect(x, y, rand() * 7, 0.5)
    }

    // 旅人与长影
    g.save()
    g.translate(470, 324)
    g.fillStyle = '#231b16'
    g.beginPath()
    g.arc(0, -23, 2.3, 0, Math.PI * 2)
    g.fill()
    fill('M-2 -20 L2 -21 L4 -7 L2 0 L1 0 L0 -7 L-3 0 L-4 0 L-2 -8 L-5 -12 Z', ['#261c18'])
    fill('M-3 -20 Q-11 -12 -19 -14 Q-12 -10 -3 -15 Z', ['#a12e16'])
    fill('M-3 0 L2 0 L-36 22 Z', ['rgba(38, 25, 19, 0.42)'])
    g.restore()
  }

  function drawDune(w, h) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const g = canvas.getContext('2d')
    const rand = rng(8421)
    const sx = w / 800
    const sy = h / 450
    g.scale(sx, sy)
    drawSky(g)
    drawTerrain(g, rand)

    // 胶片颗粒
    const frame = g.getImageData(0, 0, canvas.width, canvas.height)
    const data = frame.data
    for (let i = 0; i < data.length; i += 4) {
      const n = (rand() + rand() - 1) * 15
      data[i] += n
      data[i + 1] += n
      data[i + 2] += n
    }
    g.putImageData(frame, 0, 0)

    return canvas.toDataURL('image/jpeg', 0.92)
  }

  window.OptisensusArt = {
    dune: drawDune(1600, 900),
  }
})()
