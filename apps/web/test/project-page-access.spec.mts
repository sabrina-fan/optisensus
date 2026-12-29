import { expect } from '@playwright/test'
import { test, list, projects } from './support/project-page-site.mts'

test('CY 项目直达只读一次授权列表，保留项目权限和工作台返回', async ({ page, site }) => {
  await page.context().addCookies([{ name: 'better-auth.session_token', value: 'viewer', url: site.url }])
  for (const tool of ['animation', 'editor', 'history', 'manuscript', 'preview', 'script-pairing', 'books']) {
    site.requests.length = 0
    await page.goto(site.url + '/workbench/cy/projects/film/' + tool + '?workspaceId=space')
    await expect(page.locator('[data-project-id="film"][data-workspace-id="space"]')).toHaveAttribute(
      'data-can-write',
      'false',
    )
    await expect(page.getByTestId('back-to-workbench')).toHaveAttribute(
      'href',
      '/workbench/cy?workspaceId=space',
    )
    await expect(page.locator('a[data-nav-workbench][aria-current="page"]:visible')).toHaveAttribute(
      'href',
      '/workbench/cy?workspaceId=space',
    )
    expect.soft(site.requests.sort(), tool).toEqual([list, projects].sort())
  }
  const menu = page.getByRole('button', { name: /项目导航/u })
  await menu.press('Enter')
  await expect(page.getByRole('navigation', { name: '项目导航' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await page.getByTestId('book-studio-page-shell').locator('header').first().screenshot({
    path: '../../.cache/ux-matrix-1229/project-header.png',
    animations: 'disabled',
  })
})

test('同项目按本次授权取详情，平台身份不代替逐台授权，拒绝错空间响应', async ({ page, site }) => {
  const path = '/workbench/cy/projects/film/animation'
  for (const [session, expected] of [
    ['admin', 'true'],
    ['member', 'false'],
    ['viewer', 'false'],
    ['platform', 'denied'],
    ['revoked', 'denied'],
    ['wrong-space', 'denied'],
    ['wrong-grant', 'denied'],
  ] as const) {
    await page.context().addCookies([{ name: 'better-auth.session_token', value: session, url: site.url }])
    await page.goto(site.url + path)
    if (expected === 'denied') {
      await expect(page.getByTestId('animation-denied')).toBeVisible({ timeout: 2000 })
      await expect(page.getByTestId('animation-page')).toHaveCount(0)
      if (session === 'wrong-space')
        await page.getByTestId('animation-denied').screenshot({
          path: '../../.cache/ux-matrix-1229/project-denied.png',
          animations: 'disabled',
        })
    } else {
      await expect(page.getByTestId('animation-page')).toHaveAttribute('data-can-write', expected)
    }
  }
})

test('直达预览保留当前台和素材版本，CY 专页不接收其他台项目', async ({ page, site }) => {
  for (const bench of ['ic', 'jm']) {
    await page.context().addCookies([{ name: 'better-auth.session_token', value: bench, url: site.url }])
    const prefix = site.url + '/workbench/' + bench + '/projects/film/'
    site.requests.length = 0
    await page.goto(prefix + 'preview?workspaceId=space&assetId=clip&versionId=v9')
    await expect(page.locator('a[data-nav-workbench][aria-current="page"]:visible')).toHaveAttribute(
      'href',
      '/workbench/' + bench + '?workspaceId=space',
    )
    await expect(page.getByTestId('preview-version-info')).toContainText('v9')
    await expect(page.getByTestId('back-to-workbench')).toHaveAttribute(
      'href',
      '/workbench/' + bench + '?workspaceId=space',
    )
    expect.soft(site.requests.sort()).toEqual([list, projects.replace('/cy/', '/' + bench + '/')].sort())
    await page.goto(prefix + 'editor?workspaceId=space')
    await expect(page.getByTestId('editor-denied')).toBeVisible()
  }
})

test('非法空间、缺失项目与服务故障保留各页失败和返回入口', async ({ page, site }) => {
  for (const [session, path, state] of [
    ['viewer', 'film/books?workspaceId=missing', 'book-studio-denied'],
    ['viewer', 'film/editor?workspaceId=%2F', 'editor-denied'],
    ['viewer', 'missing/history', 'history-denied'],
    ['list-down', 'film/manuscript', 'manuscript-unavailable'],
    ['down', 'film/script-pairing', 'script-pairing-unavailable'],
    ['revoked', 'film/preview', 'preview-denied'],
  ] as const) {
    await page.context().addCookies([{ name: 'better-auth.session_token', value: session, url: site.url }])
    await page.goto(site.url + '/workbench/cy/projects/' + path)
    await expect(page.getByTestId(state)).toBeVisible()
    await expect(page.getByTestId('back-to-overview')).toHaveAttribute('href', '/workbench')
  }
})

test('缺会话、登录过期与强制改密按原路径跳转', async ({ page, site }) => {
  for (const [session, target, reads] of [
    ['', '/login', 0],
    ['expired', '/login', 1],
    ['reset', '/change-password', 2],
  ] as const) {
    site.requests.length = 0
    const response = await page.request.get(site.url + '/workbench/cy/projects/film/animation', {
      headers: session ? { cookie: 'better-auth.session_token=' + session } : {},
      maxRedirects: 0,
    })
    expect(response.status()).toBe(307)
    expect(response.headers().location).toBe(target)
    expect(site.requests).toHaveLength(reads)
  }
})

test('同一会话撤权后刷新不复用上次列表', async ({ page, site }) => {
  await page.context().addCookies([{ name: 'better-auth.session_token', value: 'admin', url: site.url }])
  await page.goto(site.url + '/workbench/cy/projects/film/books?workspaceId=space')
  await expect(page.getByTestId('book-studio-page-shell')).toHaveAttribute('data-can-write', 'true')
  site.revoke()
  site.requests.length = 0
  await page.reload()
  await expect(page.getByTestId('book-studio-denied')).toBeVisible()
  expect(site.requests).toEqual([list])
})

const routes = [
  ['ic', 'script-video', ''],
  ['jm', 'narration', ''],
  ['ic', 'video', ''],
  ['cy', 'video', ''],
  ['ic', 'workflows', ''],
  ['cy', 'workflows', ''],
  ['jm', 'workflows', ''],
  ['cy', 'edit-approvals', '&studio=1'],
  ['cy', 'reference-proposals', ''],
  ['cy', 'library', '&bookId=1234567890abcdef'],
  ['cy', 'revisions', '&editId=edit%3A9&studio=1'],
  ['cy', 'frame-jobs', '&studio=1'],
] as const

test('三台续批九页保留项目和返回链接，每次只读一份授权', async ({ page, site }) => {
  for (const [bench, tool, query] of routes) {
    await page.context().addCookies([{ name: 'better-auth.session_token', value: bench, url: site.url }])
    site.requests.length = 0
    await page.goto(
      site.url + '/workbench/' + bench + '/projects/film/' + tool + '?workspaceId=space' + query,
    )
    await expect(page.locator('[data-project-id="film"][data-workspace-id="space"]')).toHaveAttribute(
      'data-can-write',
      'false',
    )
    if (tool === 'revisions') {
      await expect(page.getByTestId('revisions-page')).toHaveAttribute('data-edit-id', 'edit:9')
      await expect(page.getByTestId('back-to-edit-approvals')).toHaveAttribute(
        'href',
        '/workbench/cy/projects/film/edit-approvals?workspaceId=space&editId=edit%3A9&studio=1',
      )
    } else {
      await expect(page.getByTestId('back-to-workbench')).toHaveAttribute(
        'href',
        '/workbench/' + bench + '?workspaceId=space',
      )
    }
    expect
      .soft(site.requests.sort(), bench + '/' + tool)
      .toEqual([list, projects.replace('/cy/', '/' + bench + '/')].sort())
  }
})

test('列表和详情授权错配时拒绝项目，不回退到其他空间', async ({ page, site }) => {
  for (const session of [
    'changed-version',
    'changed-role',
    'changed-members',
    'changed-configure',
    'changed-write',
    'changed-project',
    'unlisted',
  ]) {
    await page.context().addCookies([{ name: 'better-auth.session_token', value: session, url: site.url }])
    await page.goto(site.url + '/workbench/cy/projects/film/edit-approvals?workspaceId=space')
    expect.soft(await page.getByTestId('edit-approvals-denied').count(), session).toBe(1)
    expect.soft(await page.getByTestId('edit-approvals-page').count(), session).toBe(0)
  }
})

test('取帧工作室回到历史，普通入口保留版本和任务号，素材库保留图书编号', async ({ page, site }) => {
  await page.context().addCookies([{ name: 'better-auth.session_token', value: 'admin', url: site.url }])
  const projectUrl = site.url + '/workbench/cy/projects/film/'
  await page.goto(projectUrl + 'frame-jobs?workspaceId=space&studio=1')
  const history = page.getByTestId('frame-history-mode-toggle')
  await expect(history).toHaveAttribute('href', '#frame-history')
  await history.press('Enter')
  await expect(page.locator('#frame-history')).toBeFocused()
  await expect(page).toHaveURL(/#frame-history$/u)
  const task = page.waitForRequest((request) => request.url().endsWith('/frame-jobs/record-1'), {
    timeout: 5000,
  })
  await page.goto(projectUrl + 'frame-jobs?workspaceId=space&jobId=record-1&version=v2')
  await task
  await expect(page.getByTestId('frame-version-v2')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('frame-jobs-page')).toHaveAttribute('data-project-revision', '1')
  await page.goto(projectUrl + 'library?workspaceId=space&bookId=1234567890abcdef')
  await expect(page.getByTestId('selection-book-id')).toHaveValue('1234567890abcdef')
})

test('改片缺编号回到审批工作室，审批与参考片项目导航复焦', async ({ page, site }) => {
  await page.context().addCookies([{ name: 'better-auth.session_token', value: 'viewer', url: site.url }])
  await page.goto(site.url + '/workbench/cy/projects/film/revisions?workspaceId=space&studio=1')
  await expect(page.getByTestId('revisions-missing-edit')).toBeVisible()
  await page.getByTestId('back-to-approvals').press('Enter')
  await expect(page).toHaveURL(
    site.url + '/workbench/cy/projects/film/edit-approvals?workspaceId=space&studio=1',
  )
  const button = page.getByRole('button', { name: /项目导航/u })
  await button.press('Enter')
  await page.getByRole('link', { name: '参考片研究' }).press('Enter')
  await expect(page.getByTestId('reference-page')).toBeVisible()
  await button.press('Enter')
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
})

test('JM 同址切换身份只转发当次安全会话，页面不含其他用户内容和凭据', async ({ page, site }) => {
  for (const [actor, name, other, write] of [
    ['jm-user-a', '甲样片', '乙样片', 'true'],
    ['jm-user-b', '乙样片', '甲样片', 'false'],
  ] as const) {
    site.credentials.length = 0
    const secure = '__Secure-better-auth.session_token=' + actor
    const response = await page.request.get(
      site.url + '/workbench/jm/projects/film/narration?workspaceId=space',
      { headers: { cookie: 'other=ignore; better-auth.session_token=admin; ' + secure } },
    )
    const html = await response.text()
    expect(site.credentials).toEqual([secure, secure])
    expect(html).toContain(name)
    expect(html).not.toContain(other)
    expect(html).not.toContain(actor)
    expect(html).toContain('data-can-write="' + write + '"')
  }
})

test('专页拒绝跨台访问，IC 保留画布数据入口', async ({ page, site }) => {
  for (const [bench, tool] of [
    ['jm', 'video'],
    ['cy', 'narration'],
    ['ic', 'script-video'],
    ['cy', 'script-video'],
  ] as const) {
    await page.context().addCookies([{ name: 'better-auth.session_token', value: bench, url: site.url }])
    await page.goto(site.url + '/workbench/' + bench + '/projects/film/' + tool + '?workspaceId=space')
    if (bench === 'ic')
      await expect(page.locator('a[href="/ic-001/canvas?workspaceId=space#ic-data"]')).toBeVisible()
    else await expect(page.getByTestId(tool + '-denied')).toBeVisible()
  }
})

test('视频结果与工作流历史键盘跳转，三宽可见空态和返回', async ({ page, site }) => {
  await page.context().addCookies([{ name: 'better-auth.session_token', value: 'cy', url: site.url }])
  const path = site.url + '/workbench/cy/projects/film/'
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto(path + 'video?workspaceId=space')
  await expect(page.locator('a[href="#video-results"]')).toBeVisible()
  await expect(page.getByTestId('video-task-empty')).toBeVisible()
  await page.locator('a[href="#video-results"]').press('Enter')
  await expect(page.locator('#video-results')).toBeFocused()
  const baseUrl = site.url + '/api/workbench/workspaces/space/workbenches/cy/projects/film/workflows/'
  const sample = {
    workbench: 'cy',
    kind: 'demo',
    title: '剪辑审批',
    label: 'CY',
    description: '合成样例',
    definition: { kind: 'demo', inputs: [], steps: [] },
    inputs: {},
  }
  await page.route(baseUrl + 'samples', (route) => route.fulfill({ json: { sample } }))
  await page.route(baseUrl + 'runs', (route) => route.fulfill({ json: { runs: [] } }))
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(path + 'workflows?workspaceId=space')
    await expect(page.getByTestId('workflow-history-empty')).toBeVisible()
    await expect(page.getByTestId('back-to-workbench')).toBeVisible()
    await page.screenshot({
      path: '../../.cache/ux-matrix-1229/workflows-' + width + '.png',
      animations: 'disabled',
    })
    await page.locator('a[href="#workflow-history"]').press('Enter')
    await expect(page.locator('#workflow-history')).toBeFocused()
    await expect(page).toHaveURL(/#workflow-history$/u)
  }
})
