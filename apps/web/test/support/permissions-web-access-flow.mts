import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import type { WebFlowContext } from './identity-flow.mts'
import { listProjects, permissionApiRequest, projectsPath } from './permissions-web-api.mts'
import {
  assertBodyExcludes,
  assertDeniedPage,
  assertDetail,
  assertOverview,
  loginBrowserAccount,
  type ExpectedOverview,
} from './permissions-web-browser.mts'
import {
  permissionEmails,
  permissionProjectNames,
  permissionScreenshot,
  permissionWorkspaceNames,
} from './permissions-web-fixtures.mts'
import type { WebPermissionData } from './permissions-web-setup.mts'

const labels = {
  ic: 'IC 工作台',
  cy: 'CY 工作台',
  jm: 'JM 工作台',
} as const

function overviewFor(
  workspaceId: string,
  workspaceName: string,
  role: 'admin' | 'viewer' | 'member',
  workbenches: { key: 'ic' | 'cy' | 'jm'; projects: string[] }[],
): ExpectedOverview {
  return {
    workspaceId,
    workspaceName,
    workbenches: workbenches.map((item) => ({
      workbench: item.key,
      label: labels[item.key],
      role,
      projectNames: item.projects,
    })),
  }
}

function allForeignTexts(data: WebPermissionData, ownWorkspaceIds: string[]): string[] {
  const otherWorkspaces = Object.entries(permissionWorkspaceNames)
    .filter(([key]) => !ownWorkspaceIds.includes(data.workspaces[key as keyof typeof data.workspaces]))
    .map(([, name]) => name)
  const otherProjects = Object.entries(permissionProjectNames)
    .filter(([key]) => {
      const mapping: Record<string, string> = {
        ic: data.projects.ic.name,
        cy: data.projects.cy.name,
        jm: data.projects.jm.name,
        multiIc: data.projects.multiIc.name,
        multiCy: data.projects.multiCy.name,
        multiJm: data.projects.multiJm.name,
      }
      return mapping[key] !== undefined && !ownWorkspaceIds.includes(ownWorkspaceKey(key, data))
    })
    .map(([, name]) => name)
  return [...otherWorkspaces, ...otherProjects]
}

function ownWorkspaceKey(projectKey: string, data: WebPermissionData): string {
  if (projectKey === 'ic') return data.workspaces.ic
  if (projectKey === 'cy') return data.workspaces.cy
  if (projectKey === 'jm') return data.workspaces.jm
  return data.workspaces.multi
}

async function verifyIcBrowser(ctx: WebFlowContext, data: WebPermissionData): Promise<void> {
  const { page, webBase } = ctx
  await loginBrowserAccount(page, webBase, permissionEmails.ic)
  await page.goto(`${webBase}/workbench`, { waitUntil: 'networkidle' })
  await assertOverview(
    page,
    overviewFor(data.workspaces.ic, permissionWorkspaceNames.ic, 'admin', [
      { key: 'ic', projects: [permissionProjectNames.ic] },
    ]),
  )
  await assertBodyExcludes(page, allForeignTexts(data, [data.workspaces.ic]))
  await permissionScreenshot(page, '01-ic-overview.png')
  const forbidden = [...Object.values(permissionWorkspaceNames), ...Object.values(permissionProjectNames)]
  await page.goto(`${webBase}/workbench/cy`, { waitUntil: 'networkidle' })
  await assertDeniedPage(page, forbidden)
  await permissionScreenshot(page, '06-direct-unauthorized.png')
  await page.goto(`${webBase}/workbench/ic?workspaceId=${encodeURIComponent(data.workspaces.cy)}`, {
    waitUntil: 'networkidle',
  })
  await assertDeniedPage(page, forbidden)
}

async function verifyCyBrowser(ctx: WebFlowContext, data: WebPermissionData): Promise<void> {
  const { page, webBase } = ctx
  await loginBrowserAccount(page, webBase, permissionEmails.cy)
  await page.goto(`${webBase}/workbench`, { waitUntil: 'networkidle' })
  await assertOverview(
    page,
    overviewFor(data.workspaces.cy, permissionWorkspaceNames.cy, 'admin', [
      { key: 'cy', projects: [permissionProjectNames.cy] },
    ]),
  )
  await assertBodyExcludes(page, allForeignTexts(data, [data.workspaces.cy]))
  await permissionScreenshot(page, '02-cy-overview.png')
  await page.goto(`${webBase}/workbench/cy?workspaceId=${encodeURIComponent(data.workspaces.cy)}`, {
    waitUntil: 'networkidle',
  })
  await assertDetail(page, {
    workspaceId: data.workspaces.cy,
    workspaceName: permissionWorkspaceNames.cy,
    workbench: 'cy',
    label: labels.cy,
    role: 'admin',
    projectNames: [permissionProjectNames.cy],
  })
  await assertBodyExcludes(page, [
    permissionWorkspaceNames.ic,
    permissionWorkspaceNames.jm,
    permissionWorkspaceNames.multi,
    permissionProjectNames.ic,
    permissionProjectNames.jm,
  ])
  await permissionScreenshot(page, '05-cy-detail.png')
}

async function verifyJmBrowser(ctx: WebFlowContext, data: WebPermissionData): Promise<void> {
  const { page, webBase } = ctx
  await loginBrowserAccount(page, webBase, permissionEmails.jm)
  await page.goto(`${webBase}/workbench`, { waitUntil: 'networkidle' })
  await assertOverview(
    page,
    overviewFor(data.workspaces.jm, permissionWorkspaceNames.jm, 'admin', [
      { key: 'jm', projects: [permissionProjectNames.jm] },
    ]),
  )
  await assertBodyExcludes(page, allForeignTexts(data, [data.workspaces.jm]))
  await permissionScreenshot(page, '03-jm-overview.png')
}

async function verifyMultiBrowser(ctx: WebFlowContext, data: WebPermissionData): Promise<void> {
  const { page, webBase } = ctx
  await loginBrowserAccount(page, webBase, permissionEmails.multi)
  await page.goto(`${webBase}/workbench`, { waitUntil: 'networkidle' })
  await assertOverview(
    page,
    overviewFor(data.workspaces.multi, permissionWorkspaceNames.multi, 'admin', [
      { key: 'ic', projects: [permissionProjectNames.multiIc] },
      { key: 'cy', projects: [permissionProjectNames.multiCy] },
      { key: 'jm', projects: [permissionProjectNames.multiJm] },
    ]),
  )
  await assertBodyExcludes(page, allForeignTexts(data, [data.workspaces.multi]))
  await permissionScreenshot(page, '04-multi-overview.png')
  const cyLink = page.locator(
    `[data-testid="workbench-link"][data-workbench="cy"][data-workspace-id="${data.workspaces.multi}"]`,
  )
  const destination = cyLink.getByRole('link', { name: /CY 工作台/u })
  const href = '/workbench/cy?workspaceId=' + encodeURIComponent(data.workspaces.multi)
  await expect(destination).toHaveAttribute('href', href)
  await destination.click()
  await expect(page).toHaveURL(webBase + href)
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  await assertDetail(page, {
    workspaceId: data.workspaces.multi,
    workspaceName: permissionWorkspaceNames.multi,
    workbench: 'cy',
    label: labels.cy,
    role: 'admin',
    projectNames: [permissionProjectNames.multiCy],
  })
  await assertBodyExcludes(page, [
    permissionProjectNames.multiIc,
    permissionProjectNames.multiJm,
    permissionWorkspaceNames.ic,
    permissionWorkspaceNames.cy,
    permissionWorkspaceNames.jm,
  ])
  await permissionScreenshot(page, '07-multi-detail.png')
}

async function verifyForgedAndTampering(ctx: WebFlowContext, data: WebPermissionData): Promise<void> {
  const ic = data.accounts.ic
  const cy = data.accounts.cy
  const ownPath = projectsPath(data.workspaces.ic, 'ic')
  const forged = await permissionApiRequest(ctx.apiBase, `${ownPath}/${data.projects.cy.id}`, {
    cookie: ic.cookie,
  })
  assert.equal(forged.status, 403)
  assert.deepEqual(forged.body, {
    code: 'PROJECT_FORBIDDEN',
    message: '项目不存在或无权访问',
  })
  assert.ok(!forged.text.includes(permissionProjectNames.cy))
  assert.ok(!forged.text.includes(permissionWorkspaceNames.cy))
  const missing = await permissionApiRequest(ctx.apiBase, `${ownPath}/prj_missing`, {
    cookie: ic.cookie,
  })
  assert.equal(missing.status, 403)
  assert.deepEqual(missing.body, forged.body)
  const forgedPatch = await permissionApiRequest(ctx.apiBase, `${ownPath}/${data.projects.cy.id}`, {
    method: 'PATCH',
    cookie: ic.cookie,
    body: { name: '越权改名' },
  })
  assert.equal(forgedPatch.status, 403)
  assert.deepEqual(forgedPatch.body, forged.body)
  const cyProjects = await listProjects(ctx.apiBase, cy.cookie, data.workspaces.cy, 'cy')
  assert.equal(
    cyProjects.projects.find((project) => project.id === data.projects.cy.id)?.name,
    permissionProjectNames.cy,
  )
  const tampered = await permissionApiRequest(ctx.apiBase, ownPath, {
    method: 'POST',
    cookie: ic.cookie,
    body: { name: '伪造网页项目', actorId: cy.userId },
  })
  assert.equal(tampered.status, 400)
  assert.deepEqual(tampered.body, { code: 'INVALID_INPUT', message: '请求参数不合法' })
  const icProjects = await listProjects(ctx.apiBase, ic.cookie, data.workspaces.ic, 'ic')
  assert.deepEqual(
    icProjects.projects.map((project) => project.name),
    [permissionProjectNames.ic],
  )
}

export async function verifyFourIdentityWebAccess(
  ctx: WebFlowContext,
  data: WebPermissionData,
): Promise<void> {
  await verifyIcBrowser(ctx, data)
  await verifyCyBrowser(ctx, data)
  await verifyJmBrowser(ctx, data)
  await verifyMultiBrowser(ctx, data)
  await verifyForgedAndTampering(ctx, data)
  expect(ctx.blocked, '浏览器只应访问本机 Web 服务').toEqual([])
}
