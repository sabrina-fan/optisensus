import { expect, type Page } from '@playwright/test'
import type { WebFlowContext } from './identity-flow.mts'
import { assertBodyExcludes, loginBrowserAccount } from './permissions-web-browser.mts'
import {
  permissionEmails,
  permissionProjectNames,
  permissionWorkspaceNames,
} from './permissions-web-fixtures.mts'
import type { WebPermissionData } from './permissions-web-setup.mts'

const destinations = {
  cy: [
    ['工程剪辑', 'editor', 'editor-page'],
    ['历史与回收', 'history', 'project-history-page'],
    ['参考片研究', 'reference-proposals', 'reference-page'],
    ['原片配稿', 'script-pairing', 'script-pairing-page'],
    ['原稿校对', 'manuscript', 'manuscript-page'],
    ['代码动画', 'animation', 'animation-page'],
  ],
  ic: [
    ['Hypit 视频复刻', 'hypit', 'hypit'],
    ['脚本视频', 'script-video', 'script-video-page'],
    ['Popost 场景', 'popost', 'popost-page'],
  ],
  jm: [],
} as const

const tools = [
  ['画布项目', '/ic-001/canvas', 'canvas-archive'],
  ['AI 图片创作', '/ic-007/image', 'image-creation'],
  ['视频翻拍', '/ic-015/remake', 'remake'],
] as const

async function openProjectTool(page: Page, name: string) {
  const row = page.getByTestId('detail-project-item')
  await row.getByText('更多创作', { exact: true }).click()
  if (name === '工程剪辑' || name === '脚本视频') {
    await row.evaluate((item) => item.scrollIntoView({ block: 'center' }))
    await page.screenshot({ path: '../../.cache/qa-ui/' + name + '.png' })
  }
  await row.getByRole('link', { name, exact: true }).click()
}

async function checkStudioStart(
  page: Page,
  bench: keyof typeof destinations,
  projectId: string,
  query: string,
) {
  const canvas = page.getByTestId('ic-start')
  const modules = page.getByRole('navigation', { name: '创作模块' })
  const narration = page.getByTestId('jm-start-project')
  await expect(canvas).toHaveCount(bench === 'ic' ? 1 : 0)
  await expect(modules).toHaveCount(bench === 'cy' ? 1 : 0)
  await expect(narration).toHaveCount(bench === 'jm' ? 1 : 0)
  const prefix = `/workbench/${bench}/projects/${encodeURIComponent(projectId)}`
  if (bench === 'ic') await expect(canvas).toHaveAttribute('href', '/ic-001/canvas' + query)
  if (bench === 'jm') await expect(narration).toHaveAttribute('href', prefix + '/narration' + query)
  if (bench !== 'cy') return
  const links = modules.getByRole('link')
  await expect(links).toHaveCount(3)
  for (const [index, path] of ['editor', 'animation', 'books'].entries()) {
    await expect(links.nth(index)).toHaveAttribute('href', prefix + '/' + path + query)
  }
  await expect(page.getByText(/独立自动剪辑|即梦数字人生成|短剧工作室|对标查找/u)).toHaveCount(0)
}

async function checkProjects(ctx: WebFlowContext, data: WebPermissionData, bench: keyof typeof destinations) {
  const { page, webBase } = ctx
  const workspaceId = data.workspaces[bench]
  const projectId = data.projects[bench].id
  const projectName = data.projects[bench].name
  await loginBrowserAccount(page, webBase, permissionEmails[bench])
  await page
    .getByTestId('workbench-link')
    .getByRole('link', { name: /工作台/u })
    .click()
  const base = `${webBase}/workbench/${bench}`
  const query = `?workspaceId=${encodeURIComponent(workspaceId)}`
  await expect(page).toHaveURL(base + query)
  await checkStudioStart(page, bench, projectId, query)
  const row = page.getByTestId('detail-project-item')
  await expect(row).toHaveAttribute('data-project-id', projectId)
  await expect(row.locator('details a')).toHaveCount(destinations[bench].length)
  await expect(page.getByRole('navigation', { name: '画布创作' })).toHaveCount(bench === 'ic' ? 1 : 0)
  for (const [name, path, testId] of destinations[bench]) {
    await openProjectTool(page, name)
    await expect(page).toHaveURL(`${base}/projects/${encodeURIComponent(projectId)}/${path}${query}`)
    if (path === 'hypit') {
      await expect(page.getByRole('heading', { name: 'Hypit 视频复刻', exact: true })).toBeVisible()
      await expect(page.getByText(projectName, { exact: true })).toBeVisible()
      await expect(page.getByLabel('上传视频')).toBeEnabled()
    } else {
      const target = page.getByTestId(testId)
      await expect(target).toBeVisible()
      await expect(target).toHaveAttribute('data-workspace-id', workspaceId)
      await expect(target).toHaveAttribute('data-project-id', projectId)
      await expect(target).toHaveAttribute('data-can-write', 'true')
    }
    if (path === 'history') {
      await page.getByTestId('history-edit-approvals-link').click()
      await expect(page.getByTestId('edit-approvals-page')).toHaveAttribute('data-project-id', projectId)
    }
    const back =
      path === 'hypit'
        ? page.getByRole('link', { name: '返回工作台', exact: true })
        : page.getByTestId('back-to-workbench')
    await back.click()
    await expect(page).toHaveURL(base + query)
    await expect(row).toHaveAttribute('data-project-id', projectId)
  }
}

async function checkWorkspaceTools(ctx: WebFlowContext, workspaceId: string) {
  const { page, webBase } = ctx
  for (const [name, path, id] of tools) {
    await page.getByRole('navigation', { name: '画布创作' }).getByRole('link', { name }).click()
    await expect(page).toHaveURL(webBase + path + '?workspaceId=' + encodeURIComponent(workspaceId))
    await expect(page.getByTestId(`${id}-workbench`)).toHaveAttribute('data-workspace-id', workspaceId)
    await page.goBack()
    await expect(page.getByTestId('workbench-detail')).toBeVisible()
  }
}

async function checkDenied(ctx: WebFlowContext, data: WebPermissionData) {
  const { page, webBase } = ctx
  const forbidden = [...Object.values(permissionWorkspaceNames), ...Object.values(permissionProjectNames)]
  for (const [, path, id] of tools) {
    await page.goto(webBase + path)
    await expect(page.getByTestId(`${id}-denied`)).toBeVisible()
    await assertBodyExcludes(page, forbidden)
  }
  for (const [bench, project, path] of [
    ['cy', data.projects.cy.id, 'editor'],
    ['ic', data.projects.ic.id, 'script-video'],
  ] as const) {
    const url = `${webBase}/workbench/${bench}/projects/${project}/${path}`
    await page.goto(`${url}?workspaceId=${data.workspaces[bench]}`)
    await expect(page.getByTestId(`${path}-denied`)).toBeVisible()
    await assertBodyExcludes(page, forbidden)
  }
}

export async function checkMultiWorkspace(ctx: WebFlowContext, data: WebPermissionData) {
  const { page, webBase } = ctx
  await loginBrowserAccount(page, webBase, permissionEmails.multi)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page
    .locator('[data-testid="workbench-link"][data-workbench="cy"]')
    .getByRole('link', { name: /CY 工作台/u })
    .click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const row = page.getByTestId('detail-project-item')
  await row.getByText('更多创作', { exact: true }).press('Enter')
  await expect(row.getByRole('link', { name: '工程剪辑' })).toBeVisible()
  expect(await row.evaluate((item) => item.scrollWidth <= item.clientWidth)).toBe(true)
  await expect(row.locator('a[href*="/workbench/ic/"]')).toHaveCount(0)
  await row.evaluate((item) => item.scrollIntoView({ block: 'center' }))
  await page.screenshot({ path: '../../.cache/qa-ui/navigation-mobile.png' })
  for (const [, path, id] of tools) {
    await page.goto(webBase + path + '?workspaceId=' + encodeURIComponent(data.workspaces.ic))
    await expect(page.getByTestId(id + '-denied')).toBeVisible()
  }
  const base = `${webBase}/workbench/cy/projects`
  for (const project of [data.projects.multiIc, data.projects.cy]) {
    await page.goto(`${base}/${project.id}/editor?workspaceId=${data.workspaces.multi}`)
    await expect(page.getByTestId('editor-denied')).toBeVisible()
    await assertBodyExcludes(page, [project.name, data.projects.multiCy.name])
  }
}

export async function checkCreationNavigation(
  ctx: WebFlowContext,
  data: WebPermissionData,
  bench: keyof typeof destinations,
) {
  await checkProjects(ctx, data, bench)
  if (bench === 'ic') await checkWorkspaceTools(ctx, data.workspaces.ic)
  if (bench === 'jm') await checkDenied(ctx, data)
  expect(ctx.blocked).toEqual([])
}

export async function checkViewerNavigation(page: Page, projectId: string) {
  await openProjectTool(page, '脚本视频')
  const target = page.getByTestId('script-video-page')
  await expect(target).toHaveAttribute('data-project-id', projectId)
  await expect(target).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('script-video-readonly-note')).toBeVisible()
}
