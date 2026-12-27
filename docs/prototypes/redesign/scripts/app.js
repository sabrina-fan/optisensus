/* Optisensus · 无限画布首稿（原生 JS，离线运行，不发起网络请求） */
(function () {
  'use strict'

  const $ = (sel, root = document) => root.querySelector(sel)
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel))
  const svgNS = 'http://www.w3.org/2000/svg'
  const ART = window.OptisensusArt || { dune: '' }
  const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
  const MOD = IS_MAC ? '⌘' : 'Ctrl+'
  const DEFAULT_HINT = '拖动标题移动节点 · 滚轮缩放'
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

  /* ─────────────── 基础工具 ─────────────── */

  const esc = (v) =>
    String(v ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v))
  const clone = (v) => JSON.parse(JSON.stringify(v))
  const ico = (id, cls = 'ico') => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`
  const pad2 = (n) => String(Math.floor(n)).padStart(2, '0')
  const formatDuration = (sec) => {
    const s = Math.max(0, Number(sec) || 0)
    return `${pad2(s / 60)}:${pad2(s % 60)}`
  }

  function downloadBlob(filename, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.rel = 'noopener'
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  }

  function crc32(bytes) {
    let c
    const table = crc32.table || (crc32.table = (() => {
      const t = new Uint32Array(256)
      for (let n = 0; n < 256; n++) {
        c = n
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        t[n] = c >>> 0
      }
      return t
    })())
    let crc = 0xffffffff
    for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
    return (crc ^ 0xffffffff) >>> 0
  }

  /** 仅存储（不压缩）的最小 ZIP，用于“导出完整 ZIP”。 */
  function zipStore(files) {
    const enc = new TextEncoder()
    const parts = []
    const central = []
    let offset = 0
    for (const f of files) {
      const name = enc.encode(f.name)
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data
      const crc = crc32(data)
      const local = new Uint8Array(30 + name.length)
      const lv = new DataView(local.buffer)
      lv.setUint32(0, 0x04034b50, true)
      lv.setUint16(4, 20, true)
      lv.setUint16(6, 0, true)
      lv.setUint16(8, 0, true)
      lv.setUint16(10, 0, true)
      lv.setUint16(12, 0, true)
      lv.setUint32(14, crc, true)
      lv.setUint32(18, data.length, true)
      lv.setUint32(22, data.length, true)
      lv.setUint16(26, name.length, true)
      lv.setUint16(28, 0, true)
      local.set(name, 30)
      parts.push(local, data)
      const cd = new Uint8Array(46 + name.length)
      const cv = new DataView(cd.buffer)
      cv.setUint32(0, 0x02014b50, true)
      cv.setUint16(4, 20, true)
      cv.setUint16(6, 20, true)
      cv.setUint16(8, 0, true)
      cv.setUint16(10, 0, true)
      cv.setUint16(12, 0, true)
      cv.setUint16(14, 0, true)
      cv.setUint32(16, crc, true)
      cv.setUint32(20, data.length, true)
      cv.setUint32(24, data.length, true)
      cv.setUint16(28, name.length, true)
      cv.setUint16(30, 0, true)
      cv.setUint16(32, 0, true)
      cv.setUint16(34, 0, true)
      cv.setUint16(36, 0, true)
      cv.setUint32(38, 0, true)
      cv.setUint32(42, offset, true)
      cd.set(name, 46)
      central.push(cd)
      offset += local.length + data.length
    }
    const cdSize = central.reduce((n, c) => n + c.length, 0)
    const end = new Uint8Array(22)
    const ev = new DataView(end.buffer)
    ev.setUint32(0, 0x06054b50, true)
    ev.setUint16(8, files.length, true)
    ev.setUint16(10, files.length, true)
    ev.setUint32(12, cdSize, true)
    ev.setUint32(16, offset, true)
    return new Blob([...parts, ...central, end], { type: 'application/zip' })
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('图片无法解码'))
      img.src = src
    })
  }

  /* ─────────────── 分类与节点种类 ─────────────── */

  const CATEGORIES = {
    text: { label: '文字', icon: 'i-text' },
    image: { label: '图片', icon: 'i-image' },
    video: { label: '视频', icon: 'i-video' },
    audio: { label: '音频', icon: 'i-audio' },
    edit: { label: '剪辑', icon: 'i-edit' },
    out: { label: '交付', icon: 'i-out' },
  }

  const KINDS = {
    text: { label: '文本', category: 'text', icon: 'i-text' },
    image: { label: '图片', category: 'image', icon: 'i-image' },
    video: { label: '视频', category: 'video', icon: 'i-video' },
    audio: { label: '音频', category: 'audio', icon: 'i-audio' },
    panorama: { label: '全景图', category: 'image', icon: 'i-panorama' },
    director: { label: '导演台', category: 'edit', icon: 'i-clapper' },
    config: { label: '生成配置', category: 'text', icon: 'i-config' },
    edit: { label: '剪辑', category: 'edit', icon: 'i-edit' },
    out: { label: '交付', category: 'out', icon: 'i-out' },
  }

  const CREATE_ORDER = ['text', 'image', 'video', 'audio', 'panorama', 'director', 'config']

  function defaultsFor(kind) {
    switch (kind) {
      case 'text':
        return { text: '' }
      case 'image':
        return { src: '', prompt: '', art: false }
      case 'video':
        return { src: '', prompt: '', shot: false, motion: '缓慢推进', motionDur: 5, playing: false }
      case 'audio':
        return { src: '', prompt: '', file: '', duration: 0, art: false }
      case 'panorama':
        return { src: '', prompt: '', pan: 50 }
      case 'director':
        return {}
      case 'config':
        return { settings: ['16:9', '2K'] }
      default:
        return {}
    }
  }

  /* ─────────────── 示例数据 ─────────────── */

  function sampleBoardObject() {
    return {
      id: 'b1',
      name: '沙丘之上',
      tag: '示例',
      nodes: [
        {
          id: 1, kind: 'text', name: '镜头脚本',
          text: '日光沿着沙脊滑落。镜头缓慢推近，旅人的长影消失在远处的风里。',
          meta: '慢推　·　远景　·　自然光',
          x: 0, y: 40, w: 300,
        },
        {
          id: 2, kind: 'image', name: '场景参考', art: true,
          caption: '日暮 · 沙海', swatch: ['#25201c', '#945333', '#d79864', '#eed7ad'],
          x: 0, y: 318, w: 300,
        },
        {
          id: 3, kind: 'video', name: '镜头预览', shot: true, clip: '沙丘之上　/　01',
          motion: '缓慢推进', motionDur: 5, playing: false,
          x: 390, y: 0, w: 436,
        },
        {
          id: 4, kind: 'audio', name: '环境声', art: true, file: '风过沙丘.wav', duration: 5, seed: 3,
          x: 390, y: 432, w: 436,
        },
        {
          id: 5, kind: 'edit', name: '时间轴', meta: '画面 + 声音', duration: 5,
          x: 906, y: 118, w: 300,
        },
        {
          id: 6, kind: 'out', name: '成片输出', file: '沙丘之上.mp4', meta: '1080p　·　25 fps',
          x: 906, y: 438, w: 300,
        },
      ],
      edges: [[1, 3], [2, 3], [3, 5], [4, 5], [5, 6]],
      selection: [3],
      view: { x: 0, y: 0, zoom: 1 },
      nextId: 7,
      nextGroup: 1,
      history: [],
      future: [],
    }
  }

  const BUILTIN_ASSETS = [
    { name: '暮色沙丘', folder: '风光', kind: 'image', src: '', art: true, pos: '50% 50%', filter: 'none' },
    { name: '晚霞', folder: '风光', kind: 'image', src: '', art: true, pos: '82% 30%', filter: 'hue-rotate(-24deg) saturate(1.05)' },
    { name: '山脊', folder: '风光', kind: 'image', src: '', art: true, pos: '18% 72%', filter: 'sepia(.22) contrast(1.05)' },
  ]

  const PROMPTS = [
    { name: '电影逆光', folder: '风光', body: '旅人沿山脊向前，柔和逆光。' },
    { name: '复古胶片', folder: '风光', body: '暮色沙丘，暖调胶片颗粒。' },
    { name: '黑白纪实', folder: '风光', body: '风蚀沙纹特写，黑白高反差。' },
  ]

  /* ─────────────── 状态 ─────────────── */

  const state = {
    theme: 'light',
    boards: [],
    activeId: null,
    nodeEls: new Map(),
    filter: '',
    boxMode: false,
    linkMode: false,
    pendingSource: null,
    clipboard: null,
    minimap: false,
    space: false,
    grant: [false, false, false],
    assets: [],
    assetFolder: '全部',
    leftOpen: false,
    leftTab: 'elements',
    libraryOpen: false,
    inspector: null,
    menu: null,
    assistant: { step: 1, draft: null, flags: { addPic: true, addVid: true }, created: null, prev: null },
  }

  const board = () => state.boards.find((b) => b.id === state.activeId) || null
  const findNode = (id) => {
    const b = board()
    return b ? b.nodes.find((n) => n.id === Number(id)) || null : null
  }

  /* ─────────────── DOM 引用 ─────────────── */

  const htmlEl = document.documentElement
  const workspaceEl = $('#workspace')
  const surfaceEl = $('#surface')
  const stageEl = $('#stage')
  const wiresEl = $('#wires')
  const popupEl = $('#popup')
  const toastEl = $('#toast')
  const tipEl = $('#tip')
  const dialogEl = $('#dialog')
  const leftPanelEl = $('#leftPanel')
  const panelBodyEl = $('#panelBody')
  const leftResizeEl = $('#leftResize')
  const inspectorEl = $('#inspector')
  const inspBodyEl = $('#inspBody')
  const inspTitleEl = $('#inspTitle')
  const inspIconEl = $('#inspIcon')
  const libraryEl = $('#library')
  const boardGridEl = $('#boardGrid')
  const marqueeEl = $('#marquee')
  const minimapWrapEl = $('#minimapWrap')
  const miniCanvas = $('#mini')
  const noteEl = $('#note')
  const emptyEl = $('#empty')
  const selCountEl = $('#selCount')
  const percentEl = $('#percent')
  const undoAssistantBtn = $('#undoAssistantBtn')

  /* ─────────────── 主题 ─────────────── */

  function applyTheme(theme, save) {
    state.theme = theme === 'dark' ? 'dark' : 'light'
    htmlEl.setAttribute('data-theme', state.theme)
    const label = state.theme === 'dark' ? '浅色' : '深色'
    $('#themeLabel').textContent = label
    $('#themeBtn').setAttribute('aria-label', '切换主题：' + label)
    $('#themeIcon use').setAttribute('href', state.theme === 'dark' ? '#i-sun' : '#i-moon')
    if (save) {
      try {
        localStorage.setItem('optisensus-theme', state.theme)
      } catch {
        /* file:// 下存储不可用时忽略 */
      }
    }
  }

  function toggleTheme() {
    if (!reducedMotion()) htmlEl.classList.add('theme-switching')
    applyTheme(state.theme === 'dark' ? 'light' : 'dark', true)
    setTimeout(() => htmlEl.classList.remove('theme-switching'), 240)
    renderAll()
  }

  function initTheme() {
    let stored = ''
    try {
      stored = localStorage.getItem('optisensus-theme') || ''
    } catch {
      stored = ''
    }
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    applyTheme(stored || (prefersDark ? 'dark' : 'light'), false)
  }

  /* ─────────────── 提示与轻提示 ─────────────── */

  let toastTimer = 0
  function toast(text) {
    toastEl.textContent = text
    toastEl.classList.add('show')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600)
  }

  function hint(text) {
    noteEl.textContent = text || DEFAULT_HINT
  }

  /* 自绘工具提示（独立元素，不污染按钮可访问名称） */
  let tipTarget = null
  function showTip(el) {
    const text = el.getAttribute('data-tip')
    if (!text) return
    tipTarget = el
    tipEl.innerHTML = `<span>${esc(text)}</span>${el.dataset.kbd ? `<kbd>${esc(el.dataset.kbd)}</kbd>` : ''}`
    tipEl.classList.add('show')
    const r = el.getBoundingClientRect()
    const tr = tipEl.getBoundingClientRect()
    const rail = el.closest('.tool-rail')
    let left
    let top
    if (rail && window.innerWidth > 640) {
      left = r.right + 10
      top = r.top + r.height / 2 - tr.height / 2
    } else {
      left = r.left + r.width / 2 - tr.width / 2
      top = r.top - tr.height - 8
      if (top < 8) top = r.bottom + 8
    }
    tipEl.style.left = clamp(left, 8, window.innerWidth - tr.width - 8) + 'px'
    tipEl.style.top = top + 'px'
  }
  function hideTip() {
    tipTarget = null
    tipEl.classList.remove('show')
  }

  /* ─────────────── 历史 ─────────────── */

  function snapshotOf(b) {
    return clone({ nodes: b.nodes, edges: b.edges, selection: b.selection, nextId: b.nextId, nextGroup: b.nextGroup })
  }
  const snapshot = () => snapshotOf(board())

  function pushHistory(snap) {
    const b = board()
    if (!b) return
    b.history.push(snap)
    if (b.history.length > 80) b.history.shift()
    b.future = []
  }

  function restoreSnapshot(snap) {
    const b = board()
    if (!b) return
    const data = clone(snap)
    b.nodes = data.nodes
    b.edges = data.edges
    b.selection = data.selection
    b.nextId = data.nextId
    b.nextGroup = data.nextGroup
    if (state.inspector && state.inspector.nodeId && !b.nodes.some((n) => n.id === state.inspector.nodeId)) closeInspector()
    renderAll()
  }

  function undo() {
    const b = board()
    if (!b || !b.history.length) return
    const cur = snapshot()
    const prev = b.history.pop()
    b.future.push(cur)
    restoreSnapshot(prev)
    hint('已撤销')
  }

  function redo() {
    const b = board()
    if (!b || !b.future.length) return
    const cur = snapshot()
    const next = b.future.pop()
    b.history.push(cur)
    restoreSnapshot(next)
    hint('已重做')
  }

  function mutate(fn) {
    const before = snapshot()
    fn()
    pushHistory(before)
    renderAll()
  }

  /* ─────────────── 视图 ─────────────── */

  function applyView() {
    const b = board()
    const v = b ? b.view : { x: 0, y: 0, zoom: 1 }
    stageEl.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`
    surfaceEl.style.setProperty('--pan-x', v.x + 'px')
    surfaceEl.style.setProperty('--pan-y', v.y + 'px')
    surfaceEl.style.setProperty('--zoom', String(v.zoom))
    percentEl.textContent = Math.round(v.zoom * 100) + '%'
    renderMinimap()
  }

  function visibleBox() {
    const W = surfaceEl.clientWidth
    const H = surfaceEl.clientHeight
    const leftInset = state.leftOpen ? leftPanelEl.offsetWidth + 24 : 0
    const rightInset = state.inspector ? inspectorEl.offsetWidth + 24 : 0
    return { W, H, leftInset, rightInset }
  }

  function computeFit() {
    const b = board()
    if (!b) return { x: 0, y: 0, zoom: 1 }
    if (!b.nodes.length) return { x: 0, y: 0, zoom: 1 }
    const { W, H } = visibleBox()
    const narrow = W <= 640
    const leftInset = state.leftOpen ? leftPanelEl.offsetWidth + 24 : 0
    const rightInset = state.inspector ? inspectorEl.offsetWidth + 24 : 0
    const padL = narrow ? 12 : leftInset + 74
    const padR = narrow ? 12 : Math.max(24, rightInset + 16)
    const padTop = narrow ? 60 : 60
    const padBottom = narrow ? 122 : 62
    const w = Math.max(120, W - padL - padR)
    const h = Math.max(120, H - padTop - padBottom)
    let l = Infinity
    let t = Infinity
    let r = -Infinity
    let btm = -Infinity
    for (const n of b.nodes) {
      const el = state.nodeEls.get(n.id)
      const nw = el ? el.offsetWidth : n.w || 324
      const nh = el ? el.offsetHeight : 200
      l = Math.min(l, n.x)
      t = Math.min(t, n.y)
      r = Math.max(r, n.x + nw)
      btm = Math.max(btm, n.y + nh)
    }
    const zoom = clamp(Math.min(w / (r - l + 24), h / (btm - t + 24), 1.2), 0.18, 2.2)
    return {
      x: padL + w / 2 - (zoom * (l + r)) / 2,
      y: padTop + h / 2 - (zoom * (t + btm)) / 2,
      zoom,
    }
  }

  function fit(animate) {
    const b = board()
    if (!b) return
    const from = { ...b.view }
    const next = computeFit()
    b.view = next
    if (animate && !reducedMotion() && Math.abs(from.zoom - next.zoom) + Math.abs(from.x - next.x) + Math.abs(from.y - next.y) > 2) {
      const to = `translate(${next.x}px, ${next.y}px) scale(${next.zoom})`
      const anim = stageEl.animate(
        [{ transform: `translate(${from.x}px, ${from.y}px) scale(${from.zoom})` }, { transform: to }],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' },
      )
      anim.onfinish = () => applyView()
    }
    applyView()
  }

  function scaleBy(factor, cx, cy) {
    const b = board()
    if (!b) return
    const v = b.view
    const x = cx == null ? surfaceEl.clientWidth / 2 : cx
    const y = cy == null ? surfaceEl.clientHeight / 2 : cy
    const nz = clamp(v.zoom * factor, 0.18, 2.2)
    v.x = x - ((x - v.x) * nz) / v.zoom
    v.y = y - ((y - v.y) * nz) / v.zoom
    v.zoom = nz
    applyView()
  }

  /* ─────────────── 节点模板 ─────────────── */

  function waveBars(seed, n) {
    let out = ''
    for (let i = 0; i < n; i++) {
      const v = Math.abs(Math.sin(i * 3.43 + seed) * Math.cos(i * 0.075 + seed * 0.4) * Math.sin(i * 0.47 + seed))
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

  function nodeTemplate(node) {
    const k = node.kind
    const meta = KINDS[k]
    let body = ''
    if (k === 'text') {
      body =
        `<textarea class="node-text" aria-label="节点文字" placeholder="输入文字或提示词…" spellcheck="false">${esc(node.text || '')}</textarea>` +
        (node.meta ? `<div class="node-meta">${esc(node.meta)}</div>` : '')
    } else if (k === 'image') {
      const media = node.src || node.art ? `<img class="node-pic" alt="" draggable="false">` : dropHtml('图片')
      const sw = node.swatch
        ? `<span class="swatch" aria-hidden="true">${node.swatch.map((c) => `<i style="background:${esc(c)}"></i>`).join('')}</span>`
        : ''
      const foot = node.caption || sw ? `<div class="node-foot"><small>${esc(node.caption || '')}</small><span class="grow"></span>${sw}</div>` : ''
      body = media + foot + promptHtml(node, '图片生成要求…') + cameraHtml()
    } else if (k === 'video') {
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
      body = media + foot + promptHtml(node, '视频生成要求…') + cameraHtml()
    } else if (k === 'audio') {
      let media = ''
      if (node.src) media += `<audio class="node-audio" controls preload="metadata"></audio>`
      if (node.art) media += `<div class="wave" aria-hidden="true">${waveBars(node.seed || 3, 64)}</div>`
      if (!media) media = dropHtml('音频')
      const foot = node.art || node.file
        ? `<div class="node-foot"><small class="audio-file"></small><span class="grow"></span><small class="mono audio-dur"></small></div>`
        : ''
      body = media + foot + promptHtml(node, '音频生成要求…')
    } else if (k === 'panorama') {
      const media = node.src || node.art !== false
        ? `<div class="pano"><img alt="" draggable="false"><span class="pano-badge">180°</span></div><input class="pano-range" type="range" min="0" max="100" value="${esc(node.pan ?? 50)}" aria-label="全景水平视角">`
        : dropHtml('全景图')
      body = media + promptHtml(node, '全景生成要求…') + cameraHtml()
    } else if (k === 'director') {
      body = `<img class="node-pic" alt="" draggable="false"><button type="button" class="btn wide" data-role="director">${ico('i-clapper')}打开导演台</button>`
    } else if (k === 'config') {
      body = `<div class="node-fields"><label class="node-field">画幅<select data-setting="ratio" aria-label="画幅"><option>16:9</option><option>9:16</option><option>1:1</option></select></label><label class="node-field">质量<select data-setting="quality" aria-label="质量"><option>2K</option><option>4K</option></select></label></div>`
    } else if (k === 'edit') {
      const frames = [10, 32, 54, 76, 92]
        .map((pos) => `<img alt="" draggable="false" src="${ART.dune}" style="object-position:${pos}% 62%">`)
        .join('')
      body = `<div class="timeline"><div class="filmstrip">${frames}</div><div class="bars" aria-hidden="true">${barsFlat(node.duration || 5, 52)}</div><span class="playhead" aria-hidden="true"></span></div><div class="node-foot"><small>${esc(node.meta || '画面 + 声音')}</small><span class="grow"></span><small>${esc(node.duration || 5)} 秒</small></div>`
    } else if (k === 'out') {
      body = `<div class="out-row"><img class="out-thumb" alt="" draggable="false"><div class="out-info"><b>${esc(node.file || '成片.mp4')}</b><small>${esc(node.meta || '1080p　·　25 fps')}</small></div></div>`
    }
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
    if (node.art || node.shot || ['image', 'video', 'out', 'director', 'panorama'].includes(node.kind)) return ART.dune
    return ''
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
    const ta = el.querySelector('textarea.node-text')
    if (ta && document.activeElement !== ta && ta.value !== (node.text || '')) ta.value = node.text || ''
    const pr = el.querySelector('textarea.node-prompt')
    if (pr && document.activeElement !== pr && pr.value !== (node.prompt || '')) pr.value = node.prompt || ''
    const img = el.querySelector('img.node-pic')
    if (img) {
      const src = nodeImageSrc(node)
      if (img.getAttribute('src') !== src) img.setAttribute('src', src)
    }
    if (node.kind === 'video') {
      el.dataset.motion = node.motion || '缓慢推进'
      el.classList.toggle('playing', !!node.playing)
      const shot = el.querySelector('.shot')
      if (shot) {
        shot.dataset.motion = node.motion || '缓慢推进'
        shot.style.setProperty('--shot-dur', (node.motionDur || 5) + 's')
        shot.classList.toggle('playing', !!node.playing)
        const art = shot.querySelector('.shot-art')
        const src = nodeImageSrc(node)
        if (art.getAttribute('src') !== src) art.setAttribute('src', src)
        const use = shot.querySelector('.shot-play use')
        use.setAttribute('href', node.playing ? '#i-pause' : '#i-play')
      }
      const vid = el.querySelector('video.node-media')
      if (vid && node.src && vid.getAttribute('src') !== node.src) vid.setAttribute('src', node.src)
      const sb = el.querySelector('[data-role="shot-settings"]')
      if (sb) sb.setAttribute('aria-expanded', String(!!(state.inspector && state.inspector.mode === 'shot' && state.inspector.nodeId === node.id)))
    }
    const aud = el.querySelector('audio.node-audio')
    if (aud && node.src && aud.getAttribute('src') !== node.src) aud.setAttribute('src', node.src)
    const af = el.querySelector('.audio-file')
    if (af) af.textContent = node.file || '本地音频'
    const ad = el.querySelector('.audio-dur')
    if (ad) ad.textContent = formatDuration(node.duration || 0)
    const pano = el.querySelector('.pano img')
    if (pano) {
      const src = nodeImageSrc(node)
      if (pano.getAttribute('src') !== src) pano.setAttribute('src', src)
      const pan = Number(node.pan ?? 50)
      pano.style.transform = `translateX(${(pan - 50) * 0.9}%) scale(1.35)`
      const r = el.querySelector('.pano-range')
      if (r && document.activeElement !== r && Number(r.value) !== pan) r.value = String(pan)
      const badge = el.querySelector('.pano-badge')
      if (badge) badge.textContent = Math.round(pan * 3.6) + '°'
    }
    $$('.node-field select', el).forEach((s, i) => {
      const v = (node.settings || ['16:9', '2K'])[i]
      if (s.value !== v) s.value = v
    })
    const ot = el.querySelector('img.out-thumb')
    if (ot) {
      const src = node.src || ART.dune
      if (ot.getAttribute('src') !== src) ot.setAttribute('src', src)
    }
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

  /* ─────────────── 连线与端口 ─────────────── */

  function drawWires() {
    const b = board()
    if (!b) return
    wiresEl.innerHTML = ''
    for (const el of state.nodeEls.values()) $$('.port.in', el).forEach((p) => p.remove())
    const incoming = new Map()
    b.edges.forEach(([a, c], i) => {
      if (!incoming.has(c)) incoming.set(c, [])
      incoming.get(c).push({ from: a, index: i })
    })
    b.edges.forEach(([a, c], i) => {
      const na = findNode(a)
      const nb = findNode(c)
      const ea = state.nodeEls.get(a)
      const eb = state.nodeEls.get(c)
      if (!na || !nb || !ea || !eb) return
      const aw = na.w || 324
      const ah = ea.offsetHeight
      const bw = nb.w || 324
      const bh = eb.offsetHeight
      const ax = na.x
      const ay = na.y
      const bx = nb.x
      const by = nb.y
      const down = nb.kind === 'out'
      let d
      let iy
      let inTop = false
      if (down) {
        d = `M${ax + aw / 2} ${ay + ah} L${bx + bw / 2} ${by}`
        iy = by
        inTop = true
      } else {
        const list = incoming.get(c) || []
        const idx = list.findIndex((e) => e.from === a)
        const frac = (idx + 1) / (list.length + 1)
        const x1 = ax + aw
        const y1 = ay + ah / 2
        const x2 = bx
        const y2 = by + bh * frac
        const dx = Math.max(48, Math.abs(x2 - x1) * 0.5 + 20)
        d = `M${x1} ${y1} C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`
        iy = y2
      }
      const cat = KINDS[na.kind].category
      const path = document.createElementNS(svgNS, 'path')
      path.setAttribute('d', d)
      path.setAttribute('data-edge', String(i))
      path.setAttribute('data-from', String(a))
      path.setAttribute('data-to', String(c))
      path.style.stroke = `var(--tone-${cat})`
      if (state.filter && state.filter !== cat) path.classList.add('dim')
      wiresEl.append(path)

      const port = document.createElement('button')
      port.type = 'button'
      port.className = 'port in' + (inTop ? ' top' : '')
      port.dataset.role = 'disconnect'
      port.dataset.edge = String(i)
      port.setAttribute('aria-label', `断开 ${na.name} 到 ${nb.name} 的连接`)
      port.style.setProperty('--tone', `var(--tone-${cat})`)
      if (!inTop) port.style.top = iy - by + 'px'
      eb.append(port)
    })
    if (drag && drag.kind === 'link-drag') ensureTempWire()
  }

  function ensureTempWire() {
    let p = wiresEl.querySelector('path.temp')
    if (!p) {
      p = document.createElementNS(svgNS, 'path')
      p.classList.add('temp')
      p.setAttribute('d', 'M0 0')
      wiresEl.append(p)
    }
    return p
  }

  function removeTempWire() {
    const p = wiresEl.querySelector('path.temp')
    if (p) p.remove()
  }

  function updateTempWire(cx, cy) {
    if (!drag || drag.kind !== 'link-drag') return
    const rect = surfaceEl.getBoundingClientRect()
    const b = board()
    const sx = drag.startWorld.x
    const sy = drag.startWorld.y
    const wx = (cx - rect.left - b.view.x) / b.view.zoom
    const wy = (cy - rect.top - b.view.y) / b.view.zoom
    const dx = Math.max(40, Math.abs(wx - sx) * 0.5 + 20)
    ensureTempWire().setAttribute('d', `M${sx} ${sy} C${sx + dx} ${sy} ${wx - dx} ${wy} ${wx} ${wy}`)
  }

  /* ─────────────── 渲染 ─────────────── */

  function renderAll() {
    const b = board()
    if (!b) return
    syncNodeDom()
    drawWires()
    syncChrome()
    if (state.leftOpen) renderPanel()
    renderMinimap()
  }

  function syncChrome() {
    const b = board()
    if (!b) return
    $('#boardName').textContent = b.name
    const tagEl = $('#demoTag')
    tagEl.hidden = !b.tag
    tagEl.textContent = b.tag || ''
    $('#boardStats').textContent = `${b.nodes.length} 节点 · ${b.edges.length} 连线`
    $('#undoBtn').disabled = !b.history.length
    $('#redoBtn').disabled = !b.future.length
    $('#deleteBtn').disabled = !b.selection.length
    $('#groupBtn').disabled = b.selection.length < 2
    $('#boxselect').setAttribute('aria-pressed', String(state.boxMode))
    $('#linkTool').setAttribute('aria-pressed', String(state.linkMode))
    $('#mapToggle').setAttribute('aria-pressed', String(state.minimap))
    minimapWrapEl.hidden = !state.minimap
    const padToggle = $('#panelBody [data-action="toggle-minimap"]')
    if (padToggle) padToggle.setAttribute('aria-pressed', String(state.minimap))
    const n = b.selection.length
    selCountEl.textContent = n ? `已选 ${n} / ${b.nodes.length}` : `${b.nodes.length} 个节点`
    emptyEl.hidden = b.nodes.length > 0
    undoAssistantBtn.hidden = !state.assistant.created
    $$('.legend button').forEach((btn) => btn.setAttribute('aria-pressed', String(state.filter === btn.dataset.type)))
  }

  function renderSelection() {
    const b = board()
    if (!b) return
    for (const node of b.nodes) {
      const el = state.nodeEls.get(node.id)
      if (el) el.classList.toggle('selected', b.selection.includes(node.id))
    }
    drawWires()
    syncChrome()
  }

  /* 小地图 */
  function renderMinimap() {
    if (!state.minimap) return
    const b = board()
    if (!b) return
    const ctx = miniCanvas.getContext('2d')
    const W = miniCanvas.width
    const H = miniCanvas.height
    ctx.clearRect(0, 0, W, H)
    if (!b.nodes.length) return
    let l = Infinity
    let t = Infinity
    let r = -Infinity
    let btm = -Infinity
    for (const n of b.nodes) {
      const el = state.nodeEls.get(n.id)
      const nw = el ? el.offsetWidth : n.w || 324
      const nh = el ? el.offsetHeight : 200
      l = Math.min(l, n.x)
      t = Math.min(t, n.y)
      r = Math.max(r, n.x + nw)
      btm = Math.max(btm, n.y + nh)
    }
    const pad = 18
    const s = Math.min((W - pad * 2) / (r - l), (H - pad * 2) / (btm - t))
    const ox = (W - (r - l) * s) / 2 - l * s
    const oy = (H - (btm - t) * s) / 2 - t * s
    const css = getComputedStyle(document.documentElement)
    for (const n of b.nodes) {
      const el = state.nodeEls.get(n.id)
      const nw = el ? el.offsetWidth : n.w || 324
      const nh = el ? el.offsetHeight : 200
      const cat = KINDS[n.kind].category
      ctx.fillStyle = css.getPropertyValue(`--tone-${cat}`).trim() || '#895321'
      ctx.globalAlpha = 0.86
      const x = ox + n.x * s
      const y = oy + n.y * s
      const w = Math.max(4, nw * s)
      const h = Math.max(3, nh * s)
      if (ctx.roundRect) {
        ctx.beginPath()
        ctx.roundRect(x, y, w, h, 3)
        ctx.fill()
      } else {
        ctx.fillRect(x, y, w, h)
      }
    }
    ctx.globalAlpha = 1
    // 当前视口
    const v = b.view
    const vx = ox + (-v.x / v.zoom) * s
    const vy = oy + (-v.y / v.zoom) * s
    const vw = (surfaceEl.clientWidth / v.zoom) * s
    const vh = (surfaceEl.clientHeight / v.zoom) * s
    ctx.strokeStyle = css.getPropertyValue('--os-color-accent').trim() || '#895321'
    ctx.lineWidth = 2
    ctx.strokeRect(vx, vy, vw, vh)
  }

  function setMinimap(on) {
    state.minimap = on
    syncChrome()
    renderMinimap()
    hint(on ? '小地图已打开 · 点击适应窗口' : '小地图已关闭')
  }

  /* ─────────────── 画布面板（左） ─────────────── */

  function renderPanel() {
    if (!state.leftOpen) return
    const b = board()
    const tab = state.leftTab
    const tabsEl = $('.panel-tabs', leftPanelEl)
    if (tabsEl) tabsEl.style.setProperty('--tab-i', String(['elements', 'assets', 'prompts'].indexOf(tab)))
    $$('.panel-tab').forEach((t) => {
      const on = t.dataset.tab === tab
      t.setAttribute('aria-selected', String(on))
      t.tabIndex = on ? 0 : -1
    })
    panelBodyEl.setAttribute('aria-labelledby', 'tab-' + tab)
    if (tab === 'elements') {
      const list = b.nodes.length
        ? b.nodes
            .map((n) => {
              const cat = KINDS[n.kind].category
              return `<button type="button" data-action="locate" data-node="${n.id}"><span class="dot" style="background:var(--tone-${cat})" aria-hidden="true"></span><span class="list-name">${esc(n.name)}</span><small>${KINDS[n.kind].label}</small></button>`
            })
            .join('')
        : '<p class="list-empty">画布还没有节点</p>'
      panelBodyEl.innerHTML =
        `<p class="panel-section">新建节点</p><div class="kind-grid">` +
        CREATE_ORDER.map(
          (k) =>
            `<button type="button" class="kind-btn" data-action="add" data-kind="${k}" data-type="${KINDS[k].category}" aria-label="新建${KINDS[k].label}节点"><span class="node-icon" data-type="${KINDS[k].category}" aria-hidden="true"><svg><use href="#${KINDS[k].icon}"/></svg></span><span class="kind-label">${KINDS[k].label}</span></button>`,
        ).join('') +
        `</div><div class="panel-actions"><button type="button" class="btn ghost" data-action="edit-selected" aria-label="编辑选中节点">${ico('i-settings')}编辑选中</button>` +
        `<button type="button" class="btn ghost" data-action="toggle-minimap" aria-pressed="${state.minimap}" aria-label="小地图">${ico('i-map')}小地图</button></div>` +
        `<p class="panel-section">节点列表<em class="sec-count">${b.nodes.length}</em></p><div class="node-list">${list}</div>`
    } else if (tab === 'assets') {
      const folders = ['全部', ...new Set(state.assets.map((a) => a.folder))]
      if (!folders.includes(state.assetFolder)) state.assetFolder = '全部'
      const items = state.assets
        .map((a, i) => ({ a, i }))
        .filter(({ a }) => state.assetFolder === '全部' || a.folder === state.assetFolder)
      const cards = items.length
        ? items
            .map(({ a, i }) => {
              const src = a.src || ART.dune
              const style = `object-position:${a.pos || '50% 50%'};${a.filter && a.filter !== 'none' ? `filter:${a.filter}` : ''}`
              return `<button type="button" class="asset-card" data-action="place-asset" data-index="${i}"><span class="asset-shot"><img alt="" src="${src}" style="${style}" draggable="false"><span class="asset-folder" aria-hidden="true">${esc(a.folder)}</span></span><span class="meta"><b>${esc(a.name)}</b></span><span class="place-hint">＋ 放入画布</span></button>`
            })
            .join('')
        : '<p class="list-empty">这个分类还没有素材</p>'
      panelBodyEl.innerHTML =
        `<div class="asset-toolbar"><span class="asset-count">${items.length} 项素材</span><button type="button" class="btn small ghost" data-action="upload-asset" aria-label="上传素材">${ico('i-upload')}上传素材</button></div>` +
        `<div class="asset-filters">${folders.map((f) => `<button type="button" class="filter-chip" data-action="filter-asset" data-folder="${esc(f)}" aria-pressed="${f === state.assetFolder}" aria-label="筛选：${esc(f)}">${esc(f)}</button>`).join('')}</div>` +
        `<div class="asset-grid">${cards}</div>`
    } else {
      panelBodyEl.innerHTML =
        `<p class="panel-section">提示词<em class="sec-count">${PROMPTS.length}</em></p><div class="prompt-list">` +
        PROMPTS.map(
          (p, i) =>
            `<button type="button" class="prompt-card" data-action="place-prompt" data-index="${i}"><span class="prompt-top"><em class="prompt-no" aria-hidden="true">${String(i + 1).padStart(2, '0')}</em><b>${esc(p.name)}</b><span class="prompt-tag" aria-hidden="true">${esc(p.folder)}</span></span><p>${esc(p.body)}</p><small>点击放入画布</small></button>`,
        ).join('') +
        `</div>`
    }
    leftResizeEl.setAttribute('aria-valuenow', String(Math.round(leftPanelEl.offsetWidth || 288)))
  }

  function syncLeftVars() {
    workspaceEl.classList.toggle('has-left', state.leftOpen)
    workspaceEl.style.setProperty('--left-w', state.leftOpen ? leftPanelEl.offsetWidth + 'px' : '0px')
  }

  function openLeft(tab) {
    if (tab) state.leftTab = tab
    state.leftOpen = true
    renderPanel()
    leftPanelEl.classList.add('open')
    leftPanelEl.inert = false
    syncLeftVars()
    syncCmdStates()
    fit(true)
  }

  function closeLeft() {
    if (!state.leftOpen) return
    state.leftOpen = false
    leftPanelEl.classList.remove('open')
    leftPanelEl.inert = true
    syncLeftVars()
    syncCmdStates()
    fit(true)
  }

  function setLeftWidth(w) {
    const width = clamp(Math.round(w), 240, 380)
    leftPanelEl.style.width = width + 'px'
    leftResizeEl.setAttribute('aria-valuenow', String(width))
    syncLeftVars()
  }

  /* ─────────────── 检查器（右） ─────────────── */

  function syncRightVars() {
    const open = !!state.inspector
    workspaceEl.classList.toggle('has-right', open)
    workspaceEl.style.setProperty('--right-w', open ? inspectorEl.offsetWidth + 'px' : '0px')
  }

  function openInspector(mode, opts = {}) {
    state.inspector = { mode, ...opts }
    inspectorEl.classList.add('open')
    inspectorEl.inert = false
    renderInspector()
    syncRightVars()
    syncCmdStates()
    fit(true)
  }

  function closeInspector() {
    if (!state.inspector) return
    if (state.shotRaf) {
      cancelAnimationFrame(state.shotRaf)
      state.shotRaf = 0
    }
    state.shotLoop = null
    state.inspector = null
    inspectorEl.classList.remove('open')
    inspectorEl.inert = true
    syncRightVars()
    syncCmdStates()
    renderAll()
    fit(true)
  }

  const PLAY_SVG = ico('i-play')
  const PAUSE_SVG = ico('i-pause')

  function syncRange(el) {
    if (!el || el.type !== 'range') return
    const min = Number(el.min || 0)
    const max = Number(el.max || 100)
    const pct = max > min ? ((Number(el.value) - min) / (max - min)) * 100 : 0
    el.style.setProperty('--p', clamp(pct, 0, 100).toFixed(1) + '%')
  }

  function renderInspector() {
    const insp = state.inspector
    if (!insp) return
    const mode = insp.mode
    if (state.shotRaf) {
      cancelAnimationFrame(state.shotRaf)
      state.shotRaf = 0
    }
    state.shotLoop = null
    queueMicrotask(() => $$('input[type="range"]', inspBodyEl).forEach(syncRange))
    inspBodyEl.scrollTop = 0
    if (mode === 'shot') {
      const node = findNode(insp.nodeId)
      if (!node || node.kind !== 'video') return closeInspector()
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
        durs.map((v) => `<label><input type="radio" name="shotDuration" value="${v}" ${v === dur ? 'checked' : ''}><span class="seg-btn"><span>${v} s</span></span></label>`).join('') +
        `</div></fieldset>` +
        `<div class="insp-dock"><button type="button" class="btn primary wide" id="shotPreview">${node.playing ? PAUSE_SVG + '暂停预览' : PLAY_SVG + '预览动效'}</button><small class="muted-note">示例动效在本地预览，不调用模型。</small></div>`
      const boardEl = $('#shotBoard')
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
      $$('input[name="shotMove"]', inspBodyEl).forEach((input) =>
        input.addEventListener('change', () => {
          if (!input.checked) return
          const before = snapshot()
          node.motion = input.value
          pushHistory(before)
          refreshNode(node)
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
          refreshNode(node)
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
      $('#shotPreview').addEventListener('click', () => togglePlaying(node))
      return
    }
    if (mode === 'camera') {
      const node = findNode(insp.nodeId) || (board().selection.length ? findNode(board().selection[0]) : null) || board().nodes[0]
      if (!node) {
        closeInspector()
        toast('请先添加节点')
        return
      }
      insp.nodeId = node.id
      inspTitleEl.textContent = '摄像机与全景'
      inspIconEl.setAttribute('href', '#i-camera')
      const cam = node.camera || { enabled: false, focalLength: 50, aperture: 4, yaw: 50, zoom: 100, mode: '摄像机' }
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
      ;['#camYaw', '#camZoom', '#camFocal', '#camAperture'].forEach((sel) => $(sel).addEventListener('input', update))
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
        closeInspector()
        toast('已更新视角参数')
      })
      return
    }
    if (mode === 'crop') {
      const node = findNode(insp.nodeId)
      if (!node) return closeInspector()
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
        const spot = findFreeSpotFrom(node.x + (node.w || 324) + 56, node.y, 324, 230)
        addNode('image', { name: node.name + ' · 裁剪', src, art: false }, node.id, spot)
        closeInspector()
        toast('已生成图片节点 · 本地示例')
      })
      return
    }
    if (mode === 'mask') {
      const node = findNode(insp.nodeId)
      if (!node) return closeInspector()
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
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--os-color-accent').trim() || '#895321'
      const redraw = () => {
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
      loadImage(nodeImageSrc(node) || ART.dune)
        .then((loaded) => {
          img = loaded
          redraw()
        })
        .catch(() => toast('图片无法解码'))
      const pt = (e) => {
        const r = canvas.getBoundingClientRect()
        return [((e.clientX - r.left) / r.width) * canvas.width, ((e.clientY - r.top) / r.height) * canvas.height]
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
        const spot = findFreeSpotFrom(node.x + (node.w || 324) + 56, node.y, 324, 230)
        addNode('image', { name: node.name + ' · 蒙版', src, art: false }, node.id, spot)
        closeInspector()
        toast('已生成图片节点 · 本地示例')
      })
      return
    }
    if (mode === 'prompt') {
      const node = findNode(insp.nodeId)
      if (!node) return closeInspector()
      inspTitleEl.textContent = '反推提示词'
      inspIconEl.setAttribute('href', '#i-wand')
      inspBodyEl.innerHTML =
        `<label class="field">提示词<textarea id="promptOut" aria-label="提示词">逆光沙丘，暖色远景 · 示例提示词</textarea></label>` +
        `<div class="insp-actions"><button type="button" class="btn primary wide" id="promptApply">生成文本节点</button></div>` +
        `<small class="muted-note">本地示例文本，生成后连接自 ${esc(node.name)}。</small>`
      $('#promptApply').addEventListener('click', () => {
        const text = $('#promptOut').value.trim()
        if (!text) return toast('请填写提示词')
        const spot = findFreeSpotFrom(node.x + (node.w || 324) + 56, node.y, 324, 200)
        addNode('text', { name: '提示词', text }, node.id, spot)
        closeInspector()
        toast('已生成文本节点 · 本地示例')
      })
      return
    }
    if (mode === 'trim') {
      const node = findNode(insp.nodeId)
      if (!node) return closeInspector()
      inspTitleEl.textContent = '裁剪'
      inspIconEl.setAttribute('href', '#i-scissors')
      const dur = Math.max(1, Number(node.duration) || 5)
      inspBodyEl.innerHTML =
        `<div class="trim-wave"><canvas id="trimCanvas" width="560" height="112" role="img" aria-label="示例波形"></canvas><span class="trim-region" id="trimRegion"></span></div>` +
        `<div class="trim-range"><label class="field">开始秒数<input type="number" id="trimStart" min="0" max="${dur}" step="0.1" value="0"></label><label class="field">结束秒数<input type="number" id="trimEnd" min="0" max="${dur}" step="0.1" value="${dur}"></label></div>` +
        `<div class="insp-actions"><div class="row"><button type="button" class="btn" id="trimPreview" aria-pressed="false">预览区间</button><button type="button" class="btn primary" id="trimApply">生成裁剪节点</button></div></div>` +
        `<small class="muted-note">本地示例波形，不转码、不调用模型。</small>`
      const cv = $('#trimCanvas')
      const ctx = cv.getContext('2d')
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--os-color-accent').trim() || '#895321'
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
        const spot = findFreeSpotFrom(node.x + 40, node.y + (state.nodeEls.get(node.id)?.offsetHeight || 140) + 40, 420, 140)
        addNode('audio', { name: '裁剪音频', art: true, file: (node.file || node.name) + ' · 裁剪.wav', duration: len, seed: (node.seed || 3) + 2 }, node.id, spot)
        closeInspector()
        toast('已生成裁剪节点 · 本地示例')
      })
      return
    }
    if (mode === 'info') {
      const node = findNode(insp.nodeId)
      if (!node) return closeInspector()
      inspTitleEl.textContent = '节点信息'
      inspIconEl.setAttribute('href', '#i-info')
      const b = board()
      const inc = b.edges.filter(([, c]) => c === node.id).length
      const outgoing = b.edges.filter(([a]) => a === node.id).length
      const rows = [
        ['名称', node.name],
        ['类型', KINDS[node.kind].label],
        ['位置', `${Math.round(node.x)}, ${Math.round(node.y)}`],
        ['连线', `入 ${inc} · 出 ${outgoing}`],
        ['分组', node.group ? `组 ${node.group}` : '未分组'],
      ]
      if (node.camera) rows.push(['镜头', `${node.camera.focalLength} mm · f/${node.camera.aperture} · ${node.camera.mode}`])
      inspBodyEl.innerHTML = rows.map(([k, v]) => `<div class="info-row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')
      return
    }
    if (mode === 'director') {
      inspTitleEl.textContent = '导演台'
      inspIconEl.setAttribute('href', '#i-clapper')
      inspBodyEl.innerHTML =
        `<div class="camera-preview" id="dirPreview" role="img" aria-label="导演台取景模拟预览"><img id="dirImg" alt="" src="${ART.dune}" draggable="false"><span class="camera-frame" aria-hidden="true"></span><span class="camera-badge" id="dirBadge">机位 1 · 50 mm</span></div>` +
        `<div class="field-row" style="margin-bottom:10px">${['机位 1', '机位 2', '机位 3'].map((c, i) => `<button type="button" class="btn" data-cam="${i}" aria-pressed="${i === 0}" aria-label="切换${c}">${c}</button>`).join('')}</div>` +
        `<small class="muted-note">模拟取景，仅预览画面；独立导演台在后续阶段接入，不调用模型。</small>`
      const img = $('#dirImg')
      const badge = $('#dirBadge')
      const views = [
        { t: 'scale(1.15) translate(0%, 0%)', label: '机位 1 · 50 mm' },
        { t: 'scale(1.7) translate(12%, 8%)', label: '机位 2 · 85 mm' },
        { t: 'scale(1.35) translate(-14%, -6%)', label: '机位 3 · 35 mm' },
      ]
      $$('[data-cam]', inspBodyEl).forEach((btn) => {
        btn.addEventListener('click', () => {
          const v = views[Number(btn.dataset.cam)]
          img.style.transform = v.t
          badge.textContent = v.label
          $$('[data-cam]', inspBodyEl).forEach((x) => x.setAttribute('aria-pressed', String(x === btn)))
        })
      })
      return
    }
    if (mode === 'assistant') {
      inspTitleEl.textContent = '画布助手'
      inspIconEl.setAttribute('href', '#i-sparkles')
      renderAssistant()
      return
    }
    closeInspector()
  }

  function refreshNode(node) {
    const el = state.nodeEls.get(node.id)
    if (el) updateNodeEl(node, el)
    drawWires()
    syncChrome()
    renderMinimap()
  }

  function togglePlaying(node) {
    node.playing = !node.playing
    refreshNode(node)
    if (state.inspector && state.inspector.mode === 'shot' && state.inspector.nodeId === node.id) {
      const btn = $('#shotPreview')
      if (btn) btn.innerHTML = node.playing ? PAUSE_SVG + '暂停预览' : PLAY_SVG + '预览动效'
      const b = $('#shotBoard')
      if (b) {
        b.classList.toggle('playing', !!node.playing)
        if (state.shotLoop) state.shotLoop(!!node.playing)
      }
    }
  }

  /* ─────────────── 助手 ─────────────── */

  function renderAssistant() {
    const step = state.assistant.step
    const draft = state.assistant.draft
    if (step === 1) {
      const b = board()
      inspBodyEl.innerHTML =
        `<p class="lead">描述想要的分镜，助手会新建一块画布，当前画布保持不变。</p>` +
        `<label class="field">创作要求<textarea id="assistRequest" aria-label="创作要求">${esc(draft ? draft.request : '生成一组日落的分镜')}</textarea></label>` +
        `<label class="field">使用上下文<select id="assistContext" aria-label="使用上下文"><option>当前画布</option><option>选中节点</option><option>仅使用素材</option></select></label>` +
        `<small class="muted-note" id="assistSummary"></small>` +
        `<fieldset class="asset-fieldset"><legend>引用我的素材</legend>` +
        (state.assets.length
          ? state.assets
              .map((a, i) => `<label class="check"><input type="checkbox" id="assetRef${i}" ${draft && draft.assetIdx && draft.assetIdx.includes(i) ? 'checked' : ''}> ${esc(a.name)}</label>`)
              .join('')
          : '<small class="muted-note">暂无素材</small>') +
        `</fieldset>` +
        `<label class="check"><input type="checkbox" id="assistTools" ${draft && draft.useTools ? 'checked' : ''}> 使用 MCP 工具</label>` +
        `<div class="insp-actions"><button type="button" class="btn ghost wide" id="assistGrants">${ico('i-panel-left')}MCP 授权</button><button type="button" class="btn primary wide" id="assistSuggest">查看操作建议</button></div>`
      const summary = $('#assistSummary')
      const ctxSel = $('#assistContext')
      if (draft && draft.context) ctxSel.value = draft.context
      const updateSummary = () => {
        let names = []
        if (ctxSel.value === '当前画布') names = b.nodes.map((n) => n.name)
        else if (ctxSel.value === '选中节点') names = b.nodes.filter((n) => b.selection.includes(n.id)).map((n) => n.name)
        summary.textContent = names.length ? `引用节点：${names.join(' · ')}` : '未引用画布节点'
      }
      ctxSel.addEventListener('change', updateSummary)
      updateSummary()
      $('#assistGrants').addEventListener('click', openGrantDialog)
      $('#assistSuggest').addEventListener('click', () => {
        const request = $('#assistRequest').value.trim()
        if (!request) {
          toast('请填写创作要求')
          return
        }
        const context = ctxSel.value
        if (context === '选中节点' && !b.selection.length) {
          toast('请先在画布选中节点')
          return
        }
        const assetIdx = state.assets.map((_, i) => i).filter((i) => $(`#assetRef${i}`) && $(`#assetRef${i}`).checked)
        state.assistant.draft = { request, context, assetIdx, useTools: !!$('#assistTools') && $('#assistTools').checked }
        state.assistant.step = 2
        state.assistant.fail = false
        renderAssistant()
      })
      return
    }
    if (step === 2) {
      const refs = assistantRefs(draft)
      inspBodyEl.innerHTML =
        `<div class="assist-card"><b>新建画布 · 助手创作</b><p>${esc(draft.request)}</p><small>${esc(draft.context)} · ${refs.length} 项引用</small><p>${esc(refs.map((n) => n.name).join('、') || '无引用素材')}</p></div>` +
        `<label class="check"><input type="checkbox" id="assistPic" ${state.assistant.flags.addPic ? 'checked' : ''}> 创建分镜图片节点</label>` +
        `<label class="check"><input type="checkbox" id="assistVid" ${state.assistant.flags.addVid ? 'checked' : ''}> 创建视频节点</label>` +
        `<small class="muted-note">复制引用到新画布，原画布保持不变。离线模拟，无模型调用或扣费。</small>` +
        `<label class="check"><input type="checkbox" id="assistFail" ${state.assistant.fail ? 'checked' : ''}> 模拟创建失败，保留草稿</label>` +
        `<div class="insp-actions"><div class="row"><button type="button" class="btn" id="assistBack">返回调整</button><button type="button" class="btn primary" id="assistConfirm">确认创建</button></div></div>`
      $('#assistBack').addEventListener('click', () => {
        state.assistant.step = 1
        renderAssistant()
      })
      $('#assistConfirm').addEventListener('click', () => {
        state.assistant.flags = { addPic: $('#assistPic').checked, addVid: $('#assistVid').checked }
        const fail = $('#assistFail').checked
        state.assistant.fail = fail
        if (fail) {
          state.assistant.step = 3
          renderAssistant()
          return
        }
        runAssistantCreate()
      })
      return
    }
    if (step === 3) {
      inspBodyEl.innerHTML =
        `<div class="assist-state error" role="alert">${ico('i-alert')}<div><b>创建失败</b><br>原画布和输入已保留。</div></div>` +
        `<p class="lead">可重试创建，或返回调整后再提交。</p>` +
        `<div class="insp-actions"><div class="row"><button type="button" class="btn" id="assistBack">返回调整</button><button type="button" class="btn primary" id="assistRetry">重试创建</button></div></div>`
      $('#assistBack').addEventListener('click', () => {
        state.assistant.step = 1
        renderAssistant()
      })
      $('#assistRetry').addEventListener('click', () => {
        state.assistant.fail = false
        runAssistantCreate()
      })
      return
    }
  }

  function assistantRefs(d) {
    const b = board()
    const refs = []
    if (d.context === '当前画布') refs.push(...b.nodes.map(clone))
    else if (d.context === '选中节点') refs.push(...b.nodes.filter((n) => b.selection.includes(n.id)).map(clone))
    for (const i of d.assetIdx || []) {
      const a = state.assets[i]
      if (!a) continue
      refs.push({ name: a.name, kind: a.kind === 'text' ? 'text' : ['video', 'audio'].includes(a.kind) ? a.kind : 'image', src: a.src || '', art: !!a.art, text: a.body || a.text || '' })
    }
    return refs
  }

  function runAssistantCreate() {
    state.assistant.step = 4
    inspBodyEl.innerHTML = `<div class="assist-state working">${ico('i-sparkles')}<div><b>正在搭建画布</b><br>模拟创建，不调用模型。<div class="assist-progress" aria-hidden="true"></div></div></div>`
    setTimeout(createAssistantBoard, reducedMotion() ? 0 : 620)
  }

  function createAssistantBoard() {
    const d = state.assistant.draft
    if (!d) return
    if (d.useTools && !state.grant.some(Boolean)) {
      toast('请先在 MCP 授权中选择至少一项工具')
      state.assistant.step = 2
      renderAssistant()
      return
    }
    const refs = assistantRefs(d)
    const prev = state.activeId
    const nodes = []
    const edges = []
    let id = 1
    const textId = id++
    nodes.push({ id: textId, kind: 'text', name: d.request.slice(0, 18), text: d.request, x: 460, y: 200 })
    refs.forEach((r, i) => {
      const nid = id++
      const kind = KINDS[r.kind] ? r.kind : 'image'
      const n = {
        id: nid, kind,
        name: r.name && r.name !== KINDS[r.kind]?.label ? r.name : KINDS[kind].label,
        text: r.text || '', src: r.src && r.src.startsWith('data:') ? r.src : '',
        art: !!r.art || !!r.shot, shot: kind === 'video' && (!!r.shot || !!r.art),
        motion: '缓慢推进', motionDur: 5, playing: false,
        x: 40, y: 60 + i * 300,
      }
      if (kind === 'audio') {
        n.art = !!r.art
        n.file = r.file || n.name
        n.duration = r.duration || 5
        n.seed = i + 2
      }
      if (kind === 'image' && !n.src) n.art = true
      if (kind === 'text') n.text = r.text || ''
      nodes.push(n)
      edges.push([nid, textId])
    })
    let prevId = textId
    if (state.assistant.flags.addPic) {
      const nid = id++
      nodes.push({ id: nid, kind: 'image', name: '分镜图片', art: true, x: 860, y: 200 })
      edges.push([prevId, nid])
      prevId = nid
    }
    if (state.assistant.flags.addVid) {
      const nid = id++
      nodes.push({ id: nid, kind: 'video', name: '镜头视频', shot: true, motion: '缓慢推进', motionDur: 5, playing: false, x: 1220, y: 200 })
      edges.push([prevId, nid])
    }
    const nb = {
      id: 'b' + Date.now().toString(36),
      name: '助手创作',
      tag: '模拟',
      nodes,
      edges,
      selection: [textId],
      view: { x: 0, y: 0, zoom: 1 },
      nextId: id,
      nextGroup: 1,
      history: [],
      future: [],
    }
    state.boards.push(nb)
    state.assistant.created = nb.id
    state.assistant.prev = prev
    state.assistant.step = 1
    state.inspector = null
    inspectorEl.classList.remove('open')
    inspectorEl.inert = true
    syncRightVars()
    switchBoard(nb.id, { silent: true })
    toast('模拟创建完成 · 未调用模型或扣费')
    hint('已在新画布创建 · 可撤销助手创作')
  }

  function openUndoAssistant() {
    if (!state.assistant.created) return
    const nb = state.boards.find((b) => b.id === state.assistant.created)
    void openDialog({
      label: '撤销助手创作',
      title: '撤销助手创作',
      html: `<p>将移除助手新建的画布「${esc(nb ? nb.name : '助手创作')}」，返回原画布。模拟操作，不涉及计费。</p>`,
      actions: [
        { label: '取消', value: 'cancel', cls: 'ghost' },
        { label: '确认撤销', value: 'ok', cls: 'danger' },
      ],
    }).then((res) => {
      if (res !== 'ok') return
      const createdId = state.assistant.created
      const prev = state.assistant.prev
      state.boards = state.boards.filter((b) => b.id !== createdId)
      if (!state.boards.length) state.boards.push(emptyBoard('未命名画布'))
      const target = state.boards.find((b) => b.id === prev) || state.boards[state.boards.length - 1]
      state.assistant.created = null
      state.assistant.prev = null
      switchBoard(target.id, { silent: true })
      toast('已撤销助手创作')
      hint(DEFAULT_HINT)
    })
  }

  /* ─────────────── 画布创建／切换／画布库 ─────────────── */

  let emptyCounter = 0
  function emptyBoard(name) {
    return {
      id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      name: name || '未命名画布 ' + ++emptyCounter,
      tag: '',
      nodes: [],
      edges: [],
      selection: [],
      view: { x: 0, y: 0, zoom: 1 },
      nextId: 1,
      nextGroup: 1,
      history: [],
      future: [],
    }
  }

  function switchBoard(id, opts = {}) {
    const target = state.boards.find((b) => b.id === id)
    if (!target) return
    if (state.inspector) {
      state.inspector = null
      inspectorEl.classList.remove('open')
      inspectorEl.inert = true
      syncRightVars()
    }
    state.activeId = id
    state.pendingSource = null
    state.linkMode = false
    state.boxMode = false
    state.filter = ''
    resetNodeDom()
    if (!state.libraryOpen) closeLibraryImmediate()
    renderAll()
    fit(!opts.silent)
    syncCmdStates()
    if (!opts.silent) hint(target.nodes.length ? DEFAULT_HINT : '空白画布 · 点击 ＋ 添加节点')
  }

  function closeLibraryImmediate() {
    state.libraryOpen = false
    libraryEl.classList.remove('open')
    libraryEl.inert = true
    surfaceEl.inert = false
  }

  function openLibrary() {
    state.libraryOpen = true
    renderLibrary()
    libraryEl.classList.add('open')
    libraryEl.inert = false
    surfaceEl.inert = true
    closeMenu(false)
    hideTip()
  }

  function closeLibrary() {
    if (!state.libraryOpen) return
    closeLibraryImmediate()
    renderAll()
    fit(false)
  }

  function thumbHtml(b) {
    if (!b.nodes.length) return '<span class="thumb-empty">空白画布</span>'
    let l = Infinity
    let t = Infinity
    let r = -Infinity
    let btm = -Infinity
    for (const n of b.nodes) {
      l = Math.min(l, n.x)
      t = Math.min(t, n.y)
      r = Math.max(r, n.x + (n.w || 324))
      btm = Math.max(btm, n.y + 180)
    }
    const bw = Math.max(1, r - l)
    const bh = Math.max(1, btm - t)
    const s = Math.min(0.86 / bw, 0.7 / bh)
    const rects = new Map()
    for (const n of b.nodes) {
      const cat = KINDS[n.kind].category
      rects.set(n.id, {
        cat,
        left: (0.07 + (n.x - l) * s) * 100,
        top: (0.16 + (n.y - t) * s) * 100,
        w: Math.max(4, (n.w || 324) * s * 100),
        h: Math.max(5, 110 * s * 100),
      })
    }
    const wires = b.edges
      .map(([from, to]) => {
        const a = rects.get(from)
        const c = rects.get(to)
        if (!a || !c) return ''
        const x1 = a.left + a.w
        const y1 = a.top + a.h / 2
        const x2 = c.left
        const y2 = c.top + c.h / 2
        const dx = Math.max(3, Math.abs(x2 - x1) * 0.55)
        return `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}" style="--tone:var(--tone-${a.cat})"></path>`
      })
      .join('')
    const bars = [...rects.values()]
      .slice(0, 14)
      .map(
        (n) =>
          `<i style="left:${n.left.toFixed(1)}%;top:${n.top.toFixed(1)}%;width:${n.w.toFixed(1)}%;height:${n.h.toFixed(1)}%;--tone:var(--tone-${n.cat})"></i>`,
      )
      .join('')
    return `<svg class="thumb-wires" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${wires}</svg>${bars}`
  }

  function renderLibrary() {
    boardGridEl.innerHTML =
      state.boards
        .map((b) => {
          return (
            `<li><button type="button" class="board-card" data-board="${esc(b.id)}"${b.id === state.activeId ? ' aria-current="true"' : ''}>` +
            (b.tag ? `<span class="card-tag">${esc(b.tag)}</span>` : '') +
            `<span class="board-thumb" aria-hidden="true">${thumbHtml(b)}<span class="card-open">打开画布<svg class="ico"><use href="#i-arrow-left" style="transform:rotate(180deg)"/></svg></span></span>` +
            `<span class="board-meta"><b>${esc(b.name)}</b><small>${b.nodes.length} 节点${b.edges.length ? ' · ' + b.edges.length + ' 连线' : ''}</small></span></button></li>`
          )
        })
        .join('') +
      `<li><button type="button" class="board-new" id="newBoardCard" data-action="new-board"><span class="board-new-glyph" aria-hidden="true"><svg class="ico"><use href="#i-plus"/></svg></span><span>新建空白画布</span><small>从零开始搭建分镜</small></button></li>`
  }

  function createBlankBoard() {
    const b = emptyBoard()
    state.boards.push(b)
    switchBoard(b.id, { silent: true })
    closeLibraryImmediate()
    renderAll()
    fit(false)
    hint('空白画布 · 点击 ＋ 添加节点')
  }

  /* ─────────────── 节点操作 ─────────────── */

  function overlapsAt(px, py, w, h) {
    const b = board()
    return b.nodes.some((n) => {
      const el = state.nodeEls.get(n.id)
      const nw = el ? el.offsetWidth : n.w || 324
      const nh = el ? el.offsetHeight : 200
      return px < n.x + nw + 18 && px + w + 18 > n.x && py < n.y + nh + 18 && py + h + 18 > n.y
    })
  }

  function findFreeSpotFrom(x, y, w, h) {
    const px = Math.round(x)
    const py = Math.round(y)
    if (!overlapsAt(px, py, w, h)) return [px, py]
    // 先轻微下移，保持贴近来源节点的常规落点
    for (let i = 1; i <= 3; i++) {
      if (!overlapsAt(px, py + i * 44, w, h)) return [px, py + i * 44]
    }
    // 再沿顺时针方向由近及远寻找空位，避免被挤到视口外
    const sx = w + 40
    const sy = h + 40
    const ring = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]
    for (let r = 1; r <= 8; r++) {
      for (const [dx, dy] of ring) {
        const cx = Math.round(x + dx * sx * r)
        const cy = Math.round(y + dy * sy * r)
        if (!overlapsAt(cx, cy, w, h)) return [cx, cy]
      }
    }
    return [px, py + 44]
  }

  function overlapArea(px, py, w, h) {
    let area = 0
    const b = board()
    for (const n of b.nodes) {
      const el = state.nodeEls.get(n.id)
      const nw = el ? el.offsetWidth : n.w || 324
      const nh = el ? el.offsetHeight : 200
      const ox = Math.min(px + w + 18, n.x + nw + 18) - Math.max(px, n.x)
      const oy = Math.min(py + h + 18, n.y + nh + 18) - Math.max(py, n.y)
      if (ox > 0 && oy > 0) area += ox * oy
    }
    return area
  }

  function freeSpotFor(w, h) {
    const b = board()
    const { W, H, leftInset, rightInset } = visibleBox()
    const v = b.view
    const padL = leftInset + 84
    const padR = rightInset + 28
    const padT = 74
    const padB = 92
    const minX = (padL - v.x) / v.zoom
    const maxX = (W - padR - v.x) / v.zoom - w
    const minY = (padT - v.y) / v.zoom
    const maxY = (H - padB - v.y) / v.zoom - h
    if (maxX < minX || maxY < minY) {
      const cx = (leftInset + (W - rightInset)) / 2
      const cy = H / 2
      return findFreeSpotFrom((cx - v.x) / v.zoom - w / 2, (cy - v.y) / v.zoom - h / 2, w, h)
    }
    const cx = (leftInset + (W - rightInset)) / 2
    const cy = H / 2
    const wantX = clamp((cx - v.x) / v.zoom - w / 2, minX, maxX)
    const wantY = clamp((cy - v.y) / v.zoom - h / 2, minY, maxY)
    // 在可见区域内按网格选距视野中心最近、重叠最少的落点，保证新节点留在屏幕内
    let best = null
    const cols = 9
    const rows = 7
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const x = minX + ((maxX - minX) * gx) / (cols - 1)
        const y = minY + ((maxY - minY) * gy) / (rows - 1)
        const area = overlapArea(x, y, w, h)
        if (best && area > best.area) continue
        const d = Math.hypot((x - wantX) * 0.8, y - wantY)
        if (!best || area < best.area - 400 || d < best.d) best = { x, y, area, d }
        if (area === 0 && d < 90) return [Math.round(x), Math.round(y)]
      }
    }
    return [Math.round(best.x), Math.round(best.y)]
  }

  function makeNodeRecord(kind, extra = {}, point = null) {
    const b = board()
    const id = b.nextId++
    const node = Object.assign({ id, kind, name: extra.name || KINDS[kind].label }, defaultsFor(kind), extra)
    if (extra.name) node.name = extra.name
    const w = extra.w || (kind === 'video' || kind === 'audio' ? 420 : 324)
    node.w = w
    if (point && Number.isFinite(point[0]) && Number.isFinite(point[1])) {
      node.x = Math.round(point[0])
      node.y = Math.round(point[1])
    } else {
      const spot = freeSpotFor(w, 220)
      node.x = spot[0]
      node.y = spot[1]
    }
    return node
  }

  function addNode(kind, extra = {}, originId = null, point = null, opts = {}) {
    if (!KINDS[kind]) return null
    let created = null
    mutate(() => {
      const b = board()
      created = makeNodeRecord(kind, extra, point)
      b.nodes.push(created)
      if (originId != null) b.edges.push([originId, created.id])
      if (!opts.keepSelection) b.selection = [created.id]
    })
    if (!opts.silent) hint(`已新建${KINDS[kind].label}节点`)
    return created
  }

  function removeSelection() {
    const b = board()
    if (!b.selection.length) return
    const ids = new Set(b.selection)
    const count = ids.size
    mutate(() => {
      b.nodes = b.nodes.filter((n) => !ids.has(n.id))
      b.edges = b.edges.filter(([a, c]) => !ids.has(a) && !ids.has(c))
      b.selection = []
    })
    hint(`已删除 ${count} 个节点`)
  }

  function cloneNode(n) {
    const c = clone(n)
    c.playing = false
    return c
  }

  function duplicate() {
    const b = board()
    const sel = b.nodes.filter((n) => b.selection.includes(n.id))
    if (!sel.length) return
    const ids = new Set(sel.map((n) => n.id))
    state.clipboard = {
      nodes: sel.map(cloneNode),
      edges: b.edges.filter(([a, c]) => ids.has(a) && ids.has(c)).map((e) => [...e]),
    }
    hint(`已复制 ${sel.length} 个节点`)
  }

  function paste() {
    if (!state.clipboard || !state.clipboard.nodes.length) {
      hint('剪贴板为空')
      return
    }
    const clip = state.clipboard
    mutate(() => {
      const b = board()
      const map = new Map()
      const groups = new Map()
      for (const n of clip.nodes) {
        const id = b.nextId++
        const copy = Object.assign(cloneNode(n), { id, x: n.x + 55, y: n.y + 50 })
        if (n.group) {
          if (!groups.has(n.group)) groups.set(n.group, String(b.nextGroup++))
          copy.group = groups.get(n.group)
        } else {
          delete copy.group
        }
        b.nodes.push(copy)
        map.set(n.id, id)
      }
      for (const [a, c] of clip.edges) {
        if (map.has(a) && map.has(c)) b.edges.push([map.get(a), map.get(c)])
      }
      b.selection = Array.from(map.values())
    })
    hint(`已粘贴 ${clip.nodes.length} 个节点`)
  }

  function group(ungroup = false) {
    const b = board()
    if (!ungroup && b.selection.length < 2) {
      hint('请先选择至少两个节点')
      return
    }
    if (!b.selection.length) return
    mutate(() => {
      if (ungroup) {
        for (const n of b.nodes) if (b.selection.includes(n.id)) delete n.group
      } else {
        const id = String(b.nextGroup++)
        for (const n of b.nodes) if (b.selection.includes(n.id)) n.group = id
      }
    })
    hint(ungroup ? '已取消分组' : '已分组 · 单击可整体移动')
  }

  function connectNodes(fromNode, toNode) {
    const b = board()
    if (!fromNode || !toNode) return false
    if (fromNode.id === toNode.id) {
      hint('不可连接到节点自身')
      return false
    }
    if (fromNode.kind === 'out') {
      hint('交付节点没有输出端口')
      return false
    }
    if (b.edges.some(([a, c]) => a === fromNode.id && c === toNode.id)) {
      hint('不可重复连接或形成环路')
      return false
    }
    const adj = new Map()
    for (const [a, c] of b.edges) {
      if (!adj.has(a)) adj.set(a, [])
      adj.get(a).push(c)
    }
    const seen = new Set([toNode.id])
    const queue = [toNode.id]
    while (queue.length) {
      const cur = queue.shift()
      for (const nx of adj.get(cur) || []) {
        if (!seen.has(nx)) {
          seen.add(nx)
          queue.push(nx)
        }
      }
    }
    if (seen.has(fromNode.id)) {
      hint('不可重复连接或形成环路')
      return false
    }
    mutate(() => {
      b.edges.push([fromNode.id, toNode.id])
    })
    hint(`已连接 ${fromNode.name} → ${toNode.name}`)
    cancelLink(false)
    return true
  }

  function disconnectEdge(index) {
    const b = board()
    const edge = b.edges[index]
    if (!edge) return
    const from = findNode(edge[0])
    const to = findNode(edge[1])
    mutate(() => {
      b.edges.splice(index, 1)
    })
    hint('已断开连接')
    if (to) {
      const el = state.nodeEls.get(to.id)
      if (el) el.focus({ preventScroll: true })
    }
    if (from && to) toast(`已断开 ${from.name} 到 ${to.name} 的连接`)
  }

  function cancelLink(resetHint = true) {
    state.linkMode = false
    state.pendingSource = null
    $$('.link-source').forEach((el) => el.classList.remove('link-source'))
    $$('.link-target').forEach((el) => el.classList.remove('link-target'))
    if (resetHint) hint(DEFAULT_HINT)
    syncChrome()
  }

  function markLinkSource(id, on) {
    const el = state.nodeEls.get(id)
    if (el) el.classList.toggle('link-source', on)
  }

  function pickLinkTarget(node) {
    if (state.pendingSource == null) {
      if (node.kind === 'out') {
        hint('交付节点没有输出端口')
        return
      }
      state.pendingSource = node.id
      markLinkSource(node.id, true)
      hint(`已选「${node.name}」，请选择下游节点`)
      return
    }
    const src = findNode(state.pendingSource)
    markLinkSource(state.pendingSource, false)
    if (!src) {
      state.pendingSource = null
      return
    }
    const before = board().edges.length
    connectNodes(src, node)
    if (board().edges.length > before) state.pendingSource = null
    else if (state.pendingSource != null) markLinkSource(state.pendingSource, true)
  }

  function saveAsset(node) {
    const kind = node.kind === 'panorama' ? 'image' : KINDS[node.kind].category === 'image' || KINDS[node.kind].category === 'video' || KINDS[node.kind].category === 'audio' ? KINDS[node.kind].category : 'image'
    state.assets.push({
      name: node.name,
      folder: '画布',
      kind: node.kind === 'audio' ? 'audio' : node.kind === 'video' ? 'image' : kind,
      src: node.src && node.src.startsWith('data:') ? node.src : '',
      art: !!(node.art || node.shot || node.src === ''),
      pos: '50% 50%',
      filter: 'none',
    })
    toast('已加入我的素材')
    if (state.leftOpen && state.leftTab === 'assets') renderPanel()
  }

  function takeShot(node, label) {
    addNode('image', { name: label, art: true, caption: '' }, node.id, findFreeSpotFrom(node.x + (node.w || 420) + 56, node.y, 324, 230))
    hint(`已${label} · 本地示例`)
  }

  function separateAudio(node) {
    addNode('audio', { name: '分离音频', art: true, file: node.name + '.wav', duration: Math.round(node.motionDur || 5), seed: 5 }, node.id, findFreeSpotFrom(node.x + 40, node.y + (state.nodeEls.get(node.id)?.offsetHeight || 320) + 40, 424, 130))
    hint('已分离音频 · 本地示例')
  }

  function downloadNode(node) {
    const src = node.src || nodeImageSrc(node)
    if (!src) {
      toast('请先导入媒体')
      return
    }
    const ext = node.kind === 'video' && node.src ? 'mp4' : node.kind === 'audio' && node.src ? 'wav' : 'jpg'
    const a = document.createElement('a')
    a.href = src
    a.download = `${node.name}.${ext}`
    document.body.append(a)
    a.click()
    a.remove()
    toast('已开始下载')
  }

  async function runImageTool(node, mode) {
    if (mode === 'crop' || mode === 'mask' || mode === 'prompt') {
      openInspector(mode, { nodeId: node.id })
      return
    }
    if (mode === 'split') {
      try {
        const img = await loadImage(nodeImageSrc(node) || ART.dune)
        mutate(() => {
          const b = board()
          const baseX = node.x + (node.w || 324) + 56
          const baseY = node.y
          for (let i = 0; i < 4; i++) {
            const cw = Math.floor(img.width / 2)
            const ch = Math.floor(img.height / 2)
            const c = document.createElement('canvas')
            c.width = cw
            c.height = ch
            c.getContext('2d').drawImage(img, cw * (i % 2), ch * Math.floor(i / 2), cw, ch, 0, 0, cw, ch)
            const spot = findFreeSpotFrom(baseX + (i % 2) * 340, baseY + Math.floor(i / 2) * 250, 324, 200)
            const child = makeNodeRecord('image', { name: `切图 ${i + 1}`, src: c.toDataURL('image/jpeg', 0.9), art: false }, spot)
            b.nodes.push(child)
            b.edges.push([node.id, child.id])
          }
          b.selection = []
        })
        toast('已切分为 4 个图片节点 · 本地示例')
      } catch {
        toast('图片无法解码')
      }
      return
    }
    if (mode === 'upscale') {
      try {
        const img = await loadImage(nodeImageSrc(node) || ART.dune)
        const c = document.createElement('canvas')
        c.width = img.width * 2
        c.height = img.height * 2
        const g = c.getContext('2d')
        g.imageSmoothingQuality = 'high'
        g.drawImage(img, 0, 0, c.width, c.height)
        const spot = findFreeSpotFrom(node.x + (node.w || 324) + 56, node.y, 324, 230)
        addNode('image', { name: node.name + ' · 放大', src: c.toDataURL('image/jpeg', 0.9), art: false }, node.id, spot)
        toast('已生成放大节点 · 本地示例')
      } catch {
        toast('图片无法解码')
      }
    }
  }

  const REPLACE_LABEL = { image: '图片', video: '视频', audio: '音频', panorama: '全景图' }

  /* ─────────────── 本地媒体上传 ─────────────── */

  let uploadTarget = null
  function pickUpload(node, replace) {
    uploadTarget = { nodeId: node ? node.id : null, replace: !!replace }
    const input = $('#nodeUpload')
    input.accept = node ? (node.kind === 'video' ? 'video/*' : node.kind === 'audio' ? 'audio/*' : 'image/*') : 'image/*,audio/*,video/*'
    input.value = ''
    input.click()
  }

  function applyMediaFile(file, node, point) {
    const top = (file.type || '').split('/')[0]
    if (!['image', 'video', 'audio'].includes(top)) {
      hint('仅支持图片、音频和视频')
      return
    }
    if (node) {
      const want = node.kind === 'panorama' ? 'image' : node.kind
      if (top !== want) {
        hint('请使用同类素材替换')
        return
      }
      const url = URL.createObjectURL(file)
      mutate(() => {
        node.src = url
        node.art = false
        node.shot = false
        if (top === 'image' && node.kind === 'image') node.art = false
        if (top === 'audio') {
          node.file = file.name
          node.duration = node.duration || 5
        }
        if (top === 'video') node.clip = node.clip || file.name
      })
      hint(`已替换${KINDS[node.kind].label}`)
      return
    }
    const url = URL.createObjectURL(file)
    const kind = top === 'image' ? 'image' : top === 'video' ? 'video' : 'audio'
    const extra = { name: file.name.replace(/\.[^.]+$/, '') || KINDS[kind].label, src: url, prompt: undefined }
    if (kind === 'video') Object.assign(extra, { shot: false, motion: '缓慢推进', motionDur: 5, clip: file.name })
    if (kind === 'audio') Object.assign(extra, { file: file.name, duration: 5, art: false, seed: 4 })
    addNode(kind, extra, null, point)
    hint(`已添加${file.name}`)
  }

  /* ─────────────── 菜单 ─────────────── */

  function openMenu(items, x, y, trigger) {
    closeMenu(false)
    let actionIndex = -1
    popupEl.innerHTML = items
      .map((it) => {
        if (it.separator) return '<hr role="separator" />'
        if (it.heading) return `<div class="menu-label" role="presentation">${esc(it.heading)}</div>`
        actionIndex++
        const tone = it.tone ? ` data-type="${it.tone}"` : ''
        return (
          `<button type="button" class="menu-item${it.danger ? ' danger' : ''}" role="menuitem"${tone} data-menu-index="${actionIndex}">` +
          `<span class="menu-ico${it.tone ? '' : ' plain'}" aria-hidden="true"><svg><use href="#${it.icon || 'i-plus'}"/></svg></span>` +
          `<span>${esc(it.label)}</span>${it.shortcut ? `<kbd aria-hidden="true">${esc(it.shortcut)}</kbd>` : ''}</button>`
        )
      })
      .join('')
    popupEl.hidden = false
    popupEl.tabIndex = -1
    state.menu = { items: items.filter((i) => !i.separator && !i.heading), trigger: trigger || null, returnFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null }
    if (trigger) trigger.setAttribute('aria-expanded', 'true')
    const r = popupEl.getBoundingClientRect()
    popupEl.style.left = clamp(x, 8, window.innerWidth - r.width - 8) + 'px'
    popupEl.style.top = clamp(y, 8, window.innerHeight - r.height - 8) + 'px'
    popupEl.focus({ preventScroll: true })
  }

  function closeMenu(returnFocus) {
    if (popupEl.hidden) return
    popupEl.hidden = true
    popupEl.innerHTML = ''
    const m = state.menu
    state.menu = null
    if (m && m.trigger) m.trigger.setAttribute('aria-expanded', 'false')
    if (returnFocus && m && m.returnFocus && document.contains(m.returnFocus)) m.returnFocus.focus({ preventScroll: true })
  }

  function openCreateMenu(x, y, trigger, point) {
    const items = [{ heading: '新建节点' }]
    for (const k of CREATE_ORDER) {
      items.push({
        label: '新建' + KINDS[k].label,
        icon: KINDS[k].icon,
        tone: KINDS[k].category,
        action: () => {
          addNode(k, {}, null, point || null)
        },
      })
    }
    items.push({ separator: true })
    items.push({ label: '上传素材', icon: 'i-upload', action: () => { $('#mediaFiles').value = ''; $('#mediaFiles').click() } })
    if (x == null || y == null) {
      const r = trigger.getBoundingClientRect()
      if (trigger.closest('.tool-rail') && window.innerWidth > 640) {
        x = r.right + 10
        y = r.top - 6
      } else {
        x = r.left
        y = r.bottom + 8
      }
    }
    openMenu(items, x, y, trigger)
  }

  function openNodeMenu(node, x, y, trigger) {
    const b = board()
    const items = []
    items.push({ label: '复制', icon: 'i-copy', shortcut: MOD + 'C', action: duplicate })
    items.push({ label: '复制并粘贴', icon: 'i-clipboard', action: () => { duplicate(); paste() } })
    items.push({
      label: '复制生成配置', icon: 'i-config', tone: 'text',
      action: () => addNode('config', { name: '生成配置' }, node.id, findFreeSpotFrom(node.x + (node.w || 324) + 48, node.y, 324, 150)),
    })
    if (b.selection.length > 1) {
      items.push({ separator: true })
      items.push({ label: '创建组', icon: 'i-group', shortcut: MOD + 'G', action: () => group(false) })
      items.push({ label: '取消分组', icon: 'i-group', shortcut: MOD + '⇧G', action: () => group(true) })
    }
    const k = node.kind
    if (k === 'video') {
      items.push({ separator: true })
      for (const label of ['截取首帧', '截取当前帧', '截取尾帧']) items.push({ label, icon: 'i-frame', action: () => takeShot(node, label) })
    }
    if (['image', 'video', 'audio', 'panorama'].includes(k)) {
      items.push({ separator: true })
      items.push({ label: '替换' + (REPLACE_LABEL[k] || KINDS[k].label), icon: 'i-upload', action: () => pickUpload(node, true) })
      items.push({ label: '存素材', icon: 'i-save', action: () => saveAsset(node) })
      if (k === 'video') items.push({ label: '分离音频', icon: 'i-music', action: () => separateAudio(node) })
      if (k === 'image' || k === 'panorama') {
        items.push({ label: '裁剪', icon: 'i-crop', action: () => runImageTool(node, 'crop') })
        items.push({ label: '蒙版编辑', icon: 'i-brush', action: () => runImageTool(node, 'mask') })
        items.push({ label: '切图', icon: 'i-grid', action: () => runImageTool(node, 'split') })
        items.push({ label: '放大', icon: 'i-maximize', action: () => runImageTool(node, 'upscale') })
        items.push({ label: '反推提示词', icon: 'i-wand', action: () => runImageTool(node, 'prompt') })
      } else {
        items.push({ label: '裁剪', icon: 'i-scissors', action: () => openInspector('trim', { nodeId: node.id }) })
      }
      items.push({ label: '下载', icon: 'i-download', action: () => downloadNode(node) })
    }
    items.push({ separator: true })
    items.push({ label: '信息', icon: 'i-info', action: () => openInspector('info', { nodeId: node.id }) })
    items.push({ label: '删除', icon: 'i-trash', danger: true, shortcut: 'Del', action: removeSelection })
    openMenu(items, x, y, trigger)
  }

  function openEditSelectedMenu() {
    const b = board()
    const first = b.nodes.find((n) => b.selection.includes(n.id))
    if (!first) {
      const r = surfaceEl.getBoundingClientRect()
      openCreateMenu(r.left + r.width / 2 - 90, r.top + r.height / 2 - 140, null, null)
      return
    }
    const el = state.nodeEls.get(first.id)
    const r = el ? el.getBoundingClientRect() : { left: surfaceEl.clientWidth / 2, bottom: 140 }
    openNodeMenu(first, r.left + 24, r.bottom + 6, null)
  }

  function openBoardMenu(trigger) {
    const r = trigger.getBoundingClientRect()
    openMenu(
      [
        { label: '重命名', icon: 'i-text', action: renameBoardDialog },
        { label: '导出画布', icon: 'i-download', action: exportBoardJson },
        { label: '导出完整 ZIP', icon: 'i-file-plus', action: exportBoardZip },
        { separator: true },
        { label: '删除此画布', icon: 'i-trash', danger: true, action: deleteBoardDialog },
      ],
      r.left,
      r.bottom + 6,
      trigger,
    )
  }

  function openMoreToolsMenu(trigger) {
    const r = trigger.getBoundingClientRect()
    openMenu(
      [
        { heading: '画布工具' },
        { label: '画布元素', icon: 'i-nodes', action: () => openLeft('elements') },
        { label: '摄像机与全景', icon: 'i-camera', action: openCamera },
        { label: '导演台', icon: 'i-clapper', action: () => openInspector('director') },
        { label: '画布助手', icon: 'i-sparkles', action: openAssistant },
        { separator: true },
        { label: '资产', icon: 'i-assets', action: () => openLeft('assets') },
        { label: '提示词库', icon: 'i-prompt', action: () => openLeft('prompts') },
        { label: '快捷键', icon: 'i-keyboard', action: openShortcuts },
        ...(state.assistant.created ? [{ label: '撤销助手创作', icon: 'i-rotate-ccw', action: openUndoAssistant }] : []),
      ],
      r.right - 200,
      r.bottom + 6,
      trigger,
    )
  }

  /* ─────────────── 对话框 ─────────────── */

  function openDialog({ label, title, html, actions, onOpen }) {
    return new Promise((resolve) => {
      dialogEl.returnValue = ''
      dialogEl.setAttribute('aria-label', label || title)
      dialogEl.innerHTML =
        `<div class="dialog-inner"><h2>${esc(title)}</h2>${html}<div class="dialog-actions">` +
        actions.map((a) => `<button type="button" class="btn ${a.cls || ''}" data-dialog="${esc(a.value)}" aria-label="${esc(a.label)}">${esc(a.label)}</button>`).join('') +
        `</div></div>`
      const onBackdrop = (e) => {
        if (e.target === dialogEl) dialogEl.close('cancel')
      }
      dialogEl.addEventListener('click', onBackdrop)
      dialogEl.addEventListener(
        'close',
        () => {
          dialogEl.removeEventListener('click', onBackdrop)
          resolve(dialogEl.returnValue || 'cancel')
        },
        { once: true },
      )
      dialogEl.querySelectorAll('[data-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => dialogEl.close(btn.dataset.dialog))
      })
      dialogEl.showModal()
      if (onOpen) onOpen(dialogEl)
    })
  }

  function openShortcuts() {
    const rows = [
      ['拖动标题移动节点', '拖'],
      ['滚轮缩放（以指针为中心）', '滚轮'],
      ['多选节点', 'Shift'],
      ['平移画布', '空格'],
      ['暂停吸附', 'Alt'],
      ['创建组 / 取消分组', MOD + 'G'],
      ['复制 / 粘贴', MOD + 'C / V'],
      ['撤销 / 重做', MOD + 'Z'],
      ['删除选中节点', 'Del'],
      ['更多节点操作', '右键'],
    ]
    void openDialog({
      label: '快捷键',
      title: '快捷键',
      html: `<ul class="shortcut-list">${rows.map(([a, b]) => `<li><span>${esc(a)}</span><kbd>${esc(b)}</kbd></li>`).join('')}</ul>`,
      actions: [{ label: '关闭', value: 'close', cls: 'primary' }],
      onOpen: (d) => d.querySelector('[data-dialog]').focus(),
    })
  }

  function openGrantDialog() {
    const names = ['创建文本节点', '创建图片节点', '创建视频节点']
    void openDialog({
      label: 'MCP 授权',
      title: 'MCP 授权',
      html:
        `<p>仅当前画布 · 本次浏览器会话 · 离线模拟</p>` +
        names.map((n, i) => `<label class="check"><input type="checkbox" id="grant${i}" ${state.grant[i] ? 'checked' : ''}> ${n}</label>`).join(''),
      actions: [
        { label: '取消', value: 'cancel', cls: 'ghost' },
        { label: '保存授权', value: 'ok', cls: 'primary' },
      ],
      onOpen: (d) => d.querySelector('input')?.focus(),
    }).then((res) => {
      if (res !== 'ok') return
      state.grant = names.map((_, i) => !!$('#grant' + i) && $('#grant' + i).checked)
      const n = state.grant.filter(Boolean).length
      if (n) toast(`已授权 ${n} 项工具 · 本次会话`)
      if (state.inspector && state.inspector.mode === 'assistant') renderAssistant()
    })
  }

  function renameBoardDialog() {
    const b = board()
    void openDialog({
      label: '重命名画布',
      title: '重命名画布',
      html: `<label class="dialog-field">画布名称<input id="dialogInput" type="text" aria-label="画布名称" maxlength="40" value="${esc(b.name)}" /></label>`,
      actions: [
        { label: '取消', value: 'cancel', cls: 'ghost' },
        { label: '保存', value: 'ok', cls: 'primary' },
      ],
      onOpen: (d) => {
        const input = d.querySelector('#dialogInput')
        input.focus()
        input.select()
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            dialogEl.close('ok')
          }
        })
      },
    }).then((res) => {
      if (res !== 'ok') return
      const v = ($('#dialogInput')?.value || '').trim()
      if (v) b.name = v.slice(0, 40)
      renderAll()
      toast('已重命名画布')
    })
  }

  function deleteBoardDialog() {
    const b = board()
    void openDialog({
      label: '删除画布',
      title: '删除此画布',
      html: `<p>将移除「${esc(b.name)}」及其 ${b.nodes.length} 个节点、${b.edges.length} 条连线。此操作仅作用于当前页面。</p>`,
      actions: [
        { label: '取消', value: 'cancel', cls: 'ghost' },
        { label: '确认删除', value: 'ok', cls: 'danger' },
      ],
    }).then((res) => {
      if (res !== 'ok') return
      const idx = state.boards.findIndex((x) => x.id === b.id)
      state.boards.splice(idx, 1)
      if (!state.boards.length) state.boards.push(emptyBoard('未命名画布'))
      const next = state.boards[Math.min(idx, state.boards.length - 1)]
      switchBoard(next.id, { silent: true })
      toast('已删除画布')
    })
  }

  function exportBoardJson() {
    const b = board()
    const data = {
      name: b.name,
      nodes: b.nodes.map((n) => {
        const c = cloneNode(n)
        if (c.src && !c.src.startsWith('data:')) delete c.src
        return c
      }),
      edges: b.edges,
    }
    downloadBlob(`${b.name}.json`, JSON.stringify(data, null, 2), 'application/json')
    toast('已导出画布 JSON')
  }

  function exportBoardZip() {
    const b = board()
    const data = {
      name: b.name,
      nodes: b.nodes.map((n) => {
        const c = cloneNode(n)
        if (c.src && !c.src.startsWith('data:')) delete c.src
        return c
      }),
      edges: b.edges,
    }
    const zip = zipStore([{ name: 'projects.json', data: JSON.stringify(data) }])
    downloadBlob(`${b.name}.zip`, zip, 'application/zip')
    toast('已导出完整 ZIP')
  }

  function graphToBoard(v, fallbackName) {
    if (!v || !Array.isArray(v.nodes) || !Array.isArray(v.edges) || v.nodes.length > 500) throw new Error('invalid')
    const nodes = []
    const map = new Map()
    let nid = 1
    for (const n of v.nodes) {
      if (!n || !KINDS[n.kind]) continue
      const id = nid++
      const c = Object.assign({ id, kind: n.kind, name: String(n.name || KINDS[n.kind].label).slice(0, 80) }, defaultsFor(n.kind), {
        text: String(n.text || ''),
        prompt: n.prompt === undefined ? undefined : String(n.prompt || ''),
        src: typeof n.src === 'string' && n.src.startsWith('data:') ? n.src : '',
        x: Number.isFinite(n.x) ? Number(n.x) : 0,
        y: Number.isFinite(n.y) ? Number(n.y) : 0,
        art: !!n.art || (n.kind === 'image' && !n.src),
        shot: !!n.shot && n.kind === 'video',
        motion: ['缓慢推进', '平稳横移', '固定镜头'].includes(n.motion) ? n.motion : '缓慢推进',
        motionDur: Number(n.motionDur) || 5,
        playing: false,
      })
      if (n.w) c.w = Number(n.w)
      if (n.group) c.group = String(n.group)
      if (n.camera && typeof n.camera === 'object') c.camera = n.camera
      if (Array.isArray(n.settings)) c.settings = n.settings.slice(0, 2).map(String)
      if (Number.isFinite(n.pan)) c.pan = Number(n.pan)
      if (Number.isFinite(n.duration)) c.duration = Number(n.duration)
      if (typeof n.file === 'string') c.file = n.file
      if (typeof n.caption === 'string') c.caption = n.caption
      nodes.push(c)
      map.set(n.id, id)
    }
    const edges = []
    for (const e of v.edges) {
      if (!Array.isArray(e) || e.length !== 2) continue
      const a = map.get(e[0])
      const c = map.get(e[1])
      if (a && c && a !== c) edges.push([a, c])
    }
    return {
      id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      name: String(v.name || fallbackName || '导入画布').slice(0, 40),
      tag: '导入',
      nodes,
      edges,
      selection: [],
      view: { x: 0, y: 0, zoom: 1 },
      nextId: nid,
      nextGroup: 1,
      history: [],
      future: [],
    }
  }

  function openGraphBoard(v, msg) {
    try {
      const nb = graphToBoard(v)
      state.boards.push(nb)
      switchBoard(nb.id, { silent: true })
      closeLibraryImmediate()
      renderAll()
      fit(false)
      toast(msg || `已载入「${nb.name}」· 本地示例数据`)
    } catch {
      toast('画布数据无法载入')
    }
  }

  async function importBoardFile(file) {
    try {
      const text = await file.text()
      const v = JSON.parse(text)
      openGraphBoard(v, `已导入「${String(v.name || '导入画布').slice(0, 40)}」· 本地示例数据`)
    } catch {
      toast('导入失败，请检查画布文件')
    }
  }

  function consumeIncoming() {
    let pending = null
    let fresh = false
    let action = null
    try {
      const raw = sessionStorage.getItem('optisensus:pendingBoard')
      if (raw) {
        pending = JSON.parse(raw)
        sessionStorage.removeItem('optisensus:pendingBoard')
      }
      if (sessionStorage.getItem('optisensus:newBoard')) {
        fresh = true
        sessionStorage.removeItem('optisensus:newBoard')
      }
      const a = sessionStorage.getItem('optisensus:action')
      if (a) {
        action = JSON.parse(a)
        sessionStorage.removeItem('optisensus:action')
      }
    } catch {
      pending = null
    }
    if (pending) openGraphBoard(pending, `已载入「${String(pending.name || '新建画布').slice(0, 40)}」· 来自其他工作台`)
    else if (fresh) {
      createBlankBoard()
      toast('已新建空白画布')
    }
    if (action && action.page === 'canvas') {
      const act = action.action || ''
      if (act === 'library') openLibrary()
      else if (act === 'assistant') openAssistant()
      else if (act === 'camera') openCamera()
      else if (act === 'elements') openLeft('elements')
      else if (act === 'assets') openLeft('assets')
      else if (act === 'prompts') openLeft('prompts')
      else if (act === 'director') openInspector('director')
    }
  }

  /* 功能导航（命令面板） */
  function openPalette() {
    const entries = [
      ...CREATE_ORDER.map((k) => ({ label: '新建' + KINDS[k].label + '节点', icon: KINDS[k].icon, run: () => addNode(k) })),
      { label: '打开画布库', icon: 'i-layers', run: openLibrary },
      { label: '画布元素面板', icon: 'i-nodes', run: () => openLeft('elements') },
      { label: '资产面板', icon: 'i-assets', run: () => openLeft('assets') },
      { label: '提示词面板', icon: 'i-prompt', run: () => openLeft('prompts') },
      { label: '摄像机与全景', icon: 'i-camera', run: openCamera },
      { label: '画布助手', icon: 'i-sparkles', run: openAssistant },
      { label: '适应窗口', icon: 'i-fit', run: () => fit(true) },
      { label: '切换主题', icon: 'i-moon', run: toggleTheme },
      { label: '快捷键', icon: 'i-keyboard', run: openShortcuts },
      { label: '前往工作空间', icon: 'i-layers', run: () => (location.href = 'workspace.html#home') },
      { label: '前往 CY·Studio', icon: 'i-play', run: () => (location.href = 'cy.html#home') },
      { label: '前往即梦工作台', icon: 'i-sparkles', run: () => (location.href = 'jm.html') },
    ]
    void openDialog({
      label: '功能导航',
      title: '功能导航',
      html:
        `<input type="search" class="palette-input" id="paletteSearch" aria-label="搜索功能" placeholder="搜索画布功能，如新建、助手、全景…" />` +
        `<div class="palette-list" id="paletteList" role="list">${entries
          .map(
            (e, i) =>
              `<button type="button" class="palette-item" data-palette="${i}"><span class="menu-ico" aria-hidden="true"><svg><use href="#${e.icon}"/></svg></span><span>${esc(e.label)}</span></button>`,
          )
          .join('')}</div>` +
        `<p>画布与本地工作台之间可直接跳转；跨页仅通过当前标签页传递示例数据。</p>`,
      actions: [{ label: '关闭', value: 'close', cls: 'ghost' }],
      onOpen: (d) => {
        const input = d.querySelector('#paletteSearch')
        const list = d.querySelector('#paletteList')
        input.focus()
        input.addEventListener('input', () => {
          const q = input.value.trim().toLowerCase()
          Array.from(list.children).forEach((btn, i) => {
            btn.hidden = q && !entries[i].label.toLowerCase().includes(q)
          })
        })
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            const first = Array.from(list.children).find((b) => !b.hidden)
            if (first) first.click()
          }
        })
        list.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-palette]')
          if (!btn) return
          const entry = entries[Number(btn.dataset.palette)]
          dialogEl.close('pick')
          setTimeout(() => entry.run(), 0)
        })
      },
    })
  }

  /* ─────────────── 相机 / 助手入口 ─────────────── */

  function openCamera() {
    const b = board()
    if (!b.nodes.length) {
      toast('请先添加节点')
      return
    }
    const target = b.nodes.find((n) => b.selection.includes(n.id)) || b.nodes[0]
    openInspector('camera', { nodeId: target.id })
  }

  function openAssistant() {
    state.assistant.step = 1
    openInspector('assistant')
  }

  /* ─────────────── 指针交互 ─────────────── */

  let drag = null
  let editBefore = null
  let editNodeId = null

  function capturePointer(e) {
    try {
      surfaceEl.setPointerCapture(e.pointerId)
    } catch {
      /* 忽略 */
    }
  }

  function startLinkDrag(node, e) {
    const el = state.nodeEls.get(node.id)
    const port = el ? el.querySelector('.port.out') : null
    const b = board()
    if (!port) return
    const r = port.getBoundingClientRect()
    const canvasRect = surfaceEl.getBoundingClientRect()
    drag = {
      kind: 'link-drag',
      fromNode: node,
      pointerId: e.pointerId,
      startWorld: {
        x: (r.left + r.width / 2 - canvasRect.left - b.view.x) / b.view.zoom,
        y: (r.top + r.height / 2 - canvasRect.top - b.view.y) / b.view.zoom,
      },
    }
    capturePointer(e)
    ensureTempWire()
    updateTempWire(e.clientX, e.clientY)
    hint('拖到目标节点完成连线 · Esc 取消')
  }

  function onPointerDown(e) {
    const b = board()
    if (!b) return
    if (e.target.closest('#popup')) return
    if (e.button !== 0 && e.button !== 1) return
    const portOut = e.target.closest('[data-role="link-out"]')
    if (portOut && e.button === 0) {
      const el = portOut.closest('article.node')
      const node = el ? findNode(el.dataset.id) : null
      if (node) {
        e.preventDefault()
        startLinkDrag(node, e)
      }
      return
    }
    if (e.target.closest('button, select, textarea, input, video, audio, a, label')) {
      const el = e.target.closest('article.node')
      if (el && e.target.matches('textarea, select, input')) {
        const node = findNode(el.dataset.id)
        if (node && !b.selection.includes(node.id)) {
          b.selection = node.group ? b.nodes.filter((n) => n.group === node.group).map((n) => n.id) : [node.id]
          renderSelection()
        }
      }
      return
    }
    const art = e.target.closest('article.node')
    if (state.space || e.button === 1) {
      const b0 = board()
      drag = { kind: 'pan', startX: e.clientX, startY: e.clientY, vx: b0.view.x, vy: b0.view.y, pointerId: e.pointerId, moved: false }
      capturePointer(e)
      e.preventDefault()
      return
    }
    if (art) {
      const id = Number(art.dataset.id)
      const node = findNode(id)
      if (!node) return
      if (state.linkMode) {
        pickLinkTarget(node)
        return
      }
      if (e.button !== 0) return
      const multi = e.shiftKey || e.metaKey || e.ctrlKey
      const batch = node.group ? b.nodes.filter((n) => n.group === node.group) : [node]
      if (multi) {
        const ids = new Set(batch.map((n) => n.id))
        const already = batch.every((n) => b.selection.includes(n.id))
        b.selection = already ? b.selection.filter((x) => !ids.has(x)) : Array.from(new Set([...b.selection, ...ids]))
      } else if (!b.selection.includes(id)) {
        b.selection = batch.map((n) => n.id)
      }
      renderSelection()
      const items = b.nodes.filter((n) => b.selection.includes(n.id)).map((n) => ({ node: n, x: n.x, y: n.y }))
      drag = { kind: 'move', startX: e.clientX, startY: e.clientY, items, before: snapshot(), moved: false, pointerId: e.pointerId }
      capturePointer(e)
      e.preventDefault()
      return
    }
    const multi = e.shiftKey || e.metaKey || e.ctrlKey
    if (state.boxMode || multi) {
      drag = { kind: 'box', startX: e.clientX, startY: e.clientY, existing: multi ? [...b.selection] : [], pointerId: e.pointerId }
      capturePointer(e)
      e.preventDefault()
      return
    }
    if (b.selection.length) {
      b.selection = []
      renderSelection()
    }
    drag = { kind: 'pan', startX: e.clientX, startY: e.clientY, vx: b.view.x, vy: b.view.y, pointerId: e.pointerId, moved: false }
    capturePointer(e)
  }

  function onPointerMove(e) {
    if (!drag) return
    const b = board()
    if (!b) return
    if (drag.kind === 'link-drag') {
      updateTempWire(e.clientX, e.clientY)
      const targetEl = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('article.node')
      $$('.link-target').forEach((el) => {
        if (el !== targetEl) el.classList.remove('link-target')
      })
      if (targetEl && targetEl !== state.nodeEls.get(drag.fromNode.id)) targetEl.classList.add('link-target')
      return
    }
    if (drag.kind === 'move') {
      const dx = (e.clientX - drag.startX) / b.view.zoom
      const dy = (e.clientY - drag.startY) / b.view.zoom
      if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 3) return
      drag.moved = true
      const moving = new Set(drag.items.map((it) => it.node.id))
      const others = b.nodes.filter((n) => !moving.has(n.id))
      const snap = (val, axis) => {
        if (e.altKey) return val
        for (const n of others) {
          const ref = axis === 'x' ? n.x : n.y
          if (Math.abs(val - ref) * b.view.zoom < 6) return ref
        }
        return Math.round(val / 8) * 8
      }
      for (const it of drag.items) {
        it.node.x = snap(it.x + dx, 'x')
        it.node.y = snap(it.y + dy, 'y')
        const el = state.nodeEls.get(it.node.id)
        if (el) {
          el.style.left = it.node.x + 'px'
          el.style.top = it.node.y + 'px'
        }
      }
      drawWires()
      renderMinimap()
      return
    }
    if (drag.kind === 'pan') {
      const dx = e.clientX - drag.startX
      const dy = e.clientY - drag.startY
      if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true
      b.view.x = drag.vx + dx
      b.view.y = drag.vy + dy
      applyView()
      return
    }
    if (drag.kind === 'box') {
      const rect = surfaceEl.getBoundingClientRect()
      const left = Math.min(drag.startX, e.clientX)
      const top = Math.min(drag.startY, e.clientY)
      const w = Math.abs(e.clientX - drag.startX)
      const h = Math.abs(e.clientY - drag.startY)
      marqueeEl.hidden = false
      marqueeEl.style.left = left - rect.left + 'px'
      marqueeEl.style.top = top - rect.top + 'px'
      marqueeEl.style.width = w + 'px'
      marqueeEl.style.height = h + 'px'
      const sel = new Set(drag.existing)
      const mx2 = left + w
      const my2 = top + h
      for (const n of b.nodes) {
        const el = state.nodeEls.get(n.id)
        if (!el) continue
        const r = el.getBoundingClientRect()
        if (r.left < mx2 && r.right > left && r.top < my2 && r.bottom > top) sel.add(n.id)
      }
      b.selection = Array.from(sel)
      renderSelection()
    }
  }

  function onPointerEnd(e) {
    if (!drag) return
    const d = drag
    drag = null
    try {
      surfaceEl.releasePointerCapture(d.pointerId)
    } catch {
      /* 忽略 */
    }
    if (d.kind === 'move') {
      if (d.moved) {
        pushHistory(d.before)
        syncChrome()
      }
      renderAll()
    } else if (d.kind === 'box') {
      marqueeEl.hidden = true
      renderAll()
    } else if (d.kind === 'link-drag') {
      removeTempWire()
      $$('.link-target').forEach((el) => el.classList.remove('link-target'))
      const targetEl = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('article.node')
      if (targetEl) {
        const t = findNode(targetEl.dataset.id)
        if (t && t.id !== d.fromNode.id) connectNodes(d.fromNode, t)
        else hint('不可连接到节点自身')
      } else {
        hint(DEFAULT_HINT)
      }
      renderAll()
    } else if (d.kind === 'pan') {
      renderMinimap()
    }
  }

  /* ─────────────── 节点内事件委托 ─────────────── */

  surfaceEl.addEventListener('pointerdown', onPointerDown)
  surfaceEl.addEventListener('pointermove', onPointerMove)
  surfaceEl.addEventListener('pointerup', onPointerEnd)
  surfaceEl.addEventListener('pointercancel', onPointerEnd)

  surfaceEl.addEventListener('click', (e) => {
    const disconnect = e.target.closest('[data-role="disconnect"]')
    if (disconnect) {
      disconnectEdge(Number(disconnect.dataset.edge))
      return
    }
    const btn = e.target.closest('button')
    if (!btn) return
    const el = btn.closest('article.node')
    const node = el ? findNode(el.dataset.id) : null
    const role = btn.dataset.role
    if (role === 'menu') {
      e.stopPropagation()
      if (!node) return
      if (!board().selection.includes(node.id)) {
        board().selection = node.group ? board().nodes.filter((n) => n.group === node.group).map((n) => n.id) : [node.id]
        renderAll()
      }
      const r = btn.getBoundingClientRect()
      openNodeMenu(node, r.left - 180, r.bottom + 4, btn)
    } else if (role === 'play' && node) {
      togglePlaying(node)
    } else if (role === 'shot-settings' && node) {
      openInspector('shot', { nodeId: node.id })
    } else if (role === 'upload' && node) {
      pickUpload(node)
    } else if (role === 'director') {
      openInspector('director')
    }
  })

  surfaceEl.addEventListener('input', (e) => {
    const el = e.target.closest('article.node')
    if (!el) return
    const node = findNode(el.dataset.id)
    if (!node) return
    if (e.target.matches('textarea.node-text')) node.text = e.target.value
    else if (e.target.matches('textarea.node-prompt')) node.prompt = e.target.value
    else if (e.target.matches('input.pano-range')) {
      node.pan = Number(e.target.value)
      updateNodeEl(node, el)
    } else if (e.target.matches('select[data-setting]')) {
      node.settings = $$('select[data-setting]', el).map((s) => s.value)
    }
  })

  surfaceEl.addEventListener('focusin', (e) => {
    const el = e.target.closest('article.node')
    if (!el) return
    const node = findNode(el.dataset.id)
    if (!node) return
    if (e.target.matches('textarea, input.pano-range, select[data-setting]')) {
      editBefore = snapshot()
      editNodeId = node.id
      const b = board()
      if (!b.selection.includes(node.id)) {
        b.selection = node.group ? b.nodes.filter((n) => n.group === node.group).map((n) => n.id) : [node.id]
        renderSelection()
      }
    }
  })

  surfaceEl.addEventListener('change', (e) => {
    const el = e.target.closest('article.node')
    if (!el) return
    const node = findNode(el.dataset.id)
    if (!node) return
    if (e.target.matches('textarea.node-text, textarea.node-prompt, input.pano-range, select[data-setting]')) {
      if (editBefore && editNodeId === node.id && JSON.stringify(editBefore) !== JSON.stringify(snapshot())) pushHistory(editBefore)
      editBefore = snapshot()
      renderAll()
    }
  })

  surfaceEl.addEventListener('dblclick', (e) => {
    if (e.target.closest('article.node, button, input, textarea, select')) return
    if (state.boxMode) return
    const b = board()
    if (!b) return
    const rect = surfaceEl.getBoundingClientRect()
    const point = [(e.clientX - rect.left - b.view.x) / b.view.zoom, (e.clientY - rect.top - b.view.y) / b.view.zoom]
    openCreateMenu(e.clientX, e.clientY, null, point)
  })

  surfaceEl.addEventListener('contextmenu', (e) => {
    if (e.target.closest('textarea, input, video, audio, select')) return
    e.preventDefault()
    closeMenu(false)
    const b = board()
    if (!b) return
    const art = e.target.closest('article.node')
    if (art) {
      const node = findNode(art.dataset.id)
      if (!node) return
      if (!b.selection.includes(node.id)) {
        b.selection = node.group ? b.nodes.filter((n) => n.group === node.group).map((n) => n.id) : [node.id]
        renderSelection()
      }
      openNodeMenu(node, e.clientX, e.clientY, null)
    } else {
      const rect = surfaceEl.getBoundingClientRect()
      const point = [(e.clientX - rect.left - b.view.x) / b.view.zoom, (e.clientY - rect.top - b.view.y) / b.view.zoom]
      openCreateMenu(e.clientX, e.clientY, null, point)
    }
  })

  surfaceEl.addEventListener(
    'wheel',
    (e) => {
      if (e.target.closest('textarea, select, input, audio, video')) return
      e.preventDefault()
      const rect = surfaceEl.getBoundingClientRect()
      scaleBy(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top)
    },
    { passive: false },
  )

  /* 拖入本地文件 */
  surfaceEl.addEventListener('dragover', (e) => {
    e.preventDefault()
  })
  surfaceEl.addEventListener('drop', (e) => {
    e.preventDefault()
    if (!e.dataTransfer || !e.dataTransfer.files.length) return
    const b = board()
    const rect = surfaceEl.getBoundingClientRect()
    let i = 0
    for (const file of e.dataTransfer.files) {
      const point = [(e.clientX - rect.left - b.view.x) / b.view.zoom + i * 36, (e.clientY - rect.top - b.view.y) / b.view.zoom + i * 34]
      applyMediaFile(file, null, point)
      i++
    }
  })

  /* 剪贴板：内部节点优先，其次文件与文本 */
  document.addEventListener('paste', (e) => {
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return
    const cd = e.clipboardData
    if (!cd) return
    if (cd.files && cd.files.length) {
      let i = 0
      for (const f of cd.files) {
        applyMediaFile(f, null, null)
        i++
      }
      return
    }
    const text = cd.getData('text/plain')
    if (text) addNode('text', { text })
  })

  document.addEventListener('input', (e) => {
    if (e.target && e.target.type === 'range') syncRange(e.target)
  })

  /* ─────────────── 键盘 ─────────────── */

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!popupEl.hidden) {
        closeMenu(true)
        return
      }
      if (dialogEl.open) return
      hideTip()
      if (drag && drag.kind === 'link-drag') {
        drag = null
        removeTempWire()
        $$('.link-target').forEach((el) => el.classList.remove('link-target'))
      }
      state.filter = ''
      cancelLink(false)
      if (state.inspector) closeInspector()
      state.boxMode = false
      if (board() && board().selection.length) {
        board().selection = []
      }
      hint(DEFAULT_HINT)
      renderAll()
      return
    }
    const t = e.target
    if (t.closest && t.closest('input, textarea, select, [contenteditable]')) return
    if (e.isComposing) return
    const k = e.key.toLowerCase()
    const mod = e.ctrlKey || e.metaKey
    if (k === ' ' || e.code === 'Space') {
      e.preventDefault()
      if (document.activeElement && document.activeElement !== document.body && document.activeElement.matches('button')) {
        document.activeElement.blur()
      }
      state.space = true
      return
    }
    if (k === 'delete' || k === 'backspace') {
      e.preventDefault()
      removeSelection()
      return
    }
    if (mod && k === 'k') {
      e.preventDefault()
      openPalette()
      return
    }
    if (!mod) return
    if (['a', 'c', 'v', 'z', 'y', 'g'].includes(k)) e.preventDefault()
    if (k === 'g') {
      if (e.shiftKey) group(true)
      else group(false)
    } else if (k === 'a') {
      const b = board()
      b.selection = b.nodes.map((n) => n.id)
      renderSelection()
    } else if (k === 'c') {
      duplicate()
    } else if (k === 'v') {
      if (state.clipboard) paste()
    } else if (k === 'z') {
      if (e.shiftKey) redo()
      else undo()
    } else if (k === 'y') {
      redo()
    }
  })

  document.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault()
      state.space = false
    }
  })
  window.addEventListener('blur', () => {
    state.space = false
  })

  /* 全局点击：关闭菜单、触发 data-* 动作 */
  document.addEventListener('pointerdown', (e) => {
    if (!popupEl.hidden && !e.target.closest('#popup')) closeMenu(false)
    if (tipTarget && !e.target.closest('[data-tip]')) hideTip()
  })

  popupEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-menu-index]')
    if (!btn) return
    const m = state.menu
    if (!m) return
    const item = m.items[Number(btn.dataset.menuIndex)]
    closeMenu(false)
    if (item && item.action) item.action()
  })

  popupEl.addEventListener('keydown', (e) => {
    const items = $$('[role="menuitem"]', popupEl)
    if (!items.length) return
    const idx = items.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      items[(idx + 1 + items.length) % items.length].focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      items[(idx - 1 + items.length) % items.length].focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      items[0].focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      items[items.length - 1].focus()
    } else if (e.key === 'Tab') {
      closeMenu(false)
    }
  })

  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]')
    if (el) showTip(el)
  })
  document.addEventListener('pointerout', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]')
    if (el && !el.contains(e.relatedTarget)) hideTip()
  })
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]')
    if (el) showTip(el)
    else if (tipTarget) hideTip()
  })
  document.addEventListener('focusout', () => hideTip())

  /* ─────────────── 静态按钮与委托 ─────────────── */

  function syncCmdStates() {
    $$('.commandbar [data-panel]').forEach((btn) => {
      const map = { elements: 'elements', assets: 'assets', prompts: 'prompts', camera: 'camera' }
      const tab = map[btn.dataset.panel]
      let on = false
      if (btn.dataset.panel === 'camera') on = !!(state.inspector && state.inspector.mode === 'camera')
      else if (state.leftOpen && tab) on = state.leftTab === tab
      btn.classList.toggle('is-current', on)
      btn.setAttribute('aria-pressed', String(on))
    })
    const ab = $('#assistantBtn')
    if (ab) ab.setAttribute('aria-pressed', String(!!(state.inspector && state.inspector.mode === 'assistant')))
  }

  $('#themeBtn').addEventListener('click', toggleTheme)
  $('#paletteBtn').addEventListener('click', openPalette)
  $('#brandBtn').addEventListener('click', () => {
    const role = (() => {
      try {
        return JSON.parse(sessionStorage.getItem('optisensus:role') || '""')
      } catch {
        return ''
      }
    })()
    location.href = role ? 'workspace.html#home' : 'workspace.html#login'
  })
  $$('.appbar .workbench-nav button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nav = btn.dataset.nav
      if (nav === 'canvas') {
        closeLibrary()
        return
      }
      if (nav === 'home') location.href = 'workspace.html#home'
      else if (nav === 'cy') location.href = 'cy.html#home'
      else if (nav === 'jm') location.href = 'jm.html'
    })
  })

  $('#libraryBtn').addEventListener('click', openLibrary)
  $('#boardMenuBtn').addEventListener('click', (e) => openBoardMenu(e.currentTarget))
  $('#shortcutsBtn').addEventListener('click', openShortcuts)
  $('#directorEntry').addEventListener('click', () => openInspector('director'))
  $('#assistantBtn').addEventListener('click', openAssistant)
  $('#undoAssistantBtn').addEventListener('click', openUndoAssistant)
  $('#moreToolsBtn').addEventListener('click', (e) => openMoreToolsMenu(e.currentTarget))
  $$('.commandbar [data-panel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const panel = btn.dataset.panel
      if (panel === 'camera') {
        if (state.inspector && state.inspector.mode === 'camera') closeInspector()
        else openCamera()
        return
      }
      if (panel === 'elements' || panel === 'assets' || panel === 'prompts') {
        if (state.leftOpen && state.leftTab === panel) closeLeft()
        else openLeft(panel)
      }
    })
  })

  $('#addNode').addEventListener('click', (e) => openCreateMenu(null, null, e.currentTarget, null))
  $('#emptyAdd').addEventListener('click', (e) => openCreateMenu(null, null, e.currentTarget, null))

  $('#boxselect').addEventListener('click', () => {
    state.boxMode = !state.boxMode
    syncChrome()
    hint(state.boxMode ? '框选已开启 · 在空白处拖动选择' : DEFAULT_HINT)
  })
  $('#linkTool').addEventListener('click', () => {
    if (state.linkMode) {
      cancelLink()
    } else {
      state.linkMode = true
      state.pendingSource = null
      syncChrome()
      hint('依次点选两个节点连线')
    }
  })
  $('#groupBtn').addEventListener('click', () => group(false))
  $('#deleteBtn').addEventListener('click', removeSelection)
  $('#undoBtn').addEventListener('click', undo)
  $('#redoBtn').addEventListener('click', redo)
  $('#mapToggle').addEventListener('click', () => setMinimap(!state.minimap))
  $('#fitBtn').addEventListener('click', () => {
    fit(true)
    hint('已适应窗口')
  })

  $$('.legend button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = btn.dataset.type
      state.filter = state.filter === cat ? '' : cat
      renderAll()
      if (state.filter) hint(`已高亮${CATEGORIES[cat].label}类节点 · Esc 退出`)
      else hint(DEFAULT_HINT)
    })
  })

  $('#zoomOut').addEventListener('click', () => scaleBy(0.85))
  $('#zoomIn').addEventListener('click', () => scaleBy(1 / 0.85))
  $('#fitDock').addEventListener('click', () => {
    fit(true)
    hint('已适应窗口')
  })

  miniCanvas.addEventListener('click', () => {
    fit(true)
    hint('已适应窗口')
  })

  /* 左侧面板 */
  $$('.panel-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.leftTab = tab.dataset.tab
      renderPanel()
    })
    tab.addEventListener('keydown', (e) => {
      const tabs = $$('.panel-tab')
      const i = tabs.indexOf(tab)
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
        state.leftTab = next.dataset.tab
        renderPanel()
        next.focus()
      }
    })
  })
  $('#leftCollapse').addEventListener('click', closeLeft)
  panelBodyEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]')
    if (!btn) return
    const act = btn.dataset.action
    if (act === 'add') addNode(btn.dataset.kind)
    else if (act === 'edit-selected') openEditSelectedMenu()
    else if (act === 'toggle-minimap') setMinimap(!state.minimap)
    else if (act === 'locate') locateNode(Number(btn.dataset.node))
    else if (act === 'upload-asset') {
      $('#assetUpload').value = ''
      $('#assetUpload').click()
    } else if (act === 'filter-asset') {
      state.assetFolder = btn.dataset.folder
      renderPanel()
    } else if (act === 'place-asset') {
      const a = state.assets[Number(btn.dataset.index)]
      if (a) placeAsset(a)
    } else if (act === 'place-prompt') {
      const p = PROMPTS[Number(btn.dataset.index)]
      if (p) {
        addNode('text', { text: p.body, name: p.name })
        toast('已放入画布')
      }
    }
  })

  function placeAsset(a) {
    if (a.kind === 'text') {
      addNode('text', { name: a.name, text: a.body || a.text || '' })
    } else if (a.kind === 'audio') {
      addNode('audio', { name: a.name, src: a.src || '', art: !!a.art, file: a.name + '.wav', duration: 5, seed: 4 })
    } else if (a.kind === 'video') {
      addNode('video', { name: a.name, src: a.src || '', shot: !a.src, motion: '缓慢推进', motionDur: 5, clip: a.name })
    } else {
      addNode('image', { name: a.name, src: a.src || '', art: !!a.art || !a.src })
    }
    toast('已放入画布')
  }

  function locateNode(id) {
    const b = board()
    const n = findNode(id)
    const el = state.nodeEls.get(id)
    if (!b || !n || !el) return
    b.selection = n.group ? b.nodes.filter((x) => x.group === n.group).map((x) => x.id) : [id]
    const { W, H, leftInset, rightInset } = visibleBox()
    const cx = (leftInset + (W - rightInset)) / 2
    const cy = H / 2
    const zoom = 1
    const next = { x: cx - (n.x + el.offsetWidth / 2) * zoom, y: cy - (n.y + el.offsetHeight / 2) * zoom, zoom }
    const from = { ...b.view }
    b.view = next
    if (!reducedMotion()) {
      const anim = stageEl.animate(
        [{ transform: `translate(${from.x}px, ${from.y}px) scale(${from.zoom})` }, { transform: `translate(${next.x}px, ${next.y}px) scale(${next.zoom})` }],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' },
      )
      anim.onfinish = () => applyView()
    }
    applyView()
    renderAll()
    hint(`已定位到「${n.name}」`)
  }

  /* 左侧面板拖宽 */
  let resizeDrag = null
  leftResizeEl.addEventListener('pointerdown', (e) => {
    resizeDrag = { startX: e.clientX, width: leftPanelEl.offsetWidth, id: e.pointerId }
    leftResizeEl.setPointerCapture(e.pointerId)
    e.preventDefault()
  })
  leftResizeEl.addEventListener('pointermove', (e) => {
    if (!resizeDrag) return
    setLeftWidth(resizeDrag.width + (e.clientX - resizeDrag.startX))
  })
  const endResize = () => {
    if (!resizeDrag) return
    resizeDrag = null
    fit(true)
  }
  leftResizeEl.addEventListener('pointerup', endResize)
  leftResizeEl.addEventListener('pointercancel', endResize)
  leftResizeEl.addEventListener('keydown', (e) => {
    const cur = leftPanelEl.offsetWidth
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      setLeftWidth(cur + (e.key === 'ArrowRight' ? 16 : -16))
      fit(true)
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      setLeftWidth(e.key === 'Home' ? 240 : 380)
      fit(true)
    }
  })

  /* 检查器关闭 */
  $('#inspClose').addEventListener('click', closeInspector)

  /* 画布库 */
  $('#newBoardBtn').addEventListener('click', createBlankBoard)
  $('#libraryBack').addEventListener('click', closeLibrary)
  $('#importBoardBtn').addEventListener('click', () => {
    $('#importFile').value = ''
    $('#importFile').click()
  })
  boardGridEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="new-board"]')) {
      createBlankBoard()
      return
    }
    const card = e.target.closest('[data-board]')
    if (!card) return
    const id = card.dataset.board
    closeLibraryImmediate()
    switchBoard(id, { silent: true })
    renderAll()
    fit(false)
    hint(board().nodes.length ? DEFAULT_HINT : '空白画布 · 点击 ＋ 添加节点')
  })
  $('#importFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0]
    if (f) void importBoardFile(f)
  })

  /* 媒体上传 */
  $('#mediaFiles').addEventListener('change', (e) => {
    const files = Array.from(e.target.files || [])
    const b = board()
    const rect = surfaceEl.getBoundingClientRect()
    let i = 0
    for (const f of files) {
      const point = [(rect.width / 2 - b.view.x) / b.view.zoom - 160 + i * 36, (rect.height / 2 - b.view.y) / b.view.zoom - 100 + i * 34]
      applyMediaFile(f, null, point)
      i++
    }
    e.target.value = ''
  })
  $('#nodeUpload').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0]
    const target = uploadTarget
    uploadTarget = null
    if (!f || !target) return
    if (target.nodeId) applyMediaFile(f, findNode(target.nodeId))
    else applyMediaFile(f, null, null)
    e.target.value = ''
  })
  $('#assetUpload').addEventListener('change', (e) => {
    for (const f of Array.from(e.target.files || [])) {
      const top = (f.type || '').split('/')[0]
      if (!['image', 'video', 'audio'].includes(top)) continue
      state.assets.push({ name: f.name.replace(/\.[^.]+$/, ''), folder: '我的上传', kind: top === 'audio' ? 'audio' : top === 'video' ? 'video' : 'image', src: URL.createObjectURL(f), art: false })
    }
    e.target.value = ''
    if (state.leftTab === 'assets') renderPanel()
    syncChrome()
    toast('已上传素材 · 仅保存在当前页面')
  })

  /* 窗口尺寸变化 */
  let resizeRaf = 0
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeRaf)
    resizeRaf = requestAnimationFrame(() => {
      if (!board()) return
      fit(false)
      if (state.leftOpen) setLeftWidth(leftPanelEl.offsetWidth)
      if (state.inspector) {
        syncRightVars()
        fit(false)
      }
      renderMinimap()
    })
  })

  /* ─────────────── 初始化 ─────────────── */

  function init() {
    initTheme()
    state.assets = clone(BUILTIN_ASSETS)
    state.boards.push(sampleBoardObject())
    state.activeId = 'b1'
    leftPanelEl.inert = true
    inspectorEl.inert = true
    libraryEl.inert = true
    applyView()
    renderAll()
    fit(false)
    hint(DEFAULT_HINT)
    consumeIncoming()
    requestAnimationFrame(() => {
      requestAnimationFrame(() => htmlEl.classList.remove('theme-boot'))
    })
  }

  init()
})()
