;(function () {
  'use strict'
  const { $, $$, esc, ico, toast, sheet, closeSheet, pick, artBox } = OS
  const { PLACES, tasks, people, state, markDraft, task, parts, signature, hasClip, budget, invalidate } = jmStudio
  const { personLib, platformLogin, settingsPage, libraryFiles, taskTitle, templates, removeTask, trash } = jmStudio
  const { transcribe, speedPanel } = jmStudio
  const { storyboard, routePlan, costumes } = jmStudio
  const { budgetPanel, quote, recovery, remakeTask } = jmStudio
  const { reviewParts } = jmStudio
  const { joinParts, exportTask } = jmStudio

  const view = $('#view')

  /* ─────────────── 主界面 ─────────────── */

  const preferenceKey = 'optisensus:jm:demo:task-days'
  const expanded = new Map()
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey) || '{}')
    for (const [day, open] of Object.entries(saved)) {
      if (typeof open === 'boolean') expanded.set(day, open)
    }
  } catch { /* 无法读取偏好时沿用默认展开方式 */ }

  function taskButton(i) {
    const a = tasks[i]
    return (
            `<button type="button" class="task-item${i === state.current ? ' on' : ''}" data-task="${i}"${i === state.current ? ' aria-current="true"' : ''}>` +
            `<span class="task-no" aria-hidden="true">0${i + 1}</span>` +
            `<span class="task-thumb" style="background-position:${i % 2 ? 'right' : 'center'}" aria-hidden="true"></span>` +
            `<span class="task-copy"><b>${esc(a.name)}</b><small>${a.tour ? '场景带看' : '连续口播'}</small></span></button>`
    )
  }

  function taskGroups() {
    const days = new Map()
    tasks.forEach((task, i) => {
      const day = String(task.createdAt || task.updatedAt || '').slice(0, 10) || '其他任务'
      if (!days.has(day)) days.set(day, [])
      days.get(day).push(i)
    })
    return [...days.keys()].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)).map((day, index) => {
      const rows = days.get(day)
      const current = rows.includes(state.current)
      const open = expanded.get(day) ?? index === 0
      return `<div class="jm-day"><button type="button" data-day="${esc(day)}" aria-expanded="${open}" data-current="${current}">` +
        `<span>${esc(day)}</span><span>${current ? '当前 · ' : ''}${rows.length}条</span></button>` +
        `<div class="jm-day-items">${rows.map(taskButton).join('')}</div></div>`
    }).join('')
  }

  function wireGroups() {
    const buttons = $$('#taskList [data-day]')
    const all = $('#foldTasks')
    function updateLabel() {
      const label = buttons.some(b => b.ariaExpanded === 'true') ? '全部折叠' : '全部展开'
      all.querySelector('span').textContent = label
      all.setAttribute('aria-label', label + '任务')
    }
    function apply(targets, open) {
      for (const button of targets) {
        expanded.set(button.dataset.day, open)
        button.ariaExpanded = String(open)
      }
      updateLabel()
      try {
        localStorage.setItem(preferenceKey, JSON.stringify(Object.fromEntries(expanded)))
      } catch { /* 仍保留当前页面的展开状态 */ }
    }
    updateLabel()
    buttons.forEach(b => b.addEventListener('click', () => apply([b], b.ariaExpanded !== 'true')))
    all.addEventListener('click', () => apply(buttons, !buttons.some(b => b.ariaExpanded === 'true')))
  }

  function taskSidebar() {
    return (
      `<aside class="jm-side">` +
      `<div class="jm-brand"><span class="overline">Dream · Studio</span><h3>即梦工作台</h3></div>` +
      `<button type="button" class="jm-new" id="createTask"><span aria-hidden="true">＋</span>新建口播任务</button>` +
      `<div class="jm-side-label"><span>口播任务</span><span class="jm-count">${tasks.length}</span></div>` +
      `<div class="jm-tasks" id="taskList">` +
      taskGroups() +
      `</div>` +
      `<div class="jm-side-tools">` +
      `<button type="button" class="jm-tool" id="personLibBtn" aria-label="人物与音色">${ico('users')}<span>人物与音色</span></button>` +
      `<button type="button" class="jm-tool" id="foldTasks" aria-label="全部折叠任务">${ico('layout')}<span>全部折叠</span></button>` +
      `<button type="button" class="jm-tool" id="trashBtn" aria-label="回收站">${ico('trash')}<span>回收站</span></button>` +
      `<button type="button" class="jm-tool" id="settingsBtn" aria-label="应用设置">${ico('settings')}<span>应用设置</span></button>` +
      `<button type="button" class="jm-tool" id="authBtn" aria-label="模型授权">${ico('shield')}<span>模型授权</span></button>` +
      `</div>` +
      `<small class="jm-side-note">仅本页演示 · 不调用付费模型</small>` +
      `</aside>`
    )
  }

  function editorPanels(t, pSel) {
    const vSel = t.voice ?? state.preferred
    return (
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
      `</div>`
    )
  }

  function portraitPreview(list) {
    const idx = state.portraitIdx
    return (
      `<section class="jm-panel jm-stage"><div class="jm-panel-head"><span class="overline">Preview</span><h2>分镜预览</h2><small>示意画面</small></div>` +
      `<div class="portrait${state.portraitRun ? ' running' : ''}" id="screen"><div class="scene" style="background-position:${idx % 2 ? 'right' : 'center'};background-size:${idx % 2 ? '135%' : 'cover'}"></div><span class="jm-frame-corners" aria-hidden="true"></span><button type="button" class="play" id="playBtn" aria-label="播放或暂停镜头动效">${ico(state.portraitRun ? 'pause' : 'play')}</button><p id="line" class="jm-line">${esc(list[idx] || '填写文案后预览')}</p></div>` +
      `</section>`
    )
  }

  function stagePanels(t, list, pSel) {
    return (
      `<div class="jm-stage-col">` +
      portraitPreview(list) +
      `<section class="jm-panel jm-run"><div class="jm-panel-head"><span class="overline">Run</span><h2>生成与复核</h2><span class="tag" id="stageTag">${esc(t.stage || '草稿')}</span></div>` +
      `<div class="jm-run-row"><button type="button" class="jm-mini" id="budgetBtn">${ico('bolt')}预算 ${budget()} 积分</button><button type="button" class="jm-mini" id="personPick">${esc(people[pSel]?.name || '选择人物与音色')}</button></div>` +
      `<button type="button" class="jm-quote" id="quoteBtn">检查素材与报价</button>` +
      `<div class="jm-run-row"><button type="button" class="jm-mini" id="reviewBtn">${ico('list')}复核片段</button><button type="button" class="jm-mini" id="joinBtn">${ico('layers')}合成已有片段</button></div>` +
      (t.stage === '已暂停' ? `<button type="button" class="jm-export" id="resumeBtn">继续剩余片段</button>` : '') +
      (t.stage === '已合成' ? `<button type="button" class="jm-quote" id="exportBtn">成片与剪辑草稿</button>` : '') +
      `</section>` +
      `<section class="jm-panel jm-cues"><div class="jm-panel-head"><span class="overline">Segments</span><h2>分段台词</h2></div><div id="lines" class="segment-list"></div></section>` +
      `</div>`
    )
  }

  function jmPage(t, list) {
    const pSel = t.person ?? state.preferred
    return (
      `<div class="jm-layout">` +
      taskSidebar() +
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
      editorPanels(t, pSel) +
      stagePanels(t, list, pSel) +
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
    previewLine(list, index)
  }

  function previewLine(list, index) {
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

  function updatePersonLabel(t) {
    const pp = $('#personPick')
    if (pp) pp.textContent = people[t.person ?? state.preferred]?.name || '选择人物与音色'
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
    if (key === 'person' || key === 'voice') updatePersonLabel(t)
  }

  function wireTaskList() {
    $('#createTask').addEventListener('click', createTask)
    $('#personLibBtn').addEventListener('click', personLib)
    wireGroups()
    $('#trashBtn').addEventListener('click', trash)
    $('#settingsBtn').addEventListener('click', settingsPage)
    $('#authBtn').addEventListener('click', platformLogin)
    $$('[data-task]').forEach((b) =>
      b.addEventListener('click', () => {
        state.current = Number(b.dataset.task)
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
  }

  function wireJm(t) {
    wireTaskList()
    $$('input[name="jmMode"]').forEach((r) => r.addEventListener('change', () => setMode(t, Number(r.value))))
    const place = $('#place')
    if (place) place.addEventListener('change', (e) => changeTaskMode('place', t.place, e.target.value))
    const lens = $('#lens')
    if (lens) lens.addEventListener('change', (e) => changeTaskMode('lens', t.lens, e.target.value))
    $('#person').addEventListener('change', (e) => changeTaskMode('person', t.person ?? state.preferred, Number(e.target.value)))
    $('#voice').addEventListener('change', (e) => changeTaskMode('voice', t.voice ?? state.preferred, Number(e.target.value)))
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
    tasks.unshift({ createdAt: new Date().toISOString(), name: '新建口播 ' + (tasks.length + 1), text: '', tour: false, person: state.preferred, voice: state.preferred })
    state.current = 0
    state.portraitIdx = 0
    markDraft()
    render()
    $('#script')?.focus()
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
  }

  function openRoute() {
    render()
    const action = location.hash.slice(1)
    if (Object.hasOwn(ACTIONS, action)) runAction(action)
  }

  jmStudio.render = render
  window.addEventListener('hashchange', openRoute)
  openRoute()
})()
