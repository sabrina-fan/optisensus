;(function () {
  'use strict'
  const { $, $$, esc, sheet, closeSheet, report, pick, input, note, checkBox, artBox, filePick, waves } = OS
  const { tempFiles, markDraft, task, parts, signature, validParts, hasClip, amount, allowed, localURL, soundData, clipVersion } = jmStudio

  /* ─────────────── 片段复核 / 合成 / 导出 ─────────────── */

  function addVersion(t, i, media) {
    t.variants ??= {}
    t.versions ??= {}
    t.picked ??= {}
    t.clips ??= {}
    t.regenerated ??= {}
    const history = (t.variants[i] ??= {})
    const next = (t.versions[i] || Number(hasClip(i))) + 1
    if (next > 1) history[clipVersion(t, i)] = t.clips[i] || null
    history[next] = media
    t.versions[i] = next
    selectVariant(t, i, next)
  }

  function selectVariant(t, i, v) {
    if (t.waiting) return jmStudio.recovery()
    const history = t.variants?.[i]
    if (!history || !Object.prototype.hasOwnProperty.call(history, v)) return report('此版本未保存素材，请重新导入')
    t.picked ??= {}
    t.picked[i] = v
    if (history[v]) t.clips[i] = history[v]
    else delete t.clips[i]
    t.regenerated ??= {}
    t.regenerated[i] = !history[v]
    t.checks[i] = false
    t.stage = '待复核'
    markDraft()
  }

  function chooseVariant(i, v) {
    const t = task()
    if (clipVersion(t, i) !== v) selectVariant(t, i, v)
    if (clipVersion(t, i) === v) reviewParts()
  }

  function redoPart(i) {
    const t = task()
    if (!validParts() || !allowed(30)) return
    t.spent = amount() + 30
    addVersion(t, i, null)
    markDraft()
    jmStudio.render()
    reviewParts()
  }

  function voiceActionsHtml(t, i) {
    const v = clipVersion(t, i)
    const check = t.voiceReview?.[i + '-' + v]
    const status = check ? `<small style="color:var(--os-color-text-muted)">${esc([check.ok ? '通过' : '待处理', ...check.flags, check.note].filter(Boolean).join(' · '))}</small>` : ''
    return (
      status +
      `<button type="button" class="btn small" data-voice-check="${i}">音高与台词复核</button>` +
      `<button type="button" class="btn small" data-voice-ok="${i}">${t.checks[i] ? '已确认' : '确认本段'}</button>`
    )
  }

  function reviewEmpty(t) {
    sheet({
      title: '复核片段',
      overline: 'Review',
      html: `<div class="row"><button type="button" class="btn primary" id="rvQuote">${t.stage === '已暂停' ? '继续剩余片段' : '检查素材与报价'}</button><button type="button" class="btn" id="rvImport">导入已有片段</button></div>`,
      onOpen(dlg) {
        $('#rvQuote', dlg).addEventListener('click', () => (t.stage === '已暂停' ? jmStudio.recovery() : jmStudio.quote()))
        $('#rvImport', dlg).addEventListener('click', () => clipImport())
      },
    })
  }

  function reviewParts() {
    if (task().waiting) return jmStudio.recovery()
    const t = task()
    if (!validParts()) return reviewEmpty(t)
    sheet({
      title: '复核片段',
      overline: 'Review',
      html:
        artBox('示例 · 试听复核流程') +
        parts()
          .map((part, i) => {
            const c = t.clips?.[i]
            const ready = hasClip(i)
            const details = c
              ? `<small style="display:block;color:var(--os-color-text-muted)">${esc(c.name)} · ${esc(c.warning)}</small>` +
                (tempFiles.has(c.url) ? `<video style="width:100%;border-radius:8px" controls src="${esc(c.url)}"></video>` : '<small style="display:block;color:var(--os-color-text-muted)">刷新后请重新关联片段</small>')
              : ready
                ? '模拟生成 · 请核对声音和台词'
                : '缺少片段'
            return (
              `<div class="card" style="margin-bottom:10px"><h3>${i + 1}　${esc(part)}</h3><div class="lead">${details}</div>` +
              `<div class="row" style="margin-top:8px">${ready ? voiceActionsHtml(t, i) : ''}` +
              `<button type="button" class="btn small" data-redo="${i}">单段重做</button><button type="button" class="btn small" data-clip-review="${i}">台词与版本</button>` +
              `<button type="button" class="btn small" data-clip-import="${i}">${ready ? '替换片段' : '导入片段'}</button>` +
              `<small style="color:var(--os-color-text-muted)">版本 ${clipVersion(t, i)}</small></div></div>`
            )
          })
          .join('') +
        `<div class="row"><button type="button" class="btn" id="rvStop">停止后续操作</button><button type="button" class="btn primary" id="rvJoin">合成已有片段</button></div>`,
      onOpen(dlg) {
        $$('[data-redo]', dlg).forEach((b) => b.addEventListener('click', () => redoPart(Number(b.dataset.redo))))
        $$('[data-clip-review]', dlg).forEach((b) => b.addEventListener('click', () => clipReview(Number(b.dataset.clipReview))))
        $$('[data-clip-import]', dlg).forEach((b) => b.addEventListener('click', () => clipImport(Number(b.dataset.clipImport))))
        $$('[data-voice-check]', dlg).forEach((b) => b.addEventListener('click', () => voiceCheck(Number(b.dataset.voiceCheck))))
        $$('[data-voice-ok]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const i = Number(b.dataset.voiceOk)
            const v = clipVersion(t, i)
            const check = t.voiceReview?.[i + '-' + v]
            if (check || t.clips?.[i]) return voiceCheck(i)
            t.checks[i] = true
            markDraft()
            reviewParts()
          }),
        )
        $('#rvStop', dlg).addEventListener('click', () => {
          task().stage = '已暂停'
          markDraft()
          closeSheet()
          jmStudio.render()
        })
        $('#rvJoin', dlg).addEventListener('click', jmStudio.joinParts)
      },
    })
  }

  function voicePreview(clip) {
    if (!clip || !tempFiles.has(clip.url)) return artBox('离线示例')
    return `<video controls style="width:100%;border-radius:8px" src="${esc(clip.url)}"></video>`
  }

  function voiceFields(clip, prev) {
    return (
      voicePreview(clip) +
      `<small style="display:block;color:var(--os-color-text-muted);margin:6px 0">${esc(clip?.warning || '模拟复核数据，仅演示提示与人工判断')}</small>` +
      pick('音高对照', ['与参考音色接近', '偏离参考音色', '偏离首段', '参考不足'], 'pitchFlag', prev.pitch || '参考不足') +
      checkBox('试听有漏词', 'missingFlag', prev.missing ?? !!clip?.warning.includes('漏词')) +
      checkBox('存在至少 1.50 秒长静音', 'silenceFlag', prev.silence ?? !!clip?.warning.includes('长静音')) +
      `<div class="card" id="reviewSummary" role="status" style="margin:10px 0"></div>` +
      input('人工结论', prev.note || '', 'reviewNote')
    )
  }

  function voiceCheck(i) {
    const t = task()
    const clip = t.clips?.[i]
    const v = clipVersion(t, i)
    const id = i + '-' + v
    const prev = t.voiceReview?.[id] || {}
    sheet({
      title: `声音复核 · 第 ${i + 1} 段 / V${v}`,
      overline: 'Voice',
      html:
        `<div class="card" style="margin-bottom:10px"><h3>原台词</h3><p class="lead" style="margin:0">${esc(parts()[i])}</p></div>` +
        voiceFields(clip, prev) +
        `<div class="row" style="margin-top:10px"><button type="button" class="btn" id="vcBack">返回复核</button><button type="button" class="btn" id="vcHold">标记待处理</button><button type="button" class="btn primary" id="vcOk">确认本版</button></div>`,
      onOpen(dlg) {
        const read = () => {
          const pitch = $('#pitchFlag', dlg).value
          const missing = $('#missingFlag', dlg).checked
          const silence = $('#silenceFlag', dlg).checked
          const flags = [pitch.startsWith('偏离') ? '音高异常' : pitch === '参考不足' ? pitch : '', missing ? '疑似漏词' : '', silence ? '长静音' : ''].filter(Boolean)
          $('#reviewSummary', dlg).textContent = (flags.join(' · ') || '暂无异常') + '　请试听后确认，未自动重做'
          return { pitch, missing, silence, flags, note: $('#reviewNote', dlg).value.trim() }
        }
        for (const el of $$('select,input', dlg)) el.addEventListener('change', read)
        $('#reviewNote', dlg).addEventListener('input', () => $('#formError', dlg)?.remove())
        read()
        const record = (ok) => {
          const result = read()
          if (ok && result.flags.length && !result.note) return report('请填写异常复核结论')
          if (t !== task() || !validParts() || v !== clipVersion(t, i)) return report('片段版本已变化，请重新核对')
          t.voiceReview ??= {}
          t.voiceReview[id] = { ...result, ok }
          t.checks[i] = ok
          t.stage = '待复核'
          markDraft()
          reviewParts()
        }
        $('#vcBack', dlg).addEventListener('click', reviewParts)
        $('#vcHold', dlg).addEventListener('click', () => record(false))
        $('#vcOk', dlg).addEventListener('click', () => record(true))
      },
    })
  }

  function clipReview(i) {
    const t = task()
    sheet({
      title: '片段复核',
      overline: 'Clip',
      html:
        artBox('片段 ' + (i + 1)) +
        waves() +
        note(parts()[i], 'segmentLine', '本段台词') +
        `<div class="row" style="margin-top:10px"><button type="button" class="btn small" id="crBack">返回复核</button><button type="button" class="btn small" id="crSave">保存并重新检查</button><button type="button" class="btn small" id="crRedo">单段重做</button></div>` +
        `<div class="row" style="margin-top:8px">${Array.from({ length: t.versions?.[i] || 1 }, (_, v) => `<button type="button" class="btn small" data-variant="${i}:${v + 1}">版本 ${v + 1}</button>`).join('')}</div>`,
      onOpen(dlg) {
        $('#crBack', dlg).addEventListener('click', reviewParts)
        $('#crSave', dlg).addEventListener('click', () => {
          const list = parts()
          list[i] = $('#segmentLine', dlg).value
          jmStudio.applySegments(list.join('\n'), dlg)
          jmStudio.quote()
        })
        $('#crRedo', dlg).addEventListener('click', () => redoPart(i))
        $$('[data-variant]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const [ii, vv] = b.dataset.variant.split(':').map(Number)
            chooseVariant(ii, vv)
          }),
        )
      },
    })
  }

  function clipImport(i) {
    if (!parts().length) return report('请先输入台词')
    sheet({
      title: '导入已有片段',
      overline: 'Import',
      html:
        pick('片段', parts().map((v, j) => `${j + 1} · ${v.slice(0, 20)}`), 'clipIndex') +
        filePick('本地视频', 'video/*') +
        checkBox('试听发现漏词', 'missWords') +
        `<button type="button" class="btn primary" id="confirmClip" style="margin-top:10px">确认导入</button>`,
      onOpen(dlg) {
        if (i != null) $('#clipIndex', dlg).selectedIndex = i
        $('#confirmClip', dlg).addEventListener('click', (ev) => putClip(ev.currentTarget, dlg))
      },
    })
  }

  function clipWarning(b, miss) {
    const a = b.getChannelData(0)
    let gap = 0
    let max = 0
    for (const v of a) {
      if (Math.abs(v) < 0.003) gap++
      else gap = 0
      max = Math.max(max, gap)
    }
    if (max >= 1.5 * b.sampleRate) return '长静音 ' + (max / b.sampleRate).toFixed(2) + ' 秒，需复核' + (miss ? ' · 疑似漏词' : '')
    return miss ? '疑似漏词，需复核' : '请试听'
  }

  async function putClip(button, dlg) {
    const t = task()
    const sig = signature()
    const i = $('#clipIndex', dlg).selectedIndex
    const f = $('input[type="file"]', dlg).files[0]
    const miss = $('#missWords', dlg).checked
    if (!f || !f.type.startsWith('video/')) return report('请选择本地视频')
    const url = localURL(f)
    let warning
    button.disabled = true
    try {
      warning = clipWarning(await soundData(url), miss)
    } catch {
      warning = '未解析到音轨，需人工复核'
    }
    if (!button.isConnected || !dlg.open || task() !== t || sig !== signature()) return
    if (t.waiting) return jmStudio.recovery()
    if (t.signature !== sig) {
      jmStudio.resetClips(t)
      t.signature = sig
    }
    addVersion(t, i, { url, name: f.name, warning })
    markDraft()
    jmStudio.render()
    reviewParts()
  }

  Object.assign(jmStudio, { reviewParts })
})()
