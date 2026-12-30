import { expect, test } from '@playwright/test'
import {
  IC008_ASSETS,
  captureIc008Screenshot,
  setupVideoRuntime,
  submitInvocationsOf,
  type VideoRuntime,
} from './support/ic-008-video-runtime.mts'
import {
  addReference,
  confirmCost,
  fillPrompt,
  loginOwner,
  selectModel,
} from './support/ic-008-video-flow.mts'

let runtime: VideoRuntime

test.beforeAll(async () => {
  runtime = await setupVideoRuntime()
  for (const provider of ['happywan', 'seedance']) {
    runtime.services.modelSimulator.publish(runtime.namespace, provider, {
      generation: {
        kinds: ['video'],
        aspectRatios: provider === 'happywan' ? ['9:16'] : ['adaptive', '9:16'],
        resolutions: ['720p'],
        maxCount: 1,
        referenceRoles: ['first_frame', 'last_frame', 'reference'],
        maxReferences: 2,
        workflows: [],
      },
    })
  }
})

test.afterAll(async () => {
  if (!runtime) return
  await runtime.close()
  expect(runtime.services.blocked).toEqual([])
})

for (const provider of ['happywan', 'seedance']) {
  test('IC-008 项目视频按授权档案核对尾帧、比例和最终单号 ' + provider, async ({ page }) => {
    const simulator = runtime.services.modelSimulator
    const before = simulator.operations.length
    const frames: string[] = []
    const requests: unknown[] = []
    page.on('request', (request) => {
      if (request.method() !== 'POST') return
      const endpoint = new URL(request.url()).pathname.split('/models/generate')[1]
      if (endpoint === undefined || !['/preflight', '/video/quote', ''].includes(endpoint)) return
      frames.push(endpoint)
      requests.push(request.postDataJSON())
    })
    await loginOwner(page, runtime)
    await selectModel(page, provider)
    await fillPrompt(page, '最后停在彩格')
    await page.getByTestId('video-param-durationSec').fill('5')
    await page.getByTestId('video-resolution').selectOption('720p')
    const ratio = page.getByTestId('video-aspect-ratio')
    const { assetId, versionId } = IC008_ASSETS.grid
    await addReference(page, 0, 'last_frame', assetId)
    const submit = page.getByTestId('video-submit')
    await submit.click()
    const happy = provider === 'happywan'
    await expect(page.getByTestId('video-form-errors')).toContainText(happy ? '自适应' : '首帧')
    expect(frames).toEqual([])
    if (happy) {
      await expect(ratio.locator('option[value=""]')).toContainText('自适应')
      await ratio.selectOption('')
    } else {
      await page.getByTestId('video-reference-role').selectOption('first_frame')
      await ratio.selectOption('adaptive')
    }
    await submit.click()
    await expect(page.getByTestId('video-cost-confirm')).toContainText(provider)
    expect(frames).toEqual(['/preflight', '/video/quote'])
    await captureIc008Screenshot(page, provider + '-frame-confirm.png')
    await confirmCost(page)
    const item = page.getByTestId('video-task-item').first()
    await expect(item).toHaveAttribute('data-status', 'succeeded')
    const id = await item.getAttribute('data-idempotency-key')
    expect(id).toBeTruthy()
    expect(frames).toEqual(['/preflight', '/video/quote', ''])
    expect(requests[0]).toEqual(requests[1])
    for (const body of requests) {
      expect(body).toMatchObject({
        profileKey: provider,
        purpose: 'video.generate',
        resolution: '720p',
        references: [{ role: happy ? 'last_frame' : 'first_frame', assetId, versionId }],
        parameters: { prompt: expect.stringContaining('最后停在彩格'), durationSec: 5 },
      })
      if (happy) expect(body).not.toHaveProperty('aspectRatio')
      else expect(body).toHaveProperty('aspectRatio', 'adaptive')
    }
    await page.reload()
    await expect(item).toHaveAttribute('data-idempotency-key', id!)
    await expect(item).toHaveAttribute('data-status', 'succeeded')
    expect(submitInvocationsOf(simulator, before)).toHaveLength(1)
    expect(frames).toHaveLength(3)
  })
}
