import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import { ffmpegPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { seedLProfile, seedBookTranscription } from '../../api/test/support/mp-005-l-fixtures.mts'
import {
  closeParts,
  configureFixtures,
  startEditorRuntime,
  type EditorRuntime,
} from './support/editor-web-infra.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import {
  createSessionAccount,
  createWorkspace,
  createProject,
  grantEntitlement,
  inviteMember,
  acceptInvitation,
  permissionApiRequest,
} from './support/permissions-web-api.mts'
import { root } from './support/identity-fixtures.mts'

async function media() {
  const dir = await mkdtemp(join(tmpdir(), 'spoken-web-'))
  const file = join(dir, 'voice.mp4')
  try {
    execFileSync(
      ffmpegPathForTests(),
      [
        '-v',
        'error',
        '-nostdin',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=360x640:rate=30:duration=6',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000:duration=6',
        '-af',
        "volume=0:enable='between(t,1.5,4)'",
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-movflags',
        '+faststart',
        file,
      ],
      { timeout: 20000 },
    )
    return await readFile(file)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function transcript() {
  const sentences = ['沿着河岸出发', '在桥边停下'].map((text, index) => ({
    index,
    text,
    normalizedText: text,
    simplifiedText: text,
    beginMs: index ? 4200 : 0,
    endMs: index ? 5800 : 1300,
    timingGap: false,
    timingReason: null,
    words: [],
  }))
  const text = sentences.map((s) => s.text).join('\n')
  return {
    timeline: {
      schemaVersion: '1.0',
      text,
      simplifiedText: text,
      normalizedText: text.replace('\n', ''),
      sentences,
      timingGaps: sentences.map(({ index, text }) => ({
        sentenceIndex: index,
        wordIndex: null,
        reason: 'word_timestamps_missing',
        text,
      })),
      sentenceCount: sentences.length,
      wordCount: 0,
      gapCount: sentences.length,
      repeatedLinesPreserved: true,
    },
  }
}

async function seed(runtime: EditorRuntime) {
  const api = runtime.api.base
  const owner = await createSessionAccount(api, 'voice-owner@example.test', '剪辑成员')
  const workspace = await createWorkspace(api, owner.email, '合成工作空间')
  const ns = await grantEntitlement(api, owner.cookie, workspace, 'cy')
  const project = await createProject(api, owner.cookie, workspace, 'cy', '城市漫步')
  const viewer = await createSessionAccount(api, 'voice-reader@example.test', '查看成员')
  const invitation = await inviteMember(api, owner.cookie, workspace, viewer.email, 'viewer')
  await acceptInvitation(api, viewer.cookie, invitation)
  const sim = runtime.modelsSimulator
  assert.ok(sim)
  seedBookTranscription(sim, ns)
  seedLProfile(sim, ns, {
    purpose: 'speech.analyze',
    profileKey: 'analysis-default',
    modelId: 'synthetic-speech-analysis-v1',
    parameters: {},
  })
  for (const [operation, model] of [
    ['speech.transcribe', 'synthetic-transcription-v1'],
    ['speech.analyze', 'synthetic-speech-analysis-v1'],
  ] as const) {
    await configureWebModelBudget(api, owner, {
      workspaceId: workspace,
      workbench: 'cy',
      taskKind: 'speech',
      operation,
      model,
    })
  }
  sim.setSpeechScenario(transcript())
  const path = '/v1/workbench/workspaces/' + workspace + '/workbenches/cy/projects/' + project.id
  const url = (tool: string) =>
    runtime.web.base + '/workbench/cy/projects/' + project.id + '/' + tool + '?workspaceId=' + workspace
  const count = (name: string) =>
    sim.requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/' + name).length
  return { api, owner, viewer, path, url, count }
}
type Setup = Awaited<ReturnType<typeof seed>>

async function capture(page: Page, name: string, top = false) {
  const panel = page.getByTestId('spoken-panel')
  const themes = ['light', 'dark'] as const
  for (const colorScheme of themes) {
    await page.emulateMedia({
      colorScheme,
      reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
    })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 })
      if (top) await page.evaluate(() => window.scrollTo(0, 0))
      else await panel.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await page.screenshot({
        path: join(root, '.cache', 'cyspoken', name + '-' + colorScheme + '-' + width + '.png'),
        animations: 'disabled',
      })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light' })
}

async function login(page: Page, cookie: string, web: string) {
  const split = cookie.indexOf('=')
  await page
    .context()
    .addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: web, httpOnly: true }])
}
async function setupSource(page: Page, s: Setup, runtime: EditorRuntime) {
  await login(page, s.owner.cookie, runtime.web.base)
  await page.goto(s.url('animation'))
  await page.getByRole('link', { name: /口播原片与文案配对/ }).click()
  const buffer = await media()
  await page
    .getByTestId('pairing-video-input')
    .setInputFiles({ name: '河岸口播.mp4', mimeType: 'video/mp4', buffer })
  await page.getByTestId('pairing-transcribe').click()
  await page.getByTestId('pairing-refresh-draft').click()
  await expect(page.getByTestId('pairing-draft')).toHaveAttribute('data-status', 'ready')
  const result = await permissionApiRequest(s.api, s.path + '/script-pairings', { cookie: s.owner.cookie })
  const { videos } = result.body.board as { videos: { versionId: string }[] }
  assert.equal(videos.length, 1)
  configureFixtures(runtime.simulator, videos[0]!.versionId, buffer, {
    width: 360,
    height: 640,
    fps: 30,
    durationMs: 6000,
  })
  await page.goBack()
  await page
    .getByTestId('spoken-panel')
    .getByRole('link', { name: /工程剪辑/ })
    .click()
  for (const [field, value] of Object.entries({ width: 360, height: 640, fps: 30, frames: 180 }))
    await page.getByTestId('editor-init-' + field).fill(String(value))
  await page.getByTestId('editor-init-submit').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
  await page.getByRole('button', { name: /项目导航/ }).click()
  await page.getByRole('link', { name: '代码动画' }).click()
  await page.waitForLoadState('networkidle')
  await expect(page.getByTestId('animation-workspace')).toBeVisible()
  await capture(page, 'entry', true)
  await expect(page.getByRole('checkbox', { name: '标记长气口' })).toBeEnabled()
}

test('CY-003 无稿配对原片、长气口复核与工程修订', async () => {
  const runtime = await startEditorRuntime({
    batchLabel: 'cyspokenweb',
    models: true,
    partSizeBytes: 1024 * 1024,
    readGrantTtlSeconds: 600,
  })
  try {
    const s = await seed(runtime)
    const browser = await chromium.launch({ headless: true })
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      page.setDefaultTimeout(12000)
      const blocked: string[] = []
      const errors: string[] = []
      page.on('pageerror', (err) => errors.push(err.name))
      await blockExternal(page, runtime.web.base, blocked, [new URL(runtime.platform.url).origin])
      await setupSource(page, s, runtime)
      await readOnlyAndPreview(page, s)
      await review(page, s)
      await approved(page, s)
      assert.deepEqual(blocked, [])
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  } finally {
    await closeParts(runtime)
  }
})

async function review(page: Page, s: Setup) {
  const panel = page.getByTestId('spoken-panel')
  const toggle = panel.getByRole('checkbox', { name: '标记长气口' })
  const prepare = panel.getByRole('button', { name: '准备口播' })
  const save = panel.getByRole('button', { name: '确认剪点并保存修订' })
  const cut = panel.getByRole('checkbox', { name: /1.7s.*3.8s/ })
  await expect(toggle).not.toBeChecked()
  await prepare.click()
  await expect(panel).toContainText('沿着河岸出发')
  await expect(panel).toContainText('在桥边停下')
  assert.equal(s.count('analyses'), 0)
  await toggle.focus()
  await page.keyboard.press('Space')
  await expect(panel).toContainText('可能产生费用')
  let prepares = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/animations/spoken/prepare')) prepares++
  })
  await prepare.evaluate((el) => {
    ;(el as HTMLButtonElement).click()
    ;(el as HTMLButtonElement).click()
  })
  await expect(cut).toBeEnabled({ timeout: 15000 })
  assert.equal(prepares, 1)
  await expect(save).toBeDisabled()
  await expect(panel).toContainText('180 帧')
  await capture(page, 'review')
  await cut.check()
  const concurrent = await permissionApiRequest(s.api, s.path + '/editor/revisions', {
    method: 'POST',
    cookie: s.owner.cookie,
    body: {
      expectedRevision: 0,
      replacements: [],
      subtitles: [{ fromFrame: 130, toFrame: 160, text: '桥边' }],
    },
  })
  assert.equal(concurrent.status, 201)
  await save.click()
  await expect(panel.getByRole('alert')).toContainText('重新核对')
  await expect(cut).toHaveCount(0)
  await panel.getByRole('button', { name: '重新核对' }).click()
  await expect(panel).toContainText('修订 1')
  await toggle.check()
  await prepare.click()
  await cut.check()
  await save.evaluate((el) => {
    ;(el as HTMLButtonElement).click()
    ;(el as HTMLButtonElement).click()
  })
  await expect(panel).toContainText('修订 2')
  await expect(panel).toContainText('117 帧')
  assert.equal(s.count('analyses'), 1)
  assert.equal(s.count('transcriptions'), 1)
}

async function approved(page: Page, s: Setup) {
  await page.reload()
  const panel = page.getByTestId('spoken-panel')
  await expect(panel).toContainText('117 帧')
  await panel.getByRole('button', { name: '试听已确认剪点' }).click()
  const video = panel.locator('video')
  await expect(video).toBeVisible()
  await video.evaluate(async (el: HTMLVideoElement) => {
    el.muted = true
    await el.play()
    el.currentTime = 1.5
  })
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime), { timeout: 1800 })
    .toBeGreaterThanOrEqual(3.8)
  await video.evaluate((el: HTMLVideoElement) => el.pause())
  await capture(page, 'saved')
  await panel.getByRole('link', { name: /查看工程预览/ }).click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('editor-preview-pause-summary')).toContainText('117 帧')
  await expect(page.getByTestId('editor-preview-subtitle-position')).toHaveAttribute(
    'data-output-from-frame',
    '67',
  )
  await login(page, s.viewer.cookie, new URL(s.url('animation')).origin)
  await page.goto(s.url('animation'))
  await expect(page.getByTestId('animation-readonly-note')).toBeVisible()
  await expect(panel).toContainText('117 帧')
  await expect(panel.getByRole('checkbox', { name: '标记长气口' })).toBeDisabled()
  await expect(panel.getByRole('button', { name: '准备口播' })).toHaveCount(0)
  assert.equal(s.count('analyses'), 1)
  assert.equal(s.count('transcriptions'), 1)
}

async function readOnlyAndPreview(page: Page, s: Setup) {
  const panel = page.getByTestId('spoken-panel')
  const web = new URL(s.url('animation')).origin
  await login(page, s.viewer.cookie, web)
  await page.reload()
  await expect(page.getByTestId('animation-readonly-note')).toBeVisible()
  await expect(panel).toContainText('180 帧')
  await expect(panel.getByRole('checkbox', { name: '标记长气口' })).toBeDisabled()
  await expect(panel.getByRole('button', { name: '准备口播' })).toBeDisabled()
  await login(page, s.owner.cookie, web)
  await page.reload()
  await panel.getByRole('button', { name: '试听原片' }).click()
  const video = panel.locator('video')
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(2)
  const time = await video.evaluate(async (el: HTMLVideoElement) => {
    el.muted = true
    await el.play()
    el.pause()
    el.currentTime = 2.5
    await new Promise((resolve) => el.addEventListener('seeked', resolve, { once: true }))
    return { duration: el.duration, position: el.currentTime }
  })
  assert.ok(Math.abs(time.duration - 6) < 0.05)
  assert.equal(time.position, 2.5)
  await page.reload()
  assert.equal(s.count('analyses'), 0)
}
