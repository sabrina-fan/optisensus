import assert from 'node:assert/strict'
import { parseSegmentReviewsEnvelope } from '../lib/jm-review-parse.ts'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import {
  configureNarrationSpeechBudget,
  configureSegmentReviewBudgets,
} from './support/jm-001-narration-web-fixtures.mts'
import {
  LINE,
  createSegmentReviewTask,
  uploadSegmentViaApi,
  setSegmentReviewScenario,
  wavBytes,
  taskItem,
} from './support/jm-013-segment-review-web-flow.mts'

const key = 'jm-file-asr'
const tx = '/v1/speech/transcriptions'
const an = '/v1/speech/analyses'
test.use({ actionTimeout: 7000 })
async function start(file: boolean) {
  const previous = process.env.OPTISENSUS_FILE_ASR_PROFILE
  try {
    if (file) process.env.OPTISENSUS_FILE_ASR_PROFILE = key
    else delete process.env.OPTISENSUS_FILE_ASR_PROFILE
    return await startNarrationWebServices({
      partSizeBytes: 16384,
      screenshotDir: '.cache/asrweb9',
      label: 'JM-013 ASR',
    })
  } finally {
    if (previous === undefined) delete process.env.OPTISENSUS_FILE_ASR_PROFILE
    else process.env.OPTISENSUS_FILE_ASR_PROFILE = previous
  }
}

function seed(s: NarrationWebServices) {
  const sim = s.simulator
  sim.setAuthorization(s.namespace, 'speech-analysis-primary', 'revoked', null)
  sim.seedCredential(s.namespace, {
    alias: 'file-asr',
    provider: 'bailian',
    mode: 'encrypted',
    secret: 'synthetic-asr',
  })
  for (const profileKey of ['another-asr', key]) {
    sim.seedProfile(s.namespace, {
      purpose: 'speech.transcribe',
      profileKey,
      displayName: '百炼文件转写',
      modelId: 'synthetic-speech-v1',
      provider: 'bailian',
      credentialAlias: 'file-asr',
      capabilities: ['audio.transcribe'],
      parameters: { language: { type: 'string', required: false, default: 'zh' } },
    })
  }
}

async function sample(s: NarrationWebServices, name: string) {
  const id = await createSegmentReviewTask(s, { name, segments: [LINE], voiceHz: 180 })
  await uploadSegmentViaApi(s, id, 0, wavBytes(180, 2.4), '片段.mp4')
  return id
}
async function open(page: Page, s: NarrationWebServices, id: string) {
  await page.goto(s.webBase + '/workbench/jm?projectId=' + s.projectId + '&workspaceId=' + s.workspaceId, {
    waitUntil: 'networkidle',
  })
  await taskItem(page, id).click()
  const state = page.waitForResponse((r) => r.url().endsWith('/tasks/' + id + '/segment-reviews'))
  await page.getByRole('button', { name: '复核片段', exact: true }).click()
  const payload: unknown = await (await state).json()
  const result = parseSegmentReviewsEnvelope(payload)
  assert.ok(result)
  return result
}

async function reopen(page: Page, s: NarrationWebServices, id: string) {
  const review = (await open(page, s, id)).segments[0]?.latestReview
  assert.ok(review?.transcriptionId)
  return review
}
function observe(page: Page, s: NarrationWebServices) {
  const posts: unknown[] = []
  const queries: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.searchParams.get('purpose') === 'speech.analyze') queries.push(u.pathname)
    if (r.method() === 'POST' && u.pathname.endsWith('/segments/0/review')) posts.push(r.postDataJSON())
  })
  const orders = () =>
    s.simulator.requests.filter((r) => r.method === 'POST' && [tx, an].includes(r.path)).map((r) => r.path)
  return { posts, queries, orders }
}

test('JM-013 指定百炼转写，重开不重投，撤权不切档', async ({ page }) => {
  const s = await start(true)
  try {
    seed(s)
    await configureNarrationSpeechBudget(s, 'speech.transcribe')
    const id = await sample(s, '百炼片段复核')
    const other = await sample(s, '授权检查')
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.assetsBase])
    await loginNarration(page, s)
    const log = observe(page, s)
    const state = await open(page, s, id)
    expect(state.policy.fileAsrProfileKey).toBe(key)
    const models = page.getByTestId('segment-review-models')
    const button = page.getByTestId('segment-review-button-0')
    await expect(models).toContainText(key)
    await expect(page.getByTestId('segment-review-policy')).toContainText('FFmpeg')
    await expect(button).toBeEnabled()
    setSegmentReviewScenario(s, LINE)
    await button.dblclick()
    await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'passed')
    expect(log.posts).toEqual([{ modelProfileKey: key, modelParameters: { language: 'zh' } }])
    const latest = await reopen(page, s, id)
    expect(latest.analysisProfileKey).toBe('local/ffmpeg')
    await expect(button).toBeDisabled()
    await expect(models).toContainText(key)
    await page
      .getByTestId('segment-review-panel')
      .screenshot({ path: resolve(s.screenshotDir, 'review.png') })
    s.simulator.setAuthorization(s.namespace, key, 'revoked', null)
    await open(page, s, other)
    await expect(models).toContainText('不可用')
    await expect(models).toContainText('授权')
    await expect(button).toBeDisabled()
    s.simulator.setAuthorization(s.namespace, key, 'active', null)
    for (const change of [
      { capabilities: ['speech.transcribe'] },
      { provider: 'http', credentialAlias: 'vendor-speech', capabilities: ['audio.transcribe'] },
    ]) {
      s.simulator.publish(s.namespace, key, change)
      await open(page, s, other)
      await expect(models).toContainText('不可用')
      await expect(button).toBeDisabled()
    }
    expect(log.queries).toEqual([])
    expect(log.orders()).toEqual([tx])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

for (const file of [true, false]) {
  test('JM-013 ' + (file ? '本地静音' : '原双路') + '挂起后撤权，按原绑定查回不补投', async ({ page }) => {
    const s = await start(file)
    try {
      if (file) {
        seed(s)
        await configureNarrationSpeechBudget(s, 'speech.transcribe')
      } else await configureSegmentReviewBudgets(s)
      const id = await sample(s, '原单复核')
      const blocked: string[] = []
      await blockExternal(page, s.webBase, blocked, [s.assetsBase])
      await loginNarration(page, s)
      const log = observe(page, s)
      const initial = await open(page, s, id)
      expect(initial.policy.fileAsrProfileKey).toBe(file ? key : undefined)
      setSegmentReviewScenario(s, LINE)
      const getFailure = { status: 503, code: 'SPEECH_UNAVAILABLE' }
      if (file) s.simulator.setSpeechScenario({ getFailure })
      else s.simulator.setAnalysisScenario({ getFailure })
      const button = page.getByTestId('segment-review-button-0')
      await button.click()
      await expect(button).toHaveText('找回复核原单')
      const modelProfileKey = file ? key : 'speech-primary'
      const binding = file
        ? { modelProfileKey }
        : { modelProfileKey, analysisProfileKey: 'speech-analysis-primary' }
      expect(log.posts[0]).toMatchObject(binding)
      const orders = file ? [tx] : [tx, an]
      expect(log.orders()).toEqual(orders)
      s.simulator.setAuthorization(s.namespace, modelProfileKey, 'revoked', null)
      setSegmentReviewScenario(s, LINE)
      const original = await reopen(page, s, id)
      if (!file) assert.ok(original.analysisId)
      expect(original.analysisProfileKey).toBe(file ? 'local/ffmpeg' : 'speech-analysis-primary')
      await expect(button).toHaveText('找回复核原单')
      await button.dblclick()
      await expect(page.getByTestId('segment-recovery-0')).toHaveCount(0)
      expect(log.posts).toHaveLength(2)
      expect(log.posts[1]).toEqual({
        ...binding,
        resumeReviewId: original.reviewId,
        modelParameters: original.parameters,
      })
      const recovered = await reopen(page, s, id)
      expect(recovered.transcriptionId).toBe(original.transcriptionId)
      expect(recovered.analysisId).toBe(original.analysisId)
      expect(log.orders()).toEqual(orders)
      expect(log.queries.length > 0).toBe(!file)
      expect(blocked).toEqual([])
    } finally {
      await s.close()
    }
  })
}
