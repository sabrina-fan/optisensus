import assert from 'node:assert/strict'
import { expect, type Locator, type Page } from '@playwright/test'
import {
  readPairingBoard,
  scriptPairingScreenshot,
  syntheticVideo,
  type ScriptPairingWebServices,
} from './cy-004-script-pairing-web-services.mts'

export const VIDEO_FILES = {
  garden: 'garden.mp4',
  meadow: 'meadow.mp4',
  voice: 'voice.mp4',
  failed: 'failed.mp4',
  bad: 'bad.avi',
} as const

const SCRIPT_FILES = {
  gardenTxt: 'garden.txt',
  gardenMd: 'garden.md',
  meadowTxt: 'meadow.txt',
  extraMd: 'extra.md',
} as const

export const MANUSCRIPT_VOICE = '今天天气很好，今天天气很好。'
export const MANUSCRIPT_FAILED = '失败也要保留的手稿。'
export const CORRECTED_SENTENCE = '今天天气很好，校订后重新打开。'

export function videoCard(page: Page, fileName: string): Locator {
  return page.locator(`[data-testid="pairing-video-item"][data-file-name="${fileName}"]`)
}

function scriptItem(page: Page, fileName: string): Locator {
  return page.locator(`[data-testid="pairing-script-item"][data-file-name="${fileName}"]`)
}

async function login(page: Page, services: ScriptPairingWebServices): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function openScriptPairing(page: Page, services: ScriptPairingWebServices): Promise<void> {
  await login(page, services)
  const query = new URLSearchParams({ workspaceId: services.workspaceId })
  await page.goto(`${services.webBase}/workbench/cy/projects/${services.projectId}/script-pairing?${query}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page).toHaveURL(/\/workbench\/cy\/projects\/[^/]+\/script-pairing\?workspaceId=/u)
  const pageRoot = page.getByTestId('script-pairing-page')
  await expect(pageRoot).toBeVisible()
  await expect(pageRoot).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('script-pairing-workspace')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('pairing-video-empty')).toBeVisible()
  await expect(page.getByTestId('pairing-script-empty')).toBeVisible()
  await expect(page.getByTestId('pairing-unmatched-list')).toContainText('未配对文案：无')
  await assertDefaultModel(page)
  await scriptPairingScreenshot(page, '01-empty-board.png')
}

async function assertDefaultModel(page: Page): Promise<void> {
  const select = page.getByTestId('pairing-model-select')
  await expect(select).toHaveValue('speech-a-basic')
  await expect(select.locator('option')).toHaveCount(2)
  const profile = page.getByTestId('pairing-model-profile')
  await expect(profile).toHaveAttribute('data-profile-key', 'speech-a-basic')
  await expect(profile).toHaveAttribute('data-provider', 'http')
  await expect(profile).toHaveAttribute('data-model-id', 'asr-synthetic-v1')
  await expect(page.getByTestId('model-param-language')).toHaveValue('zh')
  await expect(page.getByTestId('model-param-punctuation')).toBeChecked()
}

function videoFiles() {
  return [
    { name: VIDEO_FILES.garden, mimeType: 'video/mp4', buffer: syntheticVideo(1) },
    { name: VIDEO_FILES.meadow, mimeType: 'video/mp4', buffer: syntheticVideo(2) },
    { name: VIDEO_FILES.voice, mimeType: 'video/mp4', buffer: syntheticVideo(3) },
    { name: VIDEO_FILES.failed, mimeType: 'video/mp4', buffer: syntheticVideo(4) },
    { name: VIDEO_FILES.bad, mimeType: 'video/x-msvideo', buffer: syntheticVideo(5) },
  ]
}

export async function uploadVideosWithPartialFailure(page: Page): Promise<void> {
  let failedOnce = false
  await page.route('**/script-pairings/videos', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    const body = route.request().postDataJSON() as { fileName?: string }
    if (body.fileName === VIDEO_FILES.voice && !failedOnce) {
      failedOnce = true
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'SCRIPT_PAIRING_UPLOAD_FAILED', message: '合成瞬时故障，请重试' }),
      })
      return
    }
    return route.fallback()
  })
  await page.getByTestId('pairing-video-input').setInputFiles(videoFiles())
  await expect(page.getByTestId('pairing-notice')).toContainText('已添加 3 个文件，2 个失败')
  await expect(page.getByTestId('pairing-video-item')).toHaveCount(3)
  const failures = page.getByTestId('pairing-upload-failure')
  await expect(failures).toHaveCount(2)
  await expect(
    page.locator('[data-testid="pairing-upload-failure"][data-file-name="voice.mp4"]'),
  ).toContainText('合成瞬时故障')
  await expect(
    page.locator('[data-testid="pairing-upload-failure"][data-file-name="bad.avi"]'),
  ).toContainText('原片仅支持')
  await expect(page.getByTestId('pairing-upload-progress')).toHaveCount(0)
  for (const name of [VIDEO_FILES.garden, VIDEO_FILES.meadow, VIDEO_FILES.failed]) {
    await expect(videoCard(page, name)).toHaveAttribute('data-pairing-status', 'missing')
    await expect(videoCard(page, name).getByTestId('pairing-draft-panel')).toBeVisible()
  }
  await scriptPairingScreenshot(page, '02-partial-upload-failures.png')
  await page.getByTestId('pairing-retry-failed').click()
  await expect(page.getByTestId('pairing-notice')).toContainText('重试成功 1 个，仍有 1 个失败')
  await expect(page.getByTestId('pairing-video-item')).toHaveCount(4)
  await expect(failures).toHaveCount(1)
  await expect(failures.first()).toHaveAttribute('data-file-name', 'bad.avi')
  await page.getByTestId('pairing-dismiss-failed').click()
  await expect(page.getByTestId('pairing-upload-failures')).toHaveCount(0)
  await page.unroute('**/script-pairings/videos')
}

function scriptFiles() {
  return [
    {
      name: SCRIPT_FILES.gardenTxt,
      mimeType: 'text/plain',
      buffer: Buffer.from('花园 TXT 文案：今天天气很好。'),
    },
    {
      name: SCRIPT_FILES.gardenMd,
      mimeType: 'text/markdown',
      buffer: Buffer.from('# 花园 MD 文案\n\n今天天气很好。'),
    },
    {
      name: SCRIPT_FILES.meadowTxt,
      mimeType: 'text/plain',
      buffer: Buffer.from('草地 TXT 文案：风吹过草地。'),
    },
    {
      name: SCRIPT_FILES.extraMd,
      mimeType: 'text/markdown',
      buffer: Buffer.from('# 附加文案\n\n尚未配对。'),
    },
  ]
}

export async function uploadScriptsAndAssertAmbiguity(page: Page): Promise<void> {
  await page.getByTestId('pairing-script-input').setInputFiles(scriptFiles())
  await expect(page.getByTestId('pairing-notice')).toContainText('已添加 4 个文件。')
  await expect(scriptItem(page, SCRIPT_FILES.gardenMd)).toHaveAttribute('data-format', 'md')
  await expect(scriptItem(page, SCRIPT_FILES.gardenTxt)).toHaveAttribute('data-format', 'txt')
  await expect(scriptItem(page, SCRIPT_FILES.extraMd)).toHaveAttribute('data-unmatched', 'true')
  await expect(page.getByTestId('pairing-unmatched-list')).toHaveAttribute('data-count', '3')
  await expect(page.getByTestId('pairing-unmatched-list')).toContainText(
    '未配对文案：garden.txt、garden.md、extra.md',
  )
  const garden = videoCard(page, VIDEO_FILES.garden)
  await expect(garden).toHaveAttribute('data-pairing-status', 'ambiguous')
  await expect(garden).toHaveAttribute('data-choice', 'auto')
  await expect(garden.getByTestId('pairing-candidates')).toHaveAttribute('data-count', '2')
  await expect(garden.getByTestId('pairing-status')).toContainText('同名多份待选择：garden.txt、garden.md')
  await expect(garden.getByTestId('pairing-ambiguous-note')).toBeVisible()
  await expect(garden.getByTestId('pairing-draft-panel')).toHaveCount(0)
  const meadow = videoCard(page, VIDEO_FILES.meadow)
  await expect(meadow).toHaveAttribute('data-pairing-status', 'auto_matched')
  await expect(meadow.getByTestId('pairing-paired-script')).toHaveAttribute('data-format', 'txt')
  await expect(meadow.getByTestId('pairing-paired-script')).toContainText('草地 TXT 文案')
  await expect(videoCard(page, VIDEO_FILES.voice)).toHaveAttribute('data-pairing-status', 'missing')
  await scriptPairingScreenshot(page, '03-ambiguous-pending-choice.png')
}

async function chooseGardenScripts(page: Page): Promise<string> {
  const mdId = await scriptItem(page, SCRIPT_FILES.gardenMd).getAttribute('data-script-id')
  const txtId = await scriptItem(page, SCRIPT_FILES.gardenTxt).getAttribute('data-script-id')
  assert.ok(mdId && txtId)
  const garden = videoCard(page, VIDEO_FILES.garden)
  const select = garden.getByTestId('pairing-choice-select')
  const extraId = await scriptItem(page, SCRIPT_FILES.extraMd).getAttribute('data-script-id')
  assert.ok(extraId)
  await select.selectOption('script:' + extraId)
  await expect(garden.getByTestId('pairing-status')).toContainText('已选择：extra.md')
  await page.reload()
  await expect(select).toHaveValue('script:' + extraId)
  await expect(garden.getByTestId('pairing-paired-script')).toHaveAttribute('data-script-id', extraId)
  await scriptPairingScreenshot(page, '03a-manual-project-script.png')
  await select.selectOption('script:' + mdId)
  await expect(page.getByTestId('pairing-notice')).toContainText('已更新文案选择')
  await expect(garden).toHaveAttribute('data-pairing-status', 'selected')
  await expect(garden).toHaveAttribute('data-choice', 'script')
  await expect(garden).toHaveAttribute('data-script-id', mdId)
  await expect(garden.getByTestId('pairing-status')).toContainText('已选择：garden.md')
  await expect(garden.getByTestId('pairing-paired-script')).toHaveAttribute('data-format', 'md')
  await expect(garden.getByTestId('pairing-paired-script')).toContainText('# 花园 MD 文案')
  await select.selectOption(`script:${txtId}`)
  await expect(garden).toHaveAttribute('data-script-id', txtId)
  await expect(garden.getByTestId('pairing-paired-script')).toHaveAttribute('data-format', 'txt')
  await expect(garden.getByTestId('pairing-paired-script')).toContainText('花园 TXT 文案')
  await select.selectOption(`script:${mdId}`)
  await expect(garden).toHaveAttribute('data-script-id', mdId)
  await expect(garden.getByTestId('pairing-paired-script')).toContainText('今天天气很好。')
  return mdId
}

async function toggleMeadowNone(page: Page): Promise<void> {
  const meadow = videoCard(page, VIDEO_FILES.meadow)
  const select = meadow.getByTestId('pairing-choice-select')
  await select.selectOption('none')
  await expect(meadow).toHaveAttribute('data-pairing-status', 'none')
  await expect(meadow).toHaveAttribute('data-choice', 'none')
  await expect(meadow.getByTestId('pairing-status')).toContainText('不使用文案')
  await expect(meadow.getByTestId('pairing-draft-panel')).toBeVisible()
  await expect(page.getByTestId('pairing-unmatched-list')).toHaveAttribute('data-count', '3')
  await expect(page.getByTestId('pairing-unmatched-list')).toContainText('meadow.txt')
  await select.selectOption('auto')
  await expect(meadow).toHaveAttribute('data-pairing-status', 'auto_matched')
  await expect(meadow.getByTestId('pairing-draft-panel')).toHaveCount(0)
  await expect(page.getByTestId('pairing-unmatched-list')).toHaveAttribute('data-count', '2')
}

export async function chooseScriptsAndRename(page: Page): Promise<void> {
  const mdId = await chooseGardenScripts(page)
  await expect(page.getByTestId('pairing-unmatched-list')).toHaveAttribute('data-count', '2')
  await expect(page.getByTestId('pairing-unmatched-list')).toContainText('未配对文案：garden.txt、extra.md')
  await toggleMeadowNone(page)
  const extra = scriptItem(page, SCRIPT_FILES.extraMd)
  const voice = videoCard(page, VIDEO_FILES.voice)
  await extra.getByTestId('pairing-rename-input').fill('voice.md')
  await extra.getByTestId('pairing-rename-save').click()
  await expect(page.getByTestId('pairing-notice')).toContainText('文案已改名并重新配对')
  await expect(scriptItem(page, 'voice.md')).toBeVisible()
  await expect(page.getByTestId('pairing-unmatched-list')).toHaveAttribute('data-count', '1')
  await expect(page.getByTestId('pairing-unmatched-list')).toContainText('未配对文案：garden.txt')
  await expect(voice).toHaveAttribute('data-pairing-status', 'auto_matched')
  await expect(voice.getByTestId('pairing-draft-panel')).toHaveCount(0)
  const renamed = scriptItem(page, 'voice.md')
  await renamed.getByTestId('pairing-rename-input').fill(SCRIPT_FILES.gardenMd)
  await renamed.getByTestId('pairing-rename-save').click()
  await expect(page.getByTestId('pairing-error')).toContainText('同名文案已存在，不会静默覆盖。')
  await expect(page.getByTestId('pairing-error')).toContainText('SCRIPT_PAIRING_SCRIPT_DUPLICATE')
  await expect(scriptItem(page, 'voice.md')).toBeVisible()
  await renamed.getByTestId('pairing-rename-input').fill(SCRIPT_FILES.extraMd)
  await renamed.getByTestId('pairing-rename-save').click()
  await expect(page.getByTestId('pairing-error')).toHaveCount(0)
  await expect(scriptItem(page, SCRIPT_FILES.extraMd)).toHaveAttribute('data-unmatched', 'true')
  await expect(page.getByTestId('pairing-unmatched-list')).toHaveAttribute('data-count', '2')
  await expect(page.getByTestId('pairing-unmatched-list')).toContainText('未配对文案：garden.txt、extra.md')
  await expect(voice).toHaveAttribute('data-pairing-status', 'missing')
  await expect(voice.getByTestId('pairing-draft-panel')).toBeVisible()
  await expect(videoCard(page, VIDEO_FILES.garden)).toHaveAttribute('data-script-id', mdId)
}

export async function saveManuscriptAndChooseModel(page: Page): Promise<void> {
  const voice = videoCard(page, VIDEO_FILES.voice)
  await voice.getByTestId('pairing-manuscript-input').fill(MANUSCRIPT_VOICE)
  await voice.getByTestId('pairing-save-manuscript').click()
  await expect(page.getByTestId('pairing-notice')).toContainText('已保存手稿')
  await expect(voice).toHaveAttribute('data-manuscript', 'true')
  await expect(voice.getByTestId('pairing-manuscript-preview')).toContainText(MANUSCRIPT_VOICE)
  await expect(voice.getByTestId('pairing-manuscript-input')).toHaveValue(MANUSCRIPT_VOICE)
  const select = page.getByTestId('pairing-model-select')
  await select.selectOption('speech-b-alt')
  await expect(page.getByTestId('pairing-model-profile')).toHaveAttribute('data-profile-key', 'speech-b-alt')
  await expect(page.getByTestId('pairing-model-profile')).toHaveAttribute(
    'data-model-id',
    'asr-synthetic-alt',
  )
  await expect(page.getByTestId('model-param-language')).toHaveValue('en')
  await expect(page.getByTestId('model-param-punctuation')).toHaveCount(0)
  await select.selectOption('speech-a-basic')
  await expect(page.getByTestId('model-param-language')).toHaveValue('zh')
  const punctuation = page.getByTestId('model-param-punctuation')
  await expect(punctuation).toBeChecked()
  await punctuation.uncheck()
  await expect(punctuation).not.toBeChecked()
  await punctuation.check()
  await expect(punctuation).toBeChecked()
  await scriptPairingScreenshot(page, '04-manuscript-model-ready.png')
}

export async function assertBoardBeforeDraft(services: ScriptPairingWebServices): Promise<void> {
  const board = await readPairingBoard(services)
  assert.equal(board.videos.length, 4)
  assert.equal(board.scripts.length, 4)
  assert.deepEqual(
    board.unmatchedScripts.map((item) => item.fileName),
    ['garden.txt', 'extra.md'],
  )
  const voice = board.videos.find((item) => item.fileName === VIDEO_FILES.voice)
  assert.equal(voice?.manuscript, MANUSCRIPT_VOICE)
  assert.equal(voice?.pairing.status, 'missing')
}
