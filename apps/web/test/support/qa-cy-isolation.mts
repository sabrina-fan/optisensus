import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { loginQa } from './qa-cy-editor-flow.mts'
import { qaShot } from './qa-cy-evidence.mts'
import { qaApi, type QaCyServices } from './qa-cy-web-services.mts'

async function projectsOf(
  services: QaCyServices,
  workbench: string,
): Promise<{ status: number; code: string; count: number }> {
  const response = await qaApi(
    services,
    'GET',
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/${workbench}/projects`,
  )
  const projects = response.body.projects
  return {
    status: response.status,
    code: typeof response.body.code === 'string' ? response.body.code : '',
    count: Array.isArray(projects) ? projects.length : 0,
  }
}

async function checkBrowserDenied(page: Page, services: QaCyServices): Promise<Record<string, unknown>> {
  await loginQa(page, services)
  const query = new URLSearchParams({ workspaceId: services.workspaceId })
  await page.goto(`${services.webBase}/workbench/ic?${query}`, { waitUntil: 'domcontentloaded' })
  const denied = page.getByTestId('workbench-denied')
  await expect(denied).toBeVisible()
  await expect(denied).toContainText('无权访问该工作台')
  const deniedText = await denied.textContent()
  await qaShot(page, 'isolation-01-ic-denied.png')
  await page.goto(`${services.webBase}/workbench/cy?${query}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('detail-project-item').first()).toBeVisible()
  await qaShot(page, 'isolation-02-cy-only.png')
  return { deniedPath: '/workbench/ic', deniedText }
}

export async function checkQaWorkbenchIsolation(
  page: Page,
  services: QaCyServices,
): Promise<Record<string, unknown>> {
  const cy = await projectsOf(services, 'cy')
  const ic = await projectsOf(services, 'ic')
  const jm = await projectsOf(services, 'jm')
  assert.equal(cy.status, 200)
  assert.equal(ic.status, 403, `IC 应拒绝仅开通 CY 的账号: ${ic.status} ${ic.code}`)
  assert.equal(jm.status, 403, `JM 应拒绝仅开通 CY 的账号: ${jm.status} ${jm.code}`)
  const browser = await checkBrowserDenied(page, services)
  return { cy, ic, jm, browser }
}
