import { expect, type Page, type Response } from '@playwright/test'
import type { AssetsPlatformStub } from '../../../api/test/support/assets-platform-stub.mts'
import type { Cy002WebServices } from './cy-002-library-web-services.mts'

export function uploadStarts(platform: AssetsPlatformStub): number {
  return platform.requests.filter(
    (request) => request.method === 'POST' && request.pathname === '/v1/storage/uploads',
  ).length
}

export async function loginAndOpenLibrary(page: Page, services: Cy002WebServices): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(`${services.webBase}/workbench/cy?workspaceId=${services.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  const link = page.getByTestId('detail-library-link')
  await expect(link).toHaveAttribute(
    'href',
    new RegExp(`/workbench/cy/projects/${services.projectId}/library`, 'u'),
  )
  await link.click()
  await expect(page.getByTestId('library-page')).toBeVisible()
  await expect(page.getByTestId('library-items-empty')).toBeVisible()
}

async function expectStatus(response: Response, expected: number, label: string): Promise<void> {
  const status = response.status()
  if (status !== expected) {
    expect(status, `${label}响应异常: ${await response.text()}`).toBe(expected)
  }
}

export async function waitForCompare(page: Page, trigger: () => Promise<void>): Promise<void> {
  const pending = page.waitForResponse(
    (response) => response.url().includes('/selection/compare') && response.request().method() === 'POST',
  )
  await trigger()
  await page.getByTestId('local-compare').click()
  await expectStatus(await pending, 200, '比对')
}

export async function waitForPrepare(page: Page): Promise<void> {
  const pending = page.waitForResponse(
    (response) => response.url().includes('/selection/prepare') && response.request().method() === 'POST',
  )
  await page.getByTestId('selection-prepare').click()
  await expectStatus(await pending, 201, '选镜')
}

export async function waitForUpload(page: Page, expectedStatus = 201): Promise<void> {
  const pending = page.waitForResponse(
    (response) => response.url().endsWith('/items') && response.request().method() === 'POST',
  )
  await page.getByTestId('upload-selected').click()
  await expectStatus(await pending, expectedStatus, '上传')
}

export async function waitForDelete(page: Page, button: ReturnType<Page['getByTestId']>): Promise<void> {
  const pending = page.waitForResponse(
    (response) => response.url().includes('/items/lit_') && response.request().method() === 'DELETE',
  )
  await button.click()
  await expectStatus(await pending, 200, '删除')
}

export function compareRow(page: Page, path: string) {
  return page.locator(`[data-testid="compare-row"][data-path="${path}"]`)
}

export function itemCard(page: Page, path: string) {
  return page.locator(`[data-testid="library-item"][data-path="${path}"]`)
}

export function jobCard(page: Page, jobId: string) {
  return page.locator(`[data-testid="job-card"][data-job-id="${jobId}"]`)
}

export async function jobIdOf(card: ReturnType<Page['locator']>): Promise<string> {
  const id = await card.getAttribute('data-job-id')
  expect(id).toBeTruthy()
  return id ?? ''
}
