/* Optisensus · 无限画布工作台子页：我的画布 / 素材 / 生图 / 视频 / 文案成片 / 复刻 / Popost / 工作流 / 导演台 / Hypit / 深度 / 账号 / 模型 */
;(function () {
  'use strict'
  const { $, $$, esc, ico, store, toast, sheet, closeSheet, report, pick, input, note, checkBox, artBox, filePick } = OS

  const view = $('#view')
  const POS = ['50% 55%', '82% 30%', '18% 72%', '62% 42%', '35% 68%']
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2))

  /* ─────────────── 状态 ─────────────── */

  const DEFAULT_ASSETS = [
    { name: '暮色沙丘', folder: '风光', kind: 'image', art: true, pos: POS[0] },
    { name: '晚霞', folder: '风光', kind: 'image', art: true, pos: POS[1], filter: 'hue-rotate(-24deg) saturate(1.05)' },
    { name: '山脊', folder: '风光', kind: 'image', art: true, pos: POS[2], filter: 'sepia(.22) contrast(1.05)' },
  ]
  const DEFAULT_PROMPTS = [
    { name: '电影逆光', folder: '风光', body: '旅人沿山脊向前，柔和逆光。' },
    { name: '复古胶片', folder: '风光', body: '暮色沙丘，暖调胶片颗粒。' },
    { name: '黑白纪实', folder: '风光', body: '风蚀沙纹特写，黑白高反差。' },
  ]
  const filmDefaults = { mode: '动效视频', ratio: '16:9', layout: '纸上杂志', dub: '系统语音' }

  const state = {
    assets: store.get('assets', DEFAULT_ASSETS),
    prompts: store.get('prompts', DEFAULT_PROMPTS),
    drafts: store.get('drafts', ['沙丘之上', '潮汐轨迹', '荒漠来信']),
    myFlows: store.get('flows', []),
    flowJobs: store.get('flowJobs', []),
    films: store.get('films', []),
    sequence: ['风吹过沙丘', '旅人回头'],
    shotsMeta: [],
    remakePrefs: { sound: true, depth: false, mode: '保留原声', level: 100, separate: false, align: true, source: '自动旁白' },
    sceneOwner: 'remake',
    depthJob: store.get('depth', null),
    depthOrigin: null,
    scriptRatios: {},
    scriptSecs: {},
    filter: '',
    folder: '全部',
  }
  const tempFiles = new Map()
  const icRefs = new Map()

  function saveAssets() {
    store.set('assets', state.assets)
  }
  function savePrompts() {
    store.set('prompts', state.prompts)
  }
  function saveFlows() {
    store.set('flows', state.myFlows)
    store.set('flowJobs', state.flowJobs)
  }

  /* ─────────────── 导航 ─────────────── */

  const IC_PAGES = [
    ['gallery', '我的画布', 'nodes'],
    ['assets', '我的素材', 'image'],
    ['library', '素材库', 'assets'],
    ['image', '生图工作台', 'image'],
    ['video', '视频创作台', 'video'],
    ['script', '文案成片', 'text'],
    ['remake', '视频复刻', 'refresh'],
    ['popost', 'Popost 创作', 'sparkles'],
    ['prompts', '提示词库', 'prompt'],
    ['flows', '图片工作流', 'link'],
    ['director', '三维导演台', 'camera'],
    ['hypit', '模型生成 · Hypit', 'video'],
    ['depth', '深度捕捉', 'audio'],
    ['account', '账号管理', 'user'],
    ['models', '模型与设置', 'settings'],
  ]
  const GROUP_OF = { gallery: '工作空间', image: '创作工具', flows: '进阶工具', account: '个人设置' }

  function railHtml(active) {
    return IC_PAGES.map(
      ([id, name, icon]) =>
        (GROUP_OF[id] ? `<small>${GROUP_OF[id]}</small>` : '') +
        `<button type="button" class="${id === active ? 'on' : ''}" data-go="${id}"${id === active ? ' aria-current="true"' : ''}>${ico(icon)}${esc(name)}</button>`,
    ).join('')
  }

  function head(name, overline, actions) {
    return `<div class="page-head"><div class="grow"><div class="overline">${overline}</div><h1>${esc(name)}</h1></div><div class="row">${actions || ''}</div></div>`
  }

  function itemArt(a, i) {
    if (a.src && a.kind !== 'text' && a.kind !== 'audio' && a.kind !== 'video') {
      return `<img class="art" src="${esc(a.src)}" alt="" style="object-fit:cover">`
    }
    return artBox(a.name, a.pos || POS[i % POS.length], a.filter || '')
  }

  /* ─────────────── 我的画布 ─────────────── */

  function galleryPage() {
    return (
      head(
        '我的画布',
        '工作空间 / 无限画布',
        `<button type="button" class="btn" id="examplesBtn">${ico('layers')}示例工程</button>` +
          `<label class="btn" style="position:relative;overflow:hidden">${ico('file-plus')}导入画布<input type="file" id="importBoardInput" accept=".json,application/json" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>` +
          `<button type="button" class="btn primary" id="newCanvasBtn">${ico('plus')}新建画布</button>`,
      ) +
      `<div class="ic-hero"><div class="art-strip" aria-hidden="true"></div>` +
      `<div><div class="overline">画布助手 / Agent</div><h2>从一句话开始创作</h2></div>` +
      `<div class="row"><button type="button" class="btn primary" id="oneSentence">一句话成片</button><a class="btn" href="#director">进入导演台</a></div></div>` +
      `<div class="section-head"><h2>画布库</h2><span class="rule"></span><a class="btn small" href="#script">使用模板</a></div>` +
      `<div class="shelf">` +
      state.drafts
        .map(
          (d, i) =>
            `<button type="button" class="tile" data-draft="${i}">${artBox(d, POS[i % POS.length])}<div class="meta"><b>${esc(d)}</b><small>${i === 0 ? '6 节点 · 5 连线' : '空白画布'}</small></div></button>`,
        )
        .join('') +
      `</div>`
    )
  }

  function wireGallery() {
    const main = $('#icMain')
    $('#oneSentence', main).addEventListener('click', () => {
      store.set('action', { page: 'canvas', action: 'assistant' })
      location.href = 'index.html'
    })
    $('#newCanvasBtn', main).addEventListener('click', () => OS.newBoard())
    $('#importBoardInput', main).addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0]
      if (f) OS.readBoardFile(f, (v) => OS.openBoard(v.name || '导入画布', v))
    })
    $('#examplesBtn', main).addEventListener('click', examples)
    $$('[data-draft]', main).forEach((b) =>
      b.addEventListener('click', () => {
        location.href = 'index.html'
      }),
    )
  }

  function examples() {
    const list = ['沙丘之上', '潮汐轨迹', '荒漠来信']
    sheet({
      title: '示例工程',
      overline: 'Examples',
      html:
        `<p class="lead">离线示例工程，点击直接在画布打开。</p>` +
        `<div class="shelf">${list.map((n, i) => `<button type="button" class="tile" data-example="${i}">${artBox(n, POS[i])}<div class="meta"><b>${esc(n)}</b><small>示例工程 · 6 节点</small></div></button>`).join('')}</div>`,
      onOpen(dlg) {
        $$('[data-example]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            dlg.close()
            location.href = 'index.html'
          }),
        )
      },
    })
  }

  /* ─────────────── 素材 / 素材库 / 提示词 ─────────────── */

  function collectionsPage(kind) {
    const isPrompt = kind === 'prompts'
    const items = isPrompt ? state.prompts : state.assets
    const name = isPrompt ? '提示词库' : kind === 'library' ? '素材库' : '我的素材'
    const overline = (kind === 'gallery' ? '工作空间' : isPrompt || kind === 'library' ? '创作工具' : '工作空间') + ' / 无限画布'
    const folders = ['全部', ...new Set(items.map((a) => a.folder || '未分类'))]
    const actions = isPrompt
      ? `<button type="button" class="btn primary" id="newPromptBtn">${ico('plus')}新建提示词</button><button type="button" class="btn" id="exportListBtn">导出清单</button>`
      : `<label class="btn primary" style="position:relative;overflow:hidden">${ico('upload')}上传素材<input type="file" id="uploadAsset" accept="image/*,video/*,audio/*" multiple style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>` +
        `<button type="button" class="btn" id="importPackBtn">导入素材包</button><button type="button" class="btn" id="exportPackBtn">导出素材包</button><button type="button" class="btn" id="exportListBtn">导出清单</button>`
    return (
      head(name, overline, actions) +
      `<div class="card" style="padding:12px 14px;margin-bottom:12px">` +
      `<label class="field" style="margin:0 0 10px"><span class="sr-only">搜索名称</span><input type="search" id="q" placeholder="搜索名称" aria-label="搜索名称"></label>` +
      `<div class="chip-row" id="folders">${folders.map((f) => `<button type="button" class="chip" data-folder="${esc(f)}" aria-pressed="${f === '全部'}">${esc(f)}</button>`).join('')}</div>` +
      `</div>` +
      `<div class="section-head"><h2 id="itemCount">${items.length} 项</h2><span class="rule"></span></div>` +
      `<div class="shelf" id="shelf">` +
      items
        .map(
          (a, i) =>
            `<button type="button" class="tile" data-item="${i}" data-name="${esc((a.name + ' ' + (a.folder || '')).toLowerCase())}">${itemArt(a, i)}<div class="meta"><b>${esc(a.name)}</b><small>${esc(a.folder || '未分类')}${a.system ? ' · 系统' : ''}</small></div></button>`,
        )
        .join('') +
      `</div>`
    )
  }

  function wireCollections(kind) {
    const isPrompt = kind === 'prompts'
    const items = isPrompt ? state.prompts : state.assets
    const main = $('#icMain')
    let folder = '全部'
    const applyFilter = () => {
      const q = ($('#q', main).value || '').trim().toLowerCase()
      let shown = 0
      $$('.tile', main).forEach((t) => {
        const item = items[Number(t.dataset.item)]
        const ok = (!q || t.dataset.name.includes(q)) && (folder === '全部' || (item.folder || '未分类') === folder)
        t.hidden = !ok
        if (ok) shown++
      })
      $('#itemCount', main).textContent = shown + ' 项'
    }
    $('#q', main).addEventListener('input', applyFilter)
    $$('[data-folder]', main).forEach((b) =>
      b.addEventListener('click', () => {
        folder = b.dataset.folder
        $$('[data-folder]', main).forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
        applyFilter()
      }),
    )
    $$('.tile', main).forEach((t) =>
      t.addEventListener('click', () => {
        viewEntry(isPrompt, Number(t.dataset.item))
      }),
    )
    const el = (id) => $('#' + id, main)
    if (el('exportListBtn'))
      el('exportListBtn').addEventListener('click', () => {
        OS.download('list.json', JSON.stringify(items.map((item) => { const entry = { ...item }; delete entry.src; return entry })), 'application/json')
        toast('已导出清单')
      })
    if (isPrompt) {
      el('newPromptBtn').addEventListener('click', () => {
        sheet({
          title: '新建提示词',
          overline: 'Prompt',
          html: input('名称', '', 'entryName') + input('分类', '收藏', 'folder') + note('', 'promptBody', '提示词正文') + `<button type="button" class="btn primary" id="saveEntry">保存</button>`,
          onOpen(dlg) {
            $('#saveEntry', dlg).addEventListener('click', () => {
              const name = $('#entryName', dlg).value.trim()
              if (!name) return report('请填写名称')
              state.prompts.push({ name, folder: $('#folder', dlg).value.trim() || '未分类', body: $('#promptBody', dlg).value })
              savePrompts()
              dlg.close()
              render()
            })
          },
        })
      })
    } else {
      el('uploadAsset').addEventListener('change', (e) => {
        const files = Array.from(e.target.files || [])
        if (!files.length) return
        let pending = files.length
        for (const f of files) {
          const top = (f.type || '').split('/')[0]
          const kind = top === 'audio' ? 'audio' : top === 'video' ? 'video' : 'image'
          const finish = (src) => {
            state.assets.push({ name: f.name.replace(/\.[^.]+$/, ''), folder: '我的上传', kind, src, pos: POS[state.assets.length % POS.length] })
            if (--pending === 0) {
              saveAssets()
              render()
              toast('已上传 ' + files.length + ' 项素材 · 仅保存在本页')
            }
          }
          if (f.size < 3500000) {
            const r = new FileReader()
            r.onload = () => finish(typeof r.result === 'string' ? r.result : '')
            r.onerror = () => finish('')
            r.readAsDataURL(f)
          } else finish('')
        }
        e.target.value = ''
      })
      el('importPackBtn').addEventListener('click', () => {
        const inp = document.createElement('input')
        inp.type = 'file'
        inp.accept = '.zip,application/zip'
        inp.onchange = async () => {
          const f = inp.files && inp.files[0]
          if (!f) return
          try {
            const zip = await unzipStore(f)
            const doc = JSON.parse(new TextDecoder().decode(zip.get('assets.json')))
            const list = (doc.assets || []).map((a) => ({ name: String(a.name || '素材'), folder: String(a.folder || '导入'), kind: ['audio', 'video'].includes(a.kind) ? a.kind : 'image', src: typeof a.src === 'string' && a.src.startsWith('data:') ? a.src : '' }))
            state.assets.push(...list)
            saveAssets()
            render()
            toast('已新增 ' + list.length + ' 项素材')
          } catch {
            toast('导入失败，请检查素材包')
          }
        }
        inp.click()
      })
      el('exportPackBtn').addEventListener('click', () => {
        const blob = OS.zipStore([{ name: 'assets.json', data: JSON.stringify({ app: 'infinite-canvas', version: 1, assets: state.assets }) }])
        OS.download('素材库.zip', blob, 'application/zip')
        toast('已导出素材包')
      })
    }
  }

  function viewEntry(isPrompt, i) {
    const v = (isPrompt ? state.prompts : state.assets)[i]
    if (!v) return
    const preview = isPrompt
      ? ''
      : v.src && v.kind === 'video'
        ? `<video controls src="${esc(v.src)}" style="width:100%;border-radius:12px"></video>`
        : v.src && v.kind === 'audio'
          ? `<audio controls src="${esc(v.src)}" style="width:100%"></audio>`
          : v.src
            ? `<img src="${esc(v.src)}" alt="" style="width:100%;border-radius:12px">`
            : artBox(v.name, v.pos || POS[i % POS.length], v.filter || '')
    const body = isPrompt ? preview + note(v.body || '', 'promptText', '提示词正文') : preview
    const buttons = isPrompt
      ? `<button type="button" class="btn primary" id="usePrompt">引用到生图</button>` +
        (v.system ? `<button type="button" class="btn" id="toAsset">加入我的素材</button>` : '') +
        `<button type="button" class="btn danger" id="deleteEntry">删除</button>`
      : `<button type="button" class="btn primary" id="placeEntry">放入画布</button><button type="button" class="btn danger" id="deleteEntry">删除</button>`
    sheet({
      title: v.name,
      overline: isPrompt ? 'Prompt' : 'Asset',
      html: body + `<div class="row" style="margin-top:12px">${buttons}</div>`,
      onOpen(dlg) {
        const del = $('#deleteEntry', dlg)
        del.addEventListener('click', () => {
          ;(isPrompt ? state.prompts : state.assets).splice(i, 1)
          if (isPrompt) savePrompts()
          else saveAssets()
          dlg.close()
          render()
        })
        const use = $('#usePrompt', dlg)
        if (use)
          use.addEventListener('click', () => {
            store.set('imagePrompt', $('#promptText', dlg).value)
            dlg.close()
            location.hash = 'image'
            if (location.hash === '#image') render()
          })
        const toAsset = $('#toAsset', dlg)
        if (toAsset)
          toAsset.addEventListener('click', () => {
            state.assets.push({ name: v.name, folder: '提示词', kind: 'text', body: $('#promptText', dlg).value, pos: POS[0] })
            saveAssets()
            dlg.close()
            toast('已添加')
          })
        const place = $('#placeEntry', dlg)
        if (place)
          place.addEventListener('click', () => {
            const kind = ['text', 'audio', 'video'].includes(v.kind) ? v.kind : 'image'
            const node = { id: 1, kind, name: v.name, text: v.body || '', x: 0, y: 0 }
            if (v.src && v.src.startsWith('data:')) node.src = v.src
            else if (kind === 'image' || kind === 'audio') node.art = true
            OS.openBoard(v.name, { nodes: [node], edges: [] })
          })
      },
    })
  }

  /* ─────────────── 参考素材 ─────────────── */

  function refStats(files) {
    if (!files || !files.length) return ''
    return ['image', 'video', 'audio']
      .map((k, i) => ['图片', '视频', '音频'][i] + ' ' + files.filter((f) => f.type.startsWith(k + '/')).length)
      .join(' · ')
  }

  function refsHtml(key) {
    return (
      `<div class="field"><span>参考素材</span><small id="refSummary" style="color:var(--os-color-text-muted)">${esc(refStats(icRefs.get(key)))}</small>` +
      `<div class="row"><button type="button" class="btn small" data-refs="${key}">上传参考</button><a class="btn small" href="#assets">我的素材</a><a class="btn small" href="#prompts">提示词库</a></div></div>`
    )
  }

  function refsPanel(key) {
    let files = [...(icRefs.get(key) || [])]
    sheet({
      title: '上传参考',
      overline: 'Reference',
      html: filePick('选择多份素材', 'image/*,video/*,audio/*', 'multiple') + `<div id="refCount"></div>` + `<button type="button" class="btn primary" id="applyRefs">使用参考</button>`,
      onOpen(dlg) {
        const show = () => {
          const box = $('#refCount', dlg)
          box.innerHTML =
            files
              .map((v, i) => `<div class="table-row" style="margin-bottom:6px"><div class="cell"><b>${esc(v.name)}</b></div><button type="button" class="btn small" data-remove-ref="${i}">移除</button></div>`)
              .join('') || '<p class="lead">尚未选择参考素材</p>'
          $$('[data-remove-ref]', box).forEach((b) =>
            b.addEventListener('click', () => {
              files.splice(Number(b.dataset.removeRef), 1)
              show()
            }),
          )
        }
        show()
        $('input[type="file"]', dlg).addEventListener('change', (e) => {
          for (const v of Array.from(e.target.files || [])) {
            if (/^(image|video|audio)\//.test(v.type) && !files.some((x) => x.name === v.name && x.size === v.size && x.lastModified === v.lastModified)) files.push(v)
          }
          e.target.value = ''
          show()
        })
        $('#applyRefs', dlg).addEventListener('click', () => {
          icRefs.set(key, files)
          const sum = $('#refSummary')
          if (sum) sum.textContent = refStats(files)
          dlg.close()
        })
      },
    })
  }

  /* ─────────────── 生图 / 视频 ─────────────── */

  function imagePage() {
    const preset = store.get('imagePrompt', '')
    if (preset) store.del('imagePrompt')
    return (
      head('生图工作台', '创作工具 / 无限画布', `<a class="btn" href="#flows">${ico('link')}图片工作流</a>`) +
      `<div class="split"><div class="card"><h3>生成参数</h3>` +
      note(preset || '沙丘上的旅人，逆光，远景。镜头缓缓推近。', 'brief', '提示词') +
      refsHtml('image') +
      pick('画面比例', ['16:9', '9:16', '1:1', '4:3'], 'ratioImg') +
      pick('质量', ['自动', '4K', '2K', '1K'], 'qualityImg') +
      pick('接口模式', ['自动', '文生图', '图像编辑'], 'modeImg') +
      `<div class="pair">${pick('输出格式', ['PNG', 'JPEG', 'WEBP'], 'formatImg')}${input('数量（1–10）', '1', 'countImg', 'number')}</div>` +
      `</div><div class="stack"><div class="card"><h3>画面预览</h3>${artBox('示意预览')}<div class="row" style="margin-top:10px"><button type="button" class="btn" id="shotsBtn">查看示例分镜</button><button type="button" class="btn primary" id="genBtn">生成预览</button></div></div></div></div>`
    )
  }

  function wireImage() {
    const main = $('#icMain')
    $$('[data-refs]', main).forEach((b) => b.addEventListener('click', () => refsPanel(b.dataset.refs)))
    $('#shotsBtn', main).addEventListener('click', sceneEditor)
    $('#genBtn', main).addEventListener('click', () => renderExample('image'))
  }

  function downloadStill(fmt, i) {
    const img = new Image()
    img.src = OS.art
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const g = c.getContext('2d')
      g.filter = 'hue-rotate(' + i * 10 + 'deg)'
      g.drawImage(img, 0, 0)
      c.toBlob((b) => OS.download('画面-' + (i + 1) + '.' + fmt.toLowerCase(), b, 'image/' + fmt.toLowerCase()), 'image/' + fmt.toLowerCase())
    }
  }

  function renderExample(kind) {
    if (kind !== 'image') return previewOutput(kind)
    const inputEl = $('#countImg')
    const n = Number(inputEl ? inputEl.value : 1)
    if (!Number.isInteger(n) || n < 1 || n > 10) return toast('数量应为 1 至 10 张')
    const fmt = $('#formatImg') ? $('#formatImg').value : 'PNG'
    sheet({
      title: '离线样片',
      overline: 'Sample',
      html:
        `<p class="lead">模拟生成 ${n} 张 · ${fmt} · 仅本地演示，不产生费用。</p>` +
        `<div class="shelf">${Array.from({ length: n }, (_, i) => `<button type="button" class="tile" data-still="${i}">${artBox('下载 ' + fmt + ' · ' + (i + 1), POS[i % POS.length], 'hue-rotate(' + i * 10 + 'deg)')}<div class="meta"><b>画面 ${i + 1}</b><small>点击下载</small></div></button>`).join('')}</div>` +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn primary" id="toNewBoard">放入新画布</button></div>`,
      onOpen(dlg) {
        $$('[data-still]', dlg).forEach((b) => b.addEventListener('click', () => downloadStill(fmt, Number(b.dataset.still))))
        $('#toNewBoard', dlg).addEventListener('click', () => {
          dlg.close()
          OS.openBoard('创作预览', {
            nodes: Array.from({ length: n }, (_, i) => ({ id: i + 1, kind: 'image', name: '画面 ' + (i + 1), art: true, x: (i % 3) * 360, y: Math.floor(i / 3) * 280 })),
            edges: [],
          })
        })
      },
    })
  }

  function previewOutput(kind) {
    sheet({
      title: '离线样片',
      overline: 'Sample',
      html:
        artBox('示例输出') +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn primary" id="toNewBoard">放入新画布</button>` +
        (kind === 'image'
          ? `<button type="button" class="btn" id="downloadStillBtn">下载样图</button>`
          : `<button type="button" class="btn" id="recordBtn">下载示例视频</button>`) +
        `</div>`,
      onOpen(dlg) {
        $('#toNewBoard', dlg).addEventListener('click', () => {
          dlg.close()
          OS.openBoard('创作预览', { nodes: [{ id: 1, kind, name: '示例输出', art: true, x: 0, y: 0 }], edges: [] })
        })
        const ds = $('#downloadStillBtn', dlg)
        if (ds)
          ds.addEventListener('click', () => {
            const a = document.createElement('a')
            a.href = OS.art
            a.download = '样图.jpg'
            a.click()
          })
        const rb = $('#recordBtn', dlg)
        if (rb) rb.addEventListener('click', () => OS.recordDemo(rb))
      },
    })
  }

  function videoPage() {
    return (
      head('视频创作台', '创作工具 / 无限画布', `<a class="btn" href="#flows">${ico('link')}图片工作流</a>`) +
      `<div class="split"><div class="card"><h3>生成参数</h3>` +
      note('沙丘上的旅人，逆光，远景。镜头缓缓推近。', 'brief', '提示词') +
      refsHtml('video') +
      pick('画面比例', ['16:9', '9:16', '1:1', '4:3'], 'ratioVid') +
      pick('时长', ['5 秒', '6 秒', '8 秒', '10 秒'], 'durVid') +
      pick('视频参考', ['首尾帧', '参考视频', '文字描述'], 'refVid') +
      `</div><div class="stack"><div class="card"><h3>画面预览</h3>${artBox('示意预览')}<div class="row" style="margin-top:10px"><button type="button" class="btn" id="shotsBtn">查看示例分镜</button><button type="button" class="btn primary" id="genBtn">生成预览</button></div></div></div></div>`
    )
  }

  function wireVideo() {
    const main = $('#icMain')
    $$('[data-refs]', main).forEach((b) => b.addEventListener('click', () => refsPanel(b.dataset.refs)))
    $('#shotsBtn', main).addEventListener('click', sceneEditor)
    $('#genBtn', main).addEventListener('click', () => previewOutput('video'))
  }

  /* ─────────────── 文案成片 ─────────────── */

  function scriptPage() {
    return (
      head('文案成片', '创作工具 / 无限画布', `<a class="btn" href="#gallery">我的画布</a>`) +
      `<div class="split"><div class="card"><h3>文案与分镜</h3>` +
      note('沿着山脊走进暮色。', 'brief', '文案') +
      `<div class="row" style="margin-bottom:10px"><button type="button" class="btn small" id="loadFour">载入四条文案</button></div>` +
      input('拍摄要求', '慢推 · 远景', 'shotBrief') +
      `<div class="stack" id="shotConfig" style="margin-bottom:10px"></div>` +
      `<div class="row" style="margin:0 0 10px">${checkBox('AI 编写分镜 · 示例', 'writeStory')}${checkBox('创建后自动生成视频 · 示例', 'autoRender')}</div>` +
      `<button type="button" class="btn primary wide" id="createBoardBtn">创建画布</button>` +
      `</div><div class="stack"><div class="card"><h3>画面预览</h3>${artBox('样片 · 00:05')}<div class="row" style="margin-top:10px"><button type="button" class="btn" id="shotsBtn">查看示例分镜</button><a class="btn" href="index.html">进入画布</a></div></div></div></div>`
    )
  }

  function scriptRows() {
    return ($('#brief').value || '')
      .split(/^(?:---\s*$|文案[一二三四五六七八九十\d]+[：:、]?\s*)/m)
      .map((x) => x.trim())
      .filter(Boolean)
  }

  function scriptOptions() {
    const list = scriptRows()
    const host = $('#shotConfig')
    host.innerHTML =
      `<p class="lead" style="margin:0">${list.length} 条文案 · ${list.length * 3} 个节点 · ${list.length * 2} 条连线</p>` +
      list
        .map((v, i) => {
          const ratio = state.scriptRatios[i] || '9:16'
          const sec = state.scriptSecs[i] || '8'
          return (
            `<div class="table-row"><div class="cell"><b>${i + 1}　${esc(v.slice(0, 12))}</b></div>` +
            `<select data-ratio="${i}" aria-label="第 ${i + 1} 条画幅" style="height:30px;border-radius:8px;border:1px solid var(--os-color-border);background:var(--os-color-surface);padding:0 6px">${['9:16', '16:9', '1:1'].map((r) => `<option${r === ratio ? ' selected' : ''}>${r}</option>`).join('')}</select>` +
            `<input data-sec="${i}" type="number" min="1" value="${esc(sec)}" aria-label="第 ${i + 1} 条秒数" style="width:64px;height:30px;border-radius:8px;border:1px solid var(--os-color-border);background:var(--os-color-surface);padding:0 6px"></div>`
          )
        })
        .join('')
    $$('[data-ratio]', host).forEach((el) => el.addEventListener('change', () => (state.scriptRatios[Number(el.dataset.ratio)] = el.value)))
    $$('[data-sec]', host).forEach((el) => el.addEventListener('input', () => (state.scriptSecs[Number(el.dataset.sec)] = el.value)))
  }

  function fromScript() {
    const rows = scriptRows()
    if (!rows.length) return toast('请输入文案')
    const nodes = []
    const edges = []
    const brief = $('#shotBrief').value
    const writeStory = $('#writeStory').checked
    const autoRender = $('#autoRender').checked
    for (const [i, text] of rows.entries()) {
      const id = i * 3
      const seconds = Number(state.scriptSecs[i] ?? 8)
      const ratio = state.scriptRatios[i] || '9:16'
      if (!Number.isFinite(seconds) || seconds <= 0) return toast('请检查第 ' + (i + 1) + ' 条的秒数')
      const shot = brief + (writeStory ? ' · 模拟分镜：先远景，再推近人物' : '')
      const names = ['原文案', '拍摄提示词', ratio + ' · ' + seconds + ' 秒']
      for (const [j, name] of names.entries()) {
        nodes.push({
          id: id + j,
          kind: j === 2 ? 'video' : 'text',
          name: `${i + 1} ${name}`,
          text: [text, shot, autoRender ? '模拟生成完成 · ' + shot : ''][j],
          x: j * 395,
          y: i * 302,
        })
      }
      edges.push([id, id + 2], [id + 1, id + 2])
    }
    OS.openBoard('文案成片 · 副本', { nodes, edges })
  }

  function wireScript() {
    const main = $('#icMain')
    scriptOptions()
    $('#brief', main).addEventListener('input', scriptOptions)
    $('#loadFour').addEventListener('click', () => {
      $('#brief').value = ['落日', '山脊', '旅人', '归途'].join('\n---\n')
      scriptOptions()
    })
    $('#createBoardBtn').addEventListener('click', fromScript)
    $('#shotsBtn').addEventListener('click', sceneEditor)
  }

  /* ─────────────── 分镜调整（复刻 / Hypit / Popost） ─────────────── */

  function soundPlan(p) {
    const modes = ['保留原声', '换配音', '只用新配音', '完全静音']
    const mode = modes.includes(p.mode) ? p.mode : p.sound === false ? '只用新配音' : '保留原声'
    return {
      mode,
      level: Number.isInteger(p.level) && p.level >= 0 && p.level <= 100 ? p.level : 100,
      separate: p.separate === true,
      align: p.align !== false,
      source: p.source === '实录配音' ? '实录配音' : '自动旁白',
    }
  }

  function sceneFiles(m) {
    return ['visual', 'voice']
      .map((k) => {
        const url = m[k + 'Src']
        const b = tempFiles.get(url)
        if (!m[k]) return ''
        const label = `<small style="color:var(--os-color-text-muted)">${esc(m[k])} ${b ? '' : ' · 需重新关联'}</small>`
        if (!b) return label
        if (b.type.startsWith('image/')) return label + `<img src="${esc(url)}" alt="本镜配图" style="max-width:100%;max-height:160px;border-radius:10px">`
        return label + `<${k === 'voice' ? 'audio' : 'video'} controls style="width:100%;max-height:180px" src="${esc(url)}"></${k === 'voice' ? 'audio' : 'video'}>`
      })
      .join('')
  }

  function sceneEditor() {
    const opts = state.remakePrefs
    const panels = state.sequence
      .map((n, i) => {
        const m = state.shotsMeta[i] || (state.shotsMeta[i] = {})
        return (
          `<div class="card" style="margin-bottom:10px"><h3>镜头 ${i + 1}</h3>` +
          input('标题', m.heading || '', 'shotHead' + i) +
          `<label class="field"><span>镜头</span><input type="text" aria-label="镜头 ${i + 1}" value="${esc(n)}" data-line="${i}"></label>` +
          input('旁白', m.narration || '', 'shotVoice' + i) +
          input('秒数', m.seconds || 5, 'duration' + i, 'number') +
          filePick('替换素材', 'image/*,video/*') +
          filePick('本镜配音', 'audio/*') +
          `<div id="files${i}" style="display:flex;flex-direction:column;gap:6px;margin-bottom:8px">${sceneFiles(m)}</div>` +
          `<div class="row" style="margin-bottom:8px">${checkBox('复核通过', 'ok' + i, m.ok)}</div>` +
          `<div class="row"><button type="button" class="btn small" data-shot-del="${i}">删除本镜</button><button type="button" class="btn small" data-shot-split="${i}">拆镜</button>${i ? `<button type="button" class="btn small" data-shot-merge="${i}">合并前一镜</button>` : ''}</div></div>`
        )
      })
      .join('')
    sheet({
      title: '分镜调整',
      overline: 'Storyboard',
      html:
        artBox('逐镜预览') +
        `<div class="row" style="margin:10px 0">` +
        `<button type="button" class="btn small" id="remakeSoundBtn">声音 · ${esc(soundPlan(opts).mode)}</button>` +
        checkBox('深度辅助', 'depthKeep', opts.depth) +
        `</div>` +
        panels +
        `<div class="row" style="margin-top:12px">` +
        (state.sceneOwner === 'popost'
          ? `<button type="button" class="btn" id="exportFilmBtn">导出工程</button>`
          : `<button type="button" class="btn" id="toPopostBtn">用 Popost 编排</button>`) +
        `<button type="button" class="btn" id="addShotBtn">添加分镜</button>` +
        `<button type="button" class="btn" id="toDepthBtn">深度捕捉</button>` +
        `<button type="button" class="btn primary" id="previewExportBtn">预览和导出</button>` +
        `</div>`,
      onOpen(dlg) {
        $('#depthKeep', dlg).addEventListener('change', (e) => (opts.depth = e.target.checked))
        $$('[data-line]', dlg).forEach((el) =>
          el.addEventListener('input', () => {
            state.sequence[Number(el.dataset.line)] = el.value
            markFilm()
          }),
        )
        state.sequence.forEach((_, i) => {
          const m = state.shotsMeta[i]
          $('#shotHead' + i, dlg).addEventListener('input', (e) => {
            m.heading = e.target.value
            markFilm()
          })
          $('#shotVoice' + i, dlg).addEventListener('input', (e) => {
            m.narration = e.target.value
            markFilm()
          })
          $('#duration' + i, dlg).addEventListener('input', (e) => {
            m.seconds = e.target.value
            markFilm()
          })
          $('#ok' + i, dlg).addEventListener('change', (e) => {
            m.ok = e.target.checked
            markFilm()
          })
          // 上一级 card 内两个 file input
          const card = $('#shotHead' + i, dlg).closest('.card')
          const inputs = $$('input[type="file"]', card)
          inputs.forEach((el, j) =>
            el.addEventListener('change', () => {
              if (!el.files[0]) return
              const key = j ? 'voice' : 'visual'
              m[key] = el.files[0].name
              m[key + 'Src'] = URL.createObjectURL(el.files[0])
              tempFiles.set(m[key + 'Src'], el.files[0])
              $('#files' + i, dlg).innerHTML = sceneFiles(m)
              $('#ok' + i, dlg).checked = false
              m.ok = false
              markFilm()
            }),
          )
        })
        $$('[data-shot-del]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const i = Number(b.dataset.shotDel)
            state.sequence.splice(i, 1)
            state.shotsMeta.splice(i, 1)
            markFilm()
            sceneEditor()
          }),
        )
        $$('[data-shot-split]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const i = Number(b.dataset.shotSplit)
            state.sequence.splice(i + 1, 0, '新镜头')
            state.shotsMeta.splice(i + 1, 0, {})
            markFilm()
            sceneEditor()
          }),
        )
        $$('[data-shot-merge]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const i = Number(b.dataset.shotMerge)
            state.sequence[i - 1] += ' ' + state.sequence.splice(i, 1)[0]
            state.shotsMeta.splice(i, 1)
            markFilm()
            sceneEditor()
          }),
        )
        $('#remakeSoundBtn', dlg).addEventListener('click', remakeSound)
        const exp = $('#exportFilmBtn', dlg)
        if (exp) exp.addEventListener('click', exportFilm)
        const toPop = $('#toPopostBtn', dlg)
        if (toPop)
          toPop.addEventListener('click', () => {
            setFilm({
              id: uid(),
              title: '复刻分镜',
              brief: state.sequence.join('\n'),
              settings: { ...filmDefaults, mode: '视频复刻' },
              lines: [...state.sequence],
              meta: structuredClone(state.shotsMeta),
              prefs: { ...state.remakePrefs },
            })
          })
        $('#addShotBtn', dlg).addEventListener('click', () => {
          state.sequence.push('新分镜')
          state.shotsMeta.push({})
          markFilm()
          sceneEditor()
        })
        $('#toDepthBtn', dlg).addEventListener('click', enterDepth)
        $('#previewExportBtn', dlg).addEventListener('click', mediaExport)
      },
    })
  }

  function markFilm() {
    if (state.sceneOwner === 'popost' && currentFilm) {
      currentFilm.changed = true
      rememberFilm()
    }
  }

  function remakeSound() {
    const plan = soundPlan(state.remakePrefs)
    const modes = ['保留原声', '换配音', '只用新配音', '完全静音']
    sheet({
      title: '复刻声音',
      overline: 'Sound',
      html:
        pick('声音方式', modes, 'mixMode', plan.mode) +
        `<div id="dubOptions">${pick('新配音来源', ['自动旁白', '实录配音'], 'dubSource', plan.source)}${checkBox('按原片节奏对齐', 'dubAlign', plan.align)}</div>` +
        `<div id="originalLevel"><label class="field"><span>原声 / 背景音量　<output id="mixPct">${plan.level}%</output></span><input type="range" id="mixLevel" value="${plan.level}" min="0" max="100"></label></div>` +
        `<div id="replaceOptions">${checkBox('人声分离 · 保留背景音乐与环境音', 'separateVoice', plan.separate)}</div>` +
        `<div id="mixDiagram" aria-live="polite"></div>` +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn" id="backToScenes">返回分镜</button><button type="button" class="btn primary" id="applySound">应用到复刻</button></div>`,
      onOpen(dlg) {
        const refresh = () => {
          const mode = $('#mixMode', dlg).value
          const level = +$('#mixLevel', dlg).value
          const dub = mode === '换配音'
          const voice = dub || mode === '只用新配音'
          const origin = dub || mode === '保留原声'
          const recorded = $('#dubSource', dlg).value === '实录配音'
          const separate = dub && level > 0 && $('#separateVoice', dlg).checked
          $('#originalLevel', dlg).hidden = !origin
          $('#dubOptions', dlg).hidden = !voice
          $('#replaceOptions', dlg).hidden = !dub || !level
          $('#dubAlign', dlg).closest('label').hidden = recorded
          $('#mixPct', dlg).textContent = level + '%'
          const align = voice && !recorded && $('#dubAlign', dlg).checked
          const lanes = []
          if (origin && level) lanes.push(separate ? '背景轨 · 已移除原人声（示意）' : dub ? '原版混音 · 人声段 3.5% / 其余 75%' : '原片混音')
          if (voice) lanes.push(recorded ? '本镜实录 · 保持原速' : align ? '自动旁白 · 跟随原片' : '自动旁白 · 跟随分镜')
          const tools = [separate ? '人声分离' : '', (align || (dub && level && !separate)) ? '端点检测' : ''].filter(Boolean)
          $('#mixDiagram', dlg).innerHTML =
            `<div class="card"><h3>混音预览</h3>` +
            lanes.map((s) => `<p class="lead" style="margin:4px 0;padding:6px 9px;border-radius:8px;background:var(--os-color-surface-muted)">${s}</p>`).join('') +
            `<small style="color:var(--os-color-text-subtle)">${lanes.length ? '离线模拟 · ' + (tools.join(' + ') || '无需云端分析') : '静音 · 无音轨'}</small></div>`
          return { mode, source: $('#dubSource', dlg).value, level, align: $('#dubAlign', dlg).checked, separate: $('#separateVoice', dlg).checked, sound: origin }
        }
        $$('input,select', dlg).forEach((el) => el.addEventListener('input', refresh))
        refresh()
        $('#backToScenes', dlg).addEventListener('click', sceneEditor)
        $('#applySound', dlg).addEventListener('click', () => {
          Object.assign(state.remakePrefs, refresh())
          markFilm()
          sceneEditor()
        })
      },
    })
  }

  function mediaExport() {
    sheet({
      title: '预览与导出',
      overline: 'Export',
      html:
        artBox('示例画面') +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn" id="exportShots">导出分镜</button>` +
        `<button type="button" class="btn" id="multiPages">多页图文</button>` +
        `<button type="button" class="btn primary" id="recordBtn">下载示例视频</button></div>`,
      onOpen(dlg) {
        $('#exportShots', dlg).addEventListener('click', () => {
          OS.download('shots.json', JSON.stringify({ sequence: state.sequence, shotsMeta: state.shotsMeta, remakePrefs: state.remakePrefs }))
          toast('已导出分镜')
        })
        $('#multiPages', dlg).addEventListener('click', () => {
          sheet({
            title: '多页图文 · 示例',
            html: `<div class="shelf">${state.sequence.map((n, i) => `<button type="button" class="tile" data-page="${i}">${artBox(n, POS[i % POS.length])}<div class="meta"><b>${esc(n)}</b><small>点击下载 PNG</small></div></button>`).join('')}</div>`,
            onOpen(d2) {
              $$('[data-page]', d2).forEach((b) => b.addEventListener('click', () => downloadStill('PNG', Number(b.dataset.page))))
            },
          })
        })
        $('#recordBtn', dlg).addEventListener('click', (e) => OS.recordDemo(e.currentTarget))
      },
    })
  }

  /* ─────────────── 视频复刻 ─────────────── */

  function remakePage() {
    return (
      head('视频复刻', '创作工具 / 无限画布', `<button type="button" class="btn" id="toPopost">逐镜复刻 · Popost</button><a class="btn" href="#hypit">模型生成 · Hypit</a>`) +
      `<div class="split"><div class="card"><h3>参考片</h3>` +
      filePick('导入参考视频', 'video/*') +
      `<div class="row" style="margin-bottom:12px"><button type="button" class="btn" id="toDepth">深度捕捉</button><button type="button" class="btn" id="soundBtn">声音 · ${esc(soundPlan(state.remakePrefs).mode)}</button><button type="button" class="btn primary" id="analyzeBtn">分析原片</button></div>` +
      `<p class="lead">离线示例：按镜头拆解参考片，逐镜替换素材、配音与复核。</p>` +
      `</div><div class="stack"><div class="card"><h3>画面预览</h3>${artBox('逐镜预览')}<div class="row" style="margin-top:10px"><button type="button" class="btn" id="shotsBtn">查看示例分镜</button></div></div></div></div>`
    )
  }

  function wireRemake() {
    const main = $('#icMain')
    state.sceneOwner = 'remake'
    if (!state.shotsMeta.length) state.shotsMeta = state.sequence.map(() => ({}))
    $('#toPopost', main).addEventListener('click', () => (location.hash = 'popost'))
    $('#toDepth', main).addEventListener('click', enterDepth)
    $('#soundBtn', main).addEventListener('click', remakeSound)
    $('#analyzeBtn', main).addEventListener('click', sceneEditor)
    $('#shotsBtn', main).addEventListener('click', sceneEditor)
  }

  /* ─────────────── Popost ─────────────── */

  let currentFilm = null

  function defaultFilm() {
    return {
      id: uid(),
      title: '暮色沙丘',
      brief: '沙丘上的旅人，逆光，远景。镜头缓缓推近。',
      settings: { ...filmDefaults },
      lines: ['风吹过沙丘', '旅人回头'],
      meta: [{}, {}],
      prefs: { ...state.remakePrefs },
    }
  }

  function ensureFilm() {
    if (!currentFilm) {
      if (!state.films.length) state.films.push(defaultFilm())
      currentFilm = state.films[0]
    }
    return currentFilm
  }

  function rememberFilm() {
    if (!currentFilm) return
    const idx = state.films.findIndex((x) => x.id === currentFilm.id)
    if (idx >= 0) state.films.splice(idx, 1)
    state.films.unshift(currentFilm)
    store.set('films', state.films)
  }

  function bindShots(film) {
    state.sequence = film.lines
    state.shotsMeta = film.meta
    state.remakePrefs = film.prefs
  }

  function setFilm(film) {
    if (currentFilm) rememberFilm()
    currentFilm = film
    bindShots(film)
    rememberFilm()
    closeSheet()
    if (location.hash !== '#popost') location.hash = 'popost'
    else render()
  }

  function blankFilm() {
    setFilm({ id: uid(), title: '新工程', brief: '', settings: { ...filmDefaults }, lines: [], meta: [], prefs: { sound: true, depth: false } })
  }

  function popostPage() {
    const p = ensureFilm()
    state.sceneOwner = 'popost'
    bindShots(p)
    return (
      head('Popost 创作', '创作工具 / 无限画布', `<button type="button" class="btn" id="newFilm">新建</button><button type="button" class="btn" id="importFilm">导入工程</button><button type="button" class="btn" id="recentFilms">最近工程</button>`) +
      `<div class="split"><div class="card"><h3>工程设置</h3>` +
      input('工程名称', p.title, 'filmTitle') +
      pick('创作模式', ['动效视频', '多页图文', '视频复刻'], 'modeFilm', p.settings.mode) +
      note(p.brief, 'brief', '创作文案') +
      `<div class="triple">${pick('画面比例', ['16:9', '9:16', '1:1', '4:5', '4:3'], 'ratioFilm', p.settings.ratio)}${pick('版式', [...new Set(['纸上杂志', '星轨', '醒目海报', p.settings.layout])], 'layoutFilm', p.settings.layout)}${pick('自动配音', ['系统语音', '关闭'], 'dubFilm', p.settings.dub)}</div>` +
      `<div class="row"><button type="button" class="btn" id="splitFilm">重新拆分</button><button type="button" class="btn primary" id="editScenes">编辑分镜</button><button type="button" class="btn" id="exportFilm">导出工程</button></div>` +
      `</div><div class="stack"><div class="card"><h3>画面预览</h3>${artBox('工程预览 · ' + p.settings.mode)}<div class="row" style="margin-top:10px"><button type="button" class="btn" id="shotsBtn">查看示例分镜</button></div></div>` +
      `<div class="card"><h3>工程信息</h3><p class="lead" style="margin:0">${p.lines.length} 个分镜 · ${esc(p.settings.ratio)} · ${esc(p.settings.mode)}</p></div></div></div>`
    )
  }

  function wirePopost() {
    const main = $('#icMain')
    const p = ensureFilm()
    $('#newFilm', main).addEventListener('click', blankFilm)
    $('#importFilm', main).addEventListener('click', importFilm)
    $('#recentFilms', main).addEventListener('click', recentFilms)
    $('#filmTitle', main).addEventListener('input', (e) => {
      p.title = e.target.value
      rememberFilm()
    })
    $('#brief', main).addEventListener('input', (e) => {
      p.brief = e.target.value
      rememberFilm()
    })
    for (const key of Object.keys(filmDefaults)) {
      $('#' + key + 'Film', main).addEventListener('change', (e) => {
        p.settings[key] = e.target.value
        rememberFilm()
      })
    }
    $('#splitFilm', main).addEventListener('click', () => splitFilm(false))
    $('#editScenes', main).addEventListener('click', sceneEditor)
    $('#exportFilm', main).addEventListener('click', exportFilm)
    $('#shotsBtn', main).addEventListener('click', sceneEditor)
  }

  function splitFilm(force) {
    const p = currentFilm
    const lines = p.brief
      .split(/\n+|(?<=[。！？])/u)
      .map((s) => s.trim())
      .filter(Boolean)
    if (!lines.length) return toast('先输入文案，或打开分镜逐条添加')
    if (p.lines.length && !force && p.changed) {
      sheet({
        title: '重新拆分',
        html: `<p class="lead">将替换当前分镜和逐镜设置。</p><div class="row"><button type="button" class="btn" id="cancelSplit">取消</button><button type="button" class="btn primary" id="confirmSplit">确认拆分</button></div>`,
        onOpen(dlg) {
          $('#cancelSplit', dlg).addEventListener('click', () => dlg.close())
          $('#confirmSplit', dlg).addEventListener('click', () => splitFilm(true))
        },
      })
      return
    }
    p.lines = lines
    p.meta = lines.map(() => ({}))
    p.changed = false
    bindShots(p)
    rememberFilm()
    sceneEditor()
  }

  function recentFilms() {
    rememberFilm()
    sheet({
      title: '最近工程',
      overline: 'Recent',
      html:
        state.films
          .map(
            (f, i) =>
              `<div class="card" style="margin-bottom:10px"><h3>${esc(f.title || '未命名工程')}</h3>` +
              `<p class="lead">${esc((f.lines[0] || f.brief || '').slice(0, 90))}</p>` +
              `<small style="color:var(--os-color-text-subtle)">${f.lines.length} 镜 · ${esc(f.settings.ratio)}</small>` +
              `<div class="row" style="margin-top:8px"><button type="button" class="btn small primary" data-open-film="${i}">打开工程</button><button type="button" class="btn small" data-copy-film="${i}">另存副本</button></div></div>`,
          )
          .join('') || '<p class="lead">暂无工程</p>',
      onOpen(dlg) {
        $$('[data-open-film]', dlg).forEach((b) => b.addEventListener('click', () => setFilm(state.films[Number(b.dataset.openFilm)])))
        $$('[data-copy-film]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const copy = structuredClone(state.films[Number(b.dataset.copyFilm)])
            copy.id = uid()
            copy.title += ' · 副本'
            setFilm(copy)
          }),
        )
      },
    })
  }

  async function exportFilm() {
    const p = currentFilm
    if (!p.lines.length) return toast('请先添加分镜')
    const entries = []
    const scenes = []
    for (const [i, line] of p.lines.entries()) {
      const m = p.meta[i] || {}
      const file = {}
      for (const key of ['visual', 'voice']) {
        const blob = tempFiles.get(m[key + 'Src'])
        if (m[key] && blob) {
          const ext = (m[key].split('.').pop() || 'bin').toLowerCase()
          file[key] = key + '-' + i + '.' + ext
          entries.push([`assets/${file[key]}`, blob])
        }
      }
      scenes.push({ heading: m.heading || '', body: line, seconds: +m.seconds || 5, narration: m.narration || '', approved: !!m.ok, file })
    }
    const d = {
      version: 1,
      format: p.settings.mode === '多页图文' ? 'carousel' : 'video',
      remake: p.settings.mode === '视频复刻',
      style: p.settings.layout,
      voice: p.settings.dub,
      ratio: p.settings.ratio,
      title: p.title,
      script: p.brief,
      scenes,
      files: scenes.map((s) => s.file),
    }
    scenes.forEach((s) => delete s.file)
    const blob = OS.zipStore([['canvas.json', JSON.stringify(d)], ...entries])
    OS.download((p.title || '分镜工程') + '.zip', blob, 'application/zip')
    toast('已导出工程 ZIP')
  }

  function importFilm() {
    sheet({
      title: '导入工程',
      overline: 'Import',
      html: filePick('选择 Popost 工程 ZIP', '.zip') + `<button type="button" class="btn primary" id="applyImport">应用</button>`,
      onOpen(dlg) {
        $('#applyImport', dlg).addEventListener('click', async () => {
          const f = $('input[type="file"]', dlg).files[0]
          if (!f) return report('请选择工程 ZIP')
          try {
            const zip = await unzipStore(f)
            const raw = zip.get('canvas.json')
            if (!raw) throw new Error('缺少 canvas.json')
            const d = JSON.parse(new TextDecoder().decode(raw))
            if (d.version !== 1 || !Array.isArray(d.scenes) || !d.scenes.length) throw new Error('格式不受支持')
            const lines = d.scenes.map((s) => String(s.body || s.heading || s.narration || ''))
            const meta = d.scenes.map((s) => ({ seconds: +s.seconds || 5, heading: String(s.heading || ''), narration: String(s.narration || ''), ok: s.approved === true }))
            setFilm({
              id: uid(),
              title: String(d.title || f.name.replace(/\.zip$/i, '')),
              brief: String(d.script || lines.join('\n')),
              settings: { mode: d.format === 'carousel' ? '多页图文' : d.remake ? '视频复刻' : '动效视频', ratio: d.ratio || '16:9', layout: String(d.style || '纸上杂志'), dub: d.voice === false || d.voice === '关闭' ? '关闭' : '系统语音' },
              lines,
              meta,
              prefs: { depth: !!d.depth, ...soundPlan(d) },
              changed: true,
            })
          } catch {
            report('导入失败，当前工程未改变。请检查文件格式与内容。')
          }
        })
      },
    })
  }

  /* ─────────────── 图片工作流 ─────────────── */

  function flowNames() {
    return ['多图换景', '批量生图', '参考图延展', ...state.myFlows.map((f) => f.name)]
  }

  function flowsPage() {
    return (
      head(
        '图片工作流',
        '进阶工具 / 无限画布',
        (state.flowJobs.length ? `<button type="button" class="btn" id="flowResultsBtn">任务记录</button>` : '') +
          `<button type="button" class="btn" id="flowFormBtn">个人模板</button><button type="button" class="btn primary" id="flowBatchBtn">批量执行</button>`,
      ) +
      `<div class="section-head"><h2>模板</h2><span class="rule"></span></div>` +
      `<div class="shelf">` +
      flowNames()
        .map((n, i) => `<button type="button" class="tile" data-flow="${i}">${artBox(n, POS[i % POS.length])}<div class="meta"><b>${esc(n)}</b><small>${i < 3 ? '内置模板' : '个人模板'}</small></div></button>`)
        .join('') +
      `</div>`
    )
  }

  function wireFlows() {
    const main = $('#icMain')
    $$('[data-flow]', main).forEach((b) => b.addEventListener('click', () => useFlow(Number(b.dataset.flow))))
    const fr = $('#flowResultsBtn', main)
    if (fr) fr.addEventListener('click', flowResults)
    $('#flowFormBtn', main).addEventListener('click', flowForm)
    $('#flowBatchBtn', main).addEventListener('click', flowBatch)
  }

  function flowForm() {
    sheet({
      title: '新建个人模板',
      overline: 'Template',
      html: input('模板名称', '', 'flowName') + input('变量，用逗号分隔', '地点，时间', 'flowVars') + note('在{{时间}}拍摄{{地点}}的风景', 'flowBody', '模板正文') + `<button type="button" class="btn primary" id="saveFlow">保存模板</button>`,
      onOpen(dlg) {
        $('#saveFlow', dlg).addEventListener('click', () => {
          const name = $('#flowName', dlg).value.trim()
          const vars = [...new Set($('#flowVars', dlg).value.split(/[,，]/).map((x) => x.trim()).filter(Boolean))]
          if (!name || !vars.length) return report('请填写模板名和变量')
          state.myFlows.push({ name, vars, body: $('#flowBody', dlg).value })
          saveFlows()
          dlg.close()
          render()
        })
      },
    })
  }

  function useFlow(i) {
    const names = flowNames()
    const name = names[i]
    const f = i >= 3 ? state.myFlows[i - 3] : { vars: ['参考图说明', '提示词'], body: '{{参考图说明}} · {{提示词}}' }
    sheet({
      title: '配置工作流 · ' + name,
      overline: 'Flow',
      html:
        note(f.body, 'pattern', '模板正文') +
        f.vars.map((k, j) => input(k, '', 'arg' + j)).join('') +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn" id="toBatch">批量执行</button><button type="button" class="btn primary" id="openWithFlow">用模板打开画布</button>${i >= 3 ? `<button type="button" class="btn danger" id="deleteFlow">删除模板</button>` : ''}</div>`,
      onOpen(dlg) {
        $('#openWithFlow', dlg).addEventListener('click', () => {
          let text = $('#pattern', dlg).value
          f.vars.forEach((k, j) => (text = text.split('{{' + k + '}}').join($('#arg' + j, dlg).value)))
          dlg.close()
          OS.openBoard('工作流 · ' + name, {
            nodes: [
              { id: 1, kind: 'text', name: '提示词', text, x: 0, y: 0 },
              { id: 2, kind: 'image', name: '输出', art: true, x: 420, y: 0 },
            ],
            edges: [[1, 2]],
          })
        })
        $('#toBatch', dlg).addEventListener('click', () => flowBatch(name))
        const del = $('#deleteFlow', dlg)
        if (del)
          del.addEventListener('click', () => {
            state.myFlows.splice(i - 3, 1)
            saveFlows()
            dlg.close()
            render()
          })
      },
    })
  }

  let selectedFlow = '多图换景'

  function flowBatch(preset) {
    sheet({
      title: '工作流任务',
      overline: 'Batch',
      html: pick('模板', flowNames(), 'flowTitle', preset || selectedFlow) + input('执行次数', '3', 'batchSize', 'number') + `<button type="button" class="btn primary" id="runBatch">运行模拟</button>`,
      onOpen(dlg) {
        $('#runBatch', dlg).addEventListener('click', () => {
          const n = Number($('#batchSize', dlg).value)
          if (!Number.isInteger(n) || n < 1 || n > 20) return report('请输入 1 至 20 的整数')
          selectedFlow = $('#flowTitle', dlg).value
          state.flowJobs = Array.from({ length: n }, (_, i) => ({ title: selectedFlow + ' ' + (i + 1), state: '等待中' }))
          saveFlows()
          flowResults()
        })
      },
    })
  }

  function flowResults() {
    sheet({
      title: '批量执行',
      overline: 'Jobs',
      html:
        state.flowJobs
          .map(
            (j, i) =>
              `<div class="table-row"><div class="cell"><b>${esc(j.title)}</b></div><span class="val">${esc(j.state)}</span>` +
              (j.state === '等待中'
                ? `<button type="button" class="btn small" data-job-done="${i}">查单</button><button type="button" class="btn small" data-job-cancel="${i}">取消</button>`
                : '') +
              `</div>`,
          )
          .join('') +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn primary" id="fillFlow">回填完成结果</button></div>`,
      onOpen(dlg) {
        $$('[data-job-done]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            state.flowJobs[Number(b.dataset.jobDone)].state = '已完成 · 模拟'
            saveFlows()
            flowResults()
          }),
        )
        $$('[data-job-cancel]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            state.flowJobs[Number(b.dataset.jobCancel)].state = '已取消'
            saveFlows()
            flowResults()
          }),
        )
        $('#fillFlow', dlg).addEventListener('click', () => {
          const nodes = state.flowJobs.filter((j) => j.state.startsWith('已完成')).map((j, i) => ({ id: i + 1, kind: 'image', name: j.title, art: true, x: (i % 3) * 360, y: Math.floor(i / 3) * 280 }))
          if (!nodes.length) return report('请先查单确认有已完成任务')
          dlg.close()
          OS.openBoard('工作流结果', { nodes, edges: [] })
        })
      },
    })
  }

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

  function drawStage(canvas) {
    if (!canvas) return
    const cam = stage.cams[stage.cameraIndex]
    const g = canvas.getContext('2d')
    const w = canvas.width
    const h = canvas.height
    const rad = Math.PI / 180
    const sy = Math.sin(cam.yaw * rad)
    const cy = Math.cos(cam.yaw * rad)
    const sp = Math.sin(cam.pitch * rad)
    const cp = Math.cos(cam.pitch * rad)
    const f = h / 2 / Math.tan((cam.fov * rad) / 2)
    const sky = g.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#bf8060')
    sky.addColorStop(0.45, '#ffe2b5')
    sky.addColorStop(1, '#dba874')
    g.fillStyle = sky
    g.fillRect(0, 0, w, h)
    function project([x, y, z]) {
      const side = cy * x - sy * z
      const depth = sy * x + cy * z
      const dy = y - 0.94
      const r = cam.distance - sp * dy - cp * depth
      return [w / 2 + (side * f) / r, h / 2 - ((cp * dy - sp * depth) * f) / r, r]
    }
    function paint(points, fill, stroke) {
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
    const faces = []
    for (const [index, a] of stage.cast.entries()) {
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
        continue
      }
      function solid(cx, oy, cz, rx, ry, rz, tint, tilt = 0) {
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
      solid(0, 1.26, 0, 0.24, 0.36, 0.15, fabric)
      solid(0, 1.03, 0, 0.207, 0.18, 0.15, fabric)
      solid(0, 1.57, 0, 0.082, 0.12, 0.078, skin)
      solid(0, 1.727, 0, 0.124, 0.155, 0.139, skin)
      solid(0, 1.82, -0.025, 0.136, 0.101, 0.152, dark)
      solid(0, 1.734, 0.137, 0.025, 0.032, 0.025, skin)
      for (const side of [-1, 1]) {
        solid(side * 0.109, 0.718, 0, 0.107, 0.302, 0.117, pants, -side * 0.05)
        solid(side * 0.131, 0.292, 0, 0.088, 0.268, 0.092, pants, -side * 0.045)
        solid(side * 0.14, 0.069, 0.038, 0.093, 0.071, 0.162, dark)
        solid(side * 0.254, 1.332, 0, 0.087, 0.208, 0.097, fabric, -side * 0.22)
        solid(side * 0.31, 1.02, 0.026, 0.066, 0.183, 0.075, fabric, -side * 0.08)
        solid(side * 0.327, 0.824, 0.04, 0.054, 0.087, 0.059, skin)
        solid(side * 0.045, 1.754, 0.13, 0.01, 0.012, 0.009, dark)
      }
    }
    faces.sort((a, b) => b[0] - a[0])
    for (const [, p, c] of faces) paint(p, c, c)
  }

  function stagePaint() {
    drawStage($('#stage3d'))
    drawStage($('#stagePreview'))
    const cap = $('#stageCaption')
    if (cap) cap.textContent = `机位 ${stage.cameraIndex + 1} · ${stage.cams[stage.cameraIndex].name}　/　${stage.cast.length} 个对象`
  }

  function axisSlider(label, key, value, min, max, step) {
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
      (a ? axisSlider('左右位置', 'x', a.x, -3, 3, 0.05) + axisSlider('前后位置', 'z', a.z, -2, 2, 0.05) + axisSlider('对象朝向', 'yaw', a.yaw, -180, 180, 1) : '') +
      `<label class="field"><span>导入本机模型 · OBJ</span><input type="file" id="stageFile" accept=".obj"></label>` +
      `</div><div class="card"><h3>机位参数</h3>` +
      `<label class="field"><span>取景机位</span><select id="camSelect">${stage.cams.map((o, i) => `<option value="${i}"${i === stage.cameraIndex ? ' selected' : ''}>${i + 1} · ${esc(o.name)}</option>`).join('')}</select></label>` +
      axisSlider('环绕角', 'pan', c.yaw, -180, 180, 1) +
      axisSlider('俯角', 'pitch', c.pitch, 0, 85, 1) +
      axisSlider('距离', 'distance', c.distance, 2.5, 12, 0.1) +
      axisSlider('视野', 'fov', c.fov, 20, 80, 1) +
      `<button type="button" class="btn" id="resetCam">重置机位</button>` +
      `</div></div></div>`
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

  async function importStage(file) {
    if (!file) return
    try {
      if (file.size > 8 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.obj')) throw new Error()
      const points = []
      const faces = []
      const min = [Infinity, Infinity, Infinity]
      const max = min.map(() => -Infinity)
      for (const line of (await file.text()).split(/\r?\n/)) {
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
        if (op === 'f') {
          const ids = args.map((item) => {
            const i = Number(item.split('/')[0])
            return i < 0 ? points.length + i : i - 1
          })
          for (let j = 2; j < ids.length; j++) {
            if (faces.length >= 20000) throw new Error()
            faces.push([ids[0], ids[j - 1], ids[j]])
          }
        }
      }
      const span = Math.max(...min.map((x, i) => max[i] - x))
      if (!faces.length || !(span > 0 && Number.isFinite(span))) throw new Error()
      const pts = points.map((p) => p.map((x, i) => 1.65 * ((x - min[i]) / span - (i === 1 ? 0 : (max[i] - min[i]) / (2 * span)))))
      const mesh = faces.map((tri) =>
        tri.map((i) => {
          if (!pts[i]) throw new Error()
          return pts[i]
        }),
      )
      stage.actorIndex = stage.cast.push({ name: file.name, x: -1, z: 0, yaw: 0, mesh }) - 1
      render()
    } catch {
      toast('请使用有效 OBJ 网格，原型支持 8 MB 内、最多 2 万个三角面')
    }
  }

  /* ─────────────── Hypit ─────────────── */

  function hypitPage() {
    return (
      head('模型生成 · Hypit', '进阶工具 / 无限画布', `<a class="btn" href="#remake">视频复刻</a>`) +
      `<div class="split"><div class="card"><h3>参考视频</h3>` +
      filePick('上传视频', 'video/*') +
      input('视频链接', '', 'videoLink') +
      note('沙丘上的旅人，逆光，远景。镜头缓缓推近。', 'brief', '提示词') +
      refsHtml('hypit') +
      `<div class="row"><button type="button" class="btn" id="mediaCheckBtn">媒体检查</button><button type="button" class="btn primary" id="startBtn">开始复刻</button></div>` +
      `</div><div class="stack"><div class="card"><h3>画面预览</h3>${artBox('媒体检查示意')}<div class="row" style="margin-top:10px"><button type="button" class="btn" id="shotsBtn">查看示例分镜</button></div></div></div></div>`
    )
  }

  function wireHypit() {
    const main = $('#icMain')
    state.sceneOwner = 'hypit'
    if (!state.shotsMeta.length) state.shotsMeta = state.sequence.map(() => ({}))
    $$('[data-refs]', main).forEach((b) => b.addEventListener('click', () => refsPanel(b.dataset.refs)))
    $('#mediaCheckBtn', main).addEventListener('click', mediaAnalysis)
    $('#startBtn', main).addEventListener('click', sceneEditor)
    $('#shotsBtn', main).addEventListener('click', sceneEditor)
  }

  function mediaAnalysis() {
    sheet({
      title: 'Hypit · 媒体检查',
      overline: 'Inspect',
      html:
        artBox('示例 · 5 秒 · 25 fps') +
        `<div class="row" style="margin:10px 0"><button type="button" class="btn small" id="detectCut">检测切点</button><button type="button" class="btn small" id="grabFrames">取帧</button><button type="button" class="btn small" id="collage">拼图</button></div>` +
        note('轨道 1 · 山脊\n轨道 2 · 落日', 'trackNote', '轨道说明') +
        `<button type="button" class="btn primary" id="svmlBtn">SVML 编译预览</button>`,
      onOpen(dlg) {
        $('#detectCut', dlg).addEventListener('click', sceneEditor)
        $('#grabFrames', dlg).addEventListener('click', () => {
          sheet({
            title: '关键帧',
            html: `<div class="shelf">${['0.00 s', '1.20 s', '3.20 s'].map((t, i) => `<button type="button" class="tile" data-frame="${i}">${artBox(t, POS[i])}<div class="meta"><b>${t}</b><small>点击预览和导出</small></div></button>`).join('')}</div>`,
            onOpen(d2) {
              $$('[data-frame]', d2).forEach((b) => b.addEventListener('click', mediaExport))
            },
          })
        })
        $('#collage', dlg).addEventListener('click', () => {
          sheet({ title: '镜头拼图', html: `<div class="pair">${artBox('01', POS[0])}${artBox('02', POS[1])}</div>` })
        })
        $('#svmlBtn', dlg).addEventListener('click', mediaExport)
      },
    })
  }

  /* ─────────────── 深度捕捉 ─────────────── */

  const depthModes = ['正常完成', '中途断网', '无可用前景轨迹', '处理失败']

  function depthStatusText(j) {
    return j.cancelled ? '已取消' : j.lost ? '连接中断 · 等待核对' : j.pending ? '正在捕捉' : j.failed ? j.scenario : '捕捉完成'
  }

  function depthProgressHtml(j) {
    return (
      `<p class="lead" style="margin:0 0 6px"><strong style="color:var(--os-color-text)">${esc(depthStatusText(j))}</strong></p>` +
      `<p class="lead" style="margin:0 0 8px">${esc(j.target)} · ${j.frames} 帧 · ${(j.frames / 30).toFixed(2)} 秒 · #${esc(j.id)}</p>` +
      `<div class="meter" style="margin-bottom:8px"><i style="width:${j.progress}%"></i></div>` +
      (j.failed ? `<p class="lead">深度复刻已停止，未改用普通复刻。请检查参考片。</p>` : '') +
      `<div class="row">` +
      (j.lost ? `<button type="button" class="btn small primary" id="queryJob">查询原任务</button>` : '') +
      (j.pending ? `<button type="button" class="btn small" id="cancelJob">取消任务</button>` : '') +
      (j.failed || j.cancelled ? `<button type="button" class="btn small" id="retryJob">调整后重试</button>` : '') +
      (!j.pending && !j.failed && !j.cancelled ? `<button type="button" class="btn small primary" id="viewTrack">查看轨迹</button>` : '') +
      `</div>`
    )
  }

  function paintDepth(j) {
    const host = $('#depthProgress') || $('#depthLive')
    if (!host) return
    host.innerHTML = `<div class="card" style="padding:12px">${depthProgressHtml(j)}</div>`
    const query = $('#queryJob', host)
    if (query)
      query.addEventListener('click', () => {
        if (!state.depthJob) return
        state.depthJob.lost = false
        tickDepth(state.depthJob)
      })
    const cancel = $('#cancelJob', host)
    if (cancel)
      cancel.addEventListener('click', () => {
        if (!state.depthJob) return
        state.depthJob.pending = false
        state.depthJob.lost = false
        state.depthJob.cancelled = true
        store.set('depth', state.depthJob)
        showDepth()
      })
    const retry = $('#retryJob', host)
    if (retry)
      retry.addEventListener('click', () => {
        closeSheet()
        const el = $('#depthScenario')
        if (el) el.focus()
      })
    const view = $('#viewTrack', host)
    if (view) view.addEventListener('click', depthView)
  }

  function tickDepth(job) {
    if (state.depthJob !== job || !job.pending) return
    job.progress += 10
    if (job.progress === 50 && job.scenario === '中途断网') job.lost = true
    if (job.progress === 100) {
      job.pending = false
      job.failed = ['无可用前景轨迹', '处理失败'].includes(job.scenario)
    }
    store.set('depth', job)
    if (job.progress === 10) showDepth()
    paintDepth(job)
    if (job.pending && !job.lost) setTimeout(() => tickDepth(job), 250)
  }

  function showDepth() {
    if (!state.depthJob) return toast('请先开始捕捉')
    sheet({ title: '深度任务 · 离线演示', overline: 'Depth', html: `<div id="depthProgress" aria-live="polite"></div>` })
    paintDepth(state.depthJob)
  }

  function depthView() {
    if (state.depthJob && (state.depthJob.pending || state.depthJob.failed || state.depthJob.cancelled)) return showDepth()
    sheet({
      title: '深度捕捉 · 示意',
      overline: 'Depth',
      html:
        `<div class="art" style="filter:grayscale(1) contrast(1.6)"><span>深度预览</span></div>` +
        `<svg viewBox="0 0 350 110" style="width:100%;height:90px;margin:8px 0" aria-hidden="true"><path d="M0 89 Q60 20 120 55T235 32T350 63" stroke="var(--tone-audio)" stroke-width="3" fill="none"/><path d="M0 69 Q70 110 140 50T350 94" stroke="var(--tone-image)" fill="none" stroke-width="2"/></svg>` +
        `<div class="row"><button type="button" class="btn" id="exportTrack">导出示例轨迹</button><button type="button" class="btn primary" id="backScenes">返回分镜</button></div>`,
      onOpen(dlg) {
        $('#exportTrack', dlg).addEventListener('click', () => {
          OS.download('轨迹示例.json', JSON.stringify({ sample: true, frames: state.depthJob ? state.depthJob.frames : 90, fps: 30, track: [[0, 89], [120, 55], [235, 32], [350, 63]] }))
        })
        $('#backScenes', dlg).addEventListener('click', backToScenes)
      },
    })
  }

  function enterDepth() {
    state.depthOrigin = { target: state.sceneOwner || 'remake' }
    closeSheet()
    if (location.hash === '#depth') render()
    else location.hash = 'depth'
  }

  function backToScenes() {
    closeSheet()
    const target = state.depthOrigin ? state.depthOrigin.target : 'remake'
    if (location.hash === '#' + target) {
      render()
      sceneEditor()
    } else location.hash = target
  }

  function startDepth() {
    const raw = $('#depthCount').value
    const frames = Number(raw)
    if (!/^\d+$/.test(String(raw).trim()) || !Number.isInteger(frames) || frames < 1 || frames > 5400) {
      $('#depthHint').textContent = '请填 1–5400 的整数，未提交'
      return
    }
    if (state.depthJob && state.depthJob.pending) return showDepth()
    state.depthJob = { frames, target: $('#depthTarget').value, scenario: $('#depthScenario').value, id: uid().slice(0, 8), pending: true, progress: 0 }
    store.set('depth', state.depthJob)
    tickDepth(state.depthJob)
  }

  function depthPage() {
    const j = state.depthJob
    return (
      head('深度捕捉', '进阶工具 / 无限画布', `<a class="btn" href="#remake">返回分镜</a>`) +
      `<div class="split"><div class="card"><h3>捕捉参数</h3>` +
      artBox('深度轨迹 · 离线样片') +
      pick('捕捉对象', ['人物动作', '空间关系'], 'depthTarget', j ? j.target : undefined) +
      input('工作时间轴 · 30 fps（1–5400 帧）', String((j && j.frames) || 90), 'depthCount', 'number') +
      pick('模拟结果', depthModes, 'depthScenario', j ? j.scenario : undefined) +
      `<p class="lead" id="depthHint" role="status">最长 3 分钟 · 不调用云端</p>` +
      `<div class="row"><button type="button" class="btn primary" id="startDepthBtn">开始捕捉</button><button type="button" class="btn" id="showDepthBtn">任务进度</button><button type="button" class="btn" id="depthViewBtn">轨迹示例</button></div>` +
      `</div><div class="stack"><div class="card"><h3>任务进度</h3><div id="depthLive">${j ? depthProgressHtml(j) : '<p class="lead" style="margin:0">尚未开始捕捉</p>'}</div></div></div></div>`
    )
  }

  function wireDepth() {
    const main = $('#icMain')
    $('#startDepthBtn', main).addEventListener('click', startDepth)
    $('#showDepthBtn', main).addEventListener('click', showDepth)
    $('#depthViewBtn', main).addEventListener('click', depthView)
    if (state.depthJob && state.depthJob.pending && !state.depthJob.lost) {
      paintDepth(state.depthJob)
      setTimeout(() => tickDepth(state.depthJob), 250)
    } else if (state.depthJob) {
      paintDepth(state.depthJob)
    }
  }

  /* ─────────────── 账号 / 模型 ─────────────── */

  function accountPage() {
    const role = OS.getUser()
    return (
      head('账号管理', '个人设置 / 无限画布', '') +
      `<div class="card" style="max-width:560px"><h3>个人账号</h3>` +
      `<p class="lead"><strong style="color:var(--os-color-text)">${role === 'admin' ? 'admin' : 'creator'}@example.test</strong><br>演示团队 · 离线体验</p>` +
      `<div class="row">${role === 'admin' ? `<a class="btn" href="workspace.html#admin">管理后台</a>` : ''}` +
      `<button type="button" class="btn" id="usageBtn">用量记录</button><button type="button" class="btn danger" id="logoutBtn">退出登录</button></div></div>`
    )
  }

  function wireAccount() {
    const main = $('#icMain')
    $('#usageBtn', main).addEventListener('click', () => sheet({ title: '用量记录', html: `<p class="lead">当前为模拟体验，没有真实消费。</p>` }))
    $('#logoutBtn', main).addEventListener('click', () => {
      OS.setUser('')
      location.href = 'workspace.html#login'
    })
  }

  function modelsPage() {
    return (
      head('模型与设置', '个人设置 / 无限画布', '') +
      `<div class="card" style="max-width:560px"><h3>工作台默认模型</h3>` +
      pick('生图', ['示例图片档案'], 'defaultImage') +
      pick('视频', ['示例视频档案'], 'defaultVideo') +
      `<button type="button" class="btn" id="moreSettings">更多模型设置</button></div>`
    )
  }

  function settingsPage() {
    const prefs = store.get('icSettings', [])
    sheet({
      title: '模型与设置',
      overline: 'Settings',
      html:
        pick('对话模型', ['百炼 · 示例档案']) +
        pick('视频生成', ['Seedance · 示例档案']) +
        pick('语音转写', ['文件转写', '实时输入'], 'stt', prefs[0]) +
        pick('语音合成', ['温暖叙述', '自然明快'], 'speech', prefs[1]) +
        `<p class="lead">离线界面演示，不连接模型或读取密钥。</p>` +
        `<button type="button" class="btn primary" id="saveSettings">完成</button>`,
      onOpen(dlg) {
        $('#saveSettings', dlg).addEventListener('click', () => {
          store.set('icSettings', [$('#stt', dlg).value, $('#speech', dlg).value])
          dlg.close()
        })
      },
    })
  }

  function wireModels() {
    $('#moreSettings').addEventListener('click', settingsPage)
  }

  /* ─────────────── ZIP 读取（仅存储模式） ─────────────── */

  async function unzipStore(file) {
    const buf = new Uint8Array(await file.arrayBuffer())
    const dv = new DataView(buf.buffer)
    let e = buf.length - 22
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--
    if (e < 0) throw new Error('归档损坏')
    const count = dv.getUint16(e + 10, true)
    let pos = dv.getUint32(e + 16, true)
    const out = new Map()
    for (let k = 0; k < count; k++) {
      if (dv.getUint32(pos, true) !== 0x02014b50) throw new Error('目录损坏')
      const method = dv.getUint16(pos + 10, true)
      const size = dv.getUint32(pos + 20, true)
      const nameLen = dv.getUint16(pos + 28, true)
      const extraLen = dv.getUint16(pos + 30, true)
      const commentLen = dv.getUint16(pos + 32, true)
      const local = dv.getUint32(pos + 42, true)
      const name = new TextDecoder().decode(buf.subarray(pos + 46, pos + 46 + nameLen))
      if (method !== 0) throw new Error('仅支持未压缩归档')
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true)
      out.set(name, buf.subarray(start, start + size))
      pos += 46 + nameLen + extraLen + commentLen
    }
    return out
  }

  /* ─────────────── 渲染 ─────────────── */

  const PAGES = {
    gallery: [galleryPage, wireGallery],
    assets: [() => collectionsPage('assets'), () => wireCollections('assets')],
    library: [() => collectionsPage('library'), () => wireCollections('library')],
    prompts: [() => collectionsPage('prompts'), () => wireCollections('prompts')],
    image: [imagePage, wireImage],
    video: [videoPage, wireVideo],
    script: [scriptPage, wireScript],
    remake: [remakePage, wireRemake],
    popost: [popostPage, wirePopost],
    flows: [flowsPage, wireFlows],
    director: [directorPage, wireDirector],
    hypit: [hypitPage, wireHypit],
    depth: [depthPage, wireDepth],
    account: [accountPage, wireAccount],
    models: [modelsPage, wireModels],
  }

  function render() {
    const id = (location.hash.slice(1) || 'gallery').split(':')[0]
    const active = IC_PAGES.find((p) => p[0] === id) ? id : 'gallery'
    OS.mountTopbar('canvas')
    view.innerHTML = `<section class="page-wrap"><div class="ic-layout"><aside class="rail" aria-label="无限画布导航">${railHtml(active)}</aside><section id="icMain"></section></div></section>`
    const main = $('#icMain')
    const [build, wire] = PAGES[active] || PAGES.gallery
    main.innerHTML = build()
    wire()
    $$('.rail [data-go]', view).forEach((b) =>
      b.addEventListener('click', () => {
        location.hash = b.dataset.go
        if (location.hash === '#' + b.dataset.go) render()
      }),
    )
  }

  window.addEventListener('hashchange', () => {
    closeSheet()
    render()
  })
  render()
})()
