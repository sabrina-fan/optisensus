/* 登录与密码重置的只读演示表单。 */
window.renderWorkspaceAuth = (function () {
  'use strict'
  const { $, $$, esc } = OS
  let selectedRole = 'creator'

  function field(label, value, type) {
    return (
      `<label class="field"><span>${esc(label)}</span>` +
      `<input type="${esc(type || 'password')}" value="${esc(value)}" readonly aria-readonly="true"></label>`
    )
  }

  function formBody(k, selectedRole, mail) {
    let body = ''
    if (k === 'login') {
      body =
        `<div class="seg role-switch" role="radiogroup" aria-label="演示身份">` +
        `<label><input type="radio" name="role" value="creator"${selectedRole === 'creator' ? ' checked' : ''}><span>创作者体验</span></label>` +
        `<label><input type="radio" name="role" value="admin"${selectedRole === 'admin' ? ' checked' : ''}><span>管理员体验</span></label>` +
        `</div>` +
        field('邮箱', mail, 'email') +
        field('密码', 'demo-only') +
        `<div class="links"><button type="button" class="text-btn" id="toChange">首次登录体验</button><button type="button" class="text-btn" id="toForgot">忘记密码？</button></div>` +
        `<button type="submit" class="btn primary wide" id="enter">登录　→</button>`
    } else if (k === 'forgot') {
      body =
        field('邮箱', mail, 'email') +
        `<button type="submit" class="btn primary wide" id="enter">提交申请</button>` +
        `<p style="margin:14px 0 0"><button type="button" class="text-btn" id="toLogin">← 返回登录</button></p>`
    } else if (k === 'change') {
      body =
        field('新密码', 'sample-only') +
        field('确认新密码', 'sample-only') +
        `<button type="submit" class="btn primary wide" id="enter">确认修改</button>` +
        `<p style="margin:14px 0 0"><button type="button" class="text-btn" id="toLogin">← 返回登录</button></p>`
    } else {
      body =
        `<p class="lead">申请已记录在本页。切换到管理员体验，在「成员与权限」中通过或拒绝。</p>` +
        `<button type="submit" class="btn primary wide" id="enter">返回登录</button>` +
        `<p style="margin:14px 0 0"><button type="button" class="text-btn" id="toAdminReview">以管理员身份审核 →</button></p>`
    }

    return body
  }

  function workspaceAuthForm(k, selectedRole, mail) {
    const login = k === 'login'
    const forgot = k === 'forgot'
    const change = k === 'change'
    const title = login ? '登录工作台' : forgot ? '申请重置密码' : change ? '设置新密码' : '等待管理员审核'
    const lead = login
      ? '使用演示身份体验，账号与密码已预填。'
      : forgot
        ? '由空间管理员审核，演示不会发送邮件。'
        : change
          ? '首次登录请修改初始密码。此处使用模拟密码。'
          : '申请已记录在本页，可切换到管理员体验审核。'
    const body = formBody(k, selectedRole, mail)
    return (
      `<section class="auth">` +
      `<div class="auth-art" role="img" aria-label="沙丘暮色样片"><div class="art-copy"><h1>Between<br>the dunes.</h1><p>01　/　沙丘之上　·　OPTISENSUS</p></div></div>` +
      `<form class="auth-form" id="access"><div class="inner">` +
      `<div class="overline">OPTISENSUS　/　STUDIO</div><h1>${title}</h1><p class="lead">${lead}</p>${body}` +
      `</div></form></section>`
    )
  }

  function auth(k, view, actions) {
    const login = k === 'login'
    const forgot = k === 'forgot'
    const change = k === 'change'
    const mail = selectedRole === 'admin' ? 'admin@example.test' : 'creator@example.test'
    view.innerHTML = workspaceAuthForm(k, selectedRole, mail)

    if (login) {
      $$('input[name="role"]').forEach((r) =>
        r.addEventListener('change', () => {
          selectedRole = r.value
          auth('login', view, actions)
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
        actions.review()
        location.hash = 'admin'
      })

    $('#access').addEventListener('submit', (e) => {
      e.preventDefault()
      if (forgot) {
        actions.requestReset(mail)
        location.hash = 'waiting'
      } else if (login || change) {
        OS.setUser(selectedRole)
        location.hash = 'home'
      } else {
        location.hash = 'login'
      }
    })
  }

  return auth
})()
