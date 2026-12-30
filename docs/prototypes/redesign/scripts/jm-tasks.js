;(function () {
  'use strict'
  const { $, $$, esc, store, sheet, closeSheet, report, pick, input, checkBox, artBox, filePick } = OS
  const { POS, tempFiles, tasks, recycle, people, state, markDraft, task, parts, signature, hasClip, invalidate, mvDownload } = jmStudio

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
    jmStudio.render()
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
              `<button type="button" class="tile" data-person="${p.i}">${artBox('', POS[p.i % POS.length])}<div class="meta"><b>${esc(p.name)}</b><small>${p.i === state.preferred ? '默认人物' : '点击选用'}</small></div></button>`,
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
    if (state.preferred < 0 && files.length === 2) state.preferred = people.length - 1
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
              : `<div class="card" style="margin-bottom:10px"><h3>${esc(p.name)}${state.preferred === i ? ' · 默认' : ''}</h3>` +
                `<small style="display:block;color:var(--os-color-text-muted);margin-bottom:6px">${esc((p.files || []).join(' · ') || '未附加参考素材')}</small>` +
                input('名称', p.name, 'p' + i) +
                `<div class="row"><button type="button" class="btn small" data-save-person="${i}">保存名称</button>` +
                (state.preferred === i ? `<button type="button" class="btn small" data-unset-default>取消默认</button>` : `<button type="button" class="btn small" data-set-default="${i}">设为默认</button>`) +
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
            if (state.preferred < 0 && (!people[i].files || people[i].files.length === 2)) state.preferred = i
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
            state.preferred = i
            markDraft()
            managePeople(false)
          }),
        )
        const un = $('[data-unset-default]', dlg)
        if (un)
          un.addEventListener('click', () => {
            state.preferred = -1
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
          if (state.preferred === i) state.preferred = -1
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
        `<div class="card"><h3>演示账号</h3><p class="lead">creator@example.test · ${state.authorized ? '已授权' : '未授权'}</p>` +
        `<div class="row"><button type="button" class="btn primary" id="toggleAuth">${state.authorized ? '撤销模拟授权' : '模拟登录并授权'}</button><button type="button" class="btn" id="authSettings">模型与设置</button><button type="button" class="btn" id="authCheck">检查生成页面</button></div></div>` +
        `<p class="lead" style="margin-top:10px">仅切换演示状态，无需密码或密钥。</p>`,
      onOpen(dlg) {
        $('#toggleAuth', dlg).addEventListener('click', () => {
          state.authorized = !state.authorized
          platformLogin()
        })
        $('#authSettings', dlg).addEventListener('click', settingsPage)
        $('#authCheck', dlg).addEventListener('click', () => report(state.authorized ? '模拟检查通过，不扣积分' : '尚未授权'))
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
        $('#filesRemake', dlg).addEventListener('click', jmStudio.remakeTask)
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
          jmStudio.render()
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
            jmStudio.render()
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
          recycle.unshift(tasks.splice(state.current, 1)[0])
          state.current = 0
          if (!tasks.length) tasks.push({ createdAt: new Date().toISOString(), name: '新建口播', text: '', tour: false })
          markDraft()
          closeSheet()
          jmStudio.render()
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
            state.current = 0
            markDraft()
            closeSheet()
            jmStudio.render()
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

  Object.assign(jmStudio, { personLib, platformLogin, settingsPage, libraryFiles, taskTitle, templates, removeTask, trash })
})()
