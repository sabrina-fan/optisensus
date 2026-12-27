;(function (app) {
  'use strict'

  const {
    board,
    cloneNode,
    downloadBlob,
    toast,
    KINDS,
    defaultsFor,
    state,
    switchBoard,
    closeLibraryImmediate,
    renderAll,
    fit,
    openLibrary,
    openAssistant,
    openCamera,
    openLeft,
    openInspector,
    createBlankBoard,
  } = app

  function crc32(bytes) {
    let c
    const table =
      crc32.table ||
      (crc32.table = (() => {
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

  function importMotion(n) {
    return {
      art: !!n.art || (n.kind === 'image' && !n.src),
      shot: !!n.shot && n.kind === 'video',
      motion: ['缓慢推进', '平稳横移', '固定镜头'].includes(n.motion) ? n.motion : '缓慢推进',
      motionDur: Number(n.motionDur) || 5,
      playing: false,
    }
  }

  function importNode(n, id) {
    const c = Object.assign(
      { id, kind: n.kind, name: String(n.name || KINDS[n.kind].label).slice(0, 80) },
      defaultsFor(n.kind),
      {
        text: String(n.text || ''),
        prompt: n.prompt === undefined ? undefined : String(n.prompt || ''),
        src: typeof n.src === 'string' && n.src.startsWith('data:') ? n.src : '',
        x: Number.isFinite(n.x) ? Number(n.x) : 0,
        y: Number.isFinite(n.y) ? Number(n.y) : 0,
        ...importMotion(n),
      },
    )
    copyNodeSettings(c, n)
    return c
  }

  function copyNodeSettings(c, n) {
    if (n.w) c.w = Number(n.w)
    if (n.group) c.group = String(n.group)
    if (n.camera && typeof n.camera === 'object') c.camera = n.camera
    if (Array.isArray(n.settings)) c.settings = n.settings.slice(0, 2).map(String)
    if (Number.isFinite(n.pan)) c.pan = Number(n.pan)
    if (Number.isFinite(n.duration)) c.duration = Number(n.duration)
    if (typeof n.file === 'string') c.file = n.file
    if (typeof n.caption === 'string') c.caption = n.caption
  }

  function importEdges(source, map) {
    const edges = []
    for (const e of source) {
      if (!Array.isArray(e) || e.length !== 2) continue
      const a = map.get(e[0])
      const c = map.get(e[1])
      if (a && c && a !== c) edges.push([a, c])
    }
    return edges
  }
  function graphToBoard(v, fallbackName) {
    if (!v || !Array.isArray(v.nodes) || !Array.isArray(v.edges) || v.nodes.length > 500)
      throw new Error('invalid')
    const nodes = []
    const map = new Map()
    let nid = 1
    for (const n of v.nodes) {
      if (!n || !KINDS[n.kind]) continue
      const id = nid++
      nodes.push(importNode(n, id))
      map.set(n.id, id)
    }
    const edges = importEdges(v.edges, map)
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

  function readIncoming() {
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
    return { pending, fresh, action }
  }

  function openCanvasAction(act) {
    if (act === 'library') openLibrary()
    else if (act === 'assistant') openAssistant()
    else if (act === 'camera') openCamera()
    else if (['elements', 'assets', 'prompts'].includes(act)) openLeft(act)
    else if (act === 'director') openInspector('director')
  }
  function consumeIncoming() {
    const { pending, fresh, action } = readIncoming()
    if (pending)
      openGraphBoard(pending, `已载入「${String(pending.name || '新建画布').slice(0, 40)}」· 来自其他工作台`)
    else if (fresh) {
      createBlankBoard()
      toast('已新建空白画布')
    }
    if (action && action.page === 'canvas') openCanvasAction(action.action || '')
  }

  Object.assign(app, { exportBoardJson, exportBoardZip, importBoardFile, consumeIncoming })
})(window.OptisensusCanvas)
