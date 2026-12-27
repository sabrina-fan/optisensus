CyStudio.reference = (function () {
  'use strict'
  const { sheet, filePick, input, $, report, $$, esc, waves, pick, toast, note } = OS
  const { state } = CyStudio

  function referencePanel() {
    let frames = []
    let images = []
    sheet({
      title: '参考片研究',
      overline: 'Reference',
      html:
        filePick('上传参考片', 'video/*') +
        `<video id="refVideo" hidden controls muted style="width:100%;max-height:200px;border-radius:10px;margin-bottom:8px"></video>` +
        `<small id="refLength" style="color:var(--os-color-text-muted)">示例片长 5 秒</small>` +
        `<div class="pair">${input('开始时间', '0', 'refFrom', 'number')}${input('结束时间', '5', 'refTo', 'number')}</div>` +
        `<div class="row"><button type="button" class="btn primary" id="analyzeRef">分析示例区间</button><button type="button" class="btn" id="toStyles">风格图鉴</button></div>`,
      onOpen(dlg) {
        const video = $('#refVideo', dlg)
        const file = $('input[type="file"]', dlg)
        file.addEventListener('change', () => {
          const f = file.files[0]
          if (!f) return
          video.hidden = false
          video.src = URL.createObjectURL(f)
          video.onloadedmetadata = () => {
            $('#refLength', dlg).textContent = f.name + ' · ' + video.duration.toFixed(3) + ' 秒'
            $('#refFrom', dlg).value = 0
            $('#refTo', dlg).value = String(Math.floor(video.duration * 1000) / 1000)
          }
        })
        $('#toStyles', dlg).addEventListener('click', CyStudio.media.stylesPanel)
        $('#analyzeRef', dlg).addEventListener('click', async () => {
          const x = Number($('#refFrom', dlg).value)
          const y = Number($('#refTo', dlg).value)
          const duration = video.src && video.duration ? video.duration : 5
          if (!(x >= 0 && y - x >= 0.5 && y <= duration)) return report('请选择片长内至少 0.5 秒的区间')
          frames = Array.from({ length: 4 }, (_, i) => Math.round(1000 * (x + ((y - x) * i) / 4)))
          images = []
          if (video.src && video.duration) {
            const c = referenceCanvas(video)
            for (const ms of frames) {
              await new Promise((res) => {
                video.onseeked = res
                video.currentTime = ms / 1000
                setTimeout(res, 600)
              })
              c.getContext('2d').drawImage(video, 0, 0, c.width, c.height)
              images.push(c.toDataURL('image/jpeg', 0.88))
            }
          } else {
            images = frames.map(() => OS.art)
          }
          openProposal(video, x, y, frames, images)
        })
      },
    })
  }

  function referenceCanvas(video) {
    const c = document.createElement('canvas')
    const scale = Math.min(1, 640 / Math.max(video.videoWidth || 640, video.videoHeight || 360))
    c.width = Math.max(1, Math.round((video.videoWidth || 640) * scale))
    c.height = Math.max(1, Math.round((video.videoHeight || 360) * scale))
    return c
  }

  function openProposal(video, x, y, frames, images) {
    state.proposal = { frames, images, selected: [] }
    sheet({
      title: '风格提案',
      overline: 'Proposal',
      html:
        `<p class="lead">${video.src ? '本地参考片' : '示例'} · ${x} – ${y} 秒 · 请选择三张不同关键帧</p>` +
        `<div class="shelf" id="propShelf">${images.map((src, i) => `<button type="button" class="tile" data-frame="${i}" aria-pressed="false"><img class="art" src="${src}" alt="参考帧 ${i + 1}" style="object-fit:cover"><div class="meta"><b>${frames[i]} ms</b><small>关键帧 ${i + 1}</small></div></button>`).join('')}</div>` +
        `<p class="lead" id="approvedCount" style="margin-top:8px">已选 0 / 3</p>` +
        `<button type="button" class="btn primary" id="useProposal">采用提案</button>`,
      onOpen(d2) {
        const sel = state.proposal.selected
        $$('[data-frame]', d2).forEach((b) =>
          b.addEventListener('click', () => {
            const i = Number(b.dataset.frame)
            if (sel.includes(i)) sel.splice(sel.indexOf(i), 1)
            else if (sel.length < 3) sel.push(i)
            $$('[data-frame]', d2).forEach((el) => el.setAttribute('aria-pressed', String(sel.includes(Number(el.dataset.frame)))))
            $('#approvedCount', d2).textContent = '已选 ' + sel.length + ' / 3'
          }),
        )
        $('#useProposal', d2).addEventListener('click', () => {
          if (sel.length !== 3) return report('需要三张关键帧')
          Object.assign(CyStudio.code.codeJob(), state.proposal)
          CyStudio.code.codeJob().step = 1
          d2.close()
          if (location.hash === '#cy-1') CyStudio.render()
          else location.hash = 'cy-1'
        })
      },
    })
  }

  function matches(files) {
    const unique = [...new Map(files.map((f) => [f.name, f])).values()]
    const texts = unique.filter((f) => /\.(txt|md|docx)$/i.test(f.name))
    const base = (f) => f.name.replace(/\.\w+$/, '')
    const number = (f) => (base(f).match(/\d+/) || [])[0]
    return unique
      .filter((f) => !texts.includes(f))
      .slice(0, 30)
      .map((f) => {
        let candidates = texts.filter((t) => base(t) === base(f))
        if (!candidates.length && number(f)) candidates = texts.filter((t) => number(t) === number(f))
        return { file: f, options: texts, copy: candidates.length === 1 ? candidates[0].name : candidates.length ? '需手动确认' : '不使用文案' }
      })
  }

  function pairing(isBook) {
    sheet({
      title: isBook ? '配音与原稿' : '口播与文案配对',
      overline: 'Pairing',
      html:
        filePick('多选媒体和文案', (isBook ? 'audio/*' : 'video/*') + ',.txt,.md,.docx', 'multiple') +
        `<p class="lead">同名优先，按编号匹配。重复文件跳过，最多 30 条。</p>` +
        `<div id="matches"></div>` +
        `<button type="button" class="btn primary" id="confirmPair">确认配对</button>`,
      onOpen(dlg) {
        const inp = $('input[type="file"]', dlg)
        let rows = isBook ? state.batchFiles : state.pairings
        const view_ = () => {
          $('#matches', dlg).innerHTML = rows
            .map(
              (v, i) =>
                `<label class="field"><span>${esc(v.file.name)}</span><select data-pair="${i}">${['需手动确认', '不使用文案', ...v.options.map((t) => t.name)].map((o) => `<option${o === v.copy ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`,
            )
            .join('')
        }
        view_()
        inp.addEventListener('change', () => {
          rows = matches([...inp.files])
          view_()
        })
        $('#confirmPair', dlg).addEventListener('click', () => {
          const next = rows.map((v, i) => ({ ...v, copy: $(`[data-pair="${i}"]`, dlg).value }))
          if (!next.length || next.some((v) => v.copy === '需手动确认')) return report('请补全配对')
          if (isBook) state.batchFiles = next
          else {
            state.pairings = next
            state.codeIndex = 0
          }
          dlg.close()
          if (isBook) CyStudio.render()
          else CyStudio.code.code()
        })
      },
    })
  }

  function silence() {
    sheet({
      title: '缩短停顿',
      overline: 'Silence',
      html: waves() + input('标记超过（秒）', '0.8', 'silA', 'number') + input('保留停顿（秒）', '0.3', 'silB', 'number') + pick('处理范围', ['仅长气口', '全片'], 'silRange') + `<button type="button" class="btn primary" id="applySil">预览调整</button>`,
      onOpen(dlg) {
        $('#applySil', dlg).addEventListener('click', () => {
          dlg.close()
          toast('已更新预览')
        })
      },
    })
  }

  function proofread() {
    const t = $('#bookCopy')
    const value = t ? t.value : CyStudio.books.bookData().text
    sheet({
      title: '原稿校对',
      overline: 'Proofread',
      html: note(value, 'copyedit', '原稿校对') + `<button type="button" class="btn primary" id="applyProof">应用修改</button>`,
      onOpen(dlg) {
        $('#applyProof', dlg).addEventListener('click', () => {
          const el = $('#bookCopy')
          if (el) el.value = $('#copyedit', dlg).value
          CyStudio.books.saveBook()
          dlg.close()
        })
      },
    })
  }

  function importCopy() {
    sheet({
      title: '导入文案',
      overline: 'Import',
      html: filePick('原稿', '.docx,.txt,.md') + `<button type="button" class="btn primary" id="loadCopy">读取原稿</button>`,
      onOpen(dlg) {
        $('#loadCopy', dlg).addEventListener('click', async () => {
          try {
            const f = $('input[type="file"]', dlg).files[0]
            const text = await manuscript(f)
            const el = $('#bookCopy')
            if (el) el.value = text
            CyStudio.books.saveBook()
            dlg.close()
          } catch (e) {
            report(e.message)
          }
        })
      },
    })
  }

  async function manuscript(file) {
    if (!file) throw new Error('请选择原稿')
    if (file.size > 10485760) throw new Error('离线原稿不能超过 10 MB')
    let text = ''
    if (/\.docx$/i.test(file.name)) {
      const pack = await unzipStore(file)
      const xml = pack.get('word/document.xml')
      if (!xml) throw new Error('文档内容缺失')
      const d = new DOMParser().parseFromString(new TextDecoder().decode(xml), 'application/xml')
      text = [...d.getElementsByTagNameNS('*', 'p')].map((p) => p.textContent).join('\n')
    } else text = await file.text()
    if (!text.trim() || text.length > 100000) throw new Error('原稿为空或过长')
    return text
  }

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

  return { pairing, referencePanel, proofread, matches, importCopy, silence }
})()
