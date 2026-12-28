import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { seedBookTranscription } from '../../../api/test/support/mp-005-l-fixtures.mts'
import { chromiumPathForTests } from '../../../api/test/support/hypit-fixtures.mts'
import type { AssetsPlatformStub } from '../../../api/test/support/assets-platform-stub.mts'
import {
  STUDIO_REVISED_SCRIPT,
  STUDIO_SCRIPT,
  studioPdf,
  syntheticSpeechWav,
} from '../../../api/test/support/book-studio-fixture.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  type SessionAccount,
} from './permissions-web-api.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'
import { closeParts, startEditorRuntime, type EditorRuntime } from './editor-web-infra.mts'
import { seedFreeCreation, type freeModelCost } from './studio-free-seed.mts'
import { root } from './identity-fixtures.mts'

const screenshotDir = resolve(root, '.scratch/delivery/evidence/cy-011')

export type StudioWebServices = {
  apiBase: string
  webBase: string
  allowedOrigins: string[]
  email: string
  password: string
  workspaceId: string
  projectId: string
  platform: AssetsPlatformStub
  close: () => Promise<void>
}

export type StudioWebStartOptions = {
  free?: ReturnType<typeof freeModelCost>
  apiEnv?: Record<string, string>
}

async function seedStudioModels(
  runtime: EditorRuntime,
  account: SessionAccount,
  workspaceId: string,
  free: boolean,
): Promise<void> {
  const namespace = await grantEntitlement(runtime.api.base, account.cookie, workspaceId, 'cy')
  assert.ok(runtime.modelsSimulator)
  seedBookTranscription(runtime.modelsSimulator, namespace)
  await configureWebModelBudget(runtime.api.base, account, {
    workspaceId,
    workbench: 'cy',
    taskKind: 'speech',
    model: 'synthetic-transcription-v1',
    operation: 'speech.transcribe',
  })
  if (free) {
    await seedFreeCreation(runtime, namespace, account, workspaceId)
  }
}

export async function startStudioWebServices(
  options: StudioWebStartOptions = {},
): Promise<StudioWebServices> {
  await mkdir(screenshotDir, { recursive: true })
  const runtime = await startEditorRuntime({
    modelCost: options.free,
    models: true,
    batchLabel: 'cy011web',
    apiLabel: 'CY-011 图书工作室 API',
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      ...options.apiEnv,
    },
  })
  try {
    const email = 'web-cy-011-owner@example.test'
    const account = await createSessionAccount(runtime.api.base, email, 'CY-011 图书工作室用户')
    const workspaceId = await createWorkspace(runtime.api.base, email, 'CY-011 图书工作室空间')
    await seedStudioModels(runtime, account, workspaceId, options.free !== undefined)
    const project = await createProject(
      runtime.api.base,
      account.cookie,
      workspaceId,
      'cy',
      'CY-011 图书工作室项目',
    )
    const allowedOrigins = [
      new URL(runtime.platform.url).origin,
      new URL(runtime.gateway.url).origin,
      new URL(runtime.web.base).origin,
      ...(runtime.modelsSimulator === undefined ? [] : [new URL(runtime.modelsSimulator.url).origin]),
    ]
    let closed = false
    return {
      apiBase: runtime.api.base,
      webBase: runtime.web.base,
      allowedOrigins,
      email,
      password: permissionPasswords.changed,
      workspaceId,
      projectId: project.id,
      platform: runtime.platform,
      close: async () => {
        if (closed) return
        closed = true
        await closeParts(runtime)
      },
    }
  } catch (error) {
    await closeParts(runtime)
    throw error
  }
}

async function login(page: Page, services: StudioWebServices): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

async function screenshot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

export async function uploadPdf(page: Page): Promise<void> {
  await page.getByTestId('book-studio-pdf-input').setInputFiles({
    name: '合成图书.pdf',
    mimeType: 'application/pdf',
    buffer: studioPdf(),
  })
  await expect(page.getByTestId('book-studio-book-title')).toHaveText('合成图书')
  await expect(page.getByTestId('book-studio-page')).toHaveCount(6)
  await expect(page.getByTestId('book-studio-error')).toHaveCount(0)
}

export async function uploadAudio(page: Page, bytes: Buffer = syntheticSpeechWav()): Promise<void> {
  await page.getByTestId('book-studio-audio-input').setInputFiles({
    name: '合成配音.wav',
    mimeType: 'audio/wav',
    buffer: bytes,
  })
  const audio = page.getByTestId('book-studio-audio')
  await expect(audio).toBeVisible()
  await expect(audio).toHaveAttribute('data-duration', '8.4')
  await expect(page.getByTestId('book-studio-error')).toHaveCount(0)
}

export async function verifyFilmPlaying(
  card: Locator,
  expectedRevision: string,
  expectedOption: string,
): Promise<void> {
  await expect(card).toHaveCount(1)
  await expect(card).toHaveAttribute('data-revision', expectedRevision)
  await expect(card).toHaveAttribute('data-option', expectedOption)
  const video = card.getByTestId('book-studio-film')
  await expect(video).toHaveAttribute('src', /^http:\/\/127\.0\.0\.1/u)
  await expect
    .poll(
      () =>
        video.evaluate((node) => {
          const element = node as HTMLVideoElement
          return element.readyState
        }),
      { timeout: 30_000 },
    )
    .toBeGreaterThanOrEqual(2)
  const media = await video.evaluate((node) => {
    const element = node as HTMLVideoElement
    return {
      duration: element.duration,
      width: element.videoWidth,
      height: element.videoHeight,
      currentTime: element.currentTime,
    }
  })
  assert.ok(Math.abs(media.duration - 8.4) < 0.35, `成片时长应接近 8.4 秒，实际 ${media.duration}`)
  assert.equal(media.width, 1080)
  assert.equal(media.height, 1920)
  await video.evaluate(async (node) => {
    const element = node as HTMLVideoElement
    element.muted = true
    element.currentTime = 0
    await element.play()
  })
  await expect
    .poll(
      () =>
        video.evaluate((node) => {
          const element = node as HTMLVideoElement
          return element.currentTime
        }),
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0.2)
  await video.evaluate(async (node) => {
    const element = node as HTMLVideoElement
    element.pause()
    element.currentTime = 1.4
    await new Promise((resolve) => setTimeout(resolve, 350))
  })
}

async function verifyDownloadLinks(card: Locator): Promise<void> {
  const srtHref = await card.getByTestId('book-studio-srt-link').getAttribute('href')
  const projectHref = await card.getByTestId('book-studio-project-link').getAttribute('href')
  assert.ok(srtHref && srtHref.startsWith('http://127.0.0.1'))
  assert.ok(projectHref && projectHref.startsWith('http://127.0.0.1'))
  const srtResponse = await fetch(srtHref)
  assert.equal(srtResponse.status, 200)
  const srtText = await srtResponse.text()
  assert.match(srtText, /今天天气很好/u)
  const projectResponse = await fetch(projectHref)
  assert.equal(projectResponse.status, 200)
  const zipBytes = Buffer.from(await projectResponse.arrayBuffer())
  assert.equal(zipBytes.subarray(0, 2).toString('ascii'), 'PK')
  assert.ok(zipBytes.byteLength > 100)
}

async function previewsLoaded(page: Page): Promise<void> {
  const previews = page.getByTestId('book-studio-layout-preview')
  await expect(previews).toHaveCount(3)
  await expect
    .poll(
      () =>
        previews.evaluateAll((nodes) =>
          nodes.every((node) => {
            const image = node as HTMLImageElement
            return image.complete && image.naturalWidth > 0
          }),
        ),
      { timeout: 30_000 },
    )
    .toBe(true)
}

async function selectAndApproveLayout(page: Page, option: '0' | '1' | '2'): Promise<void> {
  const layout = page.locator(`[data-testid="book-studio-layout"][data-option="${option}"]`)
  await expect(layout).toHaveCount(1)
  await layout.getByTestId('book-studio-choose-layout').click()
  await expect(layout).toHaveAttribute('data-selected', 'true')
  await page.getByTestId('book-studio-approve').click()
  const approved = page.getByTestId('book-studio-approved')
  await expect(approved).toHaveAttribute('data-option', option)
  await expect(page.getByTestId('book-studio-error')).toHaveCount(0)
}

export async function openStudio(page: Page, services: StudioWebServices): Promise<void> {
  await login(page, services)
  await page.goto(`${services.webBase}/workbench/cy?workspaceId=${services.workspaceId}`, {
    waitUntil: 'domcontentloaded',
  })
  const studioLink = page.getByTestId('detail-book-studio-link').first()
  await expect(studioLink).toBeVisible()
  await expect(studioLink).toHaveAttribute('href', new RegExp(`/projects/${services.projectId}/books`, 'u'))
  await studioLink.click()
  await expect(page).toHaveURL(/\/workbench\/cy\/projects\/[^/]+\/books\?workspaceId=/u)
  await expect(page.getByTestId('book-studio-page-shell')).toBeVisible()
  await expect(page.getByTestId('book-studio-workspace')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('book-studio-loading')).toHaveCount(0)
}

async function generateAndSelect(page: Page): Promise<string> {
  await uploadPdf(page)
  await screenshot(page, '00-book-pages.png')
  await page.getByTestId('book-studio-generate-ideas').click()
  const ideas = page.getByTestId('book-studio-idea')
  await expect.poll(() => ideas.count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(3)
  await expect(ideas.first()).toContainText('根据书页生成的基础稿')
  await expect(ideas.first()).toContainText('引用书页')
  await screenshot(page, '01-generated-ideas.png')
  const firstIdeaId = await ideas.first().getAttribute('data-idea-id')
  assert.ok(firstIdeaId)
  await ideas.first().getByTestId('book-studio-select-idea').click()
  const draft = page.getByTestId('book-studio-draft')
  await expect(draft).toBeVisible()
  const stepDraftId = await draft.getAttribute('data-draft-id')
  assert.ok(stepDraftId)
  await expect(draft).toHaveAttribute('data-revision', '0')
  return stepDraftId
}

async function editLockAndLayouts(page: Page): Promise<void> {
  const draft = page.getByTestId('book-studio-draft')
  await page.getByTestId('book-studio-script-input').fill(STUDIO_SCRIPT)
  await page.getByTestId('book-studio-category-select').selectOption('mixed')
  await page.getByTestId('book-studio-save-draft').click()
  await expect(draft).toHaveAttribute('data-revision', '1')
  await expect(page.getByTestId('book-studio-error')).toHaveCount(0)
  await uploadAudio(page)
  await expect(draft).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('book-studio-alignment-notice')).toContainText('配音已更新')
  await page.getByTestId('book-studio-lock').click()
  const locked = page.getByTestId('book-studio-locked-summary')
  await expect(locked).toBeVisible()
  await expect(locked).toHaveAttribute('data-duration', '8.4')
  await expect(locked).toHaveAttribute('data-frames', '252')
  await expect(page.getByTestId('book-studio-caption').first()).toContainText('今天天气很好')
  await screenshot(page, '02-step-locked-captions.png')
  await page.getByTestId('book-studio-generate-layouts').click()
  await expect(page.getByTestId('book-studio-layout')).toHaveCount(3)
  await previewsLoaded(page)
  await expect(page.locator('[data-testid="book-studio-layout"][data-option="0"]')).toContainText(
    '纸感编辑排版',
  )
  await expect(page.locator('[data-testid="book-studio-layout"][data-option="1"]')).toContainText(
    '深色知识排版',
  )
  await expect(page.locator('[data-testid="book-studio-layout"][data-option="2"]')).toContainText(
    '清爽图解排版',
  )
  await expect(page.getByTestId('book-studio-scene').first()).toBeVisible()
  await screenshot(page, '03-step-three-layouts.png')
}

async function approveAndRender(page: Page): Promise<string> {
  await expect(page.getByTestId('book-studio-final')).toBeDisabled()
  await expect(page.getByTestId('book-studio-final')).toHaveAttribute('data-can-publish', 'false')
  await expect(page.getByTestId('book-studio-not-approved')).toBeVisible()
  await expect(page.getByTestId('book-studio-export')).toHaveCount(0)
  await selectAndApproveLayout(page, '1')
  await expect(page.getByTestId('book-studio-export')).toHaveCount(0)
  await expect(page.getByTestId('book-studio-final')).toBeEnabled()
  await page.getByTestId('book-studio-final').click()
  const stepExport = page.locator('[data-testid="book-studio-export"][data-revision="2"]')
  await expect(stepExport).toHaveCount(1, { timeout: 180_000 })
  const stepExportId = await stepExport.getAttribute('data-export-id')
  assert.ok(stepExportId)
  await verifyFilmPlaying(stepExport, '2', '1')
  await verifyDownloadLinks(stepExport)
  await screenshot(page, '04-step-playable-film.png')
  return stepExportId
}

async function reviseScriptAndAssert(page: Page, stepExportId: string): Promise<void> {
  const draft = page.getByTestId('book-studio-draft')
  await page.getByTestId('book-studio-script-input').fill(STUDIO_REVISED_SCRIPT)
  await page.getByTestId('book-studio-save-draft').click()
  await expect(draft).toHaveAttribute('data-revision', '3')
  const notice = page.getByTestId('book-studio-alignment-notice')
  await expect(notice).toContainText('原音频已保留')
  await expect(notice).toContainText('原对齐结果已失效')
  const audio = page.getByTestId('book-studio-audio')
  await expect(audio).toHaveAttribute('data-duration', '8.4')
  await expect(audio).toHaveAttribute('data-sha256', /^[0-9a-f]{64}$/u)
  await expect(page.getByTestId('book-studio-approved')).toHaveCount(0)
  await expect(page.getByTestId('book-studio-layout-stale')).toBeVisible()
  await expect(page.getByTestId('book-studio-final')).toBeDisabled()
  await expect(
    page.locator(`[data-testid="book-studio-export"][data-export-id="${stepExportId}"]`),
  ).toHaveCount(1)
  await screenshot(page, '05-script-changed-audio-preserved.png')
}

async function rebindAndRender(page: Page, stepExportId: string): Promise<void> {
  const locked = page.getByTestId('book-studio-locked-summary')
  await page.getByTestId('book-studio-lock').click()
  await expect(locked).toBeVisible()
  await page.getByTestId('book-studio-generate-layouts').click()
  await expect(page.getByTestId('book-studio-layout')).toHaveCount(3)
  await previewsLoaded(page)
  await selectAndApproveLayout(page, '2')
  await expect(page.getByTestId('book-studio-final')).toBeEnabled()
  await page.getByTestId('book-studio-final').click()
  const reboundExport = page.locator('[data-testid="book-studio-export"][data-revision="3"]')
  await expect(reboundExport).toHaveCount(1, { timeout: 180_000 })
  await expect(page.getByTestId('book-studio-export')).toHaveCount(2)
  await expect(
    page.locator(`[data-testid="book-studio-export"][data-export-id="${stepExportId}"]`),
  ).toHaveCount(1)
  await verifyFilmPlaying(reboundExport, '3', '2')
  await screenshot(page, '06-rebound-film-old-kept.png')
}

async function oneClickSecondDraft(page: Page, stepDraftId: string): Promise<void> {
  const ideas = page.getByTestId('book-studio-idea')
  await expect(ideas).toHaveCount(3)
  await ideas.nth(1).getByTestId('book-studio-select-idea').click()
  const draft = page.getByTestId('book-studio-draft')
  await expect(draft).toHaveAttribute('data-revision', '0')
  const oneClickDraftId = await draft.getAttribute('data-draft-id')
  assert.ok(oneClickDraftId)
  assert.notEqual(oneClickDraftId, stepDraftId)
  await page.getByTestId('book-studio-script-input').fill(STUDIO_SCRIPT)
  await page.getByTestId('book-studio-save-draft').click()
  await expect(draft).toHaveAttribute('data-revision', '1')
  await uploadAudio(page)
  await expect(draft).toHaveAttribute('data-revision', '2')
  await page.getByTestId('book-studio-one-click').click()
  const oneClickExport = page.locator('[data-testid="book-studio-export"][data-revision="2"]')
  await expect(oneClickExport).toHaveCount(1, { timeout: 180_000 })
  await expect(page.getByTestId('book-studio-export')).toHaveCount(1)
  await verifyFilmPlaying(oneClickExport, '2', '0')
  await screenshot(page, '07-one-click-film.png')
}

export async function runStudioFlow(
  page: Page,
  services: StudioWebServices,
  blocked: string[],
): Promise<void> {
  await openStudio(page, services)
  const stepDraftId = await generateAndSelect(page)
  await editLockAndLayouts(page)
  const stepExportId = await approveAndRender(page)
  await reviseScriptAndAssert(page, stepExportId)
  await rebindAndRender(page, stepExportId)
  await oneClickSecondDraft(page, stepDraftId)
  assert.deepEqual(blocked, [])
  await expect(page.getByTestId('book-studio-error')).toHaveCount(0)
}
