import { SIM005_VERSION } from '../../api/test/support/mp-005-simulator-types.mts'
import type { Page } from '@playwright/test'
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
  await expect(field('grant-token')).toHaveCount(0)
  await field('model-profile-select').selectOption(profileKey)
  await field('grant-select').selectOption({ index: 1 })
  return field
}
function proposal({ sim, invocation }: Scenario) {
  const question = '前两秒的字幕有什么变化？'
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
              arguments: { question, nodeId, detailed: true, startMs: 0, endMs: 2000 },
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
