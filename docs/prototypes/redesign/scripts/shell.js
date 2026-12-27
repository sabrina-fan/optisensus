/* Optisensus · 公共页面外壳：主题、顶栏、抽屉、提示、存储与功能导航（离线运行） */
;(function () {
  'use strict'

  const $ = (sel, root) => (root || document).querySelector(sel)
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel))
  const esc = (v) =>
    String(v == null ? '' : v)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  const ico = (name, cls) => `<svg class="${cls || 'ico'}" aria-hidden="true"><use href="#i-${name}"/></svg>`

  const ART = (window.OptisensusArt || {}).dune || ''
  if (ART) document.documentElement.style.setProperty('--os-art', `url("${ART}")`)

  /* ─────────────── 主题 ─────────────── */

  function applyTheme(theme, save) {
    const dark = theme === 'dark'
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
    $$('#themeBtn').forEach((btn) => {
      const label = dark ? '浅色' : '深色'
      btn.setAttribute('aria-label', '切换主题：' + label)
      btn.innerHTML = ico(dark ? 'sun' : 'moon') + `<span class="label">${label}</span>`
    })
    if (save) {
      try {
        localStorage.setItem('optisensus-theme', dark ? 'dark' : 'light')
      } catch {
        /* file:// 存储不可用时忽略 */
      }
    }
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

  function toggleTheme() {
    const cur = document.documentElement.getAttribute('data-theme')
    applyTheme(cur === 'dark' ? 'light' : 'dark', true)
  }

  /* ─────────────── 存储 ─────────────── */

  const PREFIX = 'optisensus:'
  const store = {
    get(key, fallback) {
      try {
        const raw = sessionStorage.getItem(PREFIX + key)
        return raw == null ? fallback : JSON.parse(raw)
      } catch {
        return fallback
      }
    },
    set(key, value) {
      try {
        sessionStorage.setItem(PREFIX + key, JSON.stringify(value))
        return true
      } catch {
        toast('浏览器存储空间不足，请下载工程保存')
        return false
      }
    },
    del(key) {
      try {
        sessionStorage.removeItem(PREFIX + key)
      } catch {
        /* ignore */
      }
    },
  }

  function getUser() {
    return store.get('role', '') || ''
  }
  function setUser(role) {
    if (role) store.set('role', role)
    else store.del('role')
  }

  /* ─────────────── 提示 ─────────────── */

  let toastEl = null
  let toastTimer = 0
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div')
      toastEl.className = 'toast'
      toastEl.id = 'toast'
      toastEl.setAttribute('role', 'status')
      toastEl.setAttribute('aria-live', 'polite')
      document.body.append(toastEl)
    }
    toastEl.textContent = msg
    toastEl.classList.add('show')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400)
  }

  /* ─────────────── 抽屉与弹窗 ─────────────── */

  let sheetEl = null
  function ensureSheet() {
    if (sheetEl) return sheetEl
    sheetEl = document.createElement('dialog')
    sheetEl.className = 'sheet'
    sheetEl.id = 'osSheet'
    sheetEl.setAttribute('aria-labelledby', 'osSheetTitle')
    sheetEl.addEventListener('click', (e) => {
      if (e.target === sheetEl) sheetEl.close()
    })
    document.body.append(sheetEl)
    return sheetEl
  }

  function sheet(opts) {
    const dlg = ensureSheet()
    const o = typeof opts === 'string' ? { title: opts, html: arguments[1] || '' } : opts
    dlg.innerHTML =
      `<div class="sheet-head"><div class="titles"><span class="overline">${esc(o.overline || 'Details')}</span><h2 id="osSheetTitle">${esc(o.title || '')}</h2></div>` +
      `<button type="button" class="icon-btn" data-sheet-close aria-label="关闭">${ico('close')}</button></div>` +
      `<div class="sheet-body">${o.html || ''}</div>` +
      (o.foot ? `<div class="sheet-foot">${o.foot}</div>` : '')
    $('[data-sheet-close]', dlg).addEventListener('click', () => dlg.close())
    if (!dlg.open) dlg.showModal()
    dlg.scrollTop = 0
    if (typeof o.onOpen === 'function') o.onOpen(dlg)
    return dlg
  }

  function closeSheet() {
    if (sheetEl && sheetEl.open) sheetEl.close()
  }

  let popEl = null
  function ensurePop() {
    if (popEl) return popEl
    popEl = document.createElement('dialog')
    popEl.className = 'pop'
    popEl.id = 'osPop'
    popEl.setAttribute('aria-labelledby', 'osPopTitle')
    popEl.addEventListener('click', (e) => {
      if (e.target === popEl) popEl.close()
    })
    document.body.append(popEl)
    return popEl
  }

  function pop(opts) {
    const dlg = ensurePop()
    const o = typeof opts === 'string' ? { title: opts, html: arguments[1] || '' } : opts
    dlg.innerHTML =
      `<div class="pop-head"><h2 id="osPopTitle">${esc(o.title || '')}</h2><button type="button" class="icon-btn" data-pop-close aria-label="关闭">${ico('close')}</button></div>` +
      `<div class="pop-body">${o.html || ''}</div>`
    $('[data-pop-close]', dlg).addEventListener('click', () => dlg.close())
    if (!dlg.open) dlg.showModal()
    if (typeof o.onOpen === 'function') o.onOpen(dlg)
    return dlg
  }

  function info(title, text) {
    pop({ title, html: `<p class="lead" style="white-space:pre-wrap;margin:0">${esc(text)}</p>` })
  }

  function report(msg) {
    const body = sheetEl && sheetEl.open ? $('.sheet-body', sheetEl) : null
    if (!body) {
      toast(msg)
      return
    }
    let el = $('#formError', body)
    if (!el) {
      el = document.createElement('p')
      el.id = 'formError'
      el.className = 'form-error'
      el.setAttribute('role', 'alert')
      body.prepend(el)
    }
    el.textContent = msg
    el.scrollIntoView({ block: 'nearest' })
  }

  /* ─────────────── 下载 / ZIP ─────────────── */

  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }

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

  /** 仅存储（不压缩）的最小 ZIP。 */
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
      lv.setUint32(14, crc, true)
      lv.setUint32(18, data.length, true)
      lv.setUint32(22, data.length, true)
      lv.setUint16(26, name.length, true)
      local.set(name, 30)
      parts.push(local, data)
      const cd = new Uint8Array(46 + name.length)
      const cv = new DataView(cd.buffer)
      cv.setUint32(0, 0x02014b50, true)
      cv.setUint16(4, 20, true)
      cv.setUint16(6, 20, true)
      cv.setUint32(16, crc, true)
      cv.setUint32(20, data.length, true)
      cv.setUint32(24, data.length, true)
      cv.setUint16(28, name.length, true)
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

  /* ─────────────── 本地示例视频录制 ─────────────── */

  async function recordDemo(btn) {
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
      if (btn) btn.textContent = '浏览器不支持录制'
      return
    }
    if (btn) {
      btn.disabled = true
      btn.textContent = '录制本地示例…'
    }
    try {
      const img = new Image()
      img.src = ART
      await img.decode()
      const c = document.createElement('canvas')
      c.width = 960
      c.height = 540
      const g = c.getContext('2d')
      const stream = c.captureStream(24)
      const rec = new MediaRecorder(stream)
      const chunks = []
      rec.ondataavailable = (e) => chunks.push(e.data)
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        const type = rec.mimeType || 'video/webm'
        download('沙丘示例.' + (type.includes('mp4') ? 'mp4' : 'webm'), new Blob(chunks, { type }), type)
        if (btn) {
          btn.disabled = false
          btn.textContent = '重新下载示例视频'
        }
      }
      rec.start()
      let frame = 0
      const timer = setInterval(() => {
        const d = frame * 1.2
        g.drawImage(img, -d, -d * 0.5625, 960 + d * 2, 540 + d * 1.125)
        if (++frame === 60) {
          clearInterval(timer)
          rec.stop()
        }
      }, 42)
    } catch {
      if (btn) {
        btn.textContent = '此浏览器不支持下载示例'
        btn.disabled = false
      }
    }
  }

  /* ─────────────── 通用片段 ─────────────── */

  function waves() {
    const bars = []
    for (let i = 0; i < 55; i++) {
      const h = 10 + 80 * Math.abs(Math.sin(i * 2.3) * Math.cos(i * 0.24))
      bars.push(`<i style="height:${h.toFixed(1)}%"></i>`)
    }
    return `<div class="waves" aria-hidden="true">${bars.join('')}</div>`
  }

  function artBox(label, pos, filter) {
    const p = pos || '50% 55%'
    const f = filter ? `filter:${filter};` : ''
    return `<div class="art" style="background-position:${p};${f}">${label ? `<span>${esc(label)}</span>` : ''}</div>`
  }

  function filePick(title, accept, extra) {
    return (
      `<label class="file-drop"><b>＋　${esc(title)}</b>` +
      `<input type="file" accept="${esc(accept || '')}"${extra || ''}>` +
      `<small>选择文件 · 仅本机读取，不上传</small></label>`
    )
  }

  function pick(label, choices, id, value) {
    return (
      `<label class="field"><span>${esc(label)}</span><select${id ? ` id="${esc(id)}"` : ''}>` +
      choices.map((x) => `<option${x === value ? ' selected' : ''}>${esc(x)}</option>`).join('') +
      `</select></label>`
    )
  }

  function input(label, value, id, type) {
    return (
      `<label class="field"><span>${esc(label)}</span><input type="${esc(type || 'text')}"${id ? ` id="${esc(id)}"` : ''} value="${esc(value || '')}"></label>`
    )
  }

  function note(text, id, label) {
    return `<label class="field"><span class="sr-only">${esc(label || '编辑内容')}</span><textarea${id ? ` id="${esc(id)}"` : ''} aria-label="${esc(label || '编辑内容')}">${esc(text || '')}</textarea></label>`
  }

  function checkBox(title, id, checked) {
    return `<label class="check"><input type="checkbox"${id ? ` id="${esc(id)}"` : ''}${checked ? ' checked' : ''}> ${esc(title)}</label>`
  }

  function syncRange(el) {
    if (!el || el.type !== 'range') return
    const min = Number(el.min || 0)
    const max = Number(el.max || 100)
    const val = Number(el.value)
    const p = max > min ? ((val - min) / (max - min)) * 100 : 0
    el.style.setProperty('--p', p.toFixed(1) + '%')
  }

  document.addEventListener('input', (e) => {
    if (e.target && e.target.matches && e.target.matches('input[type="range"]')) syncRange(e.target)
  })

  /* ─────────────── 功能导航 ─────────────── */

  const FEATURES = [
    ['IC-001', '画布项目管理', 'canvas', 'library', '画布库、导入导出与多画布'],
    ['IC-002', '画布视图与编辑', 'canvas', '', '节点、连线、缩放与平移'],
    ['IC-003', '媒体节点与连线', 'canvas', 'elements', '文本、图片、视频、音频、全景、导演台、生成配置'],
    ['IC-004', '摄像机与全景图', 'canvas', 'camera', '焦距、光圈、水平转向与全景缩放'],
    ['IC-005', '三维导演台', 'ic', 'director', '机位、角色与截图回写'],
    ['IC-006', '图片工作流', 'ic', 'flows', '模板、批量执行与任务记录'],
    ['IC-007', 'AI 图片创作', 'ic', 'image', '提示词、参考、比例与数量'],
    ['IC-008', 'AI 视频创作', 'ic', 'video', '时长、比例与视频参考'],
    ['IC-009', '提示词库', 'ic', 'prompts', '分类、引用到生图与素材'],
    ['IC-010', '画布助手与工具调用', 'canvas', 'assistant', '上下文、引用素材与 MCP 授权'],
    ['IC-011', '我的素材与素材库', 'ic', 'assets', '上传、分类、素材包与放入画布'],
    ['IC-012', '账号与管理后台', 'workspace', 'admin', '登录、审核、成员与日志'],
    ['IC-013', 'Hypit 创作入口', 'ic', 'hypit', '媒体检查与开始复刻'],
    ['IC-014', 'Popost 视频创作', 'ic', 'popost', '工程、分镜与导出'],
    ['IC-015', '视频复刻', 'ic', 'remake', '参考片、逐镜复刻与声音'],
    ['IC-016', '视频深度捕捉', 'ic', 'depth', '帧数、进度与轨迹'],
    ['IC-017', '脚本视频与示例工程', 'ic', 'script', '文案成片与示例工程'],
    ['CY-001', '工程剪辑', 'cy', 'cy-0', '选择工程分类并进入剪辑台'],
    ['CY-002', '本地素材与自动选镜', 'cy', 'cy-edit:localMedia', '素材库、自动选镜与替换镜头'],
    ['CY-003', '代码动画', 'cy', 'cy-1', '口播配对、风格提案与样片审批'],
    ['CY-004', '口播原片与文案配对', 'cy', 'cy-1:pairing', '同名优先、按编号匹配'],
    ['CY-005', '参考片研究与风格提案', 'cy', 'cy-1:reference', '区间取帧与三帧选择'],
    ['CY-006', '截图与样片审批', 'cy', 'cy-1:approve', '样片审批与排版'],
    ['CY-007', '取帧批注与多轮改片', 'cy', 'cy-frame', '逐帧、50%–400% 缩放、展开与版本'],
    ['CY-008', '暂停续作与历史版本', 'cy', 'cy-edit:history', '暂停续作、版本与已删除'],
    ['CY-009', '风格图鉴与模板', 'cy', 'cy-1:styles', '风格选择、保存模板与沿用版式'],
    ['CY-010', '书架与 PDF 导入', 'cy', 'cy-2', '书架、导入 PDF 与页数'],
    ['CY-011', '图书剪辑与一键出片', 'cy', 'cy-book:book0', '文案配音、版式与一键出片'],
    ['CY-012', '图书创作模式', 'cy', 'cy-book', '一键出片、批量出片与分步确认'],
    ['CY-013', '原稿校对与截图插入', 'cy', 'cy-book:proofread', '校对、导入文案与截图'],
    ['CY-014', '动作音效与配乐', 'cy', 'cy-book:soundMix', '音效、配乐与音量'],
    ['CY-015', '图书批量出片', 'cy', 'cy-book:book1', '批次、补稿与取消'],
    ['CY-016', '成片、字幕与工程交接', 'cy', 'cy-edit:deliver', '字幕、工程 ZIP 与交接'],
    ['JM-001', '口播任务', 'jm', '', '任务侧栏、编辑与分段预览'],
    ['JM-002', '人物与音色素材库', 'jm', 'personLib', '人物、音色与回收站'],
    ['JM-003', '平台登录与模型授权', 'jm', 'platformLogin', '模拟授权与检查'],
    ['JM-004', '语音转写与标点恢复', 'jm', 'transcribe', '热词、范围、回听校对与历史'],
    ['JM-005', '语速校准与均衡分段', 'jm', 'speedPanel', '测算语速、均衡分段与应用'],
    ['JM-006', '连续口播与镜头提示词', 'jm', 'storyboard', '分镜、时长与尾帧衔接'],
    ['JM-007', '场景带看与路线规划', 'jm', 'routePlan', '路线、拍摄方式与镜头密度'],
    ['JM-008', '人物、服装与产品参考', 'jm', 'costumes', '换装策略、服装与场景参考'],
    ['JM-009', 'API 费用估算与预算上限', 'jm', 'budgetPanel', '积分预算与提示'],
    ['JM-010', '生成前检查与分段提交', 'jm', 'quote', '报价、开始模拟与中断'],
    ['JM-011', '中断恢复与停止', 'jm', 'recovery', '查询原单、继续与停止'],
    ['JM-012', '单段重做', 'jm', 'reviewParts', '片段版本与重做'],
    ['JM-013', '语音与片段复核', 'jm', 'reviewParts', '音高、漏词与静音复核'],
    ['JM-014', '视频合成与保存', 'jm', 'exportTask', '合成、录制与下载'],
    ['JM-015', '模板复用与剪辑草稿', 'jm', 'templates', '模板、历史与重制'],
    ['JM-016', '任务回收站', 'jm', 'trash', '恢复与永久清理'],
  ]

  function featureNav() {
    const groups = { IC: '无限画布', CY: 'CY · Studio', JM: '即梦工作台' }
    const html =
      `<label class="field"><span class="sr-only">搜索功能</span><input type="search" id="featureSearch" placeholder="搜索功能，如取帧、配音、蒙版…" aria-label="搜索功能"></label>` +
      `<p class="lead">页面与交互演示。模型、计费、云端处理均为模拟。</p>` +
      `<div class="feature-nav" id="featureList">` +
      FEATURES.map(([code, name, page, action, desc], i) => {
        const g = groups[code.slice(0, 2)]
        const prev = i ? groups[FEATURES[i - 1][0].slice(0, 2)] : ''
        return (
          (g !== prev ? `<div class="feature-group">${g}</div>` : '') +
          `<button type="button" class="feature-item" data-feature="${code}" data-search="${esc((code + ' ' + name + ' ' + desc).toLowerCase())}" data-page="${page}" data-action="${esc(action)}">` +
          `<code>${code}</code><span>${esc(name)}</span><span class="go">前往 →</span></button>`
        )
      }).join('') +
      `</div>`
    const dlg = pop({ title: '功能导航', html })
    const search = $('#featureSearch', dlg)
    const items = $$('.feature-item', dlg)
    search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase()
      items.forEach((b) => {
        b.hidden = !!q && !b.dataset.search.includes(q)
      })
    })
    items.forEach((b) =>
      b.addEventListener('click', () => {
        const page = b.dataset.page
        const [hash, action] = (b.dataset.action || '').split(':')
        dlg.close()
        if (page === 'canvas') {
          store.set('action', { page: 'canvas', action: hash || '' })
          location.href = 'index.html'
          return
        }
        if (action) store.set('action', { page, action })
        else if (hash) store.set('action', { page, action: '' })
        const base = page === 'ic' ? 'ic.html' : page === 'cy' ? 'cy.html' : page === 'jm' ? 'jm.html' : 'workspace.html'
        const target = base + (hash ? '#' + hash : '')
        if (location.pathname.endsWith(base) && location.hash === (hash ? '#' + hash : '')) {
          location.hash = hash || 'home'
          location.reload()
        } else {
          location.href = target
        }
      }),
    )
    search.focus()
  }

  function takeAction(page) {
    const a = store.get('action', null)
    if (!a || a.page !== page) return ''
    store.del('action')
    return a.action || ''
  }

  /* ─────────────── 顶栏 ─────────────── */

  function topbarHtml(active, opts) {
    const o = opts || {}
    const role = getUser()
    const links = [
      ['home', '工作空间', 'workspace.html#home'],
      ['canvas', '无限画布', 'index.html'],
      ['cy', 'CY·Studio', 'cy.html#home'],
      ['jm', '即梦工作台', 'jm.html'],
    ]
    if (role === 'admin') links.push(['admin', '管理后台', 'workspace.html#admin'])
    const nav = o.nav === false ? '' : `<nav class="workbench-nav" aria-label="工作台">${links.map(([k, label, href]) => `<a href="${href}"${active === k ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`
    return (
      `<a class="brand" href="${role ? 'workspace.html#home' : 'workspace.html#login'}" aria-label="Optisensus 首页"><span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><use href="#i-brand"/></svg></span><span class="brand-name">Optisensus</span></a>` +
      nav +
      `<div class="appbar-right">` +
      `<span class="role-chip">${role === 'admin' ? '管理员 · 演示' : role === 'creator' ? '创作者 · 演示' : '离线原型'}</span>` +
      `<button type="button" class="app-btn" id="featureNavBtn" aria-label="功能导航">${ico('command')}<span class="label">功能导航</span></button>` +
      `<button type="button" class="app-btn" id="themeBtn" aria-label="切换主题"></button>` +
      `</div>`
    )
  }

  function mountTopbar(active, opts) {
    const host = $('#appbar')
    if (!host) return
    host.innerHTML = topbarHtml(active, opts)
    host.classList.add('appbar')
    host.removeAttribute('id')
    host.setAttribute('id', 'appbar')
    const themeBtn = $('#themeBtn')
    if (themeBtn) themeBtn.addEventListener('click', toggleTheme)
    const navBtn = $('#featureNavBtn')
    if (navBtn) navBtn.addEventListener('click', featureNav)
    applyTheme(document.documentElement.getAttribute('data-theme') || 'light', false)
  }

  /* ─────────────── 跨页打开画布 ─────────────── */

  function openBoard(name, graph) {
    store.set('pendingBoard', Object.assign({ name: name || '新建画布' }, graph || {}))
    location.href = 'index.html'
  }

  function newBoard() {
    store.set('newBoard', true)
    location.href = 'index.html'
  }

  function readBoardFile(file, cb) {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const v = JSON.parse(typeof reader.result === 'string' ? reader.result : '')
        if (!v || !Array.isArray(v.nodes) || !Array.isArray(v.edges)) throw new Error('invalid')
        cb(v)
      } catch {
        toast('导入失败，请检查画布文件')
      }
    }
    reader.onerror = () => toast('无法读取文件')
    reader.readAsText(file)
  }

  window.OS = {
    $,
    $$,
    esc,
    ico,
    art: ART,
    store,
    getUser,
    setUser,
    applyTheme,
    initTheme,
    toggleTheme,
    toast,
    sheet,
    closeSheet,
    pop,
    info,
    report,
    download,
    crc32,
    zipStore,
    recordDemo,
    waves,
    artBox,
    filePick,
    pick,
    input,
    note,
    checkBox,
    syncRange,
    featureNav,
    takeAction,
    mountTopbar,
    openBoard,
    newBoard,
    readBoardFile,
  }
})()
