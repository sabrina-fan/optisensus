CyStudio.media = (function () {
  'use strict'
  const { sheet, filePick, pick, $, esc, $$, report, toast, artBox, checkBox, input, closeSheet, waves } = OS
  const { state, tempFiles, trackNo, editState, POS, keepEditData } = CyStudio

  /* ─────────────── 本地素材 / 自动选镜 ─────────────── */

  function localMedia() {
    sheet({
      title: '本地素材库',
      overline: 'Local',
      html:
        filePick('选择文件', 'video/*,image/*', 'multiple') +
        `<div class="row" style="margin-bottom:10px"><label class="btn small" style="position:relative;overflow:hidden">连接文件夹<input type="file" id="folderPick" webkitdirectory multiple style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>${pick('分类', ['全部', '开场', '翻书', '内页', '远景'], 'libraryGroup')}</div>` +
        `<div id="localList" class="row"></div>`,
      onOpen(dlg) {
        const host = $('#localList', dlg)
        const group = $('#libraryGroup', dlg)
        const show = () => {
          host.innerHTML =
            state.localShots
              .map((x, i) => (group.value === '全部' || (x.category || x.name) === group.value ? `<button type="button" class="btn small" data-use-local="${i}">${esc(x.name)}${x.error ? ' · 无法读取' : ''}</button>` : ''))
              .join('') || '<p class="lead">暂无素材</p>'
          $$('[data-use-local]', host).forEach((b) => b.addEventListener('click', () => useLocal(Number(b.dataset.useLocal))))
        }
        group.addEventListener('change', show)
        $('input[type="file"]', dlg).addEventListener('change', (e) => {
          const category = group.value
          for (const f of Array.from(e.target.files || [])) {
            if (!/^(video|image)\//.test(f.type)) continue
            const m = { name: f.name, category, src: URL.createObjectURL(f), image: f.type.startsWith('image/') }
            tempFiles.set(m.src, f)
            state.localShots.push(m)
            if (!m.image) {
              const v = document.createElement('video')
              v.preload = 'metadata'
              v.onloadedmetadata = () => {
                m.duration = v.duration
                show()
              }
              v.onerror = () => {
                m.error = true
                show()
              }
              v.src = m.src
            }
          }
          e.target.value = ''
          show()
        })
        const folder = $('#folderPick', dlg)
        if (folder)
          folder.addEventListener('change', (e) => {
            for (const f of Array.from(e.target.files || [])) {
              if (!/^(video|image)\//.test(f.type) || (f.webkitRelativePath || f.name).split('/').some((n) => n.startsWith('.'))) continue
              const m = { name: f.name, category: '全部', src: URL.createObjectURL(f), image: f.type.startsWith('image/') }
              tempFiles.set(m.src, f)
              state.localShots.push(m)
            }
            show()
          })
        show()
      },
    })
  }

  function allowedShot(m) {
    return !m.skip && !m.error && !m.pending && (!m.duration || m.duration >= 1.8)
  }

  function useLocal(i) {
    const j = trackNo()
    const m = state.localShots[i]
    if (!allowedShot(m)) return report('素材已排除、时长不足或不可读取')
    m.used = true
    CyStudio.desk.setTrack(j, { ...editState().tracks[j], src: m.src, name: m.name, image: m.image, start: 0 })
    toast('已选择 ' + m.name)
  }

  function selectShots(usage) {
    sheet({
      title: '自动选镜',
      overline: 'Auto',
      html:
        pick('用途', ['开场', '翻书', '内页', '远景'], 'usage', usage || '开场') +
        `<p class="lead">仅匹配当前工程及通用素材 · 优先使用未占用镜头</p>` +
        state.localShots
          .map(
            (m, i) =>
              `<div class="table-row" style="margin-bottom:6px"><div class="cell"><b>${esc(m.name)}</b><small>${m.error ? '无法读取' : m.skip ? '排除' : !allowedShot(m) ? '时长不足' : m.used ? '占用中' : '可用'}</small></div>` +
              `<button type="button" class="btn small" data-skip="${i}">${m.skip ? '重新纳入' : '排除'}</button>` +
              (m.used ? `<button type="button" class="btn small" data-release="${i}">释放</button>` : '') +
              `</div>`,
          )
          .join('') +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn primary" id="matchShot">应用选镜</button></div>`,
      onOpen(dlg) {
        $$('[data-skip]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const m = state.localShots[Number(b.dataset.skip)]
            m.skip = !m.skip
            selectShots($('#usage', dlg).value)
          }),
        )
        $$('[data-release]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            state.localShots[Number(b.dataset.release)].used = false
            selectShots($('#usage', dlg).value)
          }),
        )
        $('#matchShot', dlg).addEventListener('click', matchShot)
      },
    })
  }

  function matchShot() {
    const allowed = state.localShots.filter(allowedShot)
    const ready = allowed.filter((m) => !m.used)
    const pool = ready.length ? ready : allowed
    const order = [...new Set([$('#usage').value, '翻书', '内页', '开场', '远景'])]
    const m = order.map((k) => pool.find((v) => (v.category || v.name) === k)).find(Boolean) || pool[0]
    if (!m) return report('没有可用素材，请检查文件、时长与排除状态')
    useLocal(state.localShots.indexOf(m))
    toast('已选择 ' + m.name)
  }

  /* ─────────────── 风格图鉴 / 参考片 / 配对 / 校对 / 配乐 ─────────────── */

  function styleOwner() {
    return $('#codeText') ? CyStudio.code.codeJob() : CyStudio.books.bookData()
  }

  function stylesPanel() {
    const owner = styleOwner()
    sheet({
      title: '风格图鉴',
      overline: 'Styles',
      html:
        `<label class="field"><span class="sr-only">搜索我的风格</span><input type="search" id="findStyle" placeholder="搜索我的风格" aria-label="搜索我的风格"></label>` +
        `<div class="shelf" id="styleShelf">${state.styles.map((name, i) => `<button type="button" class="tile" data-style="${i}">${artBox('', POS[i % POS.length])}<div class="meta"><b>${esc(name)}</b><small>${owner.styles.includes(name) ? '已选' : '点击选择'}</small></div></button>`).join('')}</div>` +
        `<div style="margin:10px 0">${checkBox('批量轮换多款风格', 'cycleStyle')}</div>` +
        filePick('绑定参考片', 'video/*') +
        input('模板名称', '', 'styleName') +
        `<div class="row" style="margin-bottom:10px"><button type="button" class="btn small" id="saveStyle">保存为模板</button><button type="button" class="btn small" id="reuseLayout">沿用历史版式</button><button type="button" class="btn small" id="pickFinished">从历史成片选择</button></div>` +
        `<small id="chosenStyles" style="color:var(--os-color-text-muted)">${esc(owner.styles.join(' → '))}</small>`,
      onOpen(dlg) {
        $('#findStyle', dlg).addEventListener('input', (e) => {
          $$('[data-style]', dlg).forEach((el) => (el.hidden = !el.textContent.includes(e.target.value)))
        })
        $$('[data-style]', dlg).forEach((b) => b.addEventListener('click', () => chooseStyle(Number(b.dataset.style))))
        $('#saveStyle', dlg).addEventListener('click', () => {
          const n = $('#styleName', dlg).value.trim()
          if (n) {
            state.styles.push(n)
            keepEditData()
            stylesPanel()
          } else $('#styleName', dlg).focus()
        })
        $('#reuseLayout', dlg).addEventListener('click', reuseLayout)
        $('#pickFinished', dlg).addEventListener('click', () => CyStudio.history.historyPanel(true))
      },
    })
  }

  function chooseStyle(i) {
    const b = styleOwner()
    const name = state.styles[i]
    const file = $('#osSheet input[type="file"]')?.files[0]
    if (file) b.reference = file.name
    const cycle = $('#cycleStyle')
    if (cycle && cycle.checked) {
      b.styles = b.styles.includes(name) ? b.styles.filter((n) => n !== name) : [...b.styles, name]
      const chosen = $('#chosenStyles')
      if (chosen) chosen.textContent = b.styles.join(' → ')
    } else {
      b.styles = [name]
      closeSheet()
    }
    const choice = $('#styleChoice')
    if (choice) choice.textContent = b.styles.join(' → ')
    if ($('#codeText')) {
      b.step = 0
      CyStudio.code.code()
    } else CyStudio.books.saveBook()
  }

  function reuseLayout() {
    const b = styleOwner()
    b.reuse = true
    b.styles = [b.lastStyle || state.styles[0]]
    closeSheet()
    if ($('#codeText')) {
      b.step = 0
      CyStudio.code.code()
    } else {
      CyStudio.books.saveBook()
      CyStudio.render()
    }
  }

  function insertShot() {
    const b = CyStudio.books.bookData()
    sheet({
      title: '添加截图',
      overline: 'Stills',
      html:
        filePick('图片', 'image/*') +
        input('出现时间（秒）', '0.75', 'stamp', 'number') +
        `<button type="button" class="btn primary" id="insertStill">插入截图</button>` +
        `<div style="margin-top:10px">${b.marks.map((m, i) => `<div class="table-row" style="margin-bottom:6px"><div class="cell"><b>${esc(m.name)}</b><small>${m.time} 秒 · 第 ${Math.ceil(m.time * 30)} 帧</small></div><button type="button" class="btn small" data-rm-mark="${i}">移除</button></div>`).join('')}</div>`,
      onOpen(dlg) {
        $('#insertStill', dlg).addEventListener('click', () => {
          const file = $('input[type="file"]', dlg).files[0]
          const time = Number($('#stamp', dlg).value)
          if (!file || !file.type.startsWith('image/') || !(time >= 0 && Number.isFinite(time))) return report('请选择图片并核对时间')
          b.marks.push({ name: file.name, time, bytes: file.size, src: URL.createObjectURL(file) })
          CyStudio.books.saveBook()
          insertShot()
        })
        $$('[data-rm-mark]', dlg).forEach((btn) =>
          btn.addEventListener('click', () => {
            b.marks.splice(Number(btn.dataset.rmMark), 1)
            CyStudio.books.saveBook()
            insertShot()
          }),
        )
      },
    })
  }

  function soundMix() {
    const b = CyStudio.books.bookData()
    const m = b.mix || {}
    sheet({
      title: '动作音效与配乐',
      overline: 'Sound',
      html:
        pick('音效', ['自然', '轻柔', '关闭'], 'fx', m.fx) +
        pick('背景音乐', ['关闭', '从素材库选择', '本地音乐'], 'music', m.music) +
        filePick('选择配乐', 'audio/*') +
        `<label class="field"><span>音量 <output id="mixVol">${Number(m.volume ?? 60)}%</output></span><input type="range" id="volume" min="0" max="100" value="${Number(m.volume ?? 60)}" aria-label="音量"></label>` +
        waves() +
        `<button type="button" class="btn primary" id="applyMix">应用</button>`,
      onOpen(dlg) {
        $('#volume', dlg).addEventListener('input', (e) => {
          $('#mixVol', dlg).textContent = e.target.value + '%'
          OS.syncRange(e.target)
        })
        OS.syncRange($('#volume', dlg))
        $('#applyMix', dlg).addEventListener('click', () => {
          b.mix = { fx: $('#fx', dlg).value, music: $('#music', dlg).value, volume: $('#volume', dlg).value, file: $('input[type="file"]', dlg).files[0]?.name || b.mix?.file }
          CyStudio.books.saveBook()
          dlg.close()
        })
      },
    })
  }

  return { localMedia, stylesPanel, soundMix, selectShots, insertShot }
})()
