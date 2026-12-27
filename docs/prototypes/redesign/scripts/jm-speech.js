;(function () {
  'use strict'
  const { $, $$, esc, sheet, closeSheet, report, pick, input, note, filePick } = OS
  const { tempFiles, markDraft, task, localURL, mediaEvent, soundData } = jmStudio

  /* ─────────────── 转写 / 语速 ─────────────── */

  function transcribe(draft) {
    const t = task()
    const sample = '风停了，落日照亮整片沙海。'
    const d = draft || t.asrDraft || { text: t.lastAsr || sample, mode: t.mode }
    sheet({
      title: '从对标视频提取',
      overline: 'Transcribe',
      html:
        filePick('对标视频或音频', 'video/*,audio/*') +
        `<small id="asrFile" style="display:block;color:var(--os-color-text-muted);margin-bottom:8px"></small>` +
        pick('识别模式', ['精准识别', '快速识别'], 'asrMode', d.mode) +
        input('转写热词', d.hot || '', 'hotWords') +
        input('转写范围（秒）', d.range || '0 至结束', 'asrRange') +
        pick('语言', ['中文', '自动识别', '英文'], 'asrLang', d.lang) +
        note(d.text, 'asrText', '转写稿') +
        `<div class="row" style="margin:10px 0"><button type="button" class="btn small" id="fixPunct">补全标点</button><button type="button" class="btn small" id="listenBtn">回听校对</button><button type="button" class="btn small" id="rerunBtn">重新识别</button><button type="button" class="btn small" id="revBtn">识别历史</button>` +
        (t.backup != null ? '<button type="button" class="btn small" id="restoreBtn">还原原稿</button>' : '') +
        `<button type="button" class="btn small primary" id="useAsr">使用示例转写</button></div>` +
        `<small style="color:var(--os-color-text-muted)">离线示例，重新识别使用示例文案并保留当前版本。每行对应一段。</small>`,
      onOpen: (dlg) => wireTranscription(dlg, t, d, sample),
    })
  }

  function wireTranscription(dlg, t, d, sample) {
    let src = d.src
    const status = () => {
      const el = $('#asrFile', dlg)
      if (el) el.textContent = tempFiles.get(src)?.name || (d.filename ? d.filename + ' · 请重新选择本机文件' : '未关联文件')
    }
    status()
    $('input[type="file"]', dlg).addEventListener('change', (e) => {
      const f = e.target.files[0]
      if (f) {
        src = localURL(f)
        status()
      }
    })
    const snapshot = () => ({
      src,
      filename: tempFiles.get(src)?.name || d.filename,
      text: $('#asrText', dlg).value,
      mode: $('#asrMode', dlg).value,
      hot: $('#hotWords', dlg).value,
      range: $('#asrRange', dlg).value,
      lang: $('#asrLang', dlg).value,
      times: src === d.src && d.range === $('#asrRange', dlg).value ? d.times : null,
    })
    const archive = (v, label) => {
      ;(t.asrHistory ??= []).unshift({ ...v, label, at: new Date().toLocaleString() })
      markDraft()
    }
    $('#fixPunct', dlg).addEventListener('click', () => {
      const el = $('#asrText', dlg)
      el.value = el.value.replace(/([^。！？])$/, '$1。')
    })
    $('#listenBtn', dlg).addEventListener('click', () => listenDraft(snapshot()))
    $('#rerunBtn', dlg).addEventListener('click', () => {
      const old = snapshot()
      archive(old, '重新识别前')
      t.asrDraft = { ...old, text: sample, times: null }
      markDraft()
      transcribe(t.asrDraft)
    })
    $('#revBtn', dlg).addEventListener('click', () => transcriptionHistory(t, snapshot(), archive))
    const rs = $('#restoreBtn', dlg)
    if (rs)
      rs.addEventListener('click', () => {
        archive(snapshot(), '还原原稿前')
        applySegments(t.backup, dlg)
      })
    $('#useAsr', dlg).addEventListener('click', () => {
      const v = snapshot()
      if (v.hot.length > 600 || !v.text.trim()) return report('请填写转写稿，热词不超过 600 字')
      t.backup = t.text
      t.mode = v.mode
      t.lastAsr = v.text
      t.asrDraft = v
      applySegments(v.text, dlg)
    })
  }

  function transcriptionHistory(t, cur, archive) {
    const list = t.asrHistory || []
    sheet({
      title: '识别历史',
      overline: 'History',
      html:
        `<button type="button" class="btn small" id="backEdit" style="margin-bottom:10px">返回编辑</button>` +
        (list.length
          ? list
              .map(
                (v) =>
                  `<div class="card" style="margin-bottom:10px"><h3>${esc(v.label)}</h3><small style="display:block;color:var(--os-color-text-muted)">${esc(v.at)} · ${esc(v.filename || '示例')}</small><p class="lead" style="white-space:pre-wrap">${esc(v.text)}</p><button type="button" class="btn small" data-restore-version>恢复到编辑框</button></div>`,
              )
              .join('')
          : '<p class="lead">暂无备份</p>'),
      onOpen(d2) {
        $('#backEdit', d2).addEventListener('click', () => transcribe(cur))
        $$('[data-restore-version]', d2).forEach((el, i) =>
          el.addEventListener('click', () => {
            const prior = list[i]
            archive(cur, '恢复前')
            transcribe({ ...prior })
          }),
        )
      },
    })
  }

  function transcriptionOpen(anchor) {
    return anchor?.isConnected && $('#osSheet')?.open
  }

  async function listenDraft(d) {
    if (!tempFiles.has(d.src)) return report('请先选择可回听的视频或音频')
    const rows = d.text.split(/\n+/).map((v) => v.trim()).filter(Boolean)
    if (!rows.length) return report('请填写分行文案')
    const anchor = $('#asrText')
    const media = document.createElement('video')
    media.src = d.src
    media.controls = true
    media.id = 'listenMedia'
    media.style.cssText = 'width:100%;max-height:190px;border-radius:12px;background:#191716'
    try {
      await mediaEvent(media, 'loadedmetadata')
      if (!transcriptionOpen(anchor)) return
      const bounds = listenBounds(d.range, media.duration)
      if (!bounds) return report('请输入有效范围，例如 0 至结束')
      openPlayer(media, d, rows, bounds)
    } catch (e) {
      if (transcriptionOpen(anchor)) report(e.message)
    }
  }

  function listenBounds(value, duration) {
    const range = value.match(/^\s*(\d+(?:\.\d+)?)\s*(?:至|到|[-~])\s*(结束|\d+(?:\.\d+)?)\s*$/)
    const start = Number(range?.[1])
    const end = range?.[2] === '结束' ? duration : Number(range?.[2])
    if (start >= 0 && start < end && end <= duration && Number.isFinite(end)) return { start, end }
  }

  function openPlayer(media, d, rows, bounds) {
    const { start, end } = bounds
    const saved = d.times?.length === rows.length
    const times = saved ? d.times : rows.map((_, i) => [i, i + 1].map((j) => Number((start + ((end - start) * j) / rows.length).toFixed(3))))
    sheet({
      title: '回听校对',
      overline: 'Listen',
      html:
        `<div id="playerSlot" style="position:sticky;top:0;background:var(--os-color-surface);z-index:1;padding-bottom:6px"></div>` +
        `<small style="display:block;color:var(--os-color-text-muted);margin-bottom:8px">${esc(d.filename || '示例')} · ${saved ? '已保存分段' : '按行均分的估算时间，可手动校正'} · 单位为秒</small>` +
        `<div id="cues">${rows
          .map(
            (v, i) =>
              `<div class="card" style="margin-bottom:10px"><h3>第 ${i + 1} 句</h3><div class="row"><button type="button" class="btn small" data-listen-one="${i}">回听本句</button>` +
              `<input style="width:86px" type="number" step=".001" aria-label="起点 ${i + 1}" value="${times[i][0]}">至<input style="width:86px" type="number" step=".001" aria-label="终点 ${i + 1}" value="${times[i][1]}"></div>` +
              note(v, 'cue' + i, '第 ' + (i + 1) + ' 句文字') +
              `</div>`,
          )
          .join('')}</div>` +
        `<div class="row"><button type="button" class="btn" id="backTranscribe">返回编辑</button><button type="button" class="btn primary" id="saveListen">保存校对</button></div>`,
      onOpen: (dlg) => wirePlayer(dlg, media, d, bounds),
    })
  }

  function wirePlayer(dlg, media, d, { start, end }) {
    $('#playerSlot', dlg).append(media)
    let stopAt = 0
    let frame = 0
    const clear = () => {
      cancelAnimationFrame(frame)
      media.pause()
      stopAt = 0
    }
    const guard = () => {
      if (!media.isConnected || !dlg.open || media.currentTime >= stopAt) {
        clear()
        return
      }
      frame = requestAnimationFrame(guard)
    }
    dlg.addEventListener('close', clear, { once: true })
    const buttons = $$('[data-listen-one]', dlg)
    const read = (i) => Array.from(buttons[i].parentElement.querySelectorAll('input')).map((el) => el.valueAsNumber)
    const valid = ([a, b]) => a >= start && a < b && b <= end + 0.0005
    buttons.forEach((el, i) =>
      el.addEventListener('click', async () => {
        clear()
        const pair = read(i)
        if (!valid(pair)) return report('请检查本句起止时间')
        $('#formError', dlg)?.remove()
        media.currentTime = pair[0]
        stopAt = pair[1]
        try {
          await media.play()
          if (stopAt) guard()
        } catch {
          if (media.isConnected) report('无法播放，请重新选择文件')
        }
      }),
    )
    $('#backTranscribe', dlg).addEventListener('click', () => {
      clear()
      transcribe(d)
    })
    $('#saveListen', dlg).addEventListener('click', () => {
      const tms = buttons.map((_, i) => read(i))
      const text = $$('#cues textarea', dlg).map((el) => el.value.trim())
      if (tms.some((pair, i) => !valid(pair) || (i && tms[i - 1][1] > pair[0])) || text.some((v) => !v || v.includes('\n'))) return report('每段需有一行文字，时间不能重叠或越界')
      clear()
      task().asrDraft = { ...d, text: text.join('\n'), times: tms }
      markDraft()
      transcribe(task().asrDraft)
    })
  }

  function applySegments(v, dlg) {
    const rate = dlg ? $('#speechRate', dlg) : $('#speechRate')
    if (rate) task().rate = Number(rate.value) || 6.3
    const script = $('#script')
    script.value = v
    script.dispatchEvent(new Event('input'))
    closeSheet()
  }

  function speedPanel() {
    const t = task()
    sheet({
      title: '语速校准与均衡分段',
      overline: 'Speech',
      html:
        filePick('参考音频', 'audio/*') +
        pick('时长来源', ['自动估算', '按目标总时长', '按对标视频'], 'durationSrc') +
        input('目标时长（秒）', '15', 'targetTime', 'number') +
        input('每秒字数', t.rate || 6.3, 'speechRate', 'number') +
        `<button type="button" class="btn" id="calibrateBtn">测算语速</button><small id="calibration" style="display:block;color:var(--os-color-text-muted);margin:6px 0"></small>` +
        note(t.text, 'segmentEdit', '分段文案') +
        `<div class="row" style="margin-top:10px"><button type="button" class="btn" id="balanceSeg">均衡分段</button><button type="button" class="btn" id="sentenceSeg">按句分段</button><button type="button" class="btn primary" id="applySeg">应用分段</button></div>`,
      onOpen(dlg) {
        $('#calibrateBtn', dlg).addEventListener('click', () => calibrate(dlg))
        $('#balanceSeg', dlg).addEventListener('click', () => {
          const str = Array.from($('#segmentEdit', dlg).value.replace(/\n/g, ''))
          const n = Math.max(1, Math.floor(Number($('#targetTime', dlg).value) * Number($('#speechRate', dlg).value)) || 1)
          const size = Math.max(1, Math.ceil(str.length / Math.ceil(str.length / n)))
          $('#segmentEdit', dlg).value = str.map((c, i) => (i && i % size === 0 ? '\n' : '') + c).join('')
        })
        $('#sentenceSeg', dlg).addEventListener('click', () => {
          $('#segmentEdit', dlg).value = $('#segmentEdit', dlg)
            .value.split(/(?<=[。！？])/)
            .map((x) => x.trim())
            .filter(Boolean)
            .join('\n')
        })
        $('#applySeg', dlg).addEventListener('click', () => applySegments($('#segmentEdit', dlg).value, dlg))
      },
    })
  }

  async function calibrate(dlg) {
    const file = $('input[type="file"]', dlg).files[0]
    const count = Array.from($('#segmentEdit', dlg).value.replace(/[\s\p{P}]/gu, '')).length
    if (!file || !count) return report('请选择参考音频，并填写与音频对应的台词')
    try {
      const buf = await soundData(localURL(file))
      if (!dlg.isConnected || !$('#speechRate', dlg)) return
      $('#speechRate', dlg).value = (count / buf.duration).toFixed(2)
      $('#calibration', dlg).textContent = `${count} 字 / ${buf.duration.toFixed(2)} 秒，按整段音频估算`
    } catch {
      report('音频解码失败')
    }
  }

  Object.assign(jmStudio, { transcribe, applySegments, speedPanel })
})()
