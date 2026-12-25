import { expect, type Page } from '@playwright/test'
import type { ReferenceWebServices } from './cy-005-reference-web-services.mts'

async function login(page: Page, services: ReferenceWebServices): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function openReference(page: Page, services: ReferenceWebServices): Promise<void> {
  await login(page, services)
  const query = new URLSearchParams({ workspaceId: services.workspaceId })
  await page.goto(
    `${services.webBase}/workbench/cy/projects/${services.projectId}/reference-proposals?${query}`,
    { waitUntil: 'domcontentloaded' },
  )
  await expect(page).toHaveURL(/\/workbench\/cy\/projects\/[^/]+\/reference-proposals\?workspaceId=/u)
  await expect(page.getByTestId('reference-page')).toBeVisible()
  await expect(page.getByTestId('reference-page')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('reference-workspace')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('reference-loading')).toHaveCount(0, { timeout: 20000 })
  await expect(page.getByTestId('reference-current-source')).toBeVisible()
  await expect(page.getByTestId('reference-load-error')).toHaveCount(0)
}
