/* Optisensus · 即梦工作台：口播任务、分镜、报价、复核、合成与模板（离线演示） */
;(function () {
  'use strict'
  const { $, $$, esc, ico, store, toast, sheet, closeSheet, report, pick, input, note, checkBox, artBox, filePick, waves } = OS

  const view = $('#view')
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2))
  const clone = (v) => JSON.parse(JSON.stringify(v))
  const POS = ['50% 55%', '82% 30%', '18% 72%', '62% 42%']
  const tempFiles = new Map()

  const PLACES = ['产品工厂', '别墅生活', '豪华游艇', '豪华游船', '海边出行', '城市日常']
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

  /* ─────────────── 任务状态 ─────────────── */

  let tasks = store.get('jmTasks', [
    { name: '沙丘之上', text: '日落前的最后五分钟，风把沙丘一层层推向远方。\n沿着这条金色的山脊，和我一起走进暮色。', tour: false },
    { name: '黄昏漫游', text: '跟我从营地出发，沿着这条小路走到观景台。\n今天的最后一站，是落日下的沙海。', tour: true },
  ])
  let current = Math.min(store.get('jmCurrent', 0), Math.max(0, tasks.length - 1))
  if (current < 0) current = 0
  const recycle = store.get('jmRecycle', [])
  const people = store.get('jmPeople', [{ name: '阿宁 · 温暖叙述' }, { name: '小禾 · 明快自然' }])
  let preferred = store.get('jmPreferred', 0)
  let authorized = true
  const state = { portraitIdx: 0, portraitRun: false }

  function markDraft() {
    store.set('jmTasks', tasks)
    store.set('jmCurrent', current)
    store.set('jmRecycle', recycle)
    store.set('jmPeople', people)
    store.set('jmPreferred', preferred)
  }

  function task() {
    const t = tasks[current] || tasks[0]
    if (!Array.isArray(t.checks)) t.checks = []
    return t
  }

  function parts() {
    return task().text.split('\n').map((s) => s.trim()).filter(Boolean)
  }

  function signature() {
    const t = task()
    return JSON.stringify([t.text, t.story, t.person, t.voice, t.tour, t.place, t.lens, t.route, t.plan, t.refs, t.refMedia, t.outfit, t.clothing, t.backdrop, t.durations, t.hints, t.tails])
  }

  function validParts() {
    return !task().waiting && task().signature === signature() && parts().length > 0 && task().stage !== '已暂停'
  }

  function hasClip(i) {
    const t = task()
    return t.signature === signature() && !t.waiting && !!(t.clips?.[i] || t.regenerated?.[i] || t.receipt)
  }

  const amount = (t = task()) => Number(t.spent || 0)
  const budget = (t = task()) => Number(t.budget || 600)

  function invalidate(t = task()) {
    if (t.waiting) return
    t.stage = '草稿'
    t.signature = ''
    t.checks = []
    t.waiting = false
    t.regenerated = {}
  }

  function allowed(cost = 0) {
    if (!authorized) {
      platformLogin()
      return false
    }
    if (cost + amount() > budget()) {
      budgetPanel()
      report('余额不足，还差 ' + (cost + amount() - budget()) + ' 积分')
      return false
    }
    return true
  }

  function localURL(file) {
    const url = URL.createObjectURL(file)
    tempFiles.set(url, file)
    return url
  }

  function mvDownload(file, name) {
    OS.download(name, file, file.type)
  }

  function mediaEvent(el, event) {
    return new Promise((resolve, reject) => {
      const stop = new AbortController()
      const timer = setTimeout(fail, 8000)
      function finish() {
        clearTimeout(timer)
        stop.abort()
      }
      function fail() {
        finish()
        reject(Error('媒体无法解码或定位，请检查文件'))
      }
      el.addEventListener(event, () => { finish(); resolve() }, { signal: stop.signal })
      el.addEventListener('error', fail, { signal: stop.signal })
    })
  }

  async function soundData(src) {
    const blob = tempFiles.get(src)
    if (!blob) throw new Error('请选择本地文件')
    const ctx = new AudioContext()
    try {
      return await ctx.decodeAudioData(await blob.arrayBuffer())
    } finally {
      void ctx.close()
    }
  }

  /* ─────────────── 主界面 ─────────────── */

  function tourOf(t) {
    return TOURS[Math.max(0, PLACES.indexOf(t.place || PLACES[0]))] || TOURS[0]
  }

  function jmPage(t, list) {
    const pSel = t.person ?? preferred
    const vSel = t.voice ?? preferred
    const idx = state.portraitIdx
    return (
      `<div class="jm-layout">` +
      `<aside class="jm-side">` +
      `<div class="jm-brand"><span class="overline">Dream · Studio</span><h3>即梦工作台</h3></div>` +
      `<button type="button" class="jm-new" id="createTask"><span aria-hidden="true">＋</span>新建口播任务</button>` +
      `<div class="jm-side-label"><span>口播任务</span><span class="jm-count">${tasks.length}</span></div>` +
      `<div class="jm-tasks" id="taskList">` +
      tasks
        .map(
          (a, i) =>
            `<button type="button" class="task-item${i === current ? ' on' : ''}" data-task="${i}"${i === current ? ' aria-current="true"' : ''}>` +
            `<span class="task-no" aria-hidden="true">0${i + 1}</span>` +
            `<span class="task-thumb" style="background-position:${i % 2 ? 'right' : 'center'}" aria-hidden="true"></span>` +
            `<span class="task-copy"><b>${esc(a.name)}</b><small>${a.tour ? '场景带看' : '连续口播'}</small></span></button>`,
        )
        .join('') +
      `</div>` +
      `<div class="jm-side-tools">` +
      `<button type="button" class="jm-tool" id="personLibBtn" aria-label="人物与音色">${ico('users')}<span>人物与音色</span></button>` +
      `<button type="button" class="jm-tool" id="foldTasks" aria-label="全部折叠任务">${ico('layout')}<span>全部折叠</span></button>` +
      `<button type="button" class="jm-tool" id="trashBtn" aria-label="回收站">${ico('trash')}<span>回收站</span></button>` +
      `<button type="button" class="jm-tool" id="settingsBtn" aria-label="应用设置">${ico('settings')}<span>应用设置</span></button>` +
      `<button type="button" class="jm-tool" id="authBtn" aria-label="模型授权">${ico('shield')}<span>模型授权</span></button>` +
      `</div>` +
      `<small class="jm-side-note">仅本页演示 · 不调用付费模型</small>` +
      `</aside>` +
      `<section class="jm-main">` +
      `<header class="jm-head"><div class="jm-head-title"><span class="overline">即梦工作台 / 口播任务</span><h1>${esc(t.name)}</h1></div>` +
      `<div class="jm-head-meta"><small id="jmStatus">已保存到当前标签页</small><button type="button" class="jm-save" id="saveTask">保存全部修改</button></div></header>` +
      (t.waiting
        ? `<div class="pending-banner">${ico('clock')}<b>提交待核对</b><span class="grow">原单 ${esc(t.waiting.slice(0, 8))} · 未核对前暂停生成和修改</span><button type="button" class="btn small primary" id="checkOrder">核对原单</button></div>`
        : '') +
      `<div class="jm-toolbar" role="toolbar" aria-label="任务操作">` +
      `<button type="button" class="jm-tool" id="renameBtn" aria-label="任务改名">${ico('pen')}<span>任务改名</span></button>` +
      `<button type="button" class="jm-tool" id="filesBtn" aria-label="任务文件">${ico('folder')}<span>任务文件</span></button>` +
      `<button type="button" class="jm-tool" id="templatesBtn" aria-label="使用模板">${ico('book')}<span>使用模板</span></button>` +
      `<button type="button" class="jm-tool" id="remakeBtn" aria-label="历史与重制">${ico('history')}<span>历史与重制</span></button>` +
      `<button type="button" class="jm-tool" id="recoveryBtn" aria-label="中断恢复">${ico('refresh-cw')}<span>中断恢复</span></button>` +
      `<button type="button" class="jm-tool" id="removeBtn" aria-label="移入回收站">${ico('trash')}<span>移入回收站</span></button>` +
      `</div>` +
      `<div class="jm-desk">` +
      `<div class="jm-edit-col">` +
      `<section class="jm-panel jm-mode"><div class="jm-panel-head"><span class="overline">Mode</span><h2>生成方式</h2>` +
      `<div class="seg" role="radiogroup" aria-label="视频生成方式"><label><input type="radio" name="jmMode" value="0"${!t.tour ? ' checked' : ''}><span>连续口播</span></label><label><input type="radio" name="jmMode" value="1"${t.tour ? ' checked' : ''}><span>场景带看</span></label></div></div>` +
      `<div class="pair" id="places"${t.tour ? '' : ' hidden'}>` +
      pick('主要场景', PLACES, 'place', t.place || PLACES[0]) +
      pick('拍摄方式', ['他人拍摄', '手持自拍'], 'lens', t.lens || '他人拍摄') +
      `</div>` +
      `<div class="jm-inline-tools"><button type="button" class="jm-mini" id="costumesBtn">${ico('image')}服装与场景</button><button type="button" class="jm-mini" id="routeBtn">${ico('map')}行程安排</button><button type="button" class="jm-mini" id="storyBtn">${ico('film')}分镜与提示词</button></div>` +
      `</section>` +
      `<section class="jm-panel jm-script-panel card"><div class="jm-panel-head"><span class="overline">Script</span><h2>口播文案</h2><small id="charCount">${t.text.length} 字</small></div>` +
      `<label class="sr-only" for="script">口播文案</label><textarea id="script" placeholder="输入口播文案，每行一个片段…" aria-label="口播文案">${esc(t.text)}</textarea>` +
      `<div class="jm-script-foot"><small>每行一个片段</small><button type="button" class="jm-split" id="splitBtn">预览分段 →</button></div>` +
      `<div class="jm-inline-tools"><button type="button" class="jm-mini" id="transcribeBtn">${ico('mic')}从对标视频提取</button><button type="button" class="jm-mini" id="speedBtn">${ico('clock')}语速校准与均衡分段</button></div>` +
      `</section>` +
      `<section class="jm-panel jm-cast"><div class="jm-panel-head"><span class="overline">Cast</span><h2>人物与音色</h2></div><div class="pair">` +
      `<label class="field"><span>人物</span><select id="person">${people.map((p, i) => `<option value="${i}"${p.removed ? ' disabled' : ''}${pSel === i ? ' selected' : ''}>${esc(p.name.split(' · ')[0])}${p.removed ? '（已移除）' : ''}</option>`).join('')}</select></label>` +
      `<label class="field"><span>音色</span><select id="voice">${people.map((p, i) => `<option value="${i}"${p.removed ? ' disabled' : ''}${vSel === i ? ' selected' : ''}>${esc(p.name.split(' · ')[1] || p.name)}${p.removed ? '（已移除）' : ''}</option>`).join('')}</select></label>` +
      `</div></section>` +
      `</div>` +
      `<div class="jm-stage-col">` +
      `<section class="jm-panel jm-stage"><div class="jm-panel-head"><span class="overline">Preview</span><h2>分镜预览</h2><small>示意画面</small></div>` +
      `<div class="portrait${state.portraitRun ? ' running' : ''}" id="screen"><div class="scene" style="background-position:${idx % 2 ? 'right' : 'center'};background-size:${idx % 2 ? '135%' : 'cover'}"></div><span class="jm-frame-corners" aria-hidden="true"></span><button type="button" class="play" id="playBtn" aria-label="播放或暂停镜头动效">${ico(state.portraitRun ? 'pause' : 'play')}</button><p id="line" class="jm-line">${esc(list[idx] || '填写文案后预览')}</p></div>` +
      `</section>` +
      `<section class="jm-panel jm-run"><div class="jm-panel-head"><span class="overline">Run</span><h2>生成与复核</h2><span class="tag" id="stageTag">${esc(t.stage || '草稿')}</span></div>` +
      `<div class="jm-run-row"><button type="button" class="jm-mini" id="budgetBtn">${ico('bolt')}预算 ${budget()} 积分</button><button type="button" class="jm-mini" id="personPick">${esc(people[pSel]?.name || '选择人物与音色')}</button></div>` +
      `<button type="button" class="jm-quote" id="quoteBtn">检查素材与报价</button>` +
      `<div class="jm-run-row"><button type="button" class="jm-mini" id="reviewBtn">${ico('list')}复核片段</button><button type="button" class="jm-mini" id="joinBtn">${ico('layers')}合成已有片段</button></div>` +
      (t.stage === '已暂停' ? `<button type="button" class="jm-export" id="resumeBtn">继续剩余片段</button>` : '') +
      (t.stage === '已合成' ? `<button type="button" class="jm-quote" id="exportBtn">成片与剪辑草稿</button>` : '') +
      `</section>` +
      `<section class="jm-panel jm-cues"><div class="jm-panel-head"><span class="overline">Segments</span><h2>分段台词</h2></div><div id="lines" class="segment-list"></div></section>` +
      `</div>` +
      `</div>` +
      `</section>` +
      `</div>`
    )
  }

  function lines(index = 0) {
    const t = task()
    const list = parts()
    if (index >= list.length) index = 0
    state.portraitIdx = index
    const count = $('#charCount')
    if (count) count.textContent = t.text.length + ' 字'
    const host = $('#lines')
    if (host) {
      host.innerHTML =
        list
          .map(
            (l, i) =>
              `<button type="button" class="segment${i === index ? ' active' : ''}" data-line="${i}"><span class="seg-no">${String(i + 1).padStart(2, '0')}</span><span class="seg-text">${esc(l)}</span></button>`,
          )
          .join('') || '<p class="lead" style="margin:0">填写文案后生成分段</p>'
      $$('[data-line]', host).forEach((b) => b.addEventListener('click', () => lines(Number(b.dataset.line))))
    }
    const line = $('#line')
    if (line) {
      line.textContent = list[index] || '填写文案后预览'
      line.classList.remove('flash')
      void line.offsetWidth
      line.classList.add('flash')
    }
    const screen = $('#screen .scene')
    if (screen) {
      screen.style.backgroundPosition = index % 2 ? 'right' : 'center'
      screen.style.backgroundSize = index % 2 ? '135%' : 'cover'
    }
  }

  function dirty() {
    const s = $('#jmStatus')
    if (s) s.textContent = '未保存'
  }

  function setMode(t, v) {
    t.tour = !!v
    const places = $('#places')
    if (places) places.hidden = !t.tour
    $$('input[name="jmMode"]').forEach((r) => (r.checked = Number(r.value) === Number(!!v)))
    dirty()
    markDraft()
  }

  function changeTaskMode(key, oldValue, nextValue) {
    const t = task()
    if (t[key] === nextValue) return
    if (t.signature === signature() && parts().some((_, i) => hasClip(i))) {
      const el = $('#' + key)
      if (el) el.value = oldValue == null ? '' : String(oldValue)
      toast('已有片段，复制任务后可调整人物和场景')
      return
    }
    t[key] = nextValue
    if (key === 'lens' && t.plan) t.plan[1] = nextValue
    invalidate(t)
    dirty()
    markDraft()
    if (key === 'person' || key === 'voice') {
      const pp = $('#personPick')
      if (pp) pp.textContent = people[t.person ?? preferred]?.name || '选择人物与音色'
    }
  }

  function wireJm(t) {
    $('#createTask').addEventListener('click', createTask)
    $('#personLibBtn').addEventListener('click', personLib)
    $('#foldTasks').addEventListener('click', (ev) => {
      const items = $$('.task-item')
      const hide = !items[0]?.hidden
      items.forEach((x) => (x.hidden = hide))
      ev.currentTarget.textContent = hide ? '全部展开' : '全部折叠'
    })
    $('#trashBtn').addEventListener('click', trash)
    $('#settingsBtn').addEventListener('click', settingsPage)
    $('#authBtn').addEventListener('click', platformLogin)
    $$('[data-task]').forEach((b) =>
      b.addEventListener('click', () => {
        current = Number(b.dataset.task)
        state.portraitIdx = 0
        closeSheet()
        render()
      }),
    )
    $('#saveTask').addEventListener('click', () => {
      markDraft()
      const s = $('#jmStatus')
      if (s) s.textContent = '已保存到当前标签页'
      toast('已保存到当前标签页')
    })
    $('#renameBtn').addEventListener('click', taskTitle)
    $('#filesBtn').addEventListener('click', libraryFiles)
    $('#templatesBtn').addEventListener('click', templates)
    $('#remakeBtn').addEventListener('click', remakeTask)
    $('#recoveryBtn').addEventListener('click', recovery)
    $('#removeBtn').addEventListener('click', removeTask)
    $$('input[name="jmMode"]').forEach((r) => r.addEventListener('change', () => setMode(t, Number(r.value))))
    const place = $('#place')
    if (place) place.addEventListener('change', (e) => changeTaskMode('place', t.place, e.target.value))
    const lens = $('#lens')
    if (lens) lens.addEventListener('change', (e) => changeTaskMode('lens', t.lens, e.target.value))
    $('#person').addEventListener('change', (e) => changeTaskMode('person', t.person ?? preferred, Number(e.target.value)))
    $('#voice').addEventListener('change', (e) => changeTaskMode('voice', t.voice ?? preferred, Number(e.target.value)))
    $('#costumesBtn').addEventListener('click', costumes)
    $('#routeBtn').addEventListener('click', routePlan)
    $('#storyBtn').addEventListener('click', storyboard)
    const script = $('#script')
    script.addEventListener('input', () => {
      t.text = script.value
      invalidate(t)
      const tag = $('#stageTag')
      if (tag) tag.textContent = '草稿'
      dirty()
      lines()
      markDraft()
    })
    $('#splitBtn').addEventListener('click', () => {
      lines()
      const host = $('#lines')
      host.scrollIntoView({ block: 'nearest' })
      host.querySelector('button')?.focus()
    })
    $('#transcribeBtn').addEventListener('click', () => transcribe())
    $('#speedBtn').addEventListener('click', speedPanel)
    $('#budgetBtn').addEventListener('click', budgetPanel)
    $('#personPick').addEventListener('click', personLib)
    $('#quoteBtn').addEventListener('click', quote)
    $('#reviewBtn').addEventListener('click', reviewParts)
    $('#joinBtn').addEventListener('click', joinParts)
    const resume = $('#resumeBtn')
    if (resume) resume.addEventListener('click', recovery)
    const exp = $('#exportBtn')
    if (exp) exp.addEventListener('click', () => exportTask())
    $('#playBtn').addEventListener('click', (ev) => {
      state.portraitRun = !state.portraitRun
      const screen = $('#screen')
      screen.classList.toggle('running', state.portraitRun)
      ev.currentTarget.innerHTML = ico(state.portraitRun ? 'pause' : 'play')
    })
    const check = $('#checkOrder')
    if (check) check.addEventListener('click', recovery)
    lines()
  }

  function lockEditor() {
    $$('.jm-main input, .jm-main textarea, .jm-main select, .jm-main button').forEach((el) => {
      if (el.id !== 'checkOrder' && el.id !== 'recoveryBtn') el.disabled = true
    })
    const lib = $('#personLibBtn')
    if (lib) lib.disabled = true
  }

  function createTask() {
    tasks.unshift({ name: '新建口播 ' + (tasks.length + 1), text: '', tour: false, person: preferred, voice: preferred })
    current = 0
    state.portraitIdx = 0
    markDraft()
    render()
    $('#script')?.focus()
  }

  /* ─────────────── 人物与音色 / 授权 / 设置 ─────────────── */

  function applyPerson(i) {
    const p = people[i]
    if (!p || p.removed) return
    const t = task()
    if (t.signature === signature() && parts().some((_, j) => hasClip(j))) return report('已有片段，请复制任务后再替换素材')
    t.person = t.voice = i
    invalidate(t)
    markDraft()
    closeSheet()
    render()
  }

  function personLib() {
    const active = people.map((p, i) => ({ ...p, i })).filter((p) => !p.removed)
    sheet({
      title: '人物与音色素材库',
      overline: 'People',
      html:
        `<div class="shelf">${active
          .map(
            (p) =>
              `<button type="button" class="tile" data-person="${p.i}">${artBox('', POS[p.i % POS.length])}<div class="meta"><b>${esc(p.name)}</b><small>${p.i === preferred ? '默认人物' : '点击选用'}</small></div></button>`,
          )
          .join('')}</div>` +
        input('名称', '', 'personName') +
        filePick('人物参考', 'video/*,image/*') +
        filePick('音色参考', 'audio/*') +
        `<div class="row" style="margin-top:10px"><button type="button" class="btn primary" id="createPerson">保存当前素材</button><button type="button" class="btn" id="managePeople">管理素材</button><button type="button" class="btn" id="peopleBin">素材回收站</button></div>`,
      onOpen(dlg) {
        $$('[data-person]', dlg).forEach((b) => b.addEventListener('click', () => applyPerson(Number(b.dataset.person))))
        $('#createPerson', dlg).addEventListener('click', createPerson)
        $('#managePeople', dlg).addEventListener('click', () => managePeople(false))
        $('#peopleBin', dlg).addEventListener('click', () => managePeople(true))
      },
    })
  }

  function createPerson() {
    const name = $('#personName').value.trim()
    if (!name) {
      $('#personName').focus()
      return
    }
    const files = $$('#osSheet input[type="file"]').map((el) => el.files[0]?.name).filter(Boolean)
    people.push({ name, files })
    if (preferred < 0 && files.length === 2) preferred = people.length - 1
    markDraft()
    personLib()
  }

  function managePeople(bin) {
    const rows = people.map((p, i) => ({ p, i })).filter(({ p }) => !!p.removed === !!bin)
    sheet({
      title: bin ? '素材回收站' : '管理素材',
      overline: 'Library',
      html:
        (rows
          .map(({ p, i }) =>
            bin
              ? `<div class="card" style="margin-bottom:10px"><h3>${esc(p.name)}</h3><button type="button" class="btn small" data-restore="${i}">恢复</button></div>`
              : `<div class="card" style="margin-bottom:10px"><h3>${esc(p.name)}${preferred === i ? ' · 默认' : ''}</h3>` +
                `<small style="display:block;color:var(--os-color-text-muted);margin-bottom:6px">${esc((p.files || []).join(' · ') || '未附加参考素材')}</small>` +
                input('名称', p.name, 'p' + i) +
                `<div class="row"><button type="button" class="btn small" data-save-person="${i}">保存名称</button>` +
                (preferred === i ? `<button type="button" class="btn small" data-unset-default>取消默认</button>` : `<button type="button" class="btn small" data-set-default="${i}">设为默认</button>`) +
                `<button type="button" class="btn small danger" data-remove-person="${i}">删除</button></div></div>`,
          )
          .join('') || '<p class="lead">暂无素材</p>') +
        `<div class="row" style="margin-top:10px"><button type="button" class="btn" id="backPeople">返回素材库</button>${bin ? '' : '<button type="button" class="btn" id="toBin">素材回收站</button>'}</div>`,
      onOpen(dlg) {
        $('#backPeople', dlg).addEventListener('click', personLib)
        const tb = $('#toBin', dlg)
        if (tb) tb.addEventListener('click', () => managePeople(true))
        $$('[data-restore]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const i = Number(b.dataset.restore)
            people[i].removed = false
            if (preferred < 0 && (!people[i].files || people[i].files.length === 2)) preferred = i
            markDraft()
            managePeople(true)
          }),
        )
        $$('[data-save-person]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const i = Number(b.dataset.savePerson)
            people[i].name = $('#p' + i, dlg).value.trim() || people[i].name
            markDraft()
            managePeople(false)
          }),
        )
        $$('[data-set-default]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const i = Number(b.dataset.setDefault)
            if ((people[i].files || []).length < 2) return report('请补齐人物与音色素材')
            preferred = i
            markDraft()
            managePeople(false)
          }),
        )
        const un = $('[data-unset-default]', dlg)
        if (un)
          un.addEventListener('click', () => {
            preferred = -1
            markDraft()
            managePeople(false)
          })
        $$('[data-remove-person]', dlg).forEach((b) => b.addEventListener('click', () => confirmRemovePerson(Number(b.dataset.removePerson))))
      },
    })
  }

  function confirmRemovePerson(i) {
    sheet({
      title: '删除素材',
      overline: 'Remove',
      html:
        `<p class="lead">${esc(people[i].name)} 将移至回收站，已创建的任务仍保留选择。</p>` +
        `<div class="row"><button type="button" class="btn" id="crpCancel">取消</button><button type="button" class="btn primary" id="crpOk">确认删除</button></div>`,
      onOpen(dlg) {
        $('#crpCancel', dlg).addEventListener('click', () => managePeople(false))
        $('#crpOk', dlg).addEventListener('click', () => {
          people[i].removed = true
          if (preferred === i) preferred = -1
          markDraft()
          managePeople(false)
        })
      },
    })
  }

  function platformLogin() {
    sheet({
      title: '平台登录与模型授权',
      overline: 'Auth',
      html:
        `<div class="card"><h3>演示账号</h3><p class="lead">creator@example.test · ${authorized ? '已授权' : '未授权'}</p>` +
        `<div class="row"><button type="button" class="btn primary" id="toggleAuth">${authorized ? '撤销模拟授权' : '模拟登录并授权'}</button><button type="button" class="btn" id="authSettings">模型与设置</button><button type="button" class="btn" id="authCheck">检查生成页面</button></div></div>` +
        `<p class="lead" style="margin-top:10px">仅切换演示状态，无需密码或密钥。</p>`,
      onOpen(dlg) {
        $('#toggleAuth', dlg).addEventListener('click', () => {
          authorized = !authorized
          platformLogin()
        })
        $('#authSettings', dlg).addEventListener('click', settingsPage)
        $('#authCheck', dlg).addEventListener('click', () => report(authorized ? '模拟检查通过，不扣积分' : '尚未授权'))
      },
    })
  }

  function settingsPage() {
    const prefs = store.get('jmSettings', [])
    sheet({
      title: '模型与设置',
      overline: 'Settings',
      html:
        pick('对话模型', ['百炼 · 示例档案'], 'jmDialog') +
        pick('视频生成', ['Seedance · 示例档案'], 'jmVideo') +
        pick('语音转写', ['文件转写', '实时输入'], 'stt', prefs[0]) +
        pick('语音合成', ['温暖叙述', '自然明快'], 'speech', prefs[1]) +
        `<p class="lead">离线界面演示，不连接模型或读取密钥。</p>` +
        `<button type="button" class="btn primary" id="saveSettings">完成</button>`,
      onOpen(dlg) {
        $('#saveSettings', dlg).addEventListener('click', () => {
          store.set('jmSettings', [$('#stt', dlg).value, $('#speech', dlg).value])
          closeSheet()
        })
      },
    })
  }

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
      onOpen(dlg) {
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
        $('#revBtn', dlg).addEventListener('click', () => {
          const cur = snapshot()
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
        })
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
      },
    })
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
      if (!anchor || !anchor.isConnected || !$('#osSheet')?.open) return
      const range = d.range.match(/^\s*(\d+(?:\.\d+)?)\s*(?:至|到|[-~])\s*(结束|\d+(?:\.\d+)?)\s*$/)
      const start = Number(range?.[1])
      const end = range?.[2] === '结束' ? media.duration : Number(range?.[2])
      if (!(start >= 0 && start < end && end <= media.duration && Number.isFinite(end))) return report('请输入有效范围，例如 0 至结束')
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
        onOpen(dlg) {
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
        },
      })
    } catch (e) {
      if (anchor && anchor.isConnected && $('#osSheet')?.open) report(e.message)
    }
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

  /* ─────────────── 分镜 / 行程 / 服装 ─────────────── */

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
          render()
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
          render()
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
      onOpen(dlg) {
        const fields = $$('input[type="file"]', dlg)
        const show = (i) => {
          const slot = $('#refSlot' + i, dlg)
          if (!slot) return
          const src = media[i]
          const f = tempFiles.get(src)
          slot.innerHTML =
            (f
              ? f.type.startsWith('video/')
                ? `<video controls src="${src}" style="width:100%;max-height:150px;object-fit:contain;border-radius:8px"></video>`
                : `<img src="${src}" alt="${esc(refs[i] || '')}" style="width:100%;max-height:150px;object-fit:contain;border-radius:8px">`
              : '') +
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
              refs[3] = name + ' · 示例'
              delete media[3]
              if (fields[3]) fields[3].value = ''
              show(3)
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
            refs[3] = v + ' · 示例'
            delete media[3]
            if (fields[3]) fields[3].value = ''
            show(3)
          })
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
          render()
        })
        $('#forkDress', dlg).addEventListener('click', () => forkTask(true))
      },
    })
  }

  /* ─────────────── 预算 / 报价 / 生成 ─────────────── */

  function budgetPanel() {
    sheet({
      title: '积分预算',
      overline: 'Budget',
      html:
        input('预算上限', String(task().budget || 600), 'amount', 'number') +
        `<p class="lead" id="budgetInvalid" hidden style="color:var(--os-color-danger)">请输入正整数</p>` +
        `<button type="button" class="btn primary" id="saveBudget">保存积分预算</button>`,
      onOpen(dlg) {
        $('#saveBudget', dlg).addEventListener('click', () => {
          const n = Number($('#amount', dlg).value)
          if (Number.isSafeInteger(n) && n > 0) {
            task().budget = n
            markDraft()
            closeSheet()
            render()
          } else $('#budgetInvalid', dlg).hidden = false
        })
      },
    })
  }

  function quote() {
    if (task().waiting) return recovery()
    const price = parts().length * 30
    const cap = budget()
    const spent = amount()
    sheet({
      title: '检查素材与报价',
      overline: 'Quote',
      html:
        `<p class="lead">示例素材 · ${parts().length} 段</p>` +
        `<p class="serif" style="font-size:30px;margin:6px 0">${price} / ${cap} 积分</p>` +
        `<p class="lead">已消费 ${spent} · 剩余 ${Math.max(0, cap - spent)} · 差额 ${Math.max(0, price + spent - cap)}<br>每段按 30 积分模拟，不产生真实费用。</p>` +
        (!authorized
          ? `<button type="button" class="btn primary" id="quoteAuth">模拟登录并授权</button>`
          : !price
            ? `<p class="lead">请先输入文案</p>`
            : price + spent > cap
              ? `<button type="button" class="btn primary" id="quoteBudget">预算不足 · 调整预算</button>`
              : `<div class="row"><button type="button" class="btn primary" id="runSample">开始模拟生成</button><button type="button" class="btn" id="interruptRun">模拟提交中断</button></div>`),
      onOpen(dlg) {
        const qa = $('#quoteAuth', dlg)
        if (qa) qa.addEventListener('click', platformLogin)
        const qb = $('#quoteBudget', dlg)
        if (qb) qb.addEventListener('click', budgetPanel)
        const rs = $('#runSample', dlg)
        if (rs) rs.addEventListener('click', runSample)
        const ir = $('#interruptRun', dlg)
        if (ir) ir.addEventListener('click', interruptRun)
      },
    })
  }

  function resetClips(t) {
    Object.assign(t, { versions: {}, variants: {}, voiceReview: {}, picked: {}, checks: [], clips: {}, regenerated: {}, receipt: null })
  }

  function finishRun(t, id, cost) {
    resetClips(t)
    delete t.beforeOrder
    t.spent = amount() + cost
    t.stage = '待复核'
    t.waiting = false
    t.signature = signature()
    t.receipt = id
    markDraft()
    closeSheet()
    render()
  }

  function runSample() {
    const t = task()
    const cost = parts().length * 30
    if (t.waiting) return recovery()
    if (!cost || !allowed(cost)) return
    finishRun(t, uid(), cost)
    toast('已载入示例片段，不产生费用')
  }

  function interruptRun() {
    const t = task()
    if (t.waiting) return recovery()
    if (!parts().length || !allowed(parts().length * 30)) return
    t.beforeOrder = { signature: t.signature || '', stage: t.stage || '草稿', checks: [...(t.checks || [])] }
    t.waiting = uid()
    t.signature = signature()
    t.stage = '已暂停'
    t.checks = []
    markDraft()
    closeSheet()
    render()
    recovery()
  }

  function resumeRun(download) {
    const t = task()
    if (!allowed()) return
    if (t.signature !== signature()) return report('文案或参考已变化，请重新核对')
    if (t.waiting) {
      const result = $('#matchRun')?.value
      if (result === '无匹配') {
        sheet({
          title: '原单尚未查到',
          overline: 'Recovery',
          html:
            `<p class="lead">查询未命中不能证明未受理。仅在确认未受理后允许重新提交。</p>` +
            `<div class="row"><button type="button" class="btn" id="keepQuery">继续查单</button><button type="button" class="btn primary" id="releaseOrder">模拟确认未受理</button></div>`,
          onOpen(dlg) {
            $('#keepQuery', dlg).addEventListener('click', recovery)
            $('#releaseOrder', dlg).addEventListener('click', releaseOrder)
          },
        })
        return
      }
      if (result !== '唯一匹配') return report('无法唯一匹配完整任务，请核对后重试')
      const cost = parts().length * 30
      if (!allowed(cost)) return
      finishRun(t, t.waiting, cost)
    } else {
      t.stage = '待复核'
      markDraft()
      render()
    }
    if (download) {
      sheet({
        title: '已取回片段',
        overline: 'Recovery',
        html: `<div class="row"><button type="button" class="btn" id="dlPulled">下载示例视频</button><button type="button" class="btn primary" id="goReview">复核片段</button></div>`,
        onOpen(dlg) {
          $('#dlPulled', dlg).addEventListener('click', (ev) => OS.recordDemo(ev.currentTarget))
          $('#goReview', dlg).addEventListener('click', reviewParts)
        },
      })
    } else reviewParts()
  }

  function releaseOrder() {
    const t = task()
    if (!t.waiting) return
    Object.assign(t, t.beforeOrder || { stage: '草稿', signature: '', checks: [] })
    delete t.beforeOrder
    t.waiting = false
    markDraft()
    closeSheet()
    render()
    quote()
  }

  function recovery() {
    const t = task()
    const same = t.signature === signature() && parts().length > 0
    sheet({
      title: '中断恢复与停止',
      overline: 'Recovery',
      html:
        `<div class="card" style="margin-bottom:10px"><h3>${esc(t.name)}</h3><small style="display:block;color:var(--os-color-text-muted)">${esc(t.stage || '草稿')} · ${same ? (t.checks || []).filter(Boolean).length : 0} / ${parts().length} 段已复核</small>` +
        (t.waiting ? `<p class="lead" style="margin:8px 0">模拟任务 ${esc(t.waiting.slice(0, 8))}</p>` + pick('模拟查询', ['唯一匹配', '无匹配', '多个匹配', '文件不完整'], 'matchRun') : '') +
        `</div>` +
        (same
          ? `<div class="row" style="margin-bottom:8px"><button type="button" class="btn primary" id="resumeRemain">继续剩余片段</button><button type="button" class="btn" id="resumeDownload">继续等待并下载</button><button type="button" class="btn" id="stopLater">停止后续操作</button></div>`
          : `<div class="row" style="margin-bottom:8px"><button type="button" class="btn primary" id="recQuote">检查素材与报价</button></div>`) +
        (t.waiting ? '' : `<button type="button" class="btn small" id="recRemake">历史与重制</button>`),
      onOpen(dlg) {
        const rr = $('#resumeRemain', dlg)
        if (rr) rr.addEventListener('click', () => resumeRun(false))
        const rd = $('#resumeDownload', dlg)
        if (rd) rd.addEventListener('click', () => resumeRun(true))
        const sl = $('#stopLater', dlg)
        if (sl)
          sl.addEventListener('click', () => {
            task().stage = '已暂停'
            markDraft()
            closeSheet()
            render()
            recovery()
          })
        const rq = $('#recQuote', dlg)
        if (rq) rq.addEventListener('click', quote)
        const rm = $('#recRemake', dlg)
        if (rm) rm.addEventListener('click', remakeTask)
      },
    })
  }

  /* ─────────────── 历史 / 重制 ─────────────── */

  function forkTask(dress = false) {
    const origin = task()
    const t = clone(origin)
    origin.forkId = t.id = uid()
    delete t.forkId
    resetClips(t)
    t.outputs = []
    t.waiting = false
    invalidate(t)
    t.spent = 0
    t.rounds = []
    t.receipt = null
    t.clips = {}
    t.name += dress ? ' · 换装' : ' · 副本'
    tasks.unshift(t)
    current = 0
    markDraft()
    closeSheet()
    render()
    if (dress) costumes()
  }

  function archiveRound() {
    const t = task()
    if (t.signature) {
      t.rounds ??= []
      t.rounds.push(clone({ name: t.name, text: t.text, versions: t.versions, clips: t.clips, checks: t.checks, spent: amount(), stage: t.stage }))
    }
    resetClips(t)
    invalidate(t)
    t.clips = {}
    t.receipt = null
    t.versions = {}
    t.picked = {}
    markDraft()
    closeSheet()
    render()
  }

  function remakeTask() {
    const t = task()
    const forked = tasks.findIndex((x) => t.forkId && x.id === t.forkId)
    sheet({
      title: '历史与重制',
      overline: 'Remake',
      html:
        artBox(t.name) +
        `<div class="row" style="margin:10px 0"><button type="button" class="btn small" id="outputHistory">历史成片</button>` +
        (forked >= 0 ? `<button type="button" class="btn small" id="openFork">打开之前复制的任务</button>` : '') +
        `<button type="button" class="btn small" id="forkTask">复制任务</button><button type="button" class="btn small" id="forkDress">复制换装</button><button type="button" class="btn small" id="archiveRound">在当前任务重新制作</button></div>` +
        (t.rounds || [])
          .map(
            (r, i) =>
              `<div class="card" style="margin-bottom:10px"><h3>第 ${i + 1} 轮 · ${esc(r.stage)}</h3>${note(r.text, 'round' + i, '历史草稿')}<div class="row"><button type="button" class="btn small" data-dl-round="${i}">下载历史草稿</button><button type="button" class="btn small" data-stage-round="${i}">恢复到编辑框</button></div></div>`,
          )
          .join(''),
      onOpen(dlg) {
        $('#outputHistory', dlg).addEventListener('click', outputHistory)
        const of = $('#openFork', dlg)
        if (of)
          of.addEventListener('click', () => {
            current = forked
            markDraft()
            closeSheet()
            render()
          })
        $('#forkTask', dlg).addEventListener('click', () => forkTask(false))
        $('#forkDress', dlg).addEventListener('click', () => forkTask(true))
        $('#archiveRound', dlg).addEventListener('click', archiveRound)
        $$('[data-dl-round]', dlg).forEach((b) => b.addEventListener('click', () => OS.download('历史草稿.json', JSON.stringify(task().rounds[Number(b.dataset.dlRound)]))))
        $$('[data-stage-round]', dlg).forEach((b) => b.addEventListener('click', () => stageRound(Number(b.dataset.stageRound))))
      },
    })
  }

  function stageRound(i) {
    const owner = task()
    const base = owner.text
    const revision = signature()
    const source = owner.rounds?.[i]
    if (!source) return report('未找到本轮历史稿')
    closeSheet()
    $('#restorePanel')?.remove()
    const card = $('#script').closest('.card')
    card.insertAdjacentHTML(
      'afterbegin',
      `<div class="card" id="restorePanel" style="margin-bottom:10px"><h3>第 ${i + 1} 轮 · 待确认的草稿</h3>` +
        `<small style="display:block;color:var(--os-color-text-muted);margin-bottom:6px">下方任务正文仍保留原稿。保存会替换正文并重置片段复核。</small>` +
        note(source.text, 'roundDraft', '待确认的草稿') +
        `<div class="row"><button type="button" class="btn small" id="dropRound">放弃恢复</button><button type="button" class="btn small primary" id="keepRound">保存到当前任务</button></div>` +
        `<small id="roundError" role="alert" class="form-error" hidden></small></div>`,
    )
    const panel = $('#restorePanel')
    $('#dropRound', panel).addEventListener('click', () => panel.remove())
    $('#keepRound', panel).addEventListener('click', () => {
      const value = $('#roundDraft', panel).value.trim()
      const error = $('#roundError', panel)
      if (task() !== owner || signature() !== revision || owner.text !== base || owner.rounds[i] !== source) {
        error.hidden = false
        error.textContent = '任务已经变化，请重新打开历史稿'
        return
      }
      if (!value) {
        error.hidden = false
        error.textContent = '请填写草稿'
        return
      }
      panel.remove()
      if (value !== base) applySegments(value)
      else {
        markDraft()
        const st = $('#jmStatus')
        if (st) st.textContent = '已保存到当前任务'
      }
    })
    $('#roundDraft', panel).focus()
  }

  /* ─────────────── 片段复核 / 合成 / 导出 ─────────────── */

  const clipVersion = (t, i) => t.picked?.[i] || t.versions?.[i] || 1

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
    if (t.waiting) return recovery()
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
    render()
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

  function reviewParts() {
    if (task().waiting) return recovery()
    const t = task()
    if (!validParts()) {
      sheet({
        title: '复核片段',
        overline: 'Review',
        html: `<div class="row"><button type="button" class="btn primary" id="rvQuote">${t.stage === '已暂停' ? '继续剩余片段' : '检查素材与报价'}</button><button type="button" class="btn" id="rvImport">导入已有片段</button></div>`,
        onOpen(dlg) {
          $('#rvQuote', dlg).addEventListener('click', () => (t.stage === '已暂停' ? recovery() : quote()))
          $('#rvImport', dlg).addEventListener('click', () => clipImport())
        },
      })
      return
    }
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
          render()
        })
        $('#rvJoin', dlg).addEventListener('click', joinParts)
      },
    })
  }

  function voiceCheck(i) {
    const t = task()
    const clip = t.clips?.[i]
    const v = t.picked?.[i] || t.versions?.[i] || 1
    const id = i + '-' + v
    const prev = t.voiceReview?.[id] || {}
    sheet({
      title: `声音复核 · 第 ${i + 1} 段 / V${v}`,
      overline: 'Voice',
      html:
        `<div class="card" style="margin-bottom:10px"><h3>原台词</h3><p class="lead" style="margin:0">${esc(parts()[i])}</p></div>` +
        (clip && tempFiles.has(clip.url) ? `<video controls style="width:100%;border-radius:8px" src="${esc(clip.url)}"></video>` : artBox('离线示例')) +
        `<small style="display:block;color:var(--os-color-text-muted);margin:6px 0">${esc(clip?.warning || '模拟复核数据，仅演示提示与人工判断')}</small>` +
        pick('音高对照', ['与参考音色接近', '偏离参考音色', '偏离首段', '参考不足'], 'pitchFlag', prev.pitch || '参考不足') +
        checkBox('试听有漏词', 'missingFlag', prev.missing ?? !!clip?.warning.includes('漏词')) +
        checkBox('存在至少 1.50 秒长静音', 'silenceFlag', prev.silence ?? !!clip?.warning.includes('长静音')) +
        `<div class="card" id="reviewSummary" role="status" style="margin:10px 0"></div>` +
        input('人工结论', prev.note || '', 'reviewNote') +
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
          if (t !== task() || !validParts() || v !== (t.picked?.[i] || t.versions?.[i] || 1)) return report('片段版本已变化，请重新核对')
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
          applySegments(list.join('\n'), dlg)
          quote()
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

  async function putClip(button, dlg) {
    const t = task()
    const sig = signature()
    const i = $('#clipIndex', dlg).selectedIndex
    const f = $('input[type="file"]', dlg).files[0]
    const miss = $('#missWords', dlg).checked
    if (!f || !f.type.startsWith('video/')) return report('请选择本地视频')
    const url = localURL(f)
    let warning = miss ? '疑似漏词，需复核' : '请试听'
    button.disabled = true
    try {
      const b = await soundData(url)
      const a = b.getChannelData(0)
      let gap = 0
      let max = 0
      for (const v of a) {
        if (Math.abs(v) < 0.003) gap++
        else gap = 0
        max = Math.max(max, gap)
      }
      if (max >= 1.5 * b.sampleRate) warning = '长静音 ' + (max / b.sampleRate).toFixed(2) + ' 秒，需复核' + (miss ? ' · 疑似漏词' : '')
    } catch {
      warning = '未解析到音轨，需人工复核'
    }
    if (!button.isConnected || !dlg.open || task() !== t || sig !== signature()) return
    if (t.waiting) return recovery()
    if (t.signature !== sig) {
      resetClips(t)
      t.signature = sig
    }
    addVersion(t, i, { url, name: f.name, warning })
    markDraft()
    render()
    reviewParts()
  }

  function joinParts() {
    const t = task()
    if (!validParts()) return reviewParts()
    if (!parts().every((_, i) => hasClip(i) && t.checks[i] && (!t.clips?.[i] || tempFiles.has(t.clips[i].url)))) {
      reviewParts()
      return report('请补齐片段并逐段确认，失效的本地视频需要重新选择')
    }
    t.stage = '已合成'
    rememberOutput()
    closeSheet()
    render()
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

  async function recordSequence(b, clips, name, dlg) {
    const urls = clips.map((c) => c.url)
    const controller = new AbortController()
    const signal = controller.signal
    const stop = () => controller.abort()
    let ctx, rec, stream, frame
    const video = $('#combinedVideo', dlg)
    const event = (el, type) =>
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
      const type = rec.mimeType || 'video/webm'
      OS.download(name + '.' + (type.includes('mp4') ? 'mp4' : 'webm'), new Blob(chunks, { type }), type)
    } catch {
      if (dlg.open) report('浏览器无法录制此视频，请检查编码或时长')
    } finally {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      dlg.removeEventListener('close', stop)
      if (rec?.state === 'recording') rec.stop()
      stream?.getTracks().forEach((t) => t.stop())
      void ctx?.close()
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
    const viewer = real
      ? `<video id="combinedVideo" controls playsinline style="width:100%;max-height:280px;border-radius:10px;background:#191716"></video><small id="combinedName" style="display:block;color:var(--os-color-text-muted);margin-bottom:6px"></small>`
      : stale
        ? '<p class="lead">本机媒体已失效，无法下载这一版，请重新关联。</p>'
        : artBox('合成示意')
    const button = real ? '<button type="button" class="btn primary" id="recordOutput">保存本地合成视频</button>' : stale ? '' : '<button type="button" class="btn primary" id="demoOutput">下载示例视频</button>'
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

  function libraryFiles() {
    const t = task()
    const sources = Object.values(t.clips || {})
    sheet({
      title: '任务文件与素材',
      overline: 'Files',
      html:
        `<div class="card" style="margin-bottom:10px"><h3>${esc(t.name)}</h3><div class="row"><button type="button" class="btn small" id="dlText">下载文案</button><button type="button" class="btn small" id="dlTask">下载任务清单</button><button type="button" class="btn small" id="filesRemake">历史与重制</button></div></div>` +
        sources
          .map(
            (c, i) =>
              `<div class="row" style="margin-bottom:6px"><span class="grow">${esc(c.name)}</span>${tempFiles.has(c.url) ? `<button type="button" class="btn small" data-dl-source="${i}">下载</button>` : '<small style="color:var(--os-color-text-muted)">请重新关联</small>'}</div>`,
          )
          .join('') +
        `<button type="button" class="btn small" id="filesPeople" style="margin-top:8px">人物与音色素材库</button>`,
      onOpen(dlg) {
        $('#dlText', dlg).addEventListener('click', () => OS.download('文案.txt', t.text, 'text/plain'))
        $('#dlTask', dlg).addEventListener('click', () => OS.download('任务.json', JSON.stringify(task(), (k, v) => (k === 'url' ? undefined : v))))
        $('#filesRemake', dlg).addEventListener('click', remakeTask)
        $('#filesPeople', dlg).addEventListener('click', personLib)
        $$('[data-dl-source]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            const c = sources[Number(b.dataset.dlSource)]
            mvDownload(tempFiles.get(c.url), c.name)
          }),
        )
      },
    })
  }

  /* ─────────────── 任务管理 ─────────────── */

  function taskTitle() {
    sheet({
      title: '任务名称',
      overline: 'Title',
      html: input('名称', task().name, 'newTitle') + `<button type="button" class="btn primary" id="saveTitle">保存名称</button>`,
      onOpen(dlg) {
        $('#saveTitle', dlg).addEventListener('click', () => {
          const n = $('#newTitle', dlg).value.trim()
          if (!n) return report('请输入名称')
          task().name = n
          markDraft()
          closeSheet()
          render()
        })
      },
    })
  }

  function templates() {
    const t = task()
    sheet({
      title: '任务模板',
      overline: 'Templates',
      html:
        `<div class="shelf">${['连续口播', '场景带看']
          .map((n, i) => `<button type="button" class="tile" data-template="${i}">${artBox('', POS[i])}<div class="meta"><b>${n}</b><small>${!!t.tour === !!i ? '当前使用' : '点击套用'}</small></div></button>`)
          .join('')}</div>` +
        `<div class="row" style="margin-top:10px"><button type="button" class="btn small" id="tplPeople">选择人物与音色模板</button><button type="button" class="btn small" id="tplSave">保存到素材库</button></div>`,
      onOpen(dlg) {
        $$('[data-template]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            if (parts().some((_, i) => hasClip(i))) return report('已有片段，请先复制任务')
            task().tour = !!Number(b.dataset.template)
            markDraft()
            closeSheet()
            render()
          }),
        )
        $('#tplPeople', dlg).addEventListener('click', personLib)
        $('#tplSave', dlg).addEventListener('click', personLib)
      },
    })
  }

  function removeTask() {
    sheet({
      title: '移入回收站',
      overline: 'Remove',
      html: `<p class="lead">${esc(task().name)}</p><div class="row"><button type="button" class="btn primary" id="confirmRemove">确认移入</button></div>`,
      onOpen(dlg) {
        $('#confirmRemove', dlg).addEventListener('click', () => {
          recycle.unshift(tasks.splice(current, 1)[0])
          current = 0
          if (!tasks.length) tasks.push({ name: '新建口播', text: '', tour: false })
          markDraft()
          closeSheet()
          render()
        })
      },
    })
  }

  function trash() {
    sheet({
      title: '任务回收站',
      overline: 'Trash',
      html:
        recycle
          .map(
            (t, i) =>
              `<div class="card" style="margin-bottom:10px"><h3>${esc(t.name)}</h3><small style="display:block;color:var(--os-color-text-muted)">${esc(t.stage || '草稿')} · ${(t.text || '').length} 字 · 预算 ${Number(t.budget || 600)} 积分</small><div class="row" style="margin-top:8px"><button type="button" class="btn small" data-restore-task="${i}">恢复</button><button type="button" class="btn small danger" data-purge="${i}">永久清理</button></div></div>`,
          )
          .join('') || '<p class="lead">暂无已删除任务</p>',
      onOpen(dlg) {
        $$('[data-restore-task]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            tasks.unshift(recycle.splice(Number(b.dataset.restoreTask), 1)[0])
            current = 0
            markDraft()
            closeSheet()
            render()
          }),
        )
        $$('[data-purge]', dlg).forEach((b) => b.addEventListener('click', () => purgeTask(Number(b.dataset.purge))))
      },
    })
  }

  function purgeTask(i) {
    const t = recycle[i]
    if (!t) return trash()
    sheet({
      title: '永久清理任务',
      overline: 'Purge',
      html:
        `<div class="card" style="margin-bottom:10px"><h3>${esc(t.name)}</h3><small style="display:block;color:var(--os-color-text-muted)">仅移除此原型中的任务和它的记录。素材库、其他任务及本机文件保持不变。此操作不可撤销。</small></div>` +
        checkBox('确认不再恢复此任务', 'purgeCheck') +
        `<div class="row" style="margin-top:10px"><button type="button" class="btn" id="purgeCancel">取消</button><button type="button" class="btn primary" id="purgeOk">确认永久清理</button></div>`,
      onOpen(dlg) {
        $('#purgeCancel', dlg).addEventListener('click', trash)
        $('#purgeOk', dlg).addEventListener('click', () => {
          if (!$('#purgeCheck', dlg).checked) return report('请先勾选确认')
          if (recycle[i] !== t) return trash()
          recycle.splice(i, 1)
          markDraft()
          trash()
        })
      },
    })
  }

  /* ─────────────── 功能导航动作 ─────────────── */

  const ACTIONS = {
    personLib,
    platformLogin,
    transcribe: () => transcribe(),
    speedPanel,
    storyboard,
    routePlan,
    costumes,
    budgetPanel,
    quote,
    recovery,
    reviewParts,
    trash,
    exportTask: () =>
      sheet({
        title: '视频合成与保存',
        overline: 'Export',
        html: artBox('合成预览') + `<div class="row" style="margin-top:10px"><button type="button" class="btn" id="actJoin">合成已有片段</button><button type="button" class="btn primary" id="actExport">查看示例导出</button></div>`,
        onOpen(dlg) {
          $('#actJoin', dlg).addEventListener('click', joinParts)
          $('#actExport', dlg).addEventListener('click', () => exportTask())
        },
      }),
    templates: () =>
      sheet({
        title: '模板复用与剪辑草稿',
        overline: 'Templates',
        html: `<div class="row"><button type="button" class="btn" id="actTpl">使用模板</button><button type="button" class="btn" id="actRemake">历史与重制</button><button type="button" class="btn" id="actOutput">成片与剪辑草稿</button></div>`,
        onOpen(dlg) {
          $('#actTpl', dlg).addEventListener('click', templates)
          $('#actRemake', dlg).addEventListener('click', remakeTask)
          $('#actOutput', dlg).addEventListener('click', () => exportTask())
        },
      }),
  }

  function runAction(a) {
    if (task().waiting && a !== 'recovery') return recovery()
    const fn = ACTIONS[a]
    if (fn) fn()
  }

  function render() {
    OS.mountTopbar('jm')
    const t = task()
    view.innerHTML = jmPage(t, parts())
    wireJm(t)
    if (t.waiting) lockEditor()
    const action = OS.takeAction('jm')
    if (action) runAction(action)
  }

  window.addEventListener('hashchange', render)
  render()
})()
