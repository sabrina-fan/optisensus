import { readFileSync } from 'node:fs'
import { fixturePath, chromiumPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { test, expect, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { freePort, startOnPort } from '../../../tools/dev/services-harness.mts'
import {
  startRemakePlanHarness,
  syntheticMultiShotBytes,
  syntheticReplacementPngBytes,
} from '../../api/test/support/remake-plan-http-harness.mts'
import {
  canvasDocumentOf,
  CANVAS_SOURCE_NODE as nodeId,
} from '../../api/test/support/depth-http-fixture-data.mts'
import {
  seedLProfile,
  seedBookTranscription,
  seedLProfiles,
} from '../../api/test/support/mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from '../../api/test/support/mp-005-test-support.mts'
import { canvasBase } from '../../api/test/support/canvas-assistant-http.mts'
import { blockExternal } from './support/identity-web-support.mts'

const profileKey = 'ica-chat'
const transcription = 'hypit_transcribe_video'
const depth = 'popost_capture_depth'
type Harness = Awaited<ReturnType<typeof startRemakePlanHarness>>
function syntheticCanvas(bytes: Buffer, video: Awaited<ReturnType<Harness['uploadMedia']>>) {
  const document = canvasDocumentOf()
  Object.assign(document.media[0]!, {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
  })
  Object.assign(document.nodes[0]!.metadata, {
    bytes: bytes.length,
    assetReference: { assetId: video.asset.id, versionId: video.version.versionId },
  })
  return document
}
type Flow = Awaited<ReturnType<typeof setup>> & { page: Page; h: Harness }
async function rejectFirst({ page, h, ask, url }: Flow) {
  await page.goto(url)
  const field = (id: string) => page.getByTestId(id)
  await expect(field('canvas-version')).toHaveText('v1')
  await field('grant-tool-' + transcription).check({ timeout: 5000 })
  await field('grant-tool-' + depth).check()
  await field('grant-tool-popost_analyze_reference').check()
  await field('grant-tool-popost_remake').check()
  for (const name of ['hypit_media_inspect', 'hypit_build_svml', 'popost_render'])
    await field('grant-tool-' + name).check()
  await field('grant-create').click()
  await expect(field('grant-select').locator('option')).toHaveCount(2)
  await expect(field('grant-token')).toHaveCount(0)
  await field('model-profile-select').selectOption(profileKey)
  await field('grant-select').selectOption({ index: 1 })
  const panel = field('assistant-run-panel')
  await panel.getByRole('checkbox', { name: '合成深度源片.mp4' }).check()
  const runs: Record<string, unknown>[] = []
  const decisions: Record<string, unknown>[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/assistant/run')) runs.push(r.postDataJSON())
    if (r.url().endsWith('/media/confirm')) decisions.push(r.postDataJSON())
  })
  const count = () => h.modelSimulator.requests.filter((r) => r.path === '/v1/speech/transcriptions').length
  await ask('转写视频', transcription)
  const card = field('media-approval')
  await expect(card).toContainText('合成深度源片.mp4')
  await expect(card).toContainText('计费')
  await expect(field('media-confirm')).toBeDisabled()
  await page.reload()
  await expect(card).toContainText('计费')
  await expect(field('model-profile-select')).toHaveValue(profileKey)
  expect(runs).toHaveLength(1)
  await field('media-reject').click()
  await expect(field('media-result')).toContainText('已拒绝')
  await page.reload()
  await expect(field('media-result')).toContainText('已拒绝')
  expect(count()).toBe(0)
  expect(decisions).toHaveLength(0)
  return { runs, decisions, count, field, card, panel }
}
type Recorded = Flow & Awaited<ReturnType<typeof rejectFirst>>
async function verifySpeech({ page, h, ask, project, runs, decisions, count, field, card }: Recorded) {
  await ask('改为中文逐词转写', transcription)
  expect(runs[1]?.previousTurnKey).toBeTruthy()
  await field('media-project').selectOption(project)
  await field('media-model').selectOption('transcription-default')
  await card.screenshot({ path: resolve('../../.cache/qa-ica/approval.png') })
  h.modelSimulator.setSpeechScenario({ submitStatus: 'transcribing', steps: ['succeeded'] })
  await page.route(
    '**/assistant/media/confirm',
    async (route) => {
      const response = await route.fetch()
      expect(response.status()).toBe(202)
      await route.abort()
    },
    { times: 1 },
  )
  await field('media-confirm').click()
  await expect(field('media-recover')).toBeEnabled()
  await page.reload()
  await expect(field('media-recover')).toBeEnabled()
  expect(count()).toBe(1)
  await field('media-recover').click()
  await expect(field('media-result')).toContainText('今天')
  await expect(field('media-result')).toContainText('700')
  await page.reload()
  await expect(field('media-result')).toContainText('今天')
  expect(decisions).toHaveLength(2)
  expect(decisions[1]).toEqual(decisions[0])
  expect(count()).toBe(1)
  expect(runs).toHaveLength(2)
  await field('media-result').screenshot({ path: resolve('../../.cache/qa-ica/transcript.png') })
}
async function verifyDepth({ page, ask, project, runs, decisions, field, panel }: Recorded) {
  await ask('继续捕获深度和轨迹', depth)
  expect(runs[2]?.previousTurnKey).toMatch(/^media-/u)
  await field('media-project').selectOption(project)
  await field('media-model').selectOption('depth-track')
  await field('media-frames').fill('6')
  await field('media-interval').fill('100')
  await field('media-confirm').click()
  await expect(field('media-result')).toContainText('已写回')
  await expect(field('canvas-version')).toHaveText('v2')
  await page.reload()
  await expect(field('media-result')).toContainText('已写回')
  await expect(field('canvas-version')).toHaveText('v2')
  expect(decisions).toHaveLength(3)
  expect(runs).toHaveLength(3)
  await expect(panel).not.toContainText(/storageKey|readGrant|https?:|ownerNamespace|tokenHash/u)
  await field('media-result').screenshot({ path: resolve('../../.cache/qa-ica/writeback.png') })
}
async function verifyRemake({ page, ask, project, field, decisions }: Recorded) {
  await ask('分析原片', 'popost_analyze_reference')
  await field('media-project').selectOption(project)
  await field('media-confirm').click()
  await expect(field('media-result')).toContainText('镜')
  const length = await field('media-result').getByRole('listitem').count()
  expect(length).toBeGreaterThan(1)
  const scenes = Array.from({ length }, (_, i) => ({ heading: '镜头' + i, body: '合成改稿' }))
  await ask('按原镜头改稿', 'popost_remake', {
    referenceNodeId: nodeId,
    title: '合成草案',
    sound: 'silent',
    volume: 0,
    scenes,
  })
  await page.reload()
  await field('media-project').selectOption(project)
  await expect(field('media-confirm')).toBeDisabled()
  await field('media-analysis').selectOption({ index: 1 }, { timeout: 5000 })
  await field('media-confirm').click()
  await expect(field('media-result')).toContainText('草案 v2')
  await page.reload()
  await expect(field('media-result')).toContainText('逐镜复核')
  expect(decisions).toHaveLength(5)
}
async function verifyFailure({ page, h, ask, project, field, count }: Recorded) {
  await ask('再试一次转写', transcription)
  await field('media-project').selectOption(project)
  await field('media-model').selectOption('transcription-default')
  h.modelSimulator.setSpeechScenario({
    submitStatus: 'failed',
    error: { code: 'SPEECH_FAILED', retryable: false },
  })
  await field('media-confirm').click()
  await expect(field('media-result')).toContainText('处理失败')
  await page.reload()
  await expect(field('media-result')).toContainText('处理失败')
  await expect(field('media-confirm')).toHaveCount(0)
  expect(count()).toBe(2)
}
async function sample(h: Harness, sc: Awaited<ReturnType<Harness['scenario']>>) {
  const bytes = syntheticMultiShotBytes()
  const video = await h.uploadMedia(sc, {
    fileName: 'shot.mp4',
    contentType: 'video/mp4',
    category: 'video',
    bytes,
  })
  const document = syntheticCanvas(bytes, video)
  const png = syntheticReplacementPngBytes()
  const picture = await h.uploadMedia(sc, {
    fileName: 'sample.png',
    category: 'image',
    contentType: 'image/png',
    bytes: png,
  })
  const image = structuredClone(document.nodes[0]!)
  const storageKey = 'image:sample'
  const mimeType = 'image/png'
  Object.assign(image, {
    id: 'sample',
    title: '合成图片',
    type: 'image',
    ports: image.ports.map((port) => ({ ...port, mediaType: 'image' })),
    metadata: {
      storageKey,
      mimeType,
      status: 'success',
      bytes: png.length,
      assetReference: { assetId: picture.asset.id, versionId: picture.version.versionId },
    },
  })
  document.nodes.push(image)
  document.media.push({
    storageKey,
    mimeType,
    path: 'projects/sample/files/sample.png',
    bytes: png.length,
    sha256: createHash('sha256').update(png).digest('hex'),
  })
  return document
}
async function verifyHypit({ ask, project, field }: Recorded) {
  await ask('查看参数', 'hypit_media_inspect', { action: 'probe', nodeId })
  await field('media-project').selectOption(project)
  await field('media-confirm').click()
  await expect(field('media-result')).toContainText('帧/秒')
  const files = Object.fromEntries(
    ['one-clip.svml', 'recipes.svs'].map((n) => [n, readFileSync(fixturePath('project/' + n), 'utf8')]),
  )
  await ask('只校验工程', 'hypit_build_svml', {
    files,
    entryFile: 'one-clip.svml',
    checkOnly: true,
    projectName: '合成工程',
  })
  await field('media-project').selectOption(project)
  await expect(field('media-confirm')).toBeDisabled()
  await field('media-image').selectOption('sample')
  await field('media-confirm').click()
  await expect(field('media-result')).toContainText('校验通过')
}
async function verifyRender({ page, ask, project, field }: Recorded) {
  await ask('渲染样片', 'popost_render', {
    title: '样片',
    voice: 'silent',
    format: 'video',
    scenes: [{ heading: '合成标题', body: '合成正文', seconds: 1, mediaNodeId: 'sample' }],
  })
  await field('media-project').selectOption(project)
  await field('media-confirm').click()
  await expect(field('media-result')).toContainText('已渲染', { timeout: 20000 })
  await expect(field('canvas-version')).toHaveText('v2')
  await field('change-list').getByRole('button').click()
  await field('change-confirm').click()
  await expect(field('canvas-version')).toHaveText('v3')
  const node = field('grant-node-list').getByRole('checkbox', { name: /Popost · 样片/u })
  await node.check({ timeout: 5000 })
  const id = (await node.getAttribute('data-testid'))?.slice('grant-node-'.length)
  await field('grant-tool-popost_get_project').check()
  await field('grant-create').click()
  await field('grant-select').selectOption({
    label: await field('grant-select')
      .locator('option')
      .filter({ hasText: '回读工程' })
      .innerText({ timeout: 5000 }),
  })
  await ask('读回刚确认的工程', 'popost_get_project', { nodeId: id })
  await field('media-project').selectOption(project)
  await field('media-confirm').click()
  await expect(field('media-result')).toContainText('合成正文')
  await field('media-result').screenshot({ path: resolve('../../.cache/qa-ica/project.png') })
  const current = await field('grant-select').inputValue()
  await field('grant-revoke-' + current).click()
  await expect(field('media-result')).toHaveCount(0)
  await page.reload()
  await expect(field('grant-row-' + current)).toHaveAttribute('data-status', 'revoked')
  await expect(field('media-result')).toHaveCount(0)
}
async function setup(h: Awaited<ReturnType<typeof startRemakePlanHarness>>, page: Page, origin: string) {
  await h.restart({ OPTISENSUS_PUBLIC_WEB_URL: origin, HYPIT_CHROMIUM_PATH: chromiumPathForTests() })
  const sc = await h.scenario('media')
  const { group } = sc
  const sim = h.modelSimulator
  seedLProfile(sim, group.namespace, { profileKey: 'aaa-chat', modelId: 'test-chat-v1' })
  seedLProfile(sim, group.namespace, { profileKey, modelId: 'ica-chat-v1' })
  seedBookTranscription(sim, group.namespace)
  seedLProfiles(sim, group.namespace)
  const document = await sample(h, sc)
  const cookie = group.account.cookie
  const post = (path: string, body: unknown) =>
    h.context().client.request(path, { method: 'POST', cookie, body })
  const created = await post(canvasBase(group), { name: '合成短片', document })
  expect(created.status).toBe(201)
  const boundary = cookie.indexOf('=')
  await page
    .context()
    .addCookies([
      { name: cookie.slice(0, boundary), value: cookie.slice(boundary + 1).split(';')[0]!, url: origin },
    ])
  async function ask(question: string, name: string, params?: Record<string, unknown>) {
    const invocation = invocationOf(
      await post(
        canvasBase(group).replace(/canvases$/u, 'models/invocations'),
        submitBody('stub-' + name + question.length, { profileKey }),
      ),
      202,
    )
    const args = name === transcription ? { nodeId, language: 'zh' } : { nodeId }
    sim.overrideNext(202, {
      contractVersion: '0.7.0',
      traceId: 'trace-web',
      replayed: false,
      invocation: {
        ...invocation,
        output: { text: '', toolCalls: [{ id: 'media', name, arguments: params ?? args }] },
      },
    })
    await page.getByTestId('assistant-message').fill(question)
    await page.getByTestId('assistant-run').click()
    await expect(page.getByTestId('media-approval')).toBeVisible()
  }
  return {
    ask,
    project: sc.project.id,
    url: origin + '/ic-010/assistant-lab?workspaceId=' + group.workspaceId,
  }
}
test('画布助手 · 媒体拒绝、断线重载复用、多轮审批与深度写回', async ({ page }) => {
  const h = await startRemakePlanHarness()
  let web: Awaited<ReturnType<typeof startOnPort>> | undefined
  try {
    const port = await freePort()
    const origin = 'http://127.0.0.1:' + port
    const blocked: string[] = []
    await blockExternal(page, origin, blocked)
    const { ask, project, url } = await setup(h, page, origin)
    web = await startOnPort(port, {
      args: [resolve('scripts/start.mts')],
      cwd: process.cwd(),
      env: (p) => ({
        ...process.env,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        OPTISENSUS_WEB_PORT: String(p),
        OPTISENSUS_API_BASE_URL: h.base,
        OPTISENSUS_PUBLIC_WEB_URL: origin,
      }),
      health: (p) => 'http://127.0.0.1:' + p + '/api/health',
      label: '助手媒体审批',
    })
    const flow = { page, h, ask, project, url }
    const recorded = { ...flow, ...(await rejectFirst(flow)) }
    await verifySpeech(recorded)
    await verifyDepth(recorded)
    await verifyRemake(recorded)
    await verifyFailure(recorded)
    await verifyHypit(recorded)
    await verifyRender(recorded)
    expect(blocked).toEqual([])
  } finally {
    await web?.stop()
    await h.close()
  }
})
