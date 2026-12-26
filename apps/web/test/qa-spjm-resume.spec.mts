import { once } from 'node:events'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { freePort, startOnPort, type RunningProcess } from '../../../tools/dev/services-harness.mts'
import {
  startApiHttpTestEnvironment,
  type ApiHttpTestEnvironment,
} from '../../api/test/support/api-http-test-env.mts'
import { root, webDir, webEntry, adminToken } from './support/identity-fixtures.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'
import { seedLegacyReview } from '../../api/test/support/qa-spjm-legacy.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import {
  seedSpeechAnalysisProfile,
  prepareNarrationAccounts,
  configureSegmentReviewBudgets,
} from './support/jm-001-narration-web-fixtures.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import {
  LINE,
  createSegmentReviewTask,
  openSegmentReviewTask,
  setSegmentReviewScenario,
  uploadSegmentViaApi,
  uploadClipThroughUi,
  wavBytes,
} from './support/jm-013-segment-review-web-flow.mts'

const dir = resolve(root, '.cache/qa51')
let env: ApiHttpTestEnvironment
let web: RunningProcess
let services: NarrationWebServices
let port: number
async function startWeb() {
  return startOnPort(port, {
    args: [webEntry],
    cwd: webDir,
    label: 'JM 恢复 Web',
    env: () => ({
      ...process.env,
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      OPTISENSUS_WEB_HOST: '127.0.0.1',
      OPTISENSUS_WEB_PORT: String(port),
      OPTISENSUS_API_BASE_URL: env.base,
      OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:' + port,
    }),
    health: () => 'http://127.0.0.1:' + port + '/api/health',
  })
}
test.beforeAll(async () => {
  port = await freePort()
  const webBase = 'http://127.0.0.1:' + port
  env = await startApiHttpTestEnvironment({
    batch: 'jmspjm',
    label: 'JM 恢复',
    models: true,
    partSizeBytes: 16384,
    extraEnv: {
      OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
      OPTISENSUS_PUBLIC_WEB_URL: webBase,
      OPTISENSUS_JM_PACE_WAIT_MS: '100',
    },
  })
  web = await startWeb()
  const simulator = env.modelsSimulator!
  const owner = await prepareNarrationAccounts(env.base, simulator)
  services = {
    ...owner,
    get apiBase() {
      return env.base
    },
    webBase,
    assetsBase: env.platform.url,
    assets: env.platform,
    simulator,
    password: permissionPasswords.changed,
    screenshotDir: dir,
    screenshot: async (page, name) => {
      await page.screenshot({ path: resolve(dir, name) })
    },
    apiOutput: () => env.running.output(),
    close: async () => {
      await web.stop()
      await env.stop()
    },
  }
  await configureSegmentReviewBudgets(services)
})
test.afterAll(async () => {
  await web?.stop()
  await env?.stop()
})
async function open(page: Page, id: string, viewer = false, target = services) {
  await page.context().clearCookies()
  await loginNarration(page, target, viewer ? target.viewerEmail : target.email)
  await openNarrationPage(page, target, !viewer)
  await openSegmentReviewTask(page, target, id)
}
function orders(target = services) {
  return target.simulator.requests
    .filter((r) => r.method === 'POST' && /^\/v1\/speech\/(analyses|transcriptions)$/u.test(r.path))
    .map((r) => r.path)
}
async function interruptReview(page: Page) {
  const pause = env.platform.pauseNextRead()
  try {
    await page.getByTestId('segment-review-button-0').dblclick()
    await Promise.race([
      pause.started,
      new Promise<never>((_, reject) =>
        AbortSignal.timeout(15000).addEventListener('abort', () => reject(new Error('未进入片段读取'))),
      ),
    ])
    const exited = once(env.running.child, 'exit', { signal: AbortSignal.timeout(10000) })
    env.running.child.kill('SIGKILL')
    await exited
  } finally {
    pause.release()
  }
  await web.stop()
  await env.restart()
  web = await startWeb()
}
test('JM-013 中断、刷新、重新登录后双击找回已扣费原单', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const id = await createSegmentReviewTask(services, { name: '公园散步 · 语音复核', segments: [LINE] })
  await uploadSegmentViaApi(services, id, 0, wavBytes(180, 2.4), '公园散步.mp4')
  setSegmentReviewScenario(services, LINE)
  const start = orders().length
  await open(page, id)
  await interruptReview(page)
  await page.reload()
  await openSegmentReviewTask(page, services, id)
  const state = page.getByTestId('segment-state-0')
  await expect(state).toHaveAttribute('data-state', 'reviewing')
  const button = page.getByTestId('segment-review-button-0')
  await expect(button).toBeEnabled()
  await open(page, id, true)
  await expect(button).toBeDisabled()
  await expect(page.getByTestId('segment-recovery-0')).toContainText('发起复核的账号')
  await open(page, id)
  await expect(button).toHaveText('找回复核原单')
  await button.scrollIntoViewIfNeeded()
  await expect(button).toBeInViewport()
  await page.getByTestId('segment-card-0').screenshot({ path: resolve(dir, 'review-pending.png') })
  await button.dblclick()
  await expect(state).toHaveAttribute('data-state', 'passed', { timeout: 15000 })
  await expect(button).toBeDisabled()
  await page.getByTestId('segment-card-0').screenshot({ path: resolve(dir, 'review-recovered.png') })
  await page.reload()
  await openSegmentReviewTask(page, services, id)
  await expect(button).toBeDisabled()
  await expect(state).toHaveAttribute('data-state', 'passed')
  expect(orders().slice(start)).toEqual(['/v1/speech/transcriptions', '/v1/speech/analyses'])
  expect(blocked).toEqual([])
})

async function clip(name: string) {
  const id = await createSegmentReviewTask(services, { name, segments: [LINE] })
  await uploadSegmentViaApi(services, id, 0, wavBytes(180, 2.4), name + '.mp4')
  return id
}
function postReview(id: string, resumeReviewId?: string) {
  const path =
    '/v1/workbench/workspaces/' +
    services.workspaceId +
    '/workbenches/jm/projects/' +
    services.projectId +
    '/jm/tasks/' +
    id +
    '/segments/0/review'
  return permissionApiRequest(env.base, path, {
    cookie: services.ownerCookie,
    method: 'POST',
    body: {
      modelProfileKey: 'speech-primary',
      modelParameters: { language: 'zh' },
      analysisProfileKey: 'speech-analysis-primary',
      resumeReviewId,
    },
  })
}
test('JM-013 无法证实的历史随机键和跨任务恢复都不新收费', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const id = await clip('历史片段')
  const legacy = await seedLegacyReview(env, services, id)
  const other = await clip('新任务')
  const start = orders().length
  await open(page, id)
  const button = page.getByTestId('segment-review-button-0')
  await expect(button).toBeDisabled()
  await expect(page.getByTestId('segment-recovery-0')).toContainText('无法核实历史复核原单')
  await page.getByTestId('segment-card-0').screenshot({ path: resolve(dir, 'legacy.png') })
  expect((await postReview(id)).status).toBe(409)
  await openSegmentReviewTask(page, services, other)
  await expect(button).toHaveText('开始语音复核')
  await expect(page.getByTestId('segment-recovery-0')).toHaveCount(0)
  expect((await postReview(other, legacy)).status).toBe(409)
  await seedLegacyReview(env, services, other, true)
  await open(page, other)
  await expect(button).toBeDisabled()
  await expect(page.getByTestId('segment-recovery-0')).toContainText('无法核实历史复核原单')
  expect((await postReview(other)).status).toBe(409)
  expect(orders().length).toBe(start)
  expect(blocked).toEqual([])
})

test('JM-013 分析明确失败，刷新与重新登录不重提，用户确认后只补分析', async ({ page }) => {
  const uploadEnv = await startNarrationWebServices({
    partSizeBytes: 16384,
    screenshotDir: dir,
    batch: 'jmspupload',
  })
  try {
    await configureSegmentReviewBudgets(uploadEnv)
    await manualAnalysis(page, uploadEnv)
  } finally {
    await uploadEnv.close()
  }
})

async function manualAnalysis(page: Page, services: NarrationWebServices) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const id = await createSegmentReviewTask(services, { name: '分析重试', segments: [LINE, '接下来去图书馆'] })
  await uploadSegmentViaApi(services, id, 0, wavBytes(180, 2.4), '分析重试.mp4')
  const start = orders(services).length
  setSegmentReviewScenario(services, LINE)
  services.simulator.setAnalysisScenario({ steps: ['failed'] })
  await open(page, id, false, services)
  const button = page.getByTestId('segment-review-button-0')
  await button.dblclick()
  await expect(button).toHaveText('提交语音分析')
  await expect(page.getByTestId('segment-review-notice')).toHaveAttribute('data-tone', 'error')
  await page.reload()
  await openSegmentReviewTask(page, services, id)
  await open(page, id, false, services)
  await expect(button).toHaveText('提交语音分析')
  await expect(page.getByTestId('segment-review-gate')).toHaveAttribute('data-ready', 'false')
  expect(orders(services).slice(start)).toEqual(['/v1/speech/transcriptions', '/v1/speech/analyses'])
  await page.getByTestId('segment-card-0').screenshot({ path: resolve(dir, 'manual-analysis.png') })
  await page.getByTestId('segment-preview-button-0').click()
  const player = page.getByTestId('segment-preview-player-0')
  await expect(player).toBeVisible()
  const preview = await player.locator('video').getAttribute('src')
  expect(preview).toBeTruthy()
  await uploadClipThroughUi(
    page,
    1,
    { name: '图书馆.mp4', mimeType: 'video/mp4', buffer: wavBytes(190, 2.4) },
    201,
  )
  await expect(page.getByTestId('segment-active-version-1')).toContainText('图书馆.mp4')
  await expect(button).toHaveText('提交语音分析')
  setSegmentReviewScenario(services, LINE)
  await button.dblclick()
  await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'passed')
  expect(await player.locator('video').getAttribute('src')).toBe(preview)
  expect(orders(services).slice(start)).toEqual([
    '/v1/speech/transcriptions',
    '/v1/speech/analyses',
    '/v1/speech/analyses',
  ])
  expect(blocked).toEqual([])
}

test('JM-005 超时后双击、刷新和重新登录找回同一笔测量', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const id = await createSegmentReviewTask(services, { name: '音色校准', segments: [LINE], voiceHz: 180 })
  seedSpeechAnalysisProfile(services.simulator, services.namespace, 'analysis-default')
  services.simulator.setAnalysisScenario({ steps: ['analyzing', 'succeeded'] })
  const start = orders().length
  await open(page, id)
  const button = page.getByTestId('narration-calibrate-pace')
  await button.dblclick()
  await expect(page.getByTestId('narration-notice')).toContainText('超时')
  await expect(page.getByTestId('narration-pace-badge')).toHaveCount(0)
  await page.reload()
  await openSegmentReviewTask(page, services, id)
  await open(page, id)
  await expect(page.getByTestId('narration-pace-recovery')).toContainText('原单')
  expect(orders().slice(start)).toEqual(['/v1/speech/analyses'])
  await button.dblclick()
  await expect(page.getByTestId('narration-pace-badge')).toHaveText('已校准')
  await expect(page.getByTestId('narration-task-speed')).toHaveValue('4.55')
  await page.getByTestId('narration-timing-panel').screenshot({ path: resolve(dir, 'pace.png') })
  expect(orders().slice(start)).toEqual(['/v1/speech/analyses'])
  expect(blocked).toEqual([])
})
