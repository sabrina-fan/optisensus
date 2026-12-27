;(function () {
  'use strict'
  const { $, $$, esc, store, toast, sheet, closeSheet, report, pick, input, note, artBox, filePick } = OS
  const { state, uid, filmDefaults, tempFiles, head, unzipStore, render, pages } = icWorkbench

  /* ─────────────── Popost ─────────────── */

  let currentFilm = null

  function markFilm() {
    if (state.sceneOwner === 'popost' && currentFilm) {
      currentFilm.changed = true
      rememberFilm()
    }
  }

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
    $('#editScenes', main).addEventListener('click', icWorkbench.scenes.sceneEditor)
    $('#exportFilm', main).addEventListener('click', exportFilm)
    $('#shotsBtn', main).addEventListener('click', icWorkbench.scenes.sceneEditor)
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
    icWorkbench.scenes.sceneEditor()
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

  function sceneAssets(m, i, entries) {
    const file = {}
    for (const key of ['visual', 'voice']) {
      const blob = tempFiles.get(m[key + 'Src'])
      if (m[key] && blob) {
        const ext = (m[key].split('.').pop() || 'bin').toLowerCase()
        file[key] = key + '-' + i + '.' + ext
        entries.push([`assets/${file[key]}`, blob])
      }
    }
    return file
  }

  async function exportFilm() {
    const p = currentFilm
    if (!p.lines.length) return toast('请先添加分镜')
    const entries = []
    const scenes = []
    for (const [i, line] of p.lines.entries()) {
      const m = p.meta[i] || {}
      const file = sceneAssets(m, i, entries)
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

  function importedSettings(d) {
    return { mode: d.format === 'carousel' ? '多页图文' : d.remake ? '视频复刻' : '动效视频', ratio: d.ratio || '16:9', layout: String(d.style || '纸上杂志'), dub: d.voice === false || d.voice === '关闭' ? '关闭' : '系统语音' }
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
              settings: importedSettings(d),
              lines,
              meta,
              prefs: { depth: !!d.depth, ...icWorkbench.scenes.soundPlan(d) },
              changed: true,
            })
          } catch {
            report('导入失败，当前工程未改变。请检查文件格式与内容。')
          }
        })
      },
    })
  }

  Object.assign(pages, {
    popost: [popostPage, wirePopost],
  })

  icWorkbench.film = { markFilm, setFilm, exportFilm }
})()
