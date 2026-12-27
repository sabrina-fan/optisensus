;(function () {
  'use strict'
  const { $, $$, esc, toast, sheet, pick, input, checkBox, artBox, filePick } = OS
  const { state, POS, uid, filmDefaults, tempFiles, head, pages } = icWorkbench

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
            icWorkbench.film.markFilm()
          }),
        )
        state.sequence.forEach((_, i) => wireShot(dlg, i))
        wireShotActions(dlg)
        wireSceneTools(dlg)
      },
    })
  }

  function wireSceneTools(dlg) {
    $('#remakeSoundBtn', dlg).addEventListener('click', remakeSound)
    const exp = $('#exportFilmBtn', dlg)
    if (exp) exp.addEventListener('click', icWorkbench.film.exportFilm)
    const toPop = $('#toPopostBtn', dlg)
    if (toPop)
      toPop.addEventListener('click', () => {
        icWorkbench.film.setFilm({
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
      icWorkbench.film.markFilm()
      sceneEditor()
    })
    $('#toDepthBtn', dlg).addEventListener('click', icWorkbench.enterDepth)
    $('#previewExportBtn', dlg).addEventListener('click', mediaExport)
  }

  function wireShot(dlg, i) {
    const m = state.shotsMeta[i]
    $('#shotHead' + i, dlg).addEventListener('input', (e) => {
      m.heading = e.target.value
      icWorkbench.film.markFilm()
    })
    $('#shotVoice' + i, dlg).addEventListener('input', (e) => {
      m.narration = e.target.value
      icWorkbench.film.markFilm()
    })
    $('#duration' + i, dlg).addEventListener('input', (e) => {
      m.seconds = e.target.value
      icWorkbench.film.markFilm()
    })
    $('#ok' + i, dlg).addEventListener('change', (e) => {
      m.ok = e.target.checked
      icWorkbench.film.markFilm()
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
        icWorkbench.film.markFilm()
      }),
    )
  }

  function wireShotActions(dlg) {
    $$('[data-shot-del]', dlg).forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.shotDel)
        state.sequence.splice(i, 1)
        state.shotsMeta.splice(i, 1)
        icWorkbench.film.markFilm()
        sceneEditor()
      }),
    )
    $$('[data-shot-split]', dlg).forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.shotSplit)
        state.sequence.splice(i + 1, 0, '新镜头')
        state.shotsMeta.splice(i + 1, 0, {})
        icWorkbench.film.markFilm()
        sceneEditor()
      }),
    )
    $$('[data-shot-merge]', dlg).forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.shotMerge)
        state.sequence[i - 1] += ' ' + state.sequence.splice(i, 1)[0]
        state.shotsMeta.splice(i, 1)
        icWorkbench.film.markFilm()
        sceneEditor()
      }),
    )
  }

  function mixLanes({ origin, level, separate, dub, voice, recorded, align }) {
    const lanes = []
    if (origin && level) lanes.push(separate ? '背景轨 · 已移除原人声（示意）' : dub ? '原版混音 · 人声段 3.5% / 其余 75%' : '原片混音')
    if (voice) lanes.push(recorded ? '本镜实录 · 保持原速' : align ? '自动旁白 · 跟随原片' : '自动旁白 · 跟随分镜')
    return lanes
  }

  function mixDiagram(lanes, { separate, align, dub, level }) {
    const tools = [separate ? '人声分离' : '', (align || (dub && level && !separate)) ? '端点检测' : ''].filter(Boolean)
    return (
      `<div class="card"><h3>混音预览</h3>` +
      lanes.map((s) => `<p class="lead" style="margin:4px 0;padding:6px 9px;border-radius:8px;background:var(--os-color-surface-muted)">${s}</p>`).join('') +
      `<small style="color:var(--os-color-text-subtle)">${lanes.length ? '离线模拟 · ' + (tools.join(' + ') || '无需云端分析') : '静音 · 无音轨'}</small></div>`
    )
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
        const refresh = () => refreshMix(dlg)
        $$('input,select', dlg).forEach((el) => el.addEventListener('input', refresh))
        refresh()
        $('#backToScenes', dlg).addEventListener('click', sceneEditor)
        $('#applySound', dlg).addEventListener('click', () => {
          Object.assign(state.remakePrefs, refresh())
          icWorkbench.film.markFilm()
          sceneEditor()
        })
      },
    })
  }

  function refreshMix(dlg) {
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
    const mix = { origin, level, separate, dub, voice, recorded, align }
    $('#mixDiagram', dlg).innerHTML = mixDiagram(mixLanes(mix), mix)
    return { mode, source: $('#dubSource', dlg).value, level, align: $('#dubAlign', dlg).checked, separate: $('#separateVoice', dlg).checked, sound: origin }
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
              $$('[data-page]', d2).forEach((b) => b.addEventListener('click', () => icWorkbench.creation.downloadStill('PNG', Number(b.dataset.page))))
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
    $('#toDepth', main).addEventListener('click', icWorkbench.enterDepth)
    $('#soundBtn', main).addEventListener('click', remakeSound)
    $('#analyzeBtn', main).addEventListener('click', sceneEditor)
    $('#shotsBtn', main).addEventListener('click', sceneEditor)
  }

  Object.assign(pages, {
    remake: [remakePage, wireRemake],
  })

  icWorkbench.scenes = { sceneEditor, soundPlan, mediaExport }
})()
