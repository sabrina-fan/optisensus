;(function (app) {
  'use strict'

  const { ico, esc, ART, KINDS, state, formatDuration, $$, board, stageEl } = app

  /* ─────────────── 节点模板 ─────────────── */

  function waveBars(seed, n) {
    let out = ''
    for (let i = 0; i < n; i++) {
      const v = Math.abs(
        Math.sin(i * 3.43 + seed) * Math.cos(i * 0.075 + seed * 0.4) * Math.sin(i * 0.47 + seed),
      )
      out += `<i style="height:${Math.round(12 + v * 84)}%"></i>`
    }
    return out
  }

  function barsFlat(seed, n) {
    let out = ''
    for (let i = 0; i < n; i++) {
      const v = Math.abs(Math.sin(i * 1.7 + seed) * Math.cos(i * 0.12 + seed) * Math.sin(i * 0.36 + 1))
      out += `<i style="height:${Math.round(18 + v * 70)}%"></i>`
    }
    return out
  }

  function dropHtml(label) {
    return `<button type="button" class="node-drop" data-role="upload">${ico('i-upload')}选择${label}</button>`
  }

  function promptHtml(node, ph) {
    if (node.prompt === undefined) return ''
    return `<textarea class="node-prompt" aria-label="生成要求" placeholder="${ph}" spellcheck="false">${esc(node.prompt || '')}</textarea>`
  }

  function cameraHtml() {
    return `<div class="node-camera" hidden></div>`
  }

  function textBody(node) {
    return (
      `<textarea class="node-text" aria-label="节点文字" placeholder="输入文字或提示词…" spellcheck="false">${esc(node.text || '')}</textarea>` +
      (node.meta ? `<div class="node-meta">${esc(node.meta)}</div>` : '')
    )
  }

  function imageBody(node) {
    const media = node.src || node.art ? `<img class="node-pic" alt="" draggable="false">` : dropHtml('图片')
    const sw = node.swatch
      ? `<span class="swatch" aria-hidden="true">${node.swatch.map((c) => `<i style="background:${esc(c)}"></i>`).join('')}</span>`
      : ''
    const foot =
      node.caption || sw
        ? `<div class="node-foot"><small>${esc(node.caption || '')}</small><span class="grow"></span>${sw}</div>`
        : ''
    return media + foot + promptHtml(node, '图片生成要求…') + cameraHtml()
  }

  function videoBody(node) {
    let media
    if (node.shot) {
      media = `<div class="shot" data-motion="缓慢推进"><img class="shot-art" alt="" draggable="false"><span class="shot-flag" aria-hidden="true">预览中 · 模拟</span><button type="button" class="shot-play" data-role="play" aria-label="播放或暂停镜头动效">${ico('i-play')}</button></div>`
    } else if (node.src) {
      media = `<video class="node-media" controls playsinline preload="metadata"></video>`
    } else {
      media = dropHtml('视频')
    }
    const foot = node.clip
      ? `<div class="node-foot"><b class="clip-title">${esc(node.clip)}</b><span class="grow"></span><button type="button" class="link-btn" data-role="shot-settings" aria-expanded="false">镜头设置${ico('i-chevron-down')}</button></div>`
      : ''
    return media + foot + promptHtml(node, '视频生成要求…') + cameraHtml()
  }

  function audioBody(node) {
    let media = ''
    if (node.src) media += `<audio class="node-audio" controls preload="metadata"></audio>`
    if (node.art) media += `<div class="wave" aria-hidden="true">${waveBars(node.seed || 3, 64)}</div>`
    if (!media) media = dropHtml('音频')
    const foot =
      node.art || node.file
        ? `<div class="node-foot"><small class="audio-file"></small><span class="grow"></span><small class="mono audio-dur"></small></div>`
        : ''
    return media + foot + promptHtml(node, '音频生成要求…')
  }

  function panoramaBody(node) {
    const media =
      node.src || node.art !== false
        ? `<div class="pano"><img alt="" draggable="false"><span class="pano-badge">180°</span></div><input class="pano-range" type="range" min="0" max="100" value="${esc(node.pan ?? 50)}" aria-label="全景水平视角">`
        : dropHtml('全景图')
    return media + promptHtml(node, '全景生成要求…') + cameraHtml()
  }

  function directorBody() {
    return `<img class="node-pic" alt="" draggable="false"><button type="button" class="btn wide" data-role="director">${ico('i-clapper')}打开导演台</button>`
  }

  function configBody() {
    return `<div class="node-fields"><label class="node-field">画幅<select data-setting="ratio" aria-label="画幅"><option>16:9</option><option>9:16</option><option>1:1</option></select></label><label class="node-field">质量<select data-setting="quality" aria-label="质量"><option>2K</option><option>4K</option></select></label></div>`
  }

  function editBody(node) {
    const frames = [10, 32, 54, 76, 92]
      .map((pos) => `<img alt="" draggable="false" src="${ART.dune}" style="object-position:${pos}% 62%">`)
      .join('')
    return `<div class="timeline"><div class="filmstrip">${frames}</div><div class="bars" aria-hidden="true">${barsFlat(node.duration || 5, 52)}</div><span class="playhead" aria-hidden="true"></span></div><div class="node-foot"><small>${esc(node.meta || '画面 + 声音')}</small><span class="grow"></span><small>${esc(node.duration || 5)} 秒</small></div>`
  }

  function outBody(node) {
    return `<div class="out-row"><img class="out-thumb" alt="" draggable="false"><div class="out-info"><b>${esc(node.file || '成片.mp4')}</b><small>${esc(node.meta || '1080p　·　25 fps')}</small></div></div>`
  }

  const nodeBodies = new Map([
    ['text', textBody],
    ['image', imageBody],
    ['video', videoBody],
    ['audio', audioBody],
    ['panorama', panoramaBody],
    ['director', directorBody],
    ['config', configBody],
    ['edit', editBody],
    ['out', outBody],
  ])

  function nodeTemplate(node) {
    const k = node.kind
    const meta = KINDS[k]
    const body = nodeBodies.get(k)?.(node) ?? ''
    const port =
      k === 'out'
        ? ''
        : `<button type="button" class="port out${k === 'edit' ? ' bottom' : ''}" data-role="link-out" aria-label="从${esc(node.name)}拖出连线"></button>`
    return (
      `<div class="node-head"><span class="node-icon" aria-hidden="true"><svg><use href="#${meta.icon}"/></svg></span>` +
      `<b class="node-name"></b><span class="node-kind">${meta.label}</span><span class="node-spacer"></span>` +
      `<button type="button" class="node-menu" data-role="menu" aria-label="节点菜单">${ico('i-more')}</button></div>` +
      `<div class="node-body">${body}</div>${port}`
    )
  }

  function nodeImageSrc(node) {
    if (node.src) return node.src
    if (node.art || node.shot || ['image', 'video', 'out', 'director', 'panorama'].includes(node.kind))
      return ART.dune
    return ''
  }

  function syncText(el, selector, value) {
    const field = el.querySelector(selector)
    if (field && document.activeElement !== field && field.value !== value) field.value = value
  }

  function syncSource(el, src) {
    if (el && el.getAttribute('src') !== src) el.setAttribute('src', src)
  }

  function updateShot(node, shot) {
    shot.dataset.motion = node.motion || '缓慢推进'
    shot.style.setProperty('--shot-dur', (node.motionDur || 5) + 's')
    shot.classList.toggle('playing', !!node.playing)
    syncSource(shot.querySelector('.shot-art'), nodeImageSrc(node))
    const use = shot.querySelector('.shot-play use')
    use.setAttribute('href', node.playing ? '#i-pause' : '#i-play')
  }

  function updateVideo(node, el) {
    el.dataset.motion = node.motion || '缓慢推进'
    el.classList.toggle('playing', !!node.playing)
    const shot = el.querySelector('.shot')
    if (shot) updateShot(node, shot)
    if (node.src) syncSource(el.querySelector('video.node-media'), node.src)
    const sb = el.querySelector('[data-role="shot-settings"]')
    if (sb)
      sb.setAttribute(
        'aria-expanded',
        String(!!(state.inspector && state.inspector.mode === 'shot' && state.inspector.nodeId === node.id)),
      )
  }

  function updateAudio(node, el) {
    if (node.src) syncSource(el.querySelector('audio.node-audio'), node.src)
    const af = el.querySelector('.audio-file')
    if (af) af.textContent = node.file || '本地音频'
    const ad = el.querySelector('.audio-dur')
    if (ad) ad.textContent = formatDuration(node.duration || 0)
  }

  function updatePanorama(node, el) {
    const pano = el.querySelector('.pano img')
    if (pano) {
      syncSource(pano, nodeImageSrc(node))
      const pan = Number(node.pan ?? 50)
      pano.style.transform = `translateX(${(pan - 50) * 0.9}%) scale(1.35)`
      const r = el.querySelector('.pano-range')
      if (r && document.activeElement !== r && Number(r.value) !== pan) r.value = String(pan)
      const badge = el.querySelector('.pano-badge')
      if (badge) badge.textContent = Math.round(pan * 3.6) + '°'
    }
  }

  function updateSettings(node, el) {
    $$('.node-field select', el).forEach((s, i) => {
      const v = (node.settings || ['16:9', '2K'])[i]
      if (s.value !== v) s.value = v
    })
    syncSource(el.querySelector('img.out-thumb'), node.src || ART.dune)
    const cam = el.querySelector('.node-camera')
    if (cam) {
      if (node.camera) {
        cam.hidden = false
        cam.textContent = `${node.camera.focalLength} mm · f/${node.camera.aperture}`
      } else {
        cam.hidden = true
      }
    }
  }
  function updateNodeEl(node, el) {
    const cat = KINDS[node.kind].category
    el.dataset.id = String(node.id)
    el.dataset.kind = node.kind
    el.dataset.type = cat
    el.dataset.group = node.group || ''
    el.style.left = node.x + 'px'
    el.style.top = node.y + 'px'
    el.style.width = (node.w || 324) + 'px'
    el.setAttribute('aria-label', `${node.name}，${KINDS[node.kind].label}节点`)
    const b = board()
    el.classList.toggle('selected', b.selection.includes(node.id))
    el.classList.toggle('dim', !!state.filter && state.filter !== cat)
    const nameEl = el.querySelector('.node-name')
    if (nameEl.textContent !== node.name) nameEl.textContent = node.name
    const port = el.querySelector('.port.out')
    if (port) port.setAttribute('aria-label', `从${node.name}拖出连线`)
    syncText(el, 'textarea.node-text', node.text || '')
    syncText(el, 'textarea.node-prompt', node.prompt || '')
    syncSource(el.querySelector('img.node-pic'), nodeImageSrc(node))
    if (node.kind === 'video') updateVideo(node, el)
    updateAudio(node, el)
    updatePanorama(node, el)
    updateSettings(node, el)
  }

  function resetNodeDom() {
    for (const el of state.nodeEls.values()) el.remove()
    state.nodeEls.clear()
  }

  function syncNodeDom() {
    const b = board()
    if (!b) return
    const wanted = new Set(b.nodes.map((n) => n.id))
    for (const [id, el] of Array.from(state.nodeEls)) {
      if (!wanted.has(id)) {
        el.remove()
        state.nodeEls.delete(id)
      }
    }
    for (const node of b.nodes) {
      let el = state.nodeEls.get(node.id)
      if (!el) {
        el = document.createElement('article')
        el.className = 'node'
        el.tabIndex = 0
        el.setAttribute('role', 'group')
        el.innerHTML = nodeTemplate(node)
        stageEl.append(el)
        state.nodeEls.set(node.id, el)
      }
      updateNodeEl(node, el)
    }
  }

  Object.assign(app, { syncNodeDom, nodeImageSrc, updateNodeEl, resetNodeDom })
})(window.OptisensusCanvas)
