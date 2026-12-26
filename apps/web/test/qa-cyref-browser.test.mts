import { startVisionFixture } from './support/qa-cyref-model.mts'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium, expect, type Page, type Locator } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { root } from './support/identity-fixtures.mts'
import { openReference } from './support/cy-005-reference-page.mts'
import { startReferenceWebServices } from './support/cy-005-reference-web-services.mts'

test(
  'CY-005 用户选择两段授权片源，确认图文分析并重开、重做，失败不切换到摘要',
  { timeout: 200000 },
  async (t) => {
    const fixture = await startVisionFixture()
    t.after(() => fixture.close())
    const services = await startReferenceWebServices(fixture.url)
    t.after(() => services.close())
    const browser = await chromium.launch()
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } })
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [new URL(services.platform.url).origin])
    await openReference(page, services)
    const url = visionUrl(services)
    const initial = await page.request.get(url)
    assert.equal(initial.status(), 200)
    assert.deepEqual(await initial.json(), { status: 'ok', sessions: [] })
    const panel = page.getByTestId('reference-vision')
    await expect(panel).toBeVisible()
    const out = resolve(root, '.cache/qa53')
    await mkdir(out, { recursive: true })
    await fillStudy(panel, '风起时，公园里的树叶轻轻摇动。')
    const start = panel.getByRole('button', { name: '开始图文分析' })
    await expect(start).toBeDisabled()
    await panel.getByRole('checkbox').check()
    const submitted = page.waitForRequest((req) => req.url() === url && req.method() === 'POST')
    await start.click()
    await expect(panel.getByText('左侧人物，右侧留白')).toBeVisible({ timeout: 30000 })
    await readyFrames(panel)
    await panel.screenshot({ path: resolve(out, 'cyref-start.png') })
    await replayChecks(page, url, (await submitted).postDataJSON() as Record<string, unknown>)
    assert.equal(fixture.calls.length, 3)
    assert.equal(services.frameSubmissions(), 14)
    await page.reload()
    await expect(panel.getByText('左侧人物，右侧留白')).toBeVisible()
    await panel.getByRole('checkbox').check()
    await panel.getByRole('button', { name: '重做参考方案' }).click()
    await expect(panel.getByText('主体居中，字幕沿下边缘排列')).toBeVisible({ timeout: 30000 })
    await readyFrames(panel)
    await panel.screenshot({ path: resolve(out, 'cyref-rechoose.png') })
    await failureChecks(fixture, panel, out)
    checkImages(fixture.calls, services.frameShaA, services.frameShaB)
    assert.equal(services.frameSubmissions(), 36)
    assert.deepEqual(blocked, [])
  },
)

async function readyFrames(panel: Locator) {
  await expect(panel.getByRole('img')).toHaveCount(5)
  await panel
    .getByRole('img')
    .evaluateAll(async (imgs) => Promise.all(imgs.map((img) => (img as HTMLImageElement).decode())))
}
async function replayChecks(page: Page, url: string, data: Record<string, unknown>) {
  const replay = await page.request.post(url, { data })
  assert.equal(replay.status(), 200)
  assert.equal(((await replay.json()) as { replayed: boolean }).replayed, true)
  const draft = data.draft as Record<string, unknown>
  for (const [changes, expected] of [
    [{ draft: { ...draft, ack: false } }, 400],
    [{ draft: { ...draft, script: '被更改的文案' } }, 409],
    [{ idempotencyKey: 'stale', command: 'rechoose', draft: { ...draft, parentId: 'other-project' } }, 409],
  ] as const) {
    assert.equal((await page.request.post(url, { data: { ...data, ...changes } })).status(), expected)
  }
}
async function failureChecks(
  fixture: Awaited<ReturnType<typeof startVisionFixture>>,
  panel: Locator,
  out: string,
) {
  assert.equal(fixture.calls.length, 6)
  const messages = fixture.calls[3]!.input.messages
  assert.deepEqual(
    messages.map((m) => m.role),
    ['system', 'assistant', 'user'],
  )
  assert.ok(String(messages[1]?.content).includes('左侧人物，右侧留白'))
  assert.ok(JSON.stringify(messages[2]?.content).includes('风起时，公园里的树叶轻轻摇动。'))
  fixture.failNext()
  await panel.getByRole('checkbox').check()
  await panel.getByRole('button', { name: '重做参考方案' }).click()
  await expect(panel.getByRole('alert')).toContainText('CY_REFERENCE_MODEL_OUTPUT_INVALID', {
    timeout: 30000,
  })
  await expect(panel.getByLabel('研究历史').locator('option')).toHaveCount(3)
  await expect(panel.getByText('主体居中，字幕沿下边缘排列')).toBeVisible()
  await panel.screenshot({ path: resolve(out, 'cyref-error.png') })
  assert.equal(fixture.calls.length, 7)
  assert.ok(fixture.calls.every((c) => c.purpose === 'text.generate' && c.profileKey === 'qa-cy-vision'))
  await panel.getByLabel('研究历史').selectOption({ index: 2 })
  await expect(panel.getByText('左侧人物，右侧留白')).toBeVisible()
  await panel.getByLabel('口播文案').fill('另起研究')
  await expect(panel.getByRole('button', { name: '开始图文分析' })).toBeDisabled()
  await expect(panel.getByText('左侧人物，右侧留白')).toHaveCount(0)
}

function checkImages(
  calls: Awaited<ReturnType<typeof startVisionFixture>>['calls'],
  video: string,
  ref: string,
) {
  const initial = [video, video, video, ref, ref, ref, ref, ref]
  const batch = [ref, ref, ref]
  const expected = [initial, batch, [...batch, ...batch], initial, batch, [...batch, ...batch], initial]
  for (const [index, call] of calls.entries()) {
    const images = call.input.messages.flatMap(({ content }) => {
      if (!Array.isArray(content)) return []
      return (content as { type: string; sample: { digest: string } }[])
        .filter((part) => part.type === 'image_asset')
        .map((part) => part.sample.digest)
    })
    assert.deepEqual(images, expected[index])
  }
}

test('CY-005 已完成的分析丢失网页回执后，复用原单，不重取帧和模型用量', { timeout: 140000 }, async (t) => {
  const fixture = await startVisionFixture()
  t.after(() => fixture.close())
  const services = await startReferenceWebServices(fixture.url)
  t.after(() => services.close())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [new URL(services.platform.url).origin])
  await openReference(page, services)
  const panel = page.getByTestId('reference-vision')
  await fillStudy(panel, '合成失联恢复甲')
  const submit = async () => {
    await panel.getByRole('checkbox').check()
    await panel.getByRole('button', { name: '开始图文分析' }).click()
  }
  let stored = 0
  let data: Record<string, unknown> = {}
  const endpoint = '**/reference-proposals/vision'
  await page.route(
    endpoint,
    async (route) => {
      data = route.request().postDataJSON() as Record<string, unknown>
      const response = await route.fetch({ maxRedirects: 0 })
      stored = response.status()
      await route.abort('failed')
    },
    { times: 1 },
  )
  await submit()
  await expect(panel.getByRole('alert')).toBeVisible({ timeout: 30000 })
  assert.equal(stored, 201)
  assert.equal(fixture.calls.length, 3)
  assert.equal(services.frameSubmissions(), 14)
  const local = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href]))
  assert.equal(local.includes('合成失联恢复甲'), false)
  await submit()
  await expect(panel.getByText('左侧人物，右侧留白')).toBeVisible({ timeout: 30000 })
  await readyFrames(panel)
  await t.test('查单后不重复发布或计量', async () => {
    await panel.screenshot({ path: resolve(root, '.cache/qa53/cyref-recovered.png') })
    assert.equal(fixture.calls.length, 3)
    assert.equal(services.frameSubmissions(), 14)
    await page.reload()
    await expect(panel.getByLabel('研究历史').locator('option')).toHaveCount(2)
  })
  const url = visionUrl(services)
  await t.test('同人同键并发只建立一个研究，回执归同单', () =>
    concurrentStudy(page, url, data, fixture, services),
  )
  await t.test('首轮模型受理后查单临时失联，不换图片版本或重复模型用量', () =>
    resumeStudy(page, url, data, fixture, services),
  )
  assert.deepEqual(blocked, [])
})

type Services = Awaited<ReturnType<typeof startReferenceWebServices>>
type Fixture = Awaited<ReturnType<typeof startVisionFixture>>
function visionUrl(services: Services) {
  return (
    services.webBase +
    '/api/workbench/workspaces/' +
    services.workspaceId +
    '/workbenches/cy/projects/' +
    services.projectId +
    '/reference-proposals/vision'
  )
}
async function concurrentStudy(
  page: Page,
  url: string,
  data: Record<string, unknown>,
  fixture: Fixture,
  services: Services,
) {
  const input = { ...data, idempotencyKey: 'same-key-race-67' }
  const calls = fixture.calls.length
  const frames = services.frameSubmissions()
  const responses = await Promise.all([
    page.request.post(url, { data: input }),
    page.request.post(url, { data: input }),
  ])
  const states = responses.map((r) => r.status()).sort((a, b) => a - b)
  assert.deepEqual(
    { states, calls: fixture.calls.length - calls, frames: services.frameSubmissions() - frames },
    { states: [200, 201], calls: 3, frames: 14 },
  )
  const receipts = await Promise.all(
    responses.map(async (r) => ((await r.json()) as { session: { id: string } }).session.id),
  )
  assert.equal(receipts[0], receipts[1])
}
async function resumeStudy(
  page: Page,
  url: string,
  data: Record<string, unknown>,
  fixture: Fixture,
  services: Services,
) {
  const input = { ...data, idempotencyKey: 'recovery-model-68' }
  const calls = fixture.calls.length
  const frames = services.frameSubmissions()
  fixture.interrupt(true)
  const lost = await page.request.post(url, { data: input })
  assert.ok([502, 503, 504].includes(lost.status()), '失联应返回可恢复状态 ' + lost.status())
  assert.equal(fixture.calls.length - calls, 1)
  assert.equal(services.frameSubmissions() - frames, 8)
  const history = await page.request.get(url)
  assert.equal(((await history.json()) as { sessions: unknown[] }).sessions.length, 2)
  fixture.interrupt(false)
  const resumed = await page.request.post(url, { data: input })
  assert.equal(resumed.status(), 201)
  const receipt = (await resumed.json()) as { session: { invocationIds: string[] } }
  assert.deepEqual(
    receipt.session.invocationIds,
    [1, 2, 3].map((i) => 'cy-test-' + (calls + i)),
  )
  assert.equal(fixture.calls.length - calls, 3)
  assert.equal(services.frameSubmissions() - frames, 14)
}

async function fillStudy(panel: Locator, script: string) {
  await panel.getByLabel('原片视频').selectOption({ label: '合成参考片 A · reference-a.mp4' })
  await panel.getByLabel('参考视频').selectOption({ label: '合成参考片 B · reference-b.mp4' })
  await panel.getByLabel('口播文案').fill(script)
  await panel.getByLabel('分析起点').fill('0')
  await panel.getByLabel('分析终点').fill('3')
  await panel.getByLabel('图文模型').selectOption('qa-cy-vision')
}
