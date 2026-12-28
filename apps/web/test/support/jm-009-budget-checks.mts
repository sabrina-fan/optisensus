import { expect, test, type Page } from '@playwright/test'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { getTaskViaApi, ownerApi } from './jm-010-generation-web-flow.mts'

function tasks(s: NarrationWebServices) {
  return `/v1/workbench/workspaces/${s.workspaceId}/workbenches/jm/projects/${s.projectId}/jm/tasks`
}

export async function rejectZero(page: Page, services: NarrationWebServices, taskId: string) {
  const response = await ownerApi(services, 'PUT', tasks(services) + '/' + taskId + '/budget', {
    expectedVersion: 1,
    budget: 0,
  })
  expect(response.status).toBe(422)
  expect(response.body.code).toBe('JM_BUDGET_INVALID')
  await page.getByTestId('narration-budget-cap-input').fill('0')
  await page.getByTestId('narration-budget-cap-save').click()
}

export async function createCapTask(services: NarrationWebServices) {
  const created = await ownerApi(services, 'POST', tasks(services), {
    kind: 'narration',
    name: '海风播报',
    script: '到海边散步。',
    budget: 731,
    speed: 6.3,
  })
  expect(created.status).toBe(201)
  return (created.body.task as { id: string }).id
}

async function saveOnce(page: Page, taskId: string) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const path = '**/tasks/' + taskId + '/budget'
  const button = page.getByTestId('narration-budget-cap-save')
  await page.route(path, async (route) => {
    if (route.request().method() === 'PUT') await gate
    await route.fallback()
  })
  const sent = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/budget'))
  try {
    await button.click()
    await sent
    await expect(button).toBeDisabled()
    const box = await button.boundingBox()
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)
  } finally {
    release()
  }
}

export async function checkBudgetInput(page: Page, services: NarrationWebServices, taskId: string) {
  const input = page.getByTestId('narration-budget-cap-input')
  const button = page.getByTestId('narration-budget-cap-save')
  const version = page.getByTestId('narration-task-version')
  const panel = page.getByTestId('narration-budget-panel')
  const writes: unknown[] = []
  page.on('request', (r) => {
    if (r.method() === 'PUT' && r.url().endsWith('/budget')) writes.push(r.postDataJSON())
  })
  await page.getByRole('button', { name: '预算 731 微元' }).click()
  await expect(input).toBeEnabled()
  for (const raw of ['1.0000000000000001', '0', '-1', '1.5', '', '9007199254740992']) {
    await input.fill(raw)
    await button.click()
    await expect(panel.getByRole('alert')).toContainText(
      raw === '' ? '填写预算' : raw === '9007199254740992' ? '9007199254740991' : '大于 0',
    )
    await expect(input).toHaveValue(raw)
    await expect(version).toHaveText('v1')
    expect(writes).toEqual([])
  }
  expect(await getTaskViaApi(services, taskId)).toMatchObject({ budget: 731, version: 1 })
  await captureDrawer(page, 'invalid')
  await input.fill('1')
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await saveOnce(page, taskId)
  await expect(version).toHaveText('v2')
  await expect(button).toBeEnabled()
  await input.fill(String(Number.MAX_SAFE_INTEGER))
  await button.click()
  await expect(version).toHaveText('v3')
  expect(writes).toEqual([
    { budget: 1, expectedVersion: 1 },
    { budget: Number.MAX_SAFE_INTEGER, expectedVersion: 2 },
  ])
  expect(await getTaskViaApi(services, taskId)).toMatchObject({ budget: Number.MAX_SAFE_INTEGER, version: 3 })
}

export async function captureDrawer(page: Page, label: string) {
  const drawer = page.getByRole('dialog', { name: '费用估算' })
  for (const width of [1180, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 800 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await drawer.evaluate((el) => {
        el.scrollTop = 0
      })
      await page.screenshot({
        path: test.info().outputPath(`${label}-${width}-${colorScheme}.png`),
        animations: 'disabled',
        mask: [drawer.locator('code'), drawer.getByText(/^签名 /)],
      })
      expect(await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
  }
}
