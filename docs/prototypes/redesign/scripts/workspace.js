/* Optisensus · 公共页面：登录 / 重置 / 工作空间 / 管理后台 */
;(function () {
  'use strict'
  const { $, $$, esc, ico, store, toast, sheet, report, input, note } = OS

  const view = $('#view')
  const labels = ['无限画布', 'CY · Studio', '即梦工作台']
  const sections = ['成员与权限', '模型配置', '用量统计', '技能管理', '操作日志', '空间设置', '积分日志', 'AI 调用日志']
  const sectionIcons = ['users', 'config', 'chart', 'sparkles', 'list', 'settings', 'history', 'code']

  let selectedRole = 'creator'
  let applicant = store.get('applicant', 'creator@example.test')
  let requestPending = store.get('requestPending', true)
  let approved = store.get('approved', false)
  let roleScope = store.get('roleScope', 0)
  let section = store.get('section', 0)
  let members = store.get('members', [
    ['林晓', 'creator@example.test', '编辑者'],
    ['周一', 'viewer@example.test', '只读成员'],
  ])
  let byScope = store.get('byScope', labels.map(() => ({ models: ['百炼 · 对话', '百炼 · 语音合成', '火山 · 视频生成'], skills: [true, true], events: [] })))

  function saveAdmin() {
    store.set('applicant', applicant)
    store.set('requestPending', requestPending)
    store.set('approved', approved)
    store.set('roleScope', roleScope)
    store.set('section', section)
    store.set('members', members)
    store.set('byScope', byScope)
  }

  function logEvent(what) {
    byScope[roleScope].events.unshift(what)
    saveAdmin()
    toast('已更新本页演示数据')
  }

  /* ─────────────── 登录 / 重置 ─────────────── */

  function field(label, value, type) {
    return (
      `<label class="field"><span>${esc(label)}</span>` +
      `<input type="${esc(type || 'password')}" value="${esc(value)}" readonly aria-readonly="true"></label>`
    )
  }

  function auth(k) {
    const login = k === 'login'
    const forgot = k === 'forgot'
    const change = k === 'change'
    const mail = selectedRole === 'admin' ? 'admin@example.test' : 'creator@example.test'
    const title = login ? '登录工作台' : forgot ? '申请重置密码' : change ? '设置新密码' : '等待管理员审核'
    const lead = login
      ? '使用演示身份体验，账号与密码已预填。'
      : forgot
        ? '由空间管理员审核，演示不会发送邮件。'
        : change
          ? '首次登录请修改初始密码。此处使用模拟密码。'
          : '申请已记录在本页，可切换到管理员体验审核。'
    let body = ''
    if (login) {
      body =
        `<div class="seg role-switch" role="radiogroup" aria-label="演示身份">` +
        `<label><input type="radio" name="role" value="creator"${selectedRole === 'creator' ? ' checked' : ''}><span>创作者体验</span></label>` +
        `<label><input type="radio" name="role" value="admin"${selectedRole === 'admin' ? ' checked' : ''}><span>管理员体验</span></label>` +
        `</div>` +
        field('邮箱', mail, 'email') +
        field('密码', 'demo-only') +
        `<div class="links"><button type="button" class="text-btn" id="toChange">首次登录体验</button><button type="button" class="text-btn" id="toForgot">忘记密码？</button></div>` +
        `<button type="submit" class="btn primary wide" id="enter">登录　→</button>`
    } else if (forgot) {
      body =
        field('邮箱', mail, 'email') +
        `<button type="submit" class="btn primary wide" id="enter">提交申请</button>` +
        `<p style="margin:14px 0 0"><button type="button" class="text-btn" id="toLogin">← 返回登录</button></p>`
    } else if (change) {
      body =
        field('新密码', 'sample-only') +
        field('确认新密码', 'sample-only') +
        `<button type="submit" class="btn primary wide" id="enter">确认修改</button>` +
        `<p style="margin:14px 0 0"><button type="button" class="text-btn" id="toLogin">← 返回登录</button></p>`
    } else {
      body =
        `<p class="lead">申请已记录在本页。切换到管理员体验，在「成员与权限」中通过或拒绝。</p>` +
        `<button type="button" class="btn primary wide" id="enter">返回登录</button>` +
        `<p style="margin:14px 0 0"><button type="button" class="text-btn" id="toAdminReview">以管理员身份审核 →</button></p>`
    }

    view.innerHTML =
      `<section class="auth">` +
      `<div class="auth-art" role="img" aria-label="沙丘暮色样片"><div class="art-copy"><h1>Between<br>the dunes.</h1><p>01　/　沙丘之上　·　OPTISENSUS</p></div></div>` +
      `<form class="auth-form" id="access"><div class="inner">` +
      `<div class="overline">OPTISENSUS　/　STUDIO</div><h1>${title}</h1><p class="lead">${lead}</p>${body}` +
      `</div></form></section>`

    if (login) {
      $$('input[name="role"]').forEach((r) =>
        r.addEventListener('change', () => {
          selectedRole = r.value
          auth('login')
          const target = $$('input[name="role"]').find((x) => x.value === selectedRole)
          if (target) target.focus()
        }),
      )
      $('#toChange').addEventListener('click', () => {
        location.hash = 'change'
      })
      $('#toForgot').addEventListener('click', () => {
        location.hash = 'forgot'
      })
    }
    const toLogin = $('#toLogin')
    if (toLogin) toLogin.addEventListener('click', () => (location.hash = 'login'))
    const toAdminReview = $('#toAdminReview')
    if (toAdminReview)
      toAdminReview.addEventListener('click', () => {
        selectedRole = 'admin'
        OS.setUser('admin')
        section = 0
        saveAdmin()
        location.hash = 'admin'
      })

    $('#access').addEventListener('submit', (e) => {
      e.preventDefault()
      if (forgot) {
        applicant = mail
        requestPending = true
        approved = false
        saveAdmin()
        location.hash = 'waiting'
      } else if (login || change) {
        OS.setUser(selectedRole)
        location.hash = 'home'
      } else {
        location.hash = 'login'
      }
    })
  }

  /* ─────────────── 工作空间首页 ─────────────── */

  function workspace() {
    const role = OS.getUser()
    const drafts = store.get('drafts', ['沙丘之上'])
    const taskName = store.get('jmTaskName', '沙丘之上')
    const posterNodes =
      `<svg viewBox="0 0 320 180" aria-hidden="true">` +
      `<g fill="none" stroke-width="2"><path stroke="#f9c22b" d="M108 52C160 52 132 90 194 90"/><path stroke="#fb6b1d" d="M108 133C160 133 132 115 194 115"/></g>` +
      `<g stroke-width="1.5"><rect x="37" y="24" width="74" height="55" rx="8" fill="rgba(249,194,43,.12)" stroke="#f9c22b"/><rect x="37" y="105" width="74" height="55" rx="8" fill="rgba(251,107,29,.12)" stroke="#fb6b1d"/><rect x="189" y="62" width="98" height="81" rx="8" fill="rgba(240,79,120,.14)" stroke="#f04f78"/></g>` +
      `<text x="63" y="62" font-size="32" font-family="Georgia,serif" fill="#f9c22b">T</text>` +
      `<path d="M48 148L63 123 76 133 90 118 102 148" fill="#fb6b1d"/>` +
      `<path d="M229 86V119L256 103Z" fill="#f04f78"/></svg>`
    const posterTape =
      `<div class="poster-strip" aria-hidden="true"><i></i><i></i><i></i></div>${OS.waves()}`
    const posterVoice = `<div class="poster-voice" aria-hidden="true"></div>${OS.waves()}`

    view.innerHTML =
      `<section class="page-wrap">` +
      `<div class="home-hero"><div class="grow"><div class="overline">OPTISENSUS　/　STUDIO 01</div><h1>创作空间</h1></div>` +
      `<small style="color:var(--os-color-text-muted)">演示团队　·　${role === 'admin' ? '管理员' : '创作者'}</small></div>` +
      `<div class="home-tiles">` +
      `<a class="home-tile" href="index.html"><div class="poster">${posterNodes}</div><div class="foot"><span class="dot" style="--tone:var(--tone-image)">${ico('nodes')}</span><b>无限画布</b><span aria-hidden="true">↗</span></div></a>` +
      `<a class="home-tile" href="cy.html#home"><div class="poster">${posterTape}</div><div class="foot"><span class="dot" style="--tone:var(--tone-edit)">${ico('clapper')}</span><b>CY·Studio</b><span aria-hidden="true">↗</span></div></a>` +
      `<a class="home-tile" href="jm.html"><div class="poster">${posterVoice}</div><div class="foot"><span class="dot" style="--tone:var(--tone-audio)">${ico('audio')}</span><b>即梦工作台</b><span aria-hidden="true">↗</span></div></a>` +
      `</div>` +
      `<div class="section-head"><h2>继续创作</h2><small>最近项目</small><span class="rule"></span></div>` +
      `<div class="stack">` +
      `<a class="list-row" href="index.html" style="text-decoration:none;color:inherit"><div class="thumb art" style="background-position:left 50%"></div><div class="info"><b>${esc(drafts[0] || '创建画布')} · 分镜</b><small>无限画布</small></div><span class="tag">画布</span><span aria-hidden="true">↗</span></a>` +
      `<a class="list-row" href="cy.html#cy-edit" style="text-decoration:none;color:inherit"><div class="thumb art" style="background-position:center"></div><div class="info"><b>沙丘之上 · 剪辑</b><small>CY · Studio</small></div><span class="tag">工程</span><span aria-hidden="true">↗</span></a>` +
      `<a class="list-row" href="jm.html" style="text-decoration:none;color:inherit"><div class="thumb art" style="background-position:right 50%"></div><div class="info"><b>${esc(taskName)} · 口播</b><small>即梦工作台</small></div><span class="tag">草稿</span><span aria-hidden="true">↗</span></a>` +
      `</div></section>`
  }

  /* ─────────────── 管理后台 ─────────────── */

  function auditRows() {
    return [
      ['001', '09:16', '文案生成', '已完成', -2],
      ['002', '09:24', '参考图生成', '已完成', -8],
      ['003', '09:37', '视频生成', '失败', 0],
    ].map(([id, time, tool, status, delta]) => ({ ref: `S${roleScope + 1}-${id}`, time, tool, status, delta }))
  }

  function auditList() {
    const q = ($('#auditFind') && $('#auditFind').value ? $('#auditFind').value : '').trim().toLowerCase()
    const status = ($('#auditStatus') && $('#auditStatus').value) || '全部'
    const rows = auditRows()
      .map((v, i) => ({ v, i }))
      .filter(({ v }) => (status === '全部' || status === v.status) && [v.ref, v.tool, 'creator'].join(' ').toLowerCase().includes(q))
    return (
      rows
        .map(
          ({ v, i }) =>
            `<div class="table-row"><div class="cell"><b>${esc(v.tool)}</b><small>${v.time} · ${v.ref} · creator</small></div>` +
            `<span class="val">${section === 6 ? v.delta + ' 积分' : v.status}</span>` +
            `<button type="button" class="btn small" data-audit="${i}">查看详情</button></div>`,
        )
        .join('') || '<p class="lead">没有匹配的记录</p>'
    )
  }

  function auditDetail(i) {
    const v = auditRows()[i]
    const other = section === 6 ? 7 : 6
    sheet({
      title: sections[section],
      overline: 'Audit',
      html:
        `<div class="card"><h3>${esc(v.tool)}</h3>` +
        `<p class="lead">${labels[roleScope]} · creator</p>` +
        `<p class="lead">${v.ref}　${v.time}　${v.status}</p>` +
        `<p class="lead">${section === 6 ? '本次变动 ' + v.delta + ' 积分 · 余额 ' + (i ? 90 : 98) : '模型档案 · ' + esc(byScope[roleScope].models[[0, 0, 2][i]])}</p>` +
        `<small style="color:var(--os-color-text-subtle)">${v.status === '失败' ? '示例请求超时，已释放预留额度' : '演示记录，未实际调用或扣费'}</small></div>` +
        `<div class="row" style="margin-top:12px"><button type="button" class="btn" id="toOther">${section === 6 ? '查看关联调用' : '查看关联积分'}</button></div>`,
      onOpen(dlg) {
        $('#toOther', dlg).addEventListener('click', () => {
          section = other
          saveAdmin()
          render()
          auditDetail(i)
        })
      },
    })
  }

  function adminContent() {
    if (OS.getUser() !== 'admin') return
    sheet({
      title: '系统提示词与素材',
      overline: 'Admin',
      html:
        input('提示词名称', '', 'systemName') +
        input('标签', '', 'systemTags') +
        note('', 'systemBody', '提示词正文') +
        `<div class="row"><button type="button" class="btn primary" id="publishPrompt">发布系统提示词</button>` +
        `<a class="btn" href="ic.html#assets">管理素材</a><a class="btn" href="ic.html#prompts">查看提示词</a></div>`,
      onOpen(dlg) {
        $('#publishPrompt', dlg).addEventListener('click', () => {
          const name = $('#systemName', dlg).value.trim()
          if (!name) return report('请填写名称')
          const list = store.get('prompts', [
            { name: '电影逆光', folder: '风光', body: '旅人沿山脊向前，柔和逆光。' },
            { name: '复古胶片', folder: '风光', body: '暮色沙丘，暖调胶片颗粒。' },
            { name: '黑白纪实', folder: '风光', body: '风蚀沙纹特写，黑白高反差。' },
          ])
          list.push({ name, folder: $('#systemTags', dlg).value || '系统', body: $('#systemBody', dlg).value, system: true })
          store.set('prompts', list)
          closeSheetSafe()
          toast('已发布系统提示词')
        })
      },
    })
  }

  function closeSheetSafe() {
    OS.closeSheet()
  }

  function admin() {
    const d = byScope[roleScope]
    const u = [32, 57, 21][roleScope]
    const cells = (title, sub, value, state, action) =>
      `<div class="table-row"><div class="cell"><b>${esc(title)}</b><small>${esc(sub)}</small></div>` +
      `<span class="val">${esc(value)}</span><span class="tag">${esc(state)}</span>${action || ''}</div>`
    let html = ''
    if (section === 0) {
      html =
        `<div class="card"><h3>团队成员</h3><p class="lead">当前账号与演示成员，调整角色仅影响本页。</p>` +
        cells('演示管理员', 'admin@example.test', '管理员', '当前账号') +
        members.map(([n, m, r], i) => cells(n, m, r, '已加入', `<button type="button" class="btn small" data-role-toggle="${i}">调整角色</button>`)).join('') +
        `</div>` +
        `<div class="card" style="margin-top:12px"><h3>密码重置申请</h3><p class="lead">通过或拒绝创作者的密码重置申请。</p>` +
        cells(applicant.startsWith('admin') ? '演示管理员' : '林晓', applicant, '重置密码', requestPending ? '待审核' : approved ? '已通过' : '已拒绝', requestPending ? `<button type="button" class="btn small" data-review="false">拒绝</button> <button type="button" class="btn small primary" data-review="true">通过</button>` : '') +
        `</div>`
    } else if (section === 1) {
      html =
        `<div class="card"><h3>工作台模型</h3><p class="lead">切换档案仅在本页演示，不连接供应商。</p>` +
        d.models.map((m, i) => cells(m, ['文本', '语音', '视频'][i], '演示档案', '未连接', `<button type="button" class="btn small" data-profile="${i}">切换档案</button>`)).join('') +
        `</div>`
    } else if (section === 2) {
      html =
        `<div class="triple">` +
        [
          ['任务数', u],
          ['转写分钟', u * 2],
          ['生成图片', u + 8],
        ]
          .map(([n, v], i) => `<div class="metric"><small>${n}</small><b>${v}</b><div class="meter"><i style="width:${(v % 84) + 12}%;background:var(--tone-${['edit', 'audio', 'image'][i]})"></i></div></div>`)
          .join('') +
        `</div>` +
        `<div class="card" style="margin-top:12px"><h3>用量明细</h3>` +
        cells('文案生成', '示例记录', '1 次', '已完成') +
        cells('参考图生成', '示例记录', '2 张', '已完成') +
        `</div>`
    } else if (section === 3) {
      html =
        `<div class="row" style="margin-bottom:12px"><button type="button" class="btn primary" id="adminContentBtn">系统提示词与素材</button></div>` +
        `<div class="card"><h3>技能</h3>` +
        ['创作助手', '分镜规划']
          .map((n, i) => cells(n, '示例技能', labels[roleScope], d.skills[i] ? '启用' : '停用', `<button type="button" class="btn small" data-skill="${i}">${d.skills[i] ? '停用' : '启用'}</button>`))
          .join('') +
        `</div>`
    } else if (section === 4) {
      html =
        `<div class="card"><h3>操作日志</h3>` +
        [...d.events, '打开管理后台'].map((n) => cells(n, '演示管理员', labels[roleScope], '本页模拟')).join('') +
        `</div>`
    } else if (section === 5) {
      html =
        `<div class="card"><h3>空间信息</h3>` +
        cells('演示团队', '当前工作空间', labels[roleScope], '已开通') +
        `<label class="field" style="margin-top:12px"><span>界面主题</span><select id="themeSelect"><option${document.documentElement.getAttribute('data-theme') === 'dark' ? ' selected' : ''}>暖深色</option><option${document.documentElement.getAttribute('data-theme') === 'light' ? ' selected' : ''}>暖浅色</option></select></label>` +
        `</div>`
    } else {
      html =
        `<div class="card"><h3>${section === 6 ? '积分日志' : 'AI 调用日志'} · creator</h3>` +
        `<div class="pair" style="margin-bottom:10px">` +
        `<label class="field" style="margin:0"><span class="sr-only">搜索任务编号或用途</span><input type="search" id="auditFind" placeholder="搜索任务编号或用途" aria-label="搜索任务编号或用途"></label>` +
        `<label class="field" style="margin:0"><span class="sr-only">状态</span><select id="auditStatus" aria-label="状态"><option>全部</option><option>已完成</option><option>失败</option></select></label>` +
        `</div><div id="auditList">${auditList()}</div></div>`
    }

    view.innerHTML =
      `<section class="page-wrap">` +
      `<div class="admin-layout">` +
      `<aside class="admin-nav" aria-label="管理后台导航"><h3>管理后台</h3>` +
      sections.map((s, i) => `<button type="button" class="${section === i ? 'on' : ''}" data-section="${i}"${section === i ? ' aria-current="true"' : ''}>${ico(sectionIcons[i])}${esc(s)}</button>`).join('') +
      `<a class="btn ghost small" href="workspace.html#home" style="margin-top:10px">← 返回创作空间</a></aside>` +
      `<section>` +
      `<div class="page-head"><div class="grow"><div class="overline">ADMIN　/　演示团队</div><h1>${esc(sections[section])}</h1></div>` +
      (section === 0
        ? '<small style="color:var(--os-color-text-muted)">空间范围</small>'
        : `<label class="field" style="margin:0;min-width:150px"><span class="sr-only">工作台范围</span><select id="scopeSelect" aria-label="工作台范围">${labels.map((l, i) => `<option${roleScope === i ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`) +
      `</div>${html}` +
      `<p style="margin-top:20px"><small style="color:var(--os-color-text-subtle)">模拟数据 · 不会修改真实账户、权限或供应商配置</small></p>` +
      `</section></div></section>`

    $$('[data-section]').forEach((b) =>
      b.addEventListener('click', () => {
        section = Number(b.dataset.section)
        saveAdmin()
        render()
      }),
    )
    const scope = $('#scopeSelect')
    if (scope)
      scope.addEventListener('change', () => {
        roleScope = scope.selectedIndex
        saveAdmin()
        render()
      })
    $$('[data-role-toggle]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.roleToggle)
        members[i][2] = members[i][2] === '编辑者' ? '只读成员' : '编辑者'
        logEvent('调整成员角色')
        render()
      }),
    )
    $$('[data-review]').forEach((b) =>
      b.addEventListener('click', () => {
        approved = b.dataset.review === 'true'
        requestPending = false
        logEvent(approved ? '通过重置申请' : '拒绝重置申请')
        render()
      }),
    )
    $$('[data-profile]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.profile)
        const s = byScope[roleScope].models
        s[i] = s[i].endsWith(' B') ? s[i].slice(0, -2) : s[i] + ' B'
        logEvent('切换模型档案')
        render()
      }),
    )
    $$('[data-skill]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.skill)
        byScope[roleScope].skills[i] = !byScope[roleScope].skills[i]
        logEvent('调整技能状态')
        render()
      }),
    )
    const ac = $('#adminContentBtn')
    if (ac) ac.addEventListener('click', adminContent)
    const themeSelect = $('#themeSelect')
    if (themeSelect)
      themeSelect.addEventListener('change', () => {
        const wantLight = themeSelect.selectedIndex === 1
        if (wantLight !== (document.documentElement.getAttribute('data-theme') === 'light')) OS.toggleTheme()
        render()
      })
    if (section >= 6) {
      const list = $('#auditList')
      const wire = () => {
        list.innerHTML = auditList()
        $$('[data-audit]', list).forEach((b) => b.addEventListener('click', () => auditDetail(Number(b.dataset.audit))))
      }
      wire()
      $('#auditFind').addEventListener('input', wire)
      $('#auditStatus').addEventListener('change', wire)
    }
  }

  /* ─────────────── 路由 ─────────────── */

  function render() {
    let k = location.hash.slice(1) || ''
    const user = OS.getUser()
    const authKeys = ['login', 'forgot', 'change', 'waiting']
    if (!user && !authKeys.includes(k)) {
      location.hash = 'login'
      return
    }
    if (user && (k === '' || k === 'login')) {
      location.hash = 'home'
      return
    }
    if (k === 'admin' && user !== 'admin') {
      location.hash = 'home'
      return
    }
    if (user && k === 'admin') {
      OS.mountTopbar('admin')
    } else if (user) {
      OS.mountTopbar('home')
    } else {
      OS.mountTopbar('', { nav: false })
    }
    OS.closeSheet()
    if (!user) auth(k)
    else if (k === 'home') workspace()
    else if (k === 'admin') admin()
    else workspace()
  }

  window.addEventListener('hashchange', render)
  render()
})()
