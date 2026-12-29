import { expect, test, type Page } from '@playwright/test'
import { choosePersonalSource, confirmUnknown, openHypit } from './support/ic-013-hypit-flow.mts'
import { setRoutes, type Capture } from './support/ic-013-hypit-routes.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { screenSizes } from './support/ui-ux-block-sizes.mts'

let services: WebServices
test.beforeAll(async () => {
  services = await startWebServices()
})
test.afterAll(async () => {
  await services?.close()
})

const generatePath = /\/models\/generate$/u
const rejected = { status: 422, json: { code: 'INVALID_INPUT', message: '请修改视频参数' } }

async function prepare(page: Page, name: string) {
  const { webBase, apiBase, platformUrl, assets } = services
  const blocked: string[] = []
  await blockExternal(page, new URL(webBase).origin, blocked, [platformUrl, assets.url])
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/models/generate') && request.method() === 'POST')
      requests.push(new URL(request.url()).pathname.split('/').at(-1) ?? '')
  })
  const capture: Capture = { analyze: [], generate: [], lastProfile: '', popostWrites: 0 }
  await setRoutes(page, webBase, capture)
  await openHypit(page, apiBase, webBase, name + '@example.test', name)
  await choosePersonalSource(page)
  await page.getByRole('button', { name: '生成复刻方案' }).click()
  const prompt = page.getByLabel('复刻提示词')
  await expect(prompt).toBeEditable({ timeout: 12000 })
  return { blocked, capture, requests, prompt, generate: page.getByRole('button', { name: '生成视频' }) }
}

test('IC-013 取消核价确认不派单，拒绝后可改参数并换键重新确认', async ({ page }, info) => {
  const { blocked, capture, requests, prompt, generate } = await prepare(page, 'hypit-reject')
  await generate.click()
  await page.getByRole('button', { name: '暂不生成' }).click()
  await expect(page.getByRole('status')).toContainText('已取消本次提交，未发起生成')
  await expect(prompt).toBeEditable()
  expect(requests).toEqual(['quote'])

  await page.route(generatePath, (route) => route.fulfill(rejected), { times: 1 })
  await generate.click()
  const first = page.waitForRequest(generatePath)
  await confirmUnknown(page)
  const original = (await first).postDataJSON() as { idempotencyKey: string }
  expect(original.idempotencyKey).toBeTruthy()
  await expect(page.getByRole('status')).toContainText(rejected.json.message)
  for await (const { width, colorScheme } of screenSizes(page)) {
    await expect(page.getByRole('status')).toContainText(rejected.json.message)
    await expect(prompt).toBeEditable()
    await page.screenshot({ path: info.outputPath(width + '-' + colorScheme + '.png'), fullPage: true })
  }
  expect(requests).toEqual(['quote', 'quote', 'generate'])
  await expect(prompt).toBeEditable()
  await expect(page.getByRole('region', { name: '视频任务' })).toHaveCount(0)
  await page.getByLabel('视频模型').selectOption('hypit-video-b')
  await page.getByLabel('画面比例').selectOption('9:16')
  await prompt.fill('从海面推向沙滩')
  await generate.click()
  await confirmUnknown(page)
  await expect(page.getByRole('button', { name: '停止查询' })).toBeVisible()
  await expect(prompt).toBeDisabled()
  expect(requests).toEqual(['quote', 'quote', 'generate', 'quote', 'generate'])
  expect(capture.generate).toHaveLength(1)
  expect(capture.generate[0]).toMatchObject({
    profileKey: 'hypit-video-b',
    aspectRatio: '9:16',
    parameters: { prompt: '从海面推向沙滩', duration: '5' },
    idempotencyKey: expect.any(String),
  })
  expect(capture.generate[0]?.idempotencyKey).not.toBe(original.idempotencyKey)
  expect(capture.popostWrites).toBe(0)
  expect(blocked).toEqual([])
})

test('IC-013 不再跟踪后迟到的拒绝不能覆盖当前提示或恢复旧任务', async ({ page }) => {
  const { blocked, requests, prompt, generate } = await prepare(page, 'hypit-late')
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(generatePath, async (route) => {
    await pending
    await route.fulfill(rejected)
  })
  await generate.click()
  await confirmUnknown(page)
  try {
    await page.getByRole('button', { name: '不再跟踪' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '不再跟踪' }).click()
    await expect(page.getByRole('status')).toContainText('已不再跟踪')
  } finally {
    release()
  }
  await expect(prompt).toBeEditable()
  await expect(page.getByRole('status')).toContainText('已不再跟踪')
  await expect(page.getByRole('region', { name: '视频任务' })).toHaveCount(0)
  expect(requests).toEqual(['quote', 'generate'])
  expect(blocked).toEqual([])
})

async function verifySessionIsolation(page: Page) {
  const context = page.context()
  const owner = await context.cookies()
  const original = page.url()
  await context.clearCookies()
  await openHypit(page, services.apiBase, services.webBase, 'hypit-other@example.test', '另一复刻空间')
  await expect(page.getByLabel('复刻提示词')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '继续查询' })).toHaveCount(0)
  await page.goto(original)
  await expect(page.getByLabel('上传视频')).toHaveCount(0)
  await expect(page.getByRole('region', { name: '视频任务' })).toHaveCount(0)
  await context.clearCookies()
  await context.addCookies(owner)
  await page.goto(original)
}

test('IC-013 超时原单查询被拒不清键，恢复授权后仅查询同一单', async ({ page }) => {
  const { blocked, capture, requests, prompt, generate } = await prepare(page, 'hypit-denied')
  capture.generateFailures = 1
  await generate.click()
  await confirmUnknown(page)
  await expect(page.getByRole('status')).toContainText('视频提交超时')
  const key = capture.generate[0]?.idempotencyKey
  expect(key).toBeTruthy()
  const recover = /\/models\/generate\/video\/recover$/u
  await page.route(
    recover,
    (route) =>
      route.fulfill({
        status: 403,
        json: { code: 'DENIED', message: '无权查询该视频' },
      }),
    { times: 1 },
  )
  const resume = page.getByRole('button', { name: '继续查询' })
  const denied = page.waitForRequest(recover)
  await resume.click()
  expect((await denied).postDataJSON()).toEqual({ operation: 'media.generate', idempotencyKey: key })
  await expect(page.getByRole('status')).toContainText('无权查询该视频')
  await expect(prompt).toBeDisabled()
  await verifySessionIsolation(page)
  await resume.click()
  await expect(page.getByRole('button', { name: '停止查询' })).toBeVisible()
  expect(capture.recovered).toEqual({ operation: 'media.generate', idempotencyKey: key })
  expect(requests).toEqual(['quote', 'generate', 'recover', 'recover'])
  expect(blocked).toEqual([])
})
