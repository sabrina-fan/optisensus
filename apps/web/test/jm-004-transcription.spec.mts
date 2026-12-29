import { benchmarkNetwork } from './support/jm-004-direct-upload.mts'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { configureNarrationSpeechBudget } from './support/jm-001-narration-web-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration, recordNarrationTraffic } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import {
  createJm004Task,
  jm004Screenshot,
  openNarrationPage,
  setTenSecondScenario,
  uploadJm004Benchmark,
} from './support/jm-004-transcription-web-flow.mts'
import { installJm004MediaProbe } from './support/jm-004-transcription-web-media.mts'
import { assertHotwordBoundaries } from './support/jm-004-transcription-web-progress.mts'
import { previewPunctuationOnly, reloadAndReopenTask } from './support/jm-004-transcription-web-review.mts'
import {
  assertInitialSpeechModel,
  assertUploadRejections,
  saveRetranscribeAndFail,
  transcribeTenSecondSample,
} from './support/jm-004-transcription-web-ten-second.mts'
import {
  assertNoSecretLeak,
  assertViewerReadonly,
  openViewerNarration,
} from './support/jm-004-transcription-web-viewer.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

let services: NarrationWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('JM-004 10 秒重复口播：上传、进度、两遍台词、回听、标点预览、人工校订与备份', async ({ page }) => {
  const blocked: string[] = []
  await installJm004MediaProbe(page)
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  const taskId = await createJm004Task(page)
  await assertInitialSpeechModel(page)
  await assertUploadRejections(page)
  await uploadJm004Benchmark(page, services)
  await assertHotwordBoundaries(page, traffic)
  const transcriptions = () =>
    services.simulator.requests.filter((request) => request.path === '/v1/speech/transcriptions')
  const denied = await clickAndAwait(
    page,
    page.getByTestId('transcription-start-button'),
    'POST',
    '/transcribe',
    409,
  )
  expect(await denied.json()).toMatchObject({ code: 'PRICING_RULE_MISSING' })
  expect(transcriptions()).toHaveLength(0)
  await configureNarrationSpeechBudget(services, 'speech.transcribe')
  setTenSecondScenario(services)
  try {
    await transcribeTenSecondSample(page)
    expect(transcriptions()).toHaveLength(1)
    await previewPunctuationOnly(page, traffic)
    await jm004Screenshot(page, '04-punctuation-preview.png')
    await reloadAndReopenTask(page, services, taskId)
    await saveRetranscribeAndFail(page, services, taskId)
    expect(blocked).toEqual([])
    await assertNoSecretLeak(page, traffic, services)
  } finally {
    services.simulator.setSpeechScenario(undefined)
  }
})

test('JM-004 只读成员可查看转写原文与校对信息，但所有写控件禁用且无写请求', async ({ page }) => {
  const blocked: string[] = []
  await installJm004MediaProbe(page)
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services, services.viewerEmail)
  await openViewerNarration(page, services)
  await assertViewerReadonly(page, services, traffic)
  await jm004Screenshot(page, '08-viewer-readonly.png')
  expect(blocked).toEqual([])
  await assertNoSecretLeak(page, traffic, services)
})

async function openDirectUpload(page: Page) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  const id = await createJm004Task(page)
  const events = await benchmarkNetwork(page, services)
  return { id, events, blocked }
}

async function rejectInvalidRenewal(
  page: Page,
  choose: (last?: string) => Promise<void>,
  error: Locator,
  events: string[],
  invalid: 'proxy' | 'digest',
) {
  await page.route(
    '**/benchmark/uploads/*/grant',
    async (route) => {
      const response = await route.fetch({ maxRedirects: 0 })
      expect(response.status()).toBe(200)
      const json = (await response.json()) as {
        upload: { uploadedParts: { sha256: string }[]; uploadGrant: { url: string } }
      }
      if (invalid === 'digest') {
        json.upload.uploadGrant.url =
          'https://jm004.test/v1/cos/grants/sample?sig=synthetic&transport=cos-direct-v1'
        json.upload.uploadedParts[0]!.sha256 = '0'.repeat(64)
      }
      events.push('renew')
      await route.fulfill({ response, json })
    },
    { times: 1 },
  )
  await choose()
  await expect(error).toContainText(invalid === 'proxy' ? '上传授权无效' : '已上传的分片与所选文件不符')
  expect(events.splice(0)).toEqual(['renew'])
}

async function switchAccountAndReopen(
  page: Page,
  id: string,
  choose: (last?: string) => Promise<void>,
  events: string[],
) {
  const cookies = await page.context().cookies(services.webBase)
  const session = cookies.find((cookie) => cookie.name === 'better-auth.session_token')!
  await page
    .context()
    .addCookies([{ ...session, value: services.viewerCookie.slice(session.name.length + 1) }])
  const checked = page.waitForResponse(
    (response) => response.url().endsWith('/api/workbench') && response.request().method() === 'GET',
  )
  await choose()
  await checked
  await expect(page.getByRole('heading', { name: '登录账号已切换' })).toBeVisible()
  expect(events).toEqual([])
  await page.context().addCookies([session])
  await page.reload({ waitUntil: 'networkidle' })
  const reopened = page.waitForResponse((response) => response.url().endsWith('/' + id + '/transcription'))
  await page.locator(`[data-testid="narration-task-item"][data-task-id="${id}"]`).click()
  expect((await reopened).status()).toBe(200)
}

test('JM-004 对标视频直传中断，刷新后显式重选只补缺片', async ({ page }) => {
  const { id, events, blocked } = await openDirectUpload(page)
  const file = { name: 'resume.mp4', mimeType: 'video/mp4', buffer: Buffer.from('12345678abcdefgh!') }
  const select = () => page.getByTestId('transcription-file-input').setInputFiles(file)
  await select()
  await expect(page.getByTestId('transcription-upload-error')).toContainText('存储服务暂不可用')
  await expect(page.getByTestId('transcription-upload-error')).toContainText('重新选择同一文件')
  expect(events).toEqual(['uploads', 'prepare1', 'put1', 'prepare2'])
  await page.reload({ waitUntil: 'networkidle' })
  const reopened = page.waitForResponse((r) => r.url().endsWith('/' + id + '/transcription'))
  await clickAndAwait(
    page,
    page.locator(`[data-testid="narration-task-item"][data-task-id="${id}"]`),
    'GET',
    '/jm/tasks/' + id,
    200,
  )
  expect((await reopened).status()).toBe(200)
  await expect(page.getByTestId('transcription-file-input')).toBeEnabled()
  expect(events.splice(0)).toHaveLength(4)
  await select()
  await expect.poll(() => events.at(-1)).toBe('complete')
  await expect(page.getByTestId('transcription-benchmark')).toContainText(file.name)
  expect(
    await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('cos-resume:'))),
  ).toEqual([])
  expect(events).toEqual(['grant', 'prepare2', 'put2', 'prepare3', 'put3', 'complete'])
  expect(blocked).toEqual([])
})

test('JM-004 对标直传拒绝不建新单，确认过期只在下次重选建单', async ({ page }) => {
  const { events, blocked } = await openDirectUpload(page)
  const select = () =>
    page
      .getByTestId('transcription-file-input')
      .setInputFiles({ name: 'expire.mp4', mimeType: 'video/mp4', buffer: Buffer.from('12345678abcdefgh!') })
  const error = page.getByTestId('transcription-upload-error')
  await select()
  await expect(error).toContainText('存储服务暂不可用')
  events.length = 0
  for (const [status, code, message] of [
    [403, 'RESOURCE_ACCESS_DENIED', '无权续签'],
    [504, 'PLATFORM_UNAVAILABLE', '服务超时'],
    [409, 'ASSET_UPLOAD_EXPIRED', '上传会话已结束'],
  ] as const) {
    await page.route(
      '**/benchmark/uploads/*/grant',
      (route) => {
        events.push('renew')
        return route.fulfill({ status, json: { code, message } })
      },
      { times: 1 },
    )
    await select()
    await expect(error).toContainText(message)
    expect(events.splice(0)).toEqual(['renew'])
  }
  await expect(error).toContainText('重新选择')
  await select()
  await expect(page.getByTestId('transcription-benchmark')).toContainText('expire.mp4')
  expect(events).toEqual(['uploads', 'prepare1', 'put1', 'prepare2', 'put2', 'prepare3', 'put3', 'complete'])
  expect(blocked).toEqual([])
})

test('JM-004 对标上传核实身份时防连点，切换任务后忽略迟到会话', async ({ page }) => {
  const { events, blocked } = await openDirectUpload(page)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let sessions = 0
  await page.route('**/api/auth/get-session', async (route) => {
    sessions++
    await gate
    await route.continue()
  })
  const input = page.getByTestId('transcription-file-input')
  await input.evaluate((node) => {
    if (!(node instanceof HTMLInputElement)) throw Error('缺少文件选择框')
    const data = new DataTransfer()
    data.items.add(new File(['123456789'], 'late.mp4', { type: 'video/mp4' }))
    for (let i = 0; i < 2; i++) {
      node.files = data.files
      node.dispatchEvent(new Event('change', { bubbles: true }))
    }
  })
  await expect(input).toBeDisabled()
  await expect.poll(() => sessions).toBeGreaterThan(0)
  await page.getByTestId('narration-task-new').click()
  await expect(page.getByTestId('narration-task-version')).toHaveText('未保存')
  const session = page.waitForResponse('**/api/auth/get-session')
  release()
  await session
  await page.waitForLoadState('networkidle')
  await expect(page.getByTestId('transcription-upload-progress')).toHaveCount(0)
  await expect(page.getByTestId('transcription-upload-error')).toHaveCount(0)
  expect(sessions).toBe(1)
  expect(events).toEqual([])
  expect(blocked).toEqual([])
})

test('JM-004 对标续传拒绝代理降级和错误摘要，换账号或同名异件不复用', async ({ page }) => {
  const { id, events, blocked } = await openDirectUpload(page)
  const choose = (last = '!') =>
    page.getByTestId('transcription-file-input').setInputFiles({
      name: 'boundary.mp4',
      mimeType: 'video/mp4',
      buffer: Buffer.from('12345678abcdefgh' + last),
    })
  const error = page.getByTestId('transcription-upload-error')
  await choose()
  await expect(error).toContainText('存储服务暂不可用')
  events.length = 0
  for (const invalid of ['proxy', 'digest'] as const) {
    await rejectInvalidRenewal(page, choose, error, events, invalid)
  }
  await page.route(
    '**/api/auth/get-session',
    (route) => route.fulfill({ status: 200, body: 'null', contentType: 'application/json' }),
    { times: 1 },
  )
  await choose()
  await expect(error).toContainText('无法确认当前账号')
  expect(events).toEqual([])
  await switchAccountAndReopen(page, id, choose, events)
  await choose('?')
  await expect(page.getByTestId('transcription-benchmark')).toContainText('boundary.mp4')
  expect(events).toEqual(['uploads', 'prepare1', 'put1', 'prepare2', 'put2', 'prepare3', 'put3', 'complete'])
  expect(blocked).toEqual([])
})
