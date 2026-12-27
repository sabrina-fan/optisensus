;(function () {
  'use strict'
  const { $, $$, esc, sheet, closeSheet, report, pick, input, note, checkBox, artBox, filePick } = OS
  const { POS, tempFiles, PLACES, markDraft, task, parts, signature, hasClip, invalidate, localURL } = jmStudio

  /* ─────────────── 分镜 / 行程 / 服装 ─────────────── */
  const WARDROBE = ['度假长裙', '商务西装', '运动套装', '复古风衣', '民族服饰']
  const SCENES = ['沙丘', '海岸', '城市街头', '山谷', '室内书房']
  const TOURS = [
    ['产品工厂', [['车间', '车间'], ['展厅', '展厅']], [['暖调', '暖调'], ['冷调', '冷调']]],
    ['别墅生活', [['客厅', '客厅'], ['花园', '花园']], [['暖调', '暖调'], ['自然光', '自然光']]],
    ['豪华游艇', [['甲板', '甲板'], ['船舱', '船舱']], [['晴朗', '晴朗'], ['黄昏', '黄昏']]],
    ['豪华游船', [['甲板长廊', '甲板长廊'], ['餐厅', '餐厅']], [['晴朗', '晴朗'], ['夜景', '夜景']]],
    ['海边出行', [['沙滩', '沙滩'], ['栈道', '栈道']], [['晴朗', '晴朗'], ['黄昏', '黄昏']]],
    ['城市日常', [['街道', '街道'], ['咖啡馆', '咖啡馆']], [['暖调', '暖调'], ['冷调', '冷调']]],
  ]

  function tourOf(t) {
    return TOURS[Math.max(0, PLACES.indexOf(t.place || PLACES[0]))] || TOURS[0]
  }

  function storyboard() {
    const t = task()
    sheet({
      title: '分镜与提示词',
      overline: 'Storyboard',
      html:
        artBox('分镜示意') +
        note(t.story || '远景开场，运镜缓慢，保持人物服装一致。', 'story', '整体分镜') +
        parts()
          .map(
            (v, i) =>
              `<div class="card" style="margin-bottom:10px"><h3>片段 ${i + 1}</h3>` +
              input('时长（秒）', t.durations?.[i] || Math.max(1, Math.ceil(v.length / (t.rate || 6.3))), 'duration' + i, 'number') +
              note(t.hints?.[i] || v, 'hint' + i, '片段 ' + (i + 1) + ' 提示词') +
              (i ? checkBox('衔接上一段尾帧', 'tail' + i, t.tails?.[i] ?? true) : '') +
              `</div>`,
          )
          .join('') +
        `<div class="row" style="margin-top:10px"><button type="button" class="btn small" id="resetStory">恢复自动提示词</button><button type="button" class="btn small" id="optimizeShots">优化未生成镜头</button><button type="button" class="btn primary" id="saveShots">保存分镜与提示词</button></div>`,
      onOpen(dlg) {
        $('#resetStory', dlg).addEventListener('click', () => {
          $('#story', dlg).value = '远景开场，运镜缓慢，保持人物服装一致。'
        })
        $('#optimizeShots', dlg).addEventListener('click', () => {
          let changed = 0
          parts().forEach((v, i) => {
            if (!hasClip(i)) {
              const el = $('#hint' + i, dlg)
              if (el) {
                el.value = `镜头 ${i + 1} · ${task().route || '向前跟拍'} · ${v}`
                changed++
              }
            }
          })
          if (!changed) report('所有镜头已有片段，不再修改')
        })
        $('#saveShots', dlg).addEventListener('click', () => {
          const tt = task()
          const durations = parts().map((_, i) => +$('#duration' + i, dlg).value)
          if (durations.some((n) => !(n > 0 && n <= 30))) return report('请为每段填写 0 到 30 秒之间的有效时长')
          tt.story = $('#story', dlg).value
          tt.durations = durations
          tt.tails = parts().map((_, i) => !!$('#tail' + i, dlg)?.checked)
          tt.hints = parts().map((_, i) => $('#hint' + i, dlg).value)
          markDraft()
          closeSheet()
          jmStudio.render()
        })
      },
    })
  }

  function tourOptions(t) {
    const [, areas, palettes] = tourOf(t)
    return (
      `<div class="pair">${pick('场景风格', palettes.map((x) => x[1]), 'palette', t.plan?.[3])}${pick('拍摄区域', areas.map((x) => x[1]), 'area', t.plan?.[4])}</div>` +
      `<div id="areaArt" style="margin-bottom:8px"></div>` +
      `<div class="row" style="margin-bottom:10px"><button type="button" class="btn small" id="addStop">加入行程</button><button type="button" class="btn small" id="clearRoute">清空行程</button><button type="button" class="btn small" id="linkScene">关联场景图</button></div>` +
      `<small id="linkNotes" style="color:var(--os-color-text-muted)">可关联 style_assets 目录，未关联时使用示意图</small>`
    )
  }

  function routePlan() {
    const t = task()
    const plan = t.plan || []
    const [, areas] = tourOf(t)
    sheet({
      title: '行程安排',
      overline: 'Route',
      html:
        pick('路线', ['跨主题行程', '当前主题内切换'], 'routeKind', plan[0]) +
        pick('拍摄方式', ['他人拍摄', '手持自拍'], 'routeLens', plan[1] || t.lens || '他人拍摄') +
        pick('镜头密度', ['自动规划', '连续长镜头'], 'routeDensity', plan[2]) +
        tourOptions(t) +
        input('拍摄顺序', t.route || areas.slice(0, 3).map((v) => v[1]).join(' → '), 'tourRoute') +
        `<div class="row" style="margin-top:10px"><button type="button" class="btn small" id="routeStory">优化未生成镜头</button><button type="button" class="btn primary" id="applyRouteBtn">应用到场景带看</button></div>`,
      onOpen(dlg) {
        const showArea = () => {
          const pIdx = $('#palette', dlg).selectedIndex
          const aIdx = $('#area', dlg).selectedIndex
          $('#areaArt', dlg).innerHTML = artBox($('#palette', dlg).value + ' · ' + $('#area', dlg).value, POS[(pIdx + aIdx) % POS.length], `hue-rotate(${pIdx * 40 + aIdx * 60}deg)`)
        }
        $('#palette', dlg).addEventListener('change', showArea)
        $('#area', dlg).addEventListener('change', showArea)
        showArea()
        $('#addStop', dlg).addEventListener('click', () => {
          const r = $('#tourRoute', dlg)
          r.value = [r.value.trim(), $('#area', dlg).value].filter(Boolean).join(' → ')
        })
        $('#clearRoute', dlg).addEventListener('click', () => {
          $('#tourRoute', dlg).value = ''
        })
        $('#linkScene', dlg).addEventListener('click', () => {
          $('#linkNotes', dlg).textContent = '未关联时使用示意图 · 原型不读取本机目录'
        })
        $('#routeStory', dlg).addEventListener('click', () => {
          closeSheet()
          storyboard()
        })
        $('#applyRouteBtn', dlg).addEventListener('click', () => {
          const tt = task()
          const route = $('#tourRoute', dlg).value.trim()
          if (!route) return report('请填写路线')
          if (parts().length && parts().every((_, i) => hasClip(i))) return report('已有片段，请复制任务后修改')
          const planVals = ['routeKind', 'routeLens', 'routeDensity', 'palette', 'area'].map((k) => $('#' + k, dlg).value)
          const keep = parts().map((_, i) => hasClip(i))
          tt.route = route
          tt.plan = planVals
          tt.lens = $('#routeLens', dlg).value
          tt.tour = true
          if (keep.some(Boolean)) tt.signature = signature()
          else invalidate(tt)
          markDraft()
          closeSheet()
          jmStudio.render()
        })
      },
    })
  }

  function costumes() {
    const t = task()
    const refs = { ...t.refs }
    const media = { ...t.refMedia }
    const locked = parts().some((_, i) => hasClip(i))
    const names = ['产品', '场地', '场景', '服装']
    sheet({
      title: '服装与场景',
      overline: 'Look',
      html:
        pick('换装策略', ['原服装', '逐段指定', '偶尔换装'], 'wardrobe', t.outfit) +
        pick('服装款式库', ['日常通勤', '户外旅行', '休闲', ...WARDROBE], 'clothing', t.clothing) +
        pick('场景库', ['自动选择', ...SCENES], 'backdrop', t.backdrop) +
        (locked ? '' : `<div class="row" style="margin-bottom:10px"><button type="button" class="btn small" id="browseWardrobe">浏览服装</button><button type="button" class="btn small" id="browseScene">浏览场景</button></div><div id="packBox"></div>`) +
        names
          .map(
            (n, i) =>
              `<div class="card" style="margin-bottom:10px"><h3>${n}参考</h3><div id="refSlot${i}"></div>${locked ? '' : filePick('选择' + n, 'image/*,video/*')}</div>`,
          )
          .join('') +
        `<div class="row" style="margin-top:10px">${locked ? '' : '<button type="button" class="btn small" id="autoDress">自动搭配一套</button>'}` +
        `<small class="grow" style="color:var(--os-color-text-muted)">${locked ? '已有片段已锁定参考素材' : ''}</small>` +
        `<button type="button" class="btn primary" id="saveCostume">保存参考</button><button type="button" class="btn small" id="forkDress">复制换装</button></div>`,
      onOpen: (dlg) => wireReferences(dlg, { t, refs, media, locked }),
    })
  }

  function referencePreview(f, src, name) {
    if (!f) return ''
    return f.type.startsWith('video/')
      ? `<video controls src="${src}" style="width:100%;max-height:150px;object-fit:contain;border-radius:8px"></video>`
      : `<img src="${src}" alt="${esc(name || '')}" style="width:100%;max-height:150px;object-fit:contain;border-radius:8px">`
  }

  function wireReferences(dlg, draft) {
    const { t, refs, media, locked } = draft
    const fields = $$('input[type="file"]', dlg)
    const show = (i) => {
      const slot = $('#refSlot' + i, dlg)
      if (!slot) return
      const src = media[i]
      const f = tempFiles.get(src)
      slot.innerHTML =
        referencePreview(f, src, refs[i]) +
        `<div class="row"><small class="grow" style="color:var(--os-color-text-muted)">${esc(refs[i] || '未上传')}${src && !f ? ' · 请重新关联' : ''}</small>${locked || !refs[i] ? '' : `<button type="button" class="btn small" data-rm-ref="${i}">移除</button>`}</div>`
      const rm = $(`[data-rm-ref="${i}"]`, slot)
      if (rm)
        rm.addEventListener('click', () => {
          delete refs[i]
          delete media[i]
          if (fields[i]) fields[i].value = ''
          show(i)
        })
    }
    for (let i = 0; i < 4; i++) show(i)
    if (locked) {
      $$('select', dlg).forEach((el) => (el.disabled = true))
      return
    }
    fields.forEach((el, i) =>
      el.addEventListener('change', () => {
        const file = el.files[0]
        if (!file) return
        if (!/^(video|image)\//.test(file.type)) return report('请选择图片或视频')
        refs[i] = file.name
        media[i] = localURL(file)
        show(i)
      }),
    )
    const setSample = (name) => {
      refs[3] = name + ' · 示例'
      delete media[3]
      if (fields[3]) fields[3].value = ''
      show(3)
    }
    wireSamples(dlg, setSample)
    $('#saveCostume', dlg).addEventListener('click', () => {
      const before = signature()
      t.refs = refs
      t.refMedia = media
      t.outfit = $('#wardrobe', dlg).value
      t.clothing = $('#clothing', dlg).value
      t.backdrop = $('#backdrop', dlg).value
      if (before !== signature()) invalidate(t)
      markDraft()
      closeSheet()
      jmStudio.render()
    })
    $('#forkDress', dlg).addEventListener('click', () => jmStudio.forkTask(true))
  }

  function wireSamples(dlg, setSample) {
    const browse = (kind) => {
      const list = kind === 'wardrobe' ? WARDROBE : SCENES
      const box = $('#packBox', dlg)
      box.innerHTML = `<div class="shelf" style="margin-bottom:10px">${list
        .map((n, i) => `<button type="button" class="tile" data-pack="${kind}:${i}">${artBox('', POS[i % POS.length])}<div class="meta"><b>${esc(n)}</b></div></button>`)
        .join('')}</div>`
      $$('[data-pack]', box).forEach((b) =>
        b.addEventListener('click', () => {
          const [k, idx] = b.dataset.pack.split(':')
          const name = (k === 'wardrobe' ? WARDROBE : SCENES)[Number(idx)]
          if (k === 'wardrobe') {
            $('#wardrobe', dlg).value = '逐段指定'
            $('#clothing', dlg).value = name
          } else $('#backdrop', dlg).value = name
          setSample(name)
          box.replaceChildren()
        }),
      )
    }
    const bw = $('#browseWardrobe', dlg)
    if (bw) bw.addEventListener('click', () => browse('wardrobe'))
    const bs = $('#browseScene', dlg)
    if (bs) bs.addEventListener('click', () => browse('scene'))
    const ad = $('#autoDress', dlg)
    if (ad)
      ad.addEventListener('click', () => {
        const v = WARDROBE[Math.floor(Math.random() * WARDROBE.length)]
        $('#wardrobe', dlg).value = '逐段指定'
        $('#clothing', dlg).value = v
        setSample(v)
      })
  }

  Object.assign(jmStudio, { storyboard, routePlan, costumes })
})()
