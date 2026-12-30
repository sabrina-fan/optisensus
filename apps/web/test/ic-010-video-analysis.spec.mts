import { SIM005_VERSION } from '../../api/test/support/mp-005-simulator-types.mts'
import type { Page, Locator, TestInfo } from '@playwright/test'
import type { Harness } from './support/qa-ica-browser.mts'
import { test, expect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { login, observePosts, submitQuestion, withAssistant } from './support/qa-ica-browser.mts'
import {
  canvasDocumentOf,
  CANVAS_SOURCE_NODE as nodeId,
} from '../../api/test/support/depth-http-fixture-data.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from '../../api/test/support/mp-005-test-support.mts'
import { canvasBase } from '../../api/test/support/canvas-assistant-http.mts'
import { syntheticMultiShotBytes } from '../../api/test/support/remake-plan-http-harness.mts'

async function setup(h: Harness) {
  const sc = await h.scenario('videoqa')
  const { group } = sc
  const profileKey = 'chat-qa'
  const sim = h.modelSimulator
  seedLProfile(sim, group.namespace, { profileKey, modelId: 'chat-v1' })
  seedLProfile(sim, group.namespace, {
    profileKey: 'visual-qa',
    modelId: 'vision-v1',
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: {},
  })
  const bytes = syntheticMultiShotBytes()
  const video = await h.uploadMedia(sc, {
    fileName: 'video.mp4',
    contentType: 'video/mp4',
    category: 'video',
    bytes,
  })
  const document = canvasDocumentOf()
  Object.assign(document.media[0]!, {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
  })
  Object.assign(document.nodes[0]!.metadata, {
    bytes: bytes.length,
    assetReference: { assetId: video.asset.id, versionId: video.version.versionId },
  })
  const cookie = group.account.cookie
  const post = (path: string, body: unknown) =>
    h.context().client.request(path, { cookie, method: 'POST', body })
  const base = canvasBase(group)
  expect((await post(base, { name: '合成短片', document })).status).toBe(201)
  const invocation = invocationOf(
    await post(base.replace(/canvases$/u, 'models/invocations'), submitBody('videoqa-stub', { profileKey })),
    202,
  )
  return { sc, group, cookie, sim, profileKey, invocation }
}
type Scenario = Awaited<ReturnType<typeof setup>>
async function authorize(page: Page, origin: string, { group, cookie, profileKey }: Scenario) {
  await login(page, origin, cookie)
  await page.goto(origin + '/ic-010/assistant-lab?workspaceId=' + group.workspaceId)
  const field = (id: string) => page.getByTestId(id)
  await expect(field('canvas-version')).toHaveText('v1')
  await field('grant-tool-analyze_video').check()
  await expect(field('grant-create')).toBeDisabled()
  await field('grant-node-' + nodeId).check()
  const grants = observePosts(page, '/grants')
  await field('grant-create').click()
  await expect(field('grant-select').locator('option')).toHaveCount(2)
  expect(grants.filter((g) => g?.videoAnalysisVersion === 1)).toHaveLength(1)
  expect(grants[0]?.allowedTools).toEqual(['analyze_video'])
  await expect(field('grant-token')).toHaveCount(0)
  await field('model-profile-select').selectOption(profileKey)
  await field('grant-select').selectOption({ index: 1 })
  return field
}
function proposal({ sim, invocation }: Scenario, whole = false) {
  const question = whole ? '人物在不同镜头中做了哪些动作？' : '前两秒的字幕有什么变化？'
  const offer = () =>
    sim.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: 'trace-video',
      replayed: false,
      invocation: {
        ...invocation,
        output: {
          text: '',
          toolCalls: [
            {
              id: 'call',
              name: 'analyze_video',
              arguments: { question, nodeId, detailed: true, ...(!whole && { startMs: 0, endMs: 2000 }) },
            },
          ],
        },
      },
    })
  return { question, offer }
}
test('视频画面问答手选视频、视觉档案和补查，刷新和拒绝不派发', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const scenario = await setup(h)
    const { group, sc, sim } = scenario
    const field = await authorize(page, origin, scenario)
    const { question, offer } = proposal(scenario)
    const decisions = observePosts(page, '/media/confirm')
    const runs = observePosts(page, '/assistant/run')
    offer()
    await submitQuestion(page, question)
    const card = field('media-approval')
    await expect(card).toContainText(question)
    await page.reload()
    await expect(card).toContainText('0 – 2000 毫秒')
    await expect(card).toContainText('精细')
    await expect(card).toContainText('基础采样最多 1 批')
    await expect(card).toContainText('普通 32 秒，精细 16 秒')
    await expect(card).not.toContainText('四个窗口')
    await field('media-project').selectOption(sc.project.id)
    await expect(field('media-confirm')).toBeDisabled()
    await expect(field('media-model').locator('option')).toHaveCount(2)
    await field('media-model').selectOption('visual-qa')
    await expect(field('media-confirm')).toBeEnabled()
    await expect(field('video-review')).toHaveValue('no')
    await field('video-review').selectOption('yes')
    await card.screenshot({ path: info.outputPath('video-approval.png') })
    await field('media-reject').click()
    await expect(field('media-result')).toContainText('已拒绝')
    expect(decisions).toHaveLength(0)
    expect(runs).toHaveLength(1)
    offer()
    await submitQuestion(page, question)
    await expect(card).toContainText(question)
    await field('media-project').selectOption(sc.project.id)
    await field('media-model').selectOption('visual-qa')
    await expect(field('video-review')).toHaveValue('no')
    await field('video-review').selectOption('yes')
    seedLProfile(sim, group.namespace, {
      profileKey: 'visual-qa',
      modelId: 'vision-v2',
      capabilities: ['text.generate', 'vision.analyze'],
      parameters: {},
    })
    const before = h.simulator.requests.length
    const reply = page.waitForResponse((r) => r.url().endsWith('/media/confirm'))
    await field('media-confirm').click()
    expect((await reply).status()).toBe(403)
    expect(decisions).toHaveLength(1)
    expect(decisions[0]).toMatchObject({
      projectId: sc.project.id,
      expectedVersion: 1,
      profileKey: 'visual-qa',
      visionModel: { modelId: 'vision-v1', configVersion: 1, review: true },
    })
    expect(h.simulator.requests.length).toBe(before)
    await field('media-reject').click()
    await expect(field('media-result')).toContainText('已拒绝')
  })
})

function observation(startMs: number, endMs: number, text: string, times: number[]) {
  return {
    startMs,
    endMs,
    text,
    invocationId: 'vision-' + startMs,
    usageId: 'usage-' + startMs,
    evidence: times.map((timestampMs) => ({ timestampMs, digest: 'a'.repeat(64) })),
  }
}
function receipt(question: string, review: boolean) {
  const observed = [observation(0, 4000, '人物抬手。', [0, 1040, 3100])]
  if (review)
    observed.push(
      observation(600, 1600, '手掌张开。', [610, 862]),
      observation(18667, 22667, '人物侧身。', [18680, 20200]),
      observation(37333, 41333, '人物坐下。', [37340, 41000]),
      observation(56000, 60000, '人物挥手。', [56010, 59520]),
    )
  return {
    question,
    nodeId,
    detailed: true,
    requestedRange: { startMs: 0, endMs: 60000 },
    sparse: true,
    reviewEnabled: review,
    cutTimesMs: [600, 1000],
    profileKey: 'visual-qa',
    modelId: 'vision-v1',
    configVersion: 1,
    status: review ? 'succeeded' : 'failed',
    ...(!review && { code: 'video_analysis_partial' }),
    samples: Array.from({ length: review ? 5 : 2 }, (_, i) => ({
      executionId: 'sample-' + i,
      usageId: 'sample-usage-' + i,
      status: !review && i === 1 ? 'failed' : 'succeeded',
    })),
    observed,
    sentFrames: review ? 11 : 3,
    repeatedFrames: 1,
    windowsWithoutFrames: 0,
    repeats: [{ timestampMs: 1500, sameAsMs: 1040 }],
  }
}

// 保留真实提案、授权与历史读取。只替换本次确认与对应的视觉回执。
async function visualReceipt(page: Page, question: string, review: boolean) {
  let key: unknown
  await page.route('**/media/confirm', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>
    key = body.turnKey
    await route.fulfill({ json: { status: 'ok', result: receipt(question, review) } })
  })
  await page.route('**/media/history', async (route) => {
    const response = await route.fetch({ maxRedirects: 0 })
    const body = (await response.json()) as { turnKey: string; turns: { tool: { result: unknown } }[] }
    if (response.ok() && key && body.turnKey === key)
      body.turns.at(-1)!.tool.result = receipt(question, review)
    await route.fulfill({ response, json: body })
  })
}

async function captureCards(page: Page, card: Locator, info: TestInfo, name: string) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(card).toBeVisible()
    expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await card.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await card.screenshot({ path: info.outputPath(name + '-' + width + '.png'), animations: 'disabled' })
    await page.screenshot({
      path: info.outputPath('page-' + name + '-' + width + '.png'),
      animations: 'disabled',
    })
  }
}

test('IC-010 长片无需手拆，补查只授权一次，重开保留采样时间且不重投', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const scenario = await setup(h)
    const field = await authorize(page, origin, scenario)
    const { question, offer } = proposal(scenario, true)
    const decisions = observePosts(page, '/media/confirm')
    const runs = observePosts(page, '/assistant/run')
    offer()
    await submitQuestion(page, question)
    const card = field('media-approval')
    await expect(card).toContainText('四个窗口')
    await expect(card).not.toContainText('请先指定')
    await expect(card).toContainText('未采样')
    await expect(card).toContainText('同版本')
    await expect(card).toContainText('不会发起转写')
    await field('media-project').selectOption(scenario.sc.project.id)
    await field('media-model').selectOption('visual-qa')
    const ops = scenario.sim.operations.length
    const jobs = h.simulator.requests.length
    await expect(field('video-review')).toHaveValue('no')
    await field('video-review').selectOption('yes')
    await expect(card).toContainText('最多 1 秒')
    await expect(card).toContainText('另计')
    await captureCards(page, card, info, 'approval')
    expect(decisions).toHaveLength(0)
    await visualReceipt(page, question, true)
    await field('media-confirm').evaluate((b: HTMLButtonElement) => {
      b.click()
      b.click()
    })
    const result = field('media-result')
    await expect(result).toContainText('人物挥手')
    await expect(result).toContainText('稀疏')
    await expect(result).toContainText('未采样')
    await expect(result).toContainText('采样回执 5 批')
    await expect(result).toContainText('已完成视觉观察 5 批')
    await expect(result).toContainText('含 1 批补查')
    await expect(result).toContainText('600、1000')
    await expect(result.getByText(/56010、59520/u).first()).toBeVisible()
    await captureCards(page, result, info, 'result')
    await page.reload()
    await expect(result).toContainText('手掌张开')
    await result.getByText('核对模型和时间证据').click()
    await expect(result.getByText('重复帧时间（毫秒） 1500')).toBeVisible()
    await expect(result.getByText(/sample-usage-4/u)).toBeVisible()
    await expect(result).toContainText('已授权')
    await expect(field('media-confirm')).toHaveCount(0)
    expect(decisions).toHaveLength(1)
    expect(decisions[0]).toMatchObject({
      profileKey: 'visual-qa',
      visionModel: { review: true, modelId: 'vision-v1', configVersion: 1 },
    })
    expect(runs).toHaveLength(1)
    expect(scenario.sim.operations).toHaveLength(ops)
    expect(h.simulator.requests).toHaveLength(jobs)
  })
})

test('IC-010 长片未授权补查，后续批次失败只展示已有观察和时间证据', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const scenario = await setup(h)
    const field = await authorize(page, origin, scenario)
    const { question, offer } = proposal(scenario, true)
    const decisions = observePosts(page, '/media/confirm')
    offer()
    await submitQuestion(page, question)
    await field('media-project').selectOption(scenario.sc.project.id)
    await field('media-model').selectOption('visual-qa')
    await visualReceipt(page, question, false)
    await field('media-confirm').click()
    const result = field('media-result')
    await expect(result).toContainText('后续批次失败')
    await expect(result).toContainText('人物抬手')
    await expect(result).toContainText('未授权')
    await expect(result).toContainText('未采样')
    await expect(result.getByText(/0、1040、3100/u).first()).toBeVisible()
    await expect(result).not.toContainText('人物挥手')
    await expect(result).toContainText('采样回执 2 批')
    await expect(result).toContainText('已完成视觉观察 1 批')
    await page.reload()
    await expect(result).toContainText('后续批次失败')
    await captureCards(page, result, info, 'partial')
    expect(decisions).toHaveLength(1)
    expect(decisions[0]).toMatchObject({ visionModel: { review: false } })
  })
})

test('IC-010 视频待核只按原键恢复，撤权后重开不再展示或请求', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const scenario = await setup(h)
    const field = await authorize(page, origin, scenario)
    const { question, offer } = proposal(scenario, true)
    const decisions = observePosts(page, '/media/confirm')
    const runs = observePosts(page, '/assistant/run')
    offer()
    await submitQuestion(page, question)
    await field('media-project').selectOption(scenario.sc.project.id)
    await field('media-model').selectOption('visual-qa')
    await field('video-review').selectOption('yes')
    await page.route('**/media/confirm', (r) => r.fulfill({ status: 202, json: { status: 'pending' } }), {
      times: 1,
    })
    await field('media-confirm').click()
    await expect(field('media-recover')).toBeEnabled()
    await page.reload()
    await expect(field('media-recover')).toBeEnabled()
    await expect(field('media-confirm')).toHaveCount(0)
    await expect(field('video-review')).toHaveCount(0)
    await expect(field('media-approval')).toContainText('允许补查一次')
    await field('media-approval').screenshot({ path: info.outputPath('pending.png') })
    expect(decisions).toHaveLength(1)
    await visualReceipt(page, question, true)
    await field('media-recover').click()
    await expect(field('media-result')).toContainText('人物挥手')
    expect(decisions[1]).toEqual(decisions[0])
    const id = await field('grant-select').inputValue()
    await field('grant-revoke-' + id).click()
    await expect(field('media-result')).toHaveCount(0)
    await page.reload()
    await expect(field('grant-row-' + id)).toHaveAttribute('data-status', 'revoked')
    await expect(field('media-result')).toHaveCount(0)
    await expect(field('media-recover')).toHaveCount(0)
    expect(decisions).toHaveLength(2)
    expect(runs).toHaveLength(1)
  })
})
