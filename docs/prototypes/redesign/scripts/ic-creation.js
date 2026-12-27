;(function () {
  'use strict'
  const { $, $$, esc, ico, store, toast, sheet, pick, input, note, checkBox, artBox, filePick } = OS
  const { state, POS, head, pages } = icWorkbench

  const icRefs = new Map()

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
    $('#shotsBtn', main).addEventListener('click', icWorkbench.scenes.sceneEditor)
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
    $('#shotsBtn', main).addEventListener('click', icWorkbench.scenes.sceneEditor)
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

  function scriptNode(i, j, name, text, id) {
    return {
      id: id + j,
      kind: j === 2 ? 'video' : 'text',
      name: `${i + 1} ${name}`,
      text,
      x: j * 395,
      y: i * 302,
    }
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
      const texts = [text, shot, autoRender ? '模拟生成完成 · ' + shot : '']
      for (const [j, name] of names.entries()) {
        nodes.push(scriptNode(i, j, name, texts[j], id))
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
    $('#shotsBtn').addEventListener('click', icWorkbench.scenes.sceneEditor)
  }

  Object.assign(pages, {
    image: [imagePage, wireImage],
    video: [videoPage, wireVideo],
    script: [scriptPage, wireScript],
  })

  icWorkbench.creation = { refsHtml, refsPanel, downloadStill }
})()
