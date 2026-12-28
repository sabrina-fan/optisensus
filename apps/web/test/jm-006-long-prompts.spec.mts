import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import { seedGenerationWebProfiles, WEB_GEN_PROFILE } from './support/jm-010-generation-web-flow.mts'

let services: NarrationWebServices
test.beforeAll(async () => {
  services = await startNarrationWebServices({
    screenshotDir: '.cache/jm-long',
    batch: 'jm006long',
    label: 'JM-006-L',
    email: 'jm-long-owner@example.test',
    viewerEmail: 'jm-long-viewer@example.test',
  })
  seedGenerationWebProfiles(services)
})
test.afterAll(async () => services?.close())

async function taskPath(count: number) {
  const root =
    services.webBase +
    '/api/workbench/workspaces/' +
    services.workspaceId +
    '/workbenches/jm/projects/' +
    services.projectId +
    '/jm/tasks'
  const segments = Array.from({ length: count }, (_, i) => ({
    text: '段' + (i + 1),
    duration: 5 + (i % 2),
    // 四段手写片头使 288 段任务符合服务端存储字符上限，响应仍超过 8 MiB。
    ...(i < 4 && count === 288 ? { prompt_override: '合成片头' } : {}),
  }))
  const response = await fetch(root, {
    method: 'POST',
    headers: { Cookie: services.ownerCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: '长口播' + count,
      kind: 'narration',
      segments,
      script: segments.map((s) => s.text).join('\n'),
      scene: '家',
      speed: 4,
      budget: 5000,
      modelProfileKey: WEB_GEN_PROFILE,
      modelParameters: { prompt: '合成', durationSec: 5 },
    }),
  })
  expect(response.status).toBe(201)
  const { task } = (await response.json()) as { task: { id: string } }
  return root + '/' + task.id + '/prompts'
}

test('长任务提示词加载失败可见，手动重读后只保存一次并从原任务读回', async ({ page }) => {
  const path = await taskPath(100)
  await blockExternal(page, services.webBase, [], [services.assetsBase])
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  const methods: string[] = []
  page.on('request', (req) => {
    if (req.url() === path) methods.push(req.method())
  })
  await page.route(
    path,
    (route) =>
      route.fulfill({
        status: 502,
        json: { code: 'WORKBENCH_UPSTREAM_RESPONSE_INVALID', message: '业务响应异常，请稍后重试' },
      }),
    { times: 1 },
  )
  await page.getByTestId('narration-task-item').filter({ hasText: '长口播100' }).click()
  const panel = page.getByTestId('narration-prompts-panel')
  await expect(panel.getByRole('alert')).toContainText('提示词加载失败')
  await expect(panel).not.toContainText('保存草稿并生成分段后')
  await panel.screenshot({ path: services.screenshotDir + '/error.png' })
  await panel.getByRole('button', { name: '重新加载提示词' }).click()
  await expect(page.getByTestId('narration-prompt-row-100')).toBeAttached()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  expect(methods).toEqual(['GET', 'GET'])
  const value = '第一段手动调整'
  await page.getByTestId('narration-prompt-text-1').fill(value)
  const saved = page.waitForResponse((r) => r.url() === path && r.request().method() === 'PUT')
  await page.getByTestId('narration-prompts-save').click()
  expect((await saved).status()).toBe(200)
  await expect(page.getByTestId('narration-notice')).toContainText('提示词与拍摄约束已保存（v2）')
  const response = await fetch(path, { headers: { Cookie: services.ownerCookie } })
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    task: { version: 2 },
    segments: expect.arrayContaining([expect.objectContaining({ index: 1, prompt_override: value })]),
  })
  expect(methods.filter((method) => method === 'PUT')).toHaveLength(1)
  await page.getByTestId('narration-prompt-text-1').scrollIntoViewIfNeeded()
  await page.screenshot({ path: services.screenshotDir + '/saved.png' })
})

async function checkLongPrompts(count: number, text: string, thresholdMiB: number) {
  const path = await taskPath(count)
  const headers = { Cookie: services.ownerCookie, 'Content-Type': 'application/json' }
  for (const method of ['GET', 'PUT']) {
    const response = await fetch(path, {
      method,
      headers,
      ...(method === 'PUT'
        ? { body: JSON.stringify({ expectedVersion: 1, edits: [{ index: count, text: text }] }) }
        : {}),
    })
    expect(response.status).toBe(200)
    const bytes = await response.bytes()
    console.log(method, 'prompts', bytes.length)
    expect(bytes.length).toBeGreaterThan(thresholdMiB * 1024 * 1024)
    const data = JSON.parse(new TextDecoder().decode(bytes)) as {
      task: { version: number }
      segments: unknown[]
    }
    expect(data.segments).toHaveLength(count)
    expect(data.task.version).toBe(method === 'GET' ? 1 : 2)
    if (method === 'PUT') expect(data.segments[count - 1]).toMatchObject({ prompt_override: text })
  }
  return { path, headers }
}

test('288 段提示词代理读写返回完整末段和更新版本', async () => {
  await checkLongPrompts(288, '末段', 8)
})

test('提示词已落库但写响应丢失时提示先核对原任务，不自动重投', async ({ page }) => {
  const path = await taskPath(67)
  await blockExternal(page, services.webBase, [], [services.assetsBase])
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  await page.getByTestId('narration-task-item').filter({ hasText: '长口播67' }).click()
  await page.getByTestId('narration-prompt-text-1').fill('核对单次写入')
  let writes = 0
  await page.route(path, async (route) => {
    if (route.request().method() !== 'PUT') return route.continue()
    writes++
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    await route.fulfill({
      status: 502,
      json: { code: 'WORKBENCH_UPSTREAM_RESPONSE_INVALID', message: '业务响应异常，请稍后重试' },
    })
  })
  await page.getByTestId('narration-prompts-save').click()
  await expect(page.getByTestId('narration-notice')).toContainText('保存结果未确认')
  await expect(page.getByTestId('narration-prompt-text-1')).toHaveValue('核对单次写入')
  expect(writes).toBe(1)
  const saved = await fetch(path, { headers: { Cookie: services.ownerCookie } })
  expect(await saved.json()).toMatchObject({
    task: { version: 2 },
    segments: expect.arrayContaining([
      expect.objectContaining({ index: 1, prompt_override: '核对单次写入' }),
    ]),
  })
})

test('2000 段自动提示词从创建到修改和任务重开返回完整末段', async () => {
  const { path, headers } = await checkLongPrompts(2000, '最终末段', 24)
  const detail = await fetch(path.slice(0, -'/prompts'.length), { headers })
  expect(detail.status).toBe(200)
  const bytes = await detail.bytes()
  console.log('GET task', bytes.length)
  expect(bytes.length).toBeGreaterThan(8 * 1024 * 1024)
  const { task } = JSON.parse(new TextDecoder().decode(bytes)) as {
    task: { version: number; segments: unknown[] }
  }
  expect(task.version).toBe(2)
  expect(task.segments).toHaveLength(2000)
  expect(task.segments[1999]).toMatchObject({ prompt_override: '最终末段' })
})
