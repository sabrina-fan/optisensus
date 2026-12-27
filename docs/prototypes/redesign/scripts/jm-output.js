;(function () {
  'use strict'
  const { $, $$, esc, sheet, closeSheet, report, artBox } = OS
  const { clone, tempFiles, markDraft, task, parts, validParts, hasClip, mvDownload, clipVersion } = jmStudio

  function joinParts() {
    const t = task()
    if (!validParts()) return jmStudio.reviewParts()
    if (!parts().every((_, i) => hasClip(i) && t.checks[i] && (!t.clips?.[i] || tempFiles.has(t.clips[i].url)))) {
      jmStudio.reviewParts()
      return report('请补齐片段并逐段确认，失效的本地视频需要重新选择')
    }
    t.stage = '已合成'
    rememberOutput()
    closeSheet()
    jmStudio.render()
    exportTask()
  }

  function outputRecord() {
    const t = task()
    return { name: t.name, text: t.text, lines: parts(), clips: clone(t.clips || {}), versions: parts().map((_, i) => clipVersion(t, i)), source: t.receipt, checks: [...(t.checks || [])] }
  }

  function rememberOutput() {
    const t = task()
    const record = outputRecord()
    t.outputs ??= []
    const last = t.outputs.at(-1)
    if (!last || JSON.stringify(record) !== JSON.stringify(last)) t.outputs.push(record)
    markDraft()
  }

  function outputHistory() {
    const saved = task().outputs || []
    sheet({
      title: '历史成片',
      overline: 'Outputs',
      html: saved.length
        ? [...saved]
            .map((o, i) => ({ o, i }))
            .reverse()
            .map(
              ({ o, i }) =>
                `<div class="card" style="margin-bottom:10px"><h3>成片 V${i + 1} · ${esc(o.name)}</h3><small style="display:block;color:var(--os-color-text-muted)">${o.versions.map((v, k) => '第 ' + (k + 1) + ' 段 V' + v).join(' · ')}</small><div class="row" style="margin-top:8px"><button type="button" class="btn small" data-view-output="${i}">查看此版</button><button type="button" class="btn small" data-dl-output="${i}">下载版本清单</button></div></div>`,
            )
            .join('')
        : '<p class="lead">暂无合成记录</p>',
      onOpen(dlg) {
        $$('[data-view-output]', dlg).forEach((b) => b.addEventListener('click', () => exportTask(Number(b.dataset.viewOutput))))
        $$('[data-dl-output]', dlg).forEach((b) => b.addEventListener('click', () => downloadOutput(Number(b.dataset.dlOutput))))
      },
    })
  }

  function downloadOutput(i) {
    const record = task().outputs[i]
    OS.download('成片-V' + (i + 1) + '.json', JSON.stringify(record, (k, v) => (k === 'url' ? undefined : v)))
  }

  function setupMediaTimeline(clips, dlg) {
    if (!clips.length) return
    const media = $('#combinedVideo', dlg)
    if (!media) return
    let cur = 0
    const load = () => {
      media.src = clips[cur].url
      const name = $('#combinedName', dlg)
      if (name) name.textContent = `${cur + 1} / ${clips.length} · ${clips[cur].name}`
    }
    media.onended = () => {
      cur++
      if (cur === clips.length) {
        cur = 0
        load()
        return
      }
      load()
      media.play().catch(() => {})
    }
    load()
  }

  function recordingEvent(signal) {
    return (el, type) =>
      new Promise((res, rej) => {
        const clean = () => {
          el.removeEventListener(type, done)
          el.removeEventListener('error', fail)
          signal.removeEventListener('abort', fail)
        }
        const done = () => {
          clean()
          res()
        }
        const fail = () => {
          clean()
          rej(Error('视频无法读取'))
        }
        el.addEventListener(type, done)
        el.addEventListener('error', fail)
        signal.addEventListener('abort', fail)
      })
  }

  function restorePlayer(b, video, dlg, clips) {
    video.pause()
    if (b.isConnected && dlg.open) {
      video.replaceWith(video.cloneNode(false))
      const v2 = $('#combinedVideo', dlg)
      if (v2) v2.controls = true
      setupMediaTimeline(clips, dlg)
      b.disabled = false
      b.textContent = '再次保存'
    }
  }

  function downloadRecording(name, rec, chunks) {
    const type = rec.mimeType || 'video/webm'
    OS.download(name + '.' + (type.includes('mp4') ? 'mp4' : 'webm'), new Blob(chunks, { type }), type)
  }

  async function recordSequence(b, clips, name, dlg) {
    const urls = clips.map((c) => c.url)
    const controller = new AbortController()
    const signal = controller.signal
    const stop = () => controller.abort()
    let ctx, rec, stream, frame
    const video = $('#combinedVideo', dlg)
    const event = recordingEvent(signal)
    const timer = setTimeout(stop, 600000)
    dlg.addEventListener('close', stop, { once: true })
    try {
      b.disabled = true
      b.textContent = '正在按播放顺序录制…'
      video.onended = null
      video.pause()
      video.controls = false
      ctx = new AudioContext()
      await ctx.resume()
      const dest = ctx.createMediaStreamDestination()
      const src = ctx.createMediaElementSource(video)
      src.connect(dest)
      const canvas = document.createElement('canvas')
      const g = canvas.getContext('2d')
      const chunks = []
      for (const url of urls) {
        video.src = url
        await event(video, 'loadeddata')
        if (!rec) {
          canvas.width = video.videoWidth
          canvas.height = video.videoHeight
          stream = canvas.captureStream(24)
          stream.addTrack(dest.stream.getAudioTracks()[0])
          rec = new MediaRecorder(stream)
          rec.ondataavailable = (e) => chunks.push(e.data)
          rec.start()
        }
        const paint = () => {
          g.drawImage(video, 0, 0, canvas.width, canvas.height)
          frame = requestAnimationFrame(paint)
        }
        paint()
        await video.play()
        await event(video, 'ended')
        cancelAnimationFrame(frame)
      }
      rec.stop()
      await event(rec, 'stop')
      downloadRecording(name, rec, chunks)
    } catch {
      if (dlg.open) report('浏览器无法录制此视频，请检查编码或时长')
    } finally {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      dlg.removeEventListener('close', stop)
      if (rec?.state === 'recording') rec.stop()
      stream?.getTracks().forEach((t) => t.stop())
      void ctx?.close()
      restorePlayer(b, video, dlg, clips)
    }
  }

  function outputPreview(real, stale) {
    const viewer = real
      ? `<video id="combinedVideo" controls playsinline style="width:100%;max-height:280px;border-radius:10px;background:#191716"></video><small id="combinedName" style="display:block;color:var(--os-color-text-muted);margin-bottom:6px"></small>`
      : stale
        ? '<p class="lead">本机媒体已失效，无法下载这一版，请重新关联。</p>'
        : artBox('合成示意')
    const button = real ? '<button type="button" class="btn primary" id="recordOutput">保存本地合成视频</button>' : stale ? '' : '<button type="button" class="btn primary" id="demoOutput">下载示例视频</button>'
    return { viewer, button }
  }

  function exportTask(index) {
    const t = task()
    const record = index == null ? null : t.outputs?.[index]
    if (index != null && !record) return report('成片版本不存在')
    const source = record || { lines: parts(), clips: t.clips || {}, versions: parts().map((_, i) => clipVersion(t, i)) }
    const clips = source.lines.map((_, i) => source.clips[i])
    const real = clips.length > 0 && clips.every((c) => c && tempFiles.has(c.url))
    const stale = clips.some((c) => c && !tempFiles.has(c.url))
    const label = record ? '历史成片 V' + (index + 1) : '成片与剪辑草稿'
    const description = source.versions
      .map((v, i) => '第 ' + (i + 1) + ' 段 V' + v + (clips[i] ? ' · ' + esc(clips[i].name) + (tempFiles.has(clips[i].url) ? `<button type="button" class="btn small" data-dl-clip="${i}" style="margin-left:6px">下载第 ${i + 1} 段</button>` : '') : ' · 示例'))
      .join('<br>')
    const { viewer, button } = outputPreview(real, stale)
    sheet({
      title: label,
      overline: 'Export',
      html:
        viewer +
        `<p class="lead" style="line-height:1.9">${description}</p>` +
        `<div class="row" style="margin-top:10px">${button}` +
        (record ? '<button type="button" class="btn" id="dlRecord">下载版本清单</button>' : '<button type="button" class="btn" id="exportDraft">导出剪辑草稿</button>') +
        `<button type="button" class="btn" id="toOutputHistory">历史成片</button></div>`,
      onOpen(dlg) {
        $$('[data-dl-clip]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const ci = Number(b.dataset.dlClip)
            const c = clips[ci]
            mvDownload(tempFiles.get(c.url), '片段-' + (ci + 1) + '-V' + source.versions[ci] + '-' + c.name)
          }),
        )
        const demo = $('#demoOutput', dlg)
        if (demo) demo.addEventListener('click', (ev) => OS.recordDemo(ev.currentTarget))
        const dr = $('#dlRecord', dlg)
        if (dr) dr.addEventListener('click', () => downloadOutput(index))
        const ed = $('#exportDraft', dlg)
        if (ed) ed.addEventListener('click', () => OS.download('口播草稿.json', JSON.stringify({ sample: true, task: t, segments: parts() }, (k, v) => (k === 'url' ? undefined : v))))
        $('#toOutputHistory', dlg).addEventListener('click', outputHistory)
        if (real) {
          setupMediaTimeline(clips, dlg)
          const b = $('#recordOutput', dlg)
          b.addEventListener('click', () => recordSequence(b, clips, record ? '成片-V' + (index + 1) : '合成预览', dlg))
        }
      },
    })
  }

  Object.assign(jmStudio, { joinParts, outputHistory, exportTask })
})()
