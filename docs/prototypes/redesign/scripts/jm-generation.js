;(function () {
  'use strict'
  const { $, $$, esc, toast, sheet, closeSheet, report, pick, input, note, artBox } = OS
  const { uid, clone, tasks, state, markDraft, task, parts, signature, amount, budget, invalidate, allowed } = jmStudio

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
            jmStudio.render()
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
        (!state.authorized
          ? `<button type="button" class="btn primary" id="quoteAuth">模拟登录并授权</button>`
          : !price
            ? `<p class="lead">请先输入文案</p>`
            : price + spent > cap
              ? `<button type="button" class="btn primary" id="quoteBudget">预算不足 · 调整预算</button>`
              : `<div class="row"><button type="button" class="btn primary" id="runSample">开始模拟生成</button><button type="button" class="btn" id="interruptRun">模拟提交中断</button></div>`),
      onOpen(dlg) {
        const qa = $('#quoteAuth', dlg)
        if (qa) qa.addEventListener('click', jmStudio.platformLogin)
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
    jmStudio.render()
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
    jmStudio.render()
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
      jmStudio.render()
    }
    if (download) {
      sheet({
        title: '已取回片段',
        overline: 'Recovery',
        html: `<div class="row"><button type="button" class="btn" id="dlPulled">下载示例视频</button><button type="button" class="btn primary" id="goReview">复核片段</button></div>`,
        onOpen(dlg) {
          $('#dlPulled', dlg).addEventListener('click', (ev) => OS.recordDemo(ev.currentTarget))
          $('#goReview', dlg).addEventListener('click', jmStudio.reviewParts)
        },
      })
    } else jmStudio.reviewParts()
  }

  function releaseOrder() {
    const t = task()
    if (!t.waiting) return
    Object.assign(t, t.beforeOrder || { stage: '草稿', signature: '', checks: [] })
    delete t.beforeOrder
    t.waiting = false
    markDraft()
    closeSheet()
    jmStudio.render()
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
            jmStudio.render()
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
    t.createdAt = new Date().toISOString()
    tasks.unshift(t)
    state.current = 0
    markDraft()
    closeSheet()
    jmStudio.render()
    if (dress) jmStudio.costumes()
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
    jmStudio.render()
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
        $('#outputHistory', dlg).addEventListener('click', jmStudio.outputHistory)
        const of = $('#openFork', dlg)
        if (of)
          of.addEventListener('click', () => {
            state.current = forked
            markDraft()
            closeSheet()
            jmStudio.render()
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
      if (value !== base) jmStudio.applySegments(value)
      else {
        markDraft()
        const st = $('#jmStatus')
        if (st) st.textContent = '已保存到当前任务'
      }
    })
    $('#roundDraft', panel).focus()
  }

  Object.assign(jmStudio, { budgetPanel, quote, resetClips, recovery, forkTask, remakeTask })
})()
