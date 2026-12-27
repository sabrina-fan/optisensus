;(function (app) {
  'use strict'

  const {
    inspTitleEl,
    inspIconEl,
    state,
    board,
    inspBodyEl,
    esc,
    ico,
    $,
    toast,
    clone,
    reducedMotion,
    KINDS,
    inspectorEl,
    hint,
    DEFAULT_HINT,
  } = app

  /* ─────────────── 助手 ─────────────── */

  function renderAssistantPanel() {
    inspTitleEl.textContent = '画布助手'
    inspIconEl.setAttribute('href', '#i-sparkles')
    renderAssistant()
  }
  function renderAssistant() {
    const step = state.assistant.step
    const draft = state.assistant.draft
    if (step === 1) renderRequest(draft)
    if (step === 2) renderSuggestion(draft)
    if (step === 3) renderRetry()
  }

  function renderRequest(draft) {
    const b = board()
    inspBodyEl.innerHTML =
      `<p class="lead">描述想要的分镜，助手会新建一块画布，当前画布保持不变。</p>` +
      `<label class="field">创作要求<textarea id="assistRequest" aria-label="创作要求">${esc(draft ? draft.request : '生成一组日落的分镜')}</textarea></label>` +
      `<label class="field">使用上下文<select id="assistContext" aria-label="使用上下文"><option>当前画布</option><option>选中节点</option><option>仅使用素材</option></select></label>` +
      `<small class="muted-note" id="assistSummary"></small>` +
      `<fieldset class="asset-fieldset"><legend>引用我的素材</legend>` +
      (state.assets.length
        ? state.assets
            .map(
              (a, i) =>
                `<label class="check"><input type="checkbox" id="assetRef${i}" ${draft && draft.assetIdx && draft.assetIdx.includes(i) ? 'checked' : ''}> ${esc(a.name)}</label>`,
            )
            .join('')
        : '<small class="muted-note">暂无素材</small>') +
      `</fieldset>` +
      `<label class="check"><input type="checkbox" id="assistTools" ${draft && draft.useTools ? 'checked' : ''}> 使用 MCP 工具</label>` +
      `<div class="insp-actions"><button type="button" class="btn ghost wide" id="assistGrants">${ico('i-panel-left')}MCP 授权</button><button type="button" class="btn primary wide" id="assistSuggest">查看操作建议</button></div>`
    const summary = $('#assistSummary')
    const ctxSel = $('#assistContext')
    if (draft && draft.context) ctxSel.value = draft.context
    const updateSummary = () => {
      let names = []
      if (ctxSel.value === '当前画布') names = b.nodes.map((n) => n.name)
      else if (ctxSel.value === '选中节点')
        names = b.nodes.filter((n) => b.selection.includes(n.id)).map((n) => n.name)
      summary.textContent = names.length ? `引用节点：${names.join(' · ')}` : '未引用画布节点'
    }
    ctxSel.addEventListener('change', updateSummary)
    updateSummary()
    $('#assistGrants').addEventListener('click', app.openGrantDialog)
    $('#assistSuggest').addEventListener('click', () => {
      const request = $('#assistRequest').value.trim()
      if (!request) {
        toast('请填写创作要求')
        return
      }
      const context = ctxSel.value
      if (context === '选中节点' && !b.selection.length) {
        toast('请先在画布选中节点')
        return
      }
      const assetIdx = state.assets
        .map((_, i) => i)
        .filter((i) => $(`#assetRef${i}`) && $(`#assetRef${i}`).checked)
      state.assistant.draft = {
        request,
        context,
        assetIdx,
        useTools: !!$('#assistTools') && $('#assistTools').checked,
      }
      state.assistant.step = 2
      state.assistant.fail = false
      renderAssistant()
    })
  }

  function renderSuggestion(draft) {
    const refs = assistantRefs(draft)
    inspBodyEl.innerHTML =
      `<div class="assist-card"><b>新建画布 · 助手创作</b><p>${esc(draft.request)}</p><small>${esc(draft.context)} · ${refs.length} 项引用</small><p>${esc(refs.map((n) => n.name).join('、') || '无引用素材')}</p></div>` +
      `<label class="check"><input type="checkbox" id="assistPic" ${state.assistant.flags.addPic ? 'checked' : ''}> 创建分镜图片节点</label>` +
      `<label class="check"><input type="checkbox" id="assistVid" ${state.assistant.flags.addVid ? 'checked' : ''}> 创建视频节点</label>` +
      `<small class="muted-note">复制引用到新画布，原画布保持不变。离线模拟，无模型调用或扣费。</small>` +
      `<label class="check"><input type="checkbox" id="assistFail" ${state.assistant.fail ? 'checked' : ''}> 模拟创建失败，保留草稿</label>` +
      `<div class="insp-actions"><div class="row"><button type="button" class="btn" id="assistBack">返回调整</button><button type="button" class="btn primary" id="assistConfirm">确认创建</button></div></div>`
    $('#assistBack').addEventListener('click', () => {
      state.assistant.step = 1
      renderAssistant()
    })
    $('#assistConfirm').addEventListener('click', () => {
      state.assistant.flags = { addPic: $('#assistPic').checked, addVid: $('#assistVid').checked }
      const fail = $('#assistFail').checked
      state.assistant.fail = fail
      if (fail) {
        state.assistant.step = 3
        renderAssistant()
        return
      }
      runAssistantCreate()
    })
  }

  function renderRetry() {
    inspBodyEl.innerHTML =
      `<div class="assist-state error" role="alert">${ico('i-alert')}<div><b>创建失败</b><br>原画布和输入已保留。</div></div>` +
      `<p class="lead">可重试创建，或返回调整后再提交。</p>` +
      `<div class="insp-actions"><div class="row"><button type="button" class="btn" id="assistBack">返回调整</button><button type="button" class="btn primary" id="assistRetry">重试创建</button></div></div>`
    $('#assistBack').addEventListener('click', () => {
      state.assistant.step = 1
      renderAssistant()
    })
    $('#assistRetry').addEventListener('click', () => {
      state.assistant.fail = false
      runAssistantCreate()
    })
  }

  function assetReference(a) {
    return {
      name: a.name,
      kind: a.kind === 'text' ? 'text' : ['video', 'audio'].includes(a.kind) ? a.kind : 'image',
      src: a.src || '',
      art: !!a.art,
      text: a.body || a.text || '',
    }
  }
  function assistantRefs(d) {
    const b = board()
    const refs = []
    if (d.context === '当前画布') refs.push(...b.nodes.map(clone))
    else if (d.context === '选中节点')
      refs.push(...b.nodes.filter((n) => b.selection.includes(n.id)).map(clone))
    for (const i of d.assetIdx || []) {
      const a = state.assets[i]
      if (!a) continue
      refs.push(assetReference(a))
    }
    return refs
  }

  function runAssistantCreate() {
    state.assistant.step = 4
    inspBodyEl.innerHTML = `<div class="assist-state working">${ico('i-sparkles')}<div><b>正在搭建画布</b><br>模拟创建，不调用模型。<div class="assist-progress" aria-hidden="true"></div></div></div>`
    setTimeout(createAssistantBoard, reducedMotion() ? 0 : 620)
  }

  function referenceMedia(r, kind) {
    const art = !!r.art || !!r.shot
    return {
      src: r.src && r.src.startsWith('data:') ? r.src : '',
      art,
      shot: kind === 'video' && art,
      motion: '缓慢推进',
      motionDur: 5,
      playing: false,
    }
  }

  function referenceName(r, kind) {
    return r.name && r.name !== KINDS[r.kind]?.label ? r.name : KINDS[kind].label
  }

  function referenceNode(r, i, nid) {
    const kind = KINDS[r.kind] ? r.kind : 'image'
    const n = {
      id: nid,
      kind,
      name: referenceName(r, kind),
      text: r.text || '',
      ...referenceMedia(r, kind),
      x: 40,
      y: 60 + i * 300,
    }
    if (kind === 'audio') {
      n.art = !!r.art
      n.file = r.file || n.name
      n.duration = r.duration || 5
      n.seed = i + 2
    }
    if (kind === 'image' && !n.src) n.art = true
    return n
  }

  function buildAssistantBoard(d, refs) {
    const nodes = []
    const edges = []
    let id = 1
    const textId = id++
    nodes.push({ id: textId, kind: 'text', name: d.request.slice(0, 18), text: d.request, x: 460, y: 200 })
    refs.forEach((r, i) => {
      const nid = id++
      nodes.push(referenceNode(r, i, nid))
      edges.push([nid, textId])
    })
    let prevId = textId
    if (state.assistant.flags.addPic) {
      const nid = id++
      nodes.push({ id: nid, kind: 'image', name: '分镜图片', art: true, x: 860, y: 200 })
      edges.push([prevId, nid])
      prevId = nid
    }
    if (state.assistant.flags.addVid) {
      const nid = id++
      nodes.push({
        id: nid,
        kind: 'video',
        name: '镜头视频',
        shot: true,
        motion: '缓慢推进',
        motionDur: 5,
        playing: false,
        x: 1220,
        y: 200,
      })
      edges.push([prevId, nid])
    }
    return {
      id: 'b' + Date.now().toString(36),
      name: '助手创作',
      tag: '模拟',
      nodes,
      edges,
      selection: [textId],
      view: { x: 0, y: 0, zoom: 1 },
      nextId: id,
      nextGroup: 1,
      history: [],
      future: [],
    }
  }
  function createAssistantBoard() {
    const d = state.assistant.draft
    if (!d) return
    if (d.useTools && !state.grant.some(Boolean)) {
      toast('请先在 MCP 授权中选择至少一项工具')
      state.assistant.step = 2
      renderAssistant()
      return
    }
    const refs = assistantRefs(d)
    const prev = state.activeId
    const nb = buildAssistantBoard(d, refs)
    state.boards.push(nb)
    state.assistant.created = nb.id
    state.assistant.prev = prev
    state.assistant.step = 1
    state.inspector = null
    inspectorEl.classList.remove('open')
    inspectorEl.inert = true
    app.syncRightVars()
    app.switchBoard(nb.id, { silent: true })
    toast('模拟创建完成 · 未调用模型或扣费')
    hint('已在新画布创建 · 可撤销助手创作')
  }

  function openUndoAssistant() {
    if (!state.assistant.created) return
    const nb = state.boards.find((b) => b.id === state.assistant.created)
    void app
      .openDialog({
        label: '撤销助手创作',
        title: '撤销助手创作',
        html: `<p>将移除助手新建的画布「${esc(nb ? nb.name : '助手创作')}」，返回原画布。模拟操作，不涉及计费。</p>`,
        actions: [
          { label: '取消', value: 'cancel', cls: 'ghost' },
          { label: '确认撤销', value: 'ok', cls: 'danger' },
        ],
      })
      .then((res) => {
        if (res !== 'ok') return
        const createdId = state.assistant.created
        const prev = state.assistant.prev
        state.boards = state.boards.filter((b) => b.id !== createdId)
        if (!state.boards.length) state.boards.push(app.emptyBoard('未命名画布'))
        const target = state.boards.find((b) => b.id === prev) || state.boards[state.boards.length - 1]
        state.assistant.created = null
        state.assistant.prev = null
        app.switchBoard(target.id, { silent: true })
        toast('已撤销助手创作')
        hint(DEFAULT_HINT)
      })
  }

  Object.assign(app, { renderAssistantPanel, openUndoAssistant, renderAssistant })
})(window.OptisensusCanvas)
