;(function () {
  'use strict'
  const { $, $$, esc, ico, store, sheet, closeSheet, report, pick, input, note, artBox } = OS
  const { state, POS, head, render, pages } = icWorkbench

  function saveFlows() {
    store.set('flows', state.myFlows)
    store.set('flowJobs', state.flowJobs)
  }

  /* ─────────────── 我的画布 ─────────────── */

  function galleryPage() {
    return (
      head(
        '我的画布',
        '工作空间 / 无限画布',
        `<button type="button" class="btn" id="examplesBtn">${ico('layers')}示例工程</button>` +
          `<label class="btn" style="position:relative;overflow:hidden">${ico('file-plus')}导入画布<input type="file" id="importBoardInput" accept=".json,application/json" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>` +
          `<button type="button" class="btn primary" id="newCanvasBtn">${ico('plus')}新建画布</button>`,
      ) +
      `<div class="ic-hero"><div class="art-strip" aria-hidden="true"></div>` +
      `<div><div class="overline">画布助手 / Agent</div><h2>从一句话开始创作</h2></div>` +
      `<div class="row"><button type="button" class="btn primary" id="oneSentence">一句话成片</button><a class="btn" href="#director">进入导演台</a></div></div>` +
      `<div class="section-head"><h2>画布库</h2><span class="rule"></span><a class="btn small" href="#script">使用模板</a></div>` +
      `<div class="shelf">` +
      state.drafts
        .map(
          (d, i) =>
            `<button type="button" class="tile" data-draft="${i}">${artBox(d, POS[i % POS.length])}<div class="meta"><b>${esc(d)}</b><small>${i === 0 ? '6 节点 · 5 连线' : '空白画布'}</small></div></button>`,
        )
        .join('') +
      `</div>`
    )
  }

  function wireGallery() {
    const main = $('#icMain')
    $('#oneSentence', main).addEventListener('click', () => {
      store.set('action', { page: 'canvas', action: 'assistant' })
      location.href = 'index.html'
    })
    $('#newCanvasBtn', main).addEventListener('click', () => OS.newBoard())
    $('#importBoardInput', main).addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0]
      if (f) OS.readBoardFile(f, (v) => OS.openBoard(v.name || '导入画布', v))
    })
    $('#examplesBtn', main).addEventListener('click', examples)
    $$('[data-draft]', main).forEach((b) =>
      b.addEventListener('click', () => {
        location.href = 'index.html'
      }),
    )
  }

  function examples() {
    const list = ['沙丘之上', '潮汐轨迹', '荒漠来信']
    sheet({
      title: '示例工程',
      overline: 'Examples',
      html:
        `<p class="lead">离线示例工程，点击直接在画布打开。</p>` +
        `<div class="shelf">${list.map((n, i) => `<button type="button" class="tile" data-example="${i}">${artBox(n, POS[i])}<div class="meta"><b>${esc(n)}</b><small>示例工程 · 6 节点</small></div></button>`).join('')}</div>`,
      onOpen(dlg) {
        $$('[data-example]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            dlg.close()
            location.href = 'index.html'
          }),
        )
      },
    })
  }

  /* ─────────────── 图片工作流 ─────────────── */

  function flowNames() {
    return ['多图换景', '批量生图', '参考图延展', ...state.myFlows.map((f) => f.name)]
  }

  function flowsPage() {
    return (
      head(
        '图片工作流',
        '进阶工具 / 无限画布',
        (state.flowJobs.length ? `<button type="button" class="btn" id="flowResultsBtn">任务记录</button>` : '') +
          `<button type="button" class="btn" id="flowFormBtn">个人模板</button><button type="button" class="btn primary" id="flowBatchBtn">批量执行</button>`,
      ) +
      `<div class="section-head"><h2>模板</h2><span class="rule"></span></div>` +
      `<div class="shelf">` +
      flowNames()
        .map((n, i) => `<button type="button" class="tile" data-flow="${i}">${artBox(n, POS[i % POS.length])}<div class="meta"><b>${esc(n)}</b><small>${i < 3 ? '内置模板' : '个人模板'}</small></div></button>`)
        .join('') +
      `</div>`
    )
  }

  function wireFlows() {
    const main = $('#icMain')
    $$('[data-flow]', main).forEach((b) => b.addEventListener('click', () => useFlow(Number(b.dataset.flow))))
    const fr = $('#flowResultsBtn', main)
    if (fr) fr.addEventListener('click', flowResults)
    $('#flowFormBtn', main).addEventListener('click', flowForm)
    $('#flowBatchBtn', main).addEventListener('click', flowBatch)
  }

  function flowForm() {
    sheet({
      title: '新建个人模板',
      overline: 'Template',
      html: input('模板名称', '', 'flowName') + input('变量，用逗号分隔', '地点，时间', 'flowVars') + note('在{{时间}}拍摄{{地点}}的风景', 'flowBody', '模板正文') + `<button type="button" class="btn primary" id="saveFlow">保存模板</button>`,
      onOpen(dlg) {
        $('#saveFlow', dlg).addEventListener('click', () => {
          const name = $('#flowName', dlg).value.trim()
          const vars = [...new Set($('#flowVars', dlg).value.split(/[,，]/).map((x) => x.trim()).filter(Boolean))]
          if (!name || !vars.length) return report('请填写模板名和变量')
          state.myFlows.push({ name, vars, body: $('#flowBody', dlg).value })
          saveFlows()
          dlg.close()
          render()
        })
      },
    })
  }

  function useFlow(i) {
    const names = flowNames()
    const name = names[i]
    const f = i >= 3 ? state.myFlows[i - 3] : { vars: ['参考图说明', '提示词'], body: '{{参考图说明}} · {{提示词}}' }
    sheet({
      title: '配置工作流 · ' + name,
      overline: 'Flow',
      html:
        note(f.body, 'pattern', '模板正文') +
        f.vars.map((k, j) => input(k, '', 'arg' + j)).join('') +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn" id="toBatch">批量执行</button><button type="button" class="btn primary" id="openWithFlow">用模板打开画布</button>${i >= 3 ? `<button type="button" class="btn danger" id="deleteFlow">删除模板</button>` : ''}</div>`,
      onOpen(dlg) {
        $('#openWithFlow', dlg).addEventListener('click', () => {
          let text = $('#pattern', dlg).value
          f.vars.forEach((k, j) => (text = text.split('{{' + k + '}}').join($('#arg' + j, dlg).value)))
          dlg.close()
          OS.openBoard('工作流 · ' + name, {
            nodes: [
              { id: 1, kind: 'text', name: '提示词', text, x: 0, y: 0 },
              { id: 2, kind: 'image', name: '输出', art: true, x: 420, y: 0 },
            ],
            edges: [[1, 2]],
          })
        })
        $('#toBatch', dlg).addEventListener('click', () => flowBatch(name))
        const del = $('#deleteFlow', dlg)
        if (del)
          del.addEventListener('click', () => {
            state.myFlows.splice(i - 3, 1)
            saveFlows()
            dlg.close()
            render()
          })
      },
    })
  }

  let selectedFlow = '多图换景'

  function flowBatch(preset) {
    sheet({
      title: '工作流任务',
      overline: 'Batch',
      html: pick('模板', flowNames(), 'flowTitle', preset || selectedFlow) + input('执行次数', '3', 'batchSize', 'number') + `<button type="button" class="btn primary" id="runBatch">运行模拟</button>`,
      onOpen(dlg) {
        $('#runBatch', dlg).addEventListener('click', () => {
          const n = Number($('#batchSize', dlg).value)
          if (!Number.isInteger(n) || n < 1 || n > 20) return report('请输入 1 至 20 的整数')
          selectedFlow = $('#flowTitle', dlg).value
          state.flowJobs = Array.from({ length: n }, (_, i) => ({ title: selectedFlow + ' ' + (i + 1), state: '等待中' }))
          saveFlows()
          flowResults()
        })
      },
    })
  }

  function flowResults() {
    sheet({
      title: '批量执行',
      overline: 'Jobs',
      html:
        state.flowJobs
          .map(
            (j, i) =>
              `<div class="table-row"><div class="cell"><b>${esc(j.title)}</b></div><span class="val">${esc(j.state)}</span>` +
              (j.state === '等待中'
                ? `<button type="button" class="btn small" data-job-done="${i}">查单</button><button type="button" class="btn small" data-job-cancel="${i}">取消</button>`
                : '') +
              `</div>`,
          )
          .join('') +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn primary" id="fillFlow">回填完成结果</button></div>`,
      onOpen(dlg) {
        $$('[data-job-done]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            state.flowJobs[Number(b.dataset.jobDone)].state = '已完成 · 模拟'
            saveFlows()
            flowResults()
          }),
        )
        $$('[data-job-cancel]', dlg).forEach((b) =>
          b.addEventListener('click', () => {
            state.flowJobs[Number(b.dataset.jobCancel)].state = '已取消'
            saveFlows()
            flowResults()
          }),
        )
        $('#fillFlow', dlg).addEventListener('click', () => {
          const nodes = state.flowJobs.filter((j) => j.state.startsWith('已完成')).map((j, i) => ({ id: i + 1, kind: 'image', name: j.title, art: true, x: (i % 3) * 360, y: Math.floor(i / 3) * 280 }))
          if (!nodes.length) return report('请先查单确认有已完成任务')
          dlg.close()
          OS.openBoard('工作流结果', { nodes, edges: [] })
        })
      },
    })
  }

  /* ─────────────── 账号 / 模型 ─────────────── */

  function accountPage() {
    const role = OS.getUser()
    return (
      head('账号管理', '个人设置 / 无限画布', '') +
      `<div class="card" style="max-width:560px"><h3>个人账号</h3>` +
      `<p class="lead"><strong style="color:var(--os-color-text)">${role === 'admin' ? 'admin' : 'creator'}@example.test</strong><br>演示团队 · 离线体验</p>` +
      `<div class="row">${role === 'admin' ? `<a class="btn" href="workspace.html#admin">管理后台</a>` : ''}` +
      `<button type="button" class="btn" id="usageBtn">用量记录</button><button type="button" class="btn danger" id="logoutBtn">退出登录</button></div></div>`
    )
  }

  function wireAccount() {
    const main = $('#icMain')
    $('#usageBtn', main).addEventListener('click', () => sheet({ title: '用量记录', html: `<p class="lead">当前为模拟体验，没有真实消费。</p>` }))
    $('#logoutBtn', main).addEventListener('click', () => {
      OS.setUser('')
      location.href = 'workspace.html#login'
    })
  }

  function modelsPage() {
    return (
      head('模型与设置', '个人设置 / 无限画布', '') +
      `<div class="card" style="max-width:560px"><h3>工作台默认模型</h3>` +
      pick('生图', ['示例图片档案'], 'defaultImage') +
      pick('视频', ['示例视频档案'], 'defaultVideo') +
      `<button type="button" class="btn" id="moreSettings">更多模型设置</button></div>`
    )
  }

  function settingsPage() {
    const prefs = store.get('icSettings', [])
    sheet({
      title: '模型与设置',
      overline: 'Settings',
      html:
        pick('对话模型', ['百炼 · 示例档案']) +
        pick('视频生成', ['Seedance · 示例档案']) +
        pick('语音转写', ['文件转写', '实时输入'], 'stt', prefs[0]) +
        pick('语音合成', ['温暖叙述', '自然明快'], 'speech', prefs[1]) +
        `<p class="lead">离线界面演示，不连接模型或读取密钥。</p>` +
        `<button type="button" class="btn primary" id="saveSettings">完成</button>`,
      onOpen(dlg) {
        $('#saveSettings', dlg).addEventListener('click', () => {
          store.set('icSettings', [$('#stt', dlg).value, $('#speech', dlg).value])
          dlg.close()
        })
      },
    })
  }

  function wireModels() {
    $('#moreSettings').addEventListener('click', settingsPage)
  }

  Object.assign(pages, {
    gallery: [galleryPage, wireGallery],
    flows: [flowsPage, wireFlows],
    account: [accountPage, wireAccount],
    models: [modelsPage, wireModels],
  })

  window.addEventListener('hashchange', () => {
    closeSheet()
    render()
  })
  render()
})()
