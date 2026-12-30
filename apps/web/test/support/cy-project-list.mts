import { expect, type Page } from '@playwright/test'

export async function showCyProject(
  page: Page,
  { webBase, workspaceId }: { webBase: string; workspaceId: string },
  projectId: string,
) {
  const query = new URLSearchParams({ workspaceId })
  await page.goto(`${webBase}/workbench/cy?${query}`, { waitUntil: 'domcontentloaded' })
  const project = page.locator(`[data-testid="detail-project-item"][data-project-id="${projectId}"]`)
  await expect(project).toHaveCount(1, { timeout: 15000 })
  const group = page.locator('details:not([open])').filter({ has: project })
  if (await group.count()) await group.locator('summary').first().press('Enter')
  await expect(project).toBeVisible()
  return project
}
