CyStudio.history = (function () {
  'use strict'
  const { $, toast, sheet, artBox, pick, esc, $$, note, report, closeSheet } = OS
  const { editState, state, snapshot, keepEditData, openCut, clone, swapCut } = CyStudio

  function rememberCut() {
    const e = editState()
    if (e.baseVersion != null && e.baseVersion !== state.cutVersion) return cutConflict(e)
    delete e.baseVersion
    delete e.beforeDraft
    const text = $('#cutText')
    if (text) e.caption = text.value
    e.versions.push(snapshot(e, ++state.cutVersion))
    keepEditData()
    toast('保存成功 · 版本 ' + state.cutVersion)
  }

  function cutExportReady() {
    const e = editState()
    if (e.baseVersion != null && e.baseVersion !== state.cutVersion) {
      cutConflict(e)
      return false
    }
    const latest = e.versions.find((v) => v.v === state.cutVersion)
    if (!latest || e.caption !== latest.caption || JSON.stringify(e.tracks) !== JSON.stringify(latest.tracks)) {
      sheet({
        title: '请先保存工程',
        html: `<p class="lead">未保存的修改不能作为已保存版本导出。</p><div class="row"><button type="button" class="btn" id="keepEdit">继续编辑</button><button type="button" class="btn primary" id="saveExport">保存并导出</button></div>`,
        onOpen(dlg) {
          $('#keepEdit', dlg).addEventListener('click', () => dlg.close())
          $('#saveExport', dlg).addEventListener('click', () => {
            rememberCut()
            deliver()
          })
        },
      })
      return false
    }
    return true
  }

  function deliver() {
    if (!cutExportReady()) return
    const caption = $('#cutText') ? $('#cutText').value : '风吹过山脊'
    sheet({
      title: '成片、字幕与工程交接',
      overline: 'Export',
      html:
        artBox('本地样片 · 无原声') +
        pick('成片规格', ['1080p', '720p'], 'exportSpec') +
        `<div class="row" style="margin-top:12px">` +
        `<button type="button" class="btn" id="exportSrt">导出字幕</button>` +
        `<button type="button" class="btn" id="recordBtn">下载示例视频</button>` +
        `<button type="button" class="btn" id="projectZip">工程 ZIP</button>` +
        `<button type="button" class="btn" id="projectJson">工程草稿</button>` +
        `<button type="button" class="btn primary" id="handoff">交接至工程</button>` +
        `</div>`,
      onOpen(dlg) {
        $('#exportSrt', dlg).addEventListener('click', () => {
          OS.download('字幕.srt', '1\n00:00:00,000 --> 00:00:05,000\n' + caption, 'text/plain')
          toast('已导出字幕')
        })
        $('#recordBtn', dlg).addEventListener('click', (ev) => OS.recordDemo(ev.currentTarget))
        $('#projectZip', dlg).addEventListener('click', exportProject)
        $('#projectJson', dlg).addEventListener('click', () => {
          OS.download('工程.json', JSON.stringify({ cut: state.cut, cutVersion: state.cutVersion, annotations: state.annotations, caption }))
          toast('已导出工程草稿')
        })
        $('#handoff', dlg).addEventListener('click', () => {
          dlg.close()
          openCut(state.cut)
        })
      },
    })
  }

  function exportProject() {
    if (!cutExportReady()) return
    const e = editState()
    const data = { cutVersion: state.cutVersion, caption: e.caption, tracks: e.tracks, annotations: state.annotations, versions: e.versions, book: state.cut ? CyStudio.books.bookData() : null }
    const blob = OS.zipStore([
      ['工程.json', JSON.stringify(data)],
      ['字幕.srt', '1\n00:00:00,000 --> 00:00:05,000\n' + e.caption],
    ])
    OS.download('工程-V' + state.cutVersion + '.zip', blob, 'application/zip')
    toast('已导出工程 ZIP')
  }

  function cutConflict(e) {
    const latest = e.versions.find((x) => x.v === state.cutVersion)
    sheet({
      title: '版本冲突',
      overline: 'Conflict',
      html:
        `<div class="card"><h3>当前草稿 · V${e.baseVersion}</h3><p class="lead">${esc(e.caption)}</p></div>` +
        `<div class="card" style="margin-top:10px"><h3>最新保存 · V${state.cutVersion}</h3><p class="lead">${esc(latest ? latest.caption : '')}</p></div>` +
        `<p class="lead">旧修订无法覆盖新版。可下载草稿，或放弃当前修改并回到最新版本。</p>` +
        `<div class="row"><button type="button" class="btn" id="keepDraft">保留草稿</button><button type="button" class="btn" id="downloadDraft">下载草稿</button><button type="button" class="btn primary" id="loadLatest">载入最新版本</button></div>`,
      onOpen(dlg) {
        $('#keepDraft', dlg).addEventListener('click', () => dlg.close())
        $('#downloadDraft', dlg).addEventListener('click', () => OS.download('本地草稿.json', JSON.stringify(snapshot(e, e.baseVersion))))
        $('#loadLatest', dlg).addEventListener('click', () => {
          Object.assign(e, clone({ caption: latest.caption, tracks: latest.tracks }))
          delete e.beforeDraft
          delete e.baseVersion
          dlg.close()
          keepEditData()
          CyStudio.render()
        })
      },
    })
  }

  function historyPanel(finished) {
    if (!state.currentKey) swapCut()
    const e = editState()
    sheet({
      title: finished ? '历史成片' : '历史任务',
      overline: 'History',
      html:
        (e.removed ? '<p class="lead">暂无活动成片</p>' : artBox((state.cut ? state.bookTitle : '沙丘之上') + ' · 第 ' + state.cutVersion + ' 版')) +
        `<div class="row" style="margin:10px 0"><span class="tag">${e.paused ? '已暂停' : '可编辑'}</span><span class="grow"></span>` +
        `<button type="button" class="btn small" id="resumeEdit">恢复编辑</button>` +
        `<button type="button" class="btn small" id="openVersions">版本历史</button>` +
        `<button type="button" class="btn small" id="togglePause">${e.paused ? '继续任务' : '暂停续作'}</button>` +
        `<button type="button" class="btn small" id="moveRemoved">移入已删除</button></div>` +
        `<button type="button" class="btn small" id="openRemoved">已删除</button>`,
      onOpen(dlg) {
        $('#resumeEdit', dlg).addEventListener('click', () => {
          e.paused = false
          keepEditData()
          dlg.close()
          if (location.hash === '#cy-edit') CyStudio.render()
          else location.hash = 'cy-edit'
        })
        $('#openVersions', dlg).addEventListener('click', versions)
        $('#togglePause', dlg).addEventListener('click', () => {
          e.paused = !e.paused
          keepEditData()
          historyPanel(finished)
        })
        $('#moveRemoved', dlg).addEventListener('click', () => confirmRemoval(e, finished))
        $('#openRemoved', dlg).addEventListener('click', () => removedPanel(e, finished))
      },
    })
  }

  function confirmRemoval(e, finished) {
    sheet({
      title: '移入已删除',
      html: `<p class="lead">移入后可在保留期内恢复。</p><div class="row"><button type="button" class="btn" id="cancelRemove">取消</button><button type="button" class="btn danger" id="confirmRemove">确认删除</button></div>`,
      onOpen(d2) {
        $('#cancelRemove', d2).addEventListener('click', () => historyPanel(finished))
        $('#confirmRemove', d2).addEventListener('click', () => {
          e.removed = true
          keepEditData()
          historyPanel(finished)
        })
      },
    })
  }

  function removedPanel(e, finished) {
    sheet({
      title: '已删除',
      html:
        `<p class="lead">已删除成片保留 60 天，可在保留期内恢复。原型仅演示恢复流程。</p>` +
        (e.removed
          ? artBox('已删除 · 版本 ' + state.cutVersion) + `<div class="row" style="margin-top:10px"><button type="button" class="btn primary" id="restoreRemoved">恢复</button></div>`
          : '<p class="lead">暂无已删除成片</p>'),
      onOpen(d2) {
        const r = $('#restoreRemoved', d2)
        if (r)
          r.addEventListener('click', () => {
            e.removed = false
            keepEditData()
            historyPanel(finished)
          })
      },
    })
  }

  function versions() {
    const e = editState()
    sheet({
      title: '历史版本',
      overline: 'Versions',
      html:
        [...e.versions]
          .reverse()
          .map(
            (v) =>
              `<div class="table-row" style="margin-bottom:6px"><div class="cell"><b>版本 ${v.v}</b><small>${esc((v.caption || '').slice(0, 20))}</small></div><button type="button" class="btn small" data-view-cut="${v.v}">查看</button></div>`,
          )
          .join('') || '<p class="lead">暂无版本</p>',
      onOpen(dlg) {
        $$('[data-view-cut]', dlg).forEach((b) => b.addEventListener('click', () => viewCut(Number(b.dataset.viewCut))))
      },
    })
  }

  function viewCut(v) {
    const e = editState()
    const data = e.versions.find((x) => x.v === v) || { v: state.cutVersion, tracks: e.tracks, caption: e.caption, annotations: state.annotations }
    sheet({
      title: '版本 ' + v,
      overline: 'Version',
      html:
        artBox('版本预览') +
        note(data.caption, 'oldCaption', '版本字幕') +
        `<div class="row" style="margin-top:10px"><button type="button" class="btn" id="dlOld">下载旧版示例</button><button type="button" class="btn" id="exportOld">导出版本</button><button type="button" class="btn" id="editOld">基于此版编辑</button><button type="button" class="btn" id="backVersions">返回历史</button></div>`,
      onOpen(dlg) {
        $('#dlOld', dlg).addEventListener('click', (ev) => OS.recordDemo(ev.currentTarget))
        $('#exportOld', dlg).addEventListener('click', () => OS.download('工程-V' + v + '.json', JSON.stringify(data)))
        $('#editOld', dlg).addEventListener('click', () => openCutRevision(v))
        $('#backVersions', dlg).addEventListener('click', versions)
      },
    })
  }

  function openCutRevision(v) {
    const e = editState()
    const old = e.versions.find((x) => x.v === v)
    if (!old) return report('未找到工程版本')
    if (e.baseVersion == null) e.beforeDraft = { caption: e.caption, tracks: clone(e.tracks) }
    e.baseVersion = v
    e.caption = old.caption
    e.tracks = clone(old.tracks)
    closeSheet()
    if (location.hash === '#cy-edit') CyStudio.render()
    else location.hash = 'cy-edit'
    toast('正编辑 V' + v + ' 的副本')
  }

  function annotationHistory() {
    const rows = state.annotations
      .map((a, i) => {
        const ms = Math.round((a.frame / CyStudio.frame.FPS) * 1000)
        const v = a.version === 'final' ? 'V4' : a.version === 'history' ? 'V2' : 'V3'
        return (
          `<div class="card" style="margin-bottom:10px"><h3>${v} · ${ms} ms</h3><p class="lead">${esc(a.text)}</p>` +
          (a.applied ? `<span class="tag ok">已采用 · V${a.applied.v}</span>` : `<button type="button" class="btn small primary" data-compare="${i}">对照 / 模拟执行改片</button>`) +
          `</div>`
        )
      })
      .join('') || '<p class="lead">暂无批注记录</p>'
    sheet({
      title: '改片记录',
      overline: 'Notes',
      html: rows + `<div class="row" style="margin-top:10px"><button type="button" class="btn" id="goFrameBtn">继续批注</button></div>`,
      onOpen(dlg) {
        $$('[data-compare]', dlg).forEach((b) => b.addEventListener('click', () => compareEdit(Number(b.dataset.compare))))
        $('#goFrameBtn', dlg).addEventListener('click', () => {
          dlg.close()
          CyStudio.frame.goFrame()
        })
      },
    })
  }

  function compareEdit(i) {
    const entry = state.annotations[i]
    if (!entry) return
    const ms = Math.round((entry.frame / CyStudio.frame.FPS) * 1000)
    const e = editState()
    const track = Math.min(2, Math.floor(ms / 1800))
    const base = e.tracks[track].zoom || 100
    const proposed = entry.applied || { zoom: base >= 150 ? 140 : Math.min(150, base + 10), caption: e.caption }
    sheet({
      title: '改片前后对照',
      overline: 'Compare',
      html:
        `<div class="card"><h3>${entry.version === 'final' ? 'V4' : entry.version === 'history' ? 'V2' : 'V3'} · 镜头 ${track + 1} · ${ms} ms</h3><p class="lead">${esc(entry.text)}</p></div>` +
        `<div class="pair" style="margin:10px 0"><div class="art"><span>原片 · ${base}%</span></div><div class="art" id="candidateArt"><span>试改</span></div></div>` +
        (entry.applied
          ? `<div class="card"><h3>已采用 · V${entry.applied.v}</h3><p class="lead">${esc(entry.applied.caption)} · ${entry.applied.zoom}%</p></div>`
          : `<label class="field"><span>试改缩放 <output id="candidatePct">${proposed.zoom}%</output></span><input type="range" id="candidateZoom" min="100" max="150" value="${proposed.zoom}" aria-label="试改缩放"></label>` +
            `<label class="field"><span>试改字幕</span><input type="text" id="candidateText" value="${esc(proposed.caption)}"></label>`) +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn" id="backNotes">返回记录</button>${entry.applied ? '' : '<button type="button" class="btn primary" id="applyCompare">采用并保存新版</button>'}</div>`,
      onOpen(dlg) {
        const cand = $('#candidateArt', dlg)
        if (cand) cand.style.transform = `scale(${(proposed.zoom / 100).toFixed(2)})`
        const zoom = $('#candidateZoom', dlg)
        if (zoom) {
          OS.syncRange(zoom)
          zoom.addEventListener('input', () => {
            $('#candidatePct', dlg).textContent = zoom.value + '%'
            OS.syncRange(zoom)
            cand.style.transform = `scale(${Number(zoom.value) / 100})`
          })
        }
        $('#backNotes', dlg).addEventListener('click', annotationHistory)
        const apply = $('#applyCompare', dlg)
        if (apply)
          apply.addEventListener('click', () => {
            const z = Number($('#candidateZoom', dlg).value)
            e.tracks[track].zoom = z
            e.caption = $('#candidateText', dlg).value
            entry.applied = { zoom: z, caption: e.caption, v: state.cutVersion + 1 }
            keepEditData()
            rememberCut()
            dlg.close()
            annotationHistory()
          })
      },
    })
  }

  return { historyPanel, deliver, rememberCut, annotationHistory, versions }
})()
