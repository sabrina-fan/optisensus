import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  chromiumPathForTests,
  editRevisionScreenshot,
  startEditRevisionWebServices,
  type EditRevisionWebServices,
} from './support/cy-007-edit-revision-web-services.mts'

async function loginAndOpen(page: Page, services: EditRevisionWebServices): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  const query = new URLSearchParams({ workspaceId: services.workspaceId, editId: services.editId })
  await page.goto(`${services.webBase}/workbench/cy/projects/${services.projectId}/revisions?${query}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page.getByTestId('rev-workspace')).toBeVisible({ timeout: 30000 })
  await expect(page.getByTestId('rev-loading')).toHaveCount(0, { timeout: 30000 })
  await expect(page.getByTestId('rev-frame-job-item')).toHaveCount(1)
  await expect(page.getByTestId('rev-active-target')).toContainText('R1')
  await editRevisionScreenshot(page, '01-revisions-initial.png')
}

async function runAnnotationFlow(page: Page): Promise<void> {
  // Attach pre-seeded completed FRAME-03 job (marked historical).
  await page.getByTestId('rev-attach-frame-job').first().click()
  await expect(page.getByTestId('rev-draft-chip')).toHaveCount(1)
  await expect(page.getByTestId('rev-annotation-input')).toHaveValue(
    /\[cy-frame seq=1 seconds=0\.042 version=video-hist-v1\]/u,
  )

  const input = page.getByTestId('rev-annotation-input')
  await input.fill('开场  说明\n\n对比 ' + (await input.inputValue()) + ' 和')

  // Capture a frame on the active video player.
  const video = page.getByTestId('rev-player-video')
  await expect(video).toBeVisible()
  await expect
    .poll(() => video.evaluate((node) => (node as HTMLVideoElement).readyState), { timeout: 60000 })
    .toBeGreaterThanOrEqual(2)
  const videoDims = await video.evaluate((node) => {
    const el = node as HTMLVideoElement
    return { width: el.videoWidth, height: el.videoHeight }
  })
  await page.getByTestId('rev-capture-button').click()
  await expect(page.getByTestId('rev-draft-chip')).toHaveCount(2, { timeout: 30000 })

  // Verify draft restored after reload.
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('rev-loading')).toHaveCount(0, { timeout: 30000 })
  await expect(page.getByTestId('rev-draft-chip')).toHaveCount(2)
  await editRevisionScreenshot(page, '02-draft-restored-two-attachments.png')

  // Save annotation -> remove first historical attachment -> zero residual marker!
  await page.getByTestId('rev-save-annotation-button').click()
  await expect(page.getByTestId('rev-saved-annotation')).toHaveCount(1, { timeout: 20000 })
  await page.getByTestId('rev-remove-saved-attachment').first().click()
  await expect(page.getByTestId('rev-saved-attachment')).toHaveCount(1, { timeout: 20000 })
  await expect(page.getByTestId('rev-saved-attachment')).toHaveAttribute(
    'data-width',
    String(videoDims.width),
  )
  await expect(page.getByTestId('rev-saved-attachment')).toHaveAttribute(
    'data-height',
    String(videoDims.height),
  )
  await expect(page.getByTestId('rev-saved-annotation-body')).not.toContainText('video-hist-v1')
  await expect(page.getByTestId('rev-saved-annotation-body')).not.toContainText('seq=2')
  await expect(page.getByTestId('rev-saved-annotation').first()).not.toContainText('历史定位')
  const saved = page.getByTestId('rev-saved-annotation-body')
  assert.match((await saved.textContent()) ?? '', /^开场  说明\n\n对比 和 \[cy-frame seq=1 /u)
  assert.match(await saved.innerText(), /^开场  说明\n\n对比 和 \[cy-frame seq=1 /u)
  await saved.evaluate((node) => node.scrollIntoView({ block: 'center' }))
  await page.screenshot({ path: '../../.cache/qa-regression/cy-007-markers.png' })
  await editRevisionScreenshot(page, '03-annotation-removed-clean.png')
}

async function runPatchAndUndoFlow(page: Page, services: EditRevisionWebServices): Promise<void> {
  // Shell injection prompt rejected.
  await page.getByTestId('rev-patch-prompt-input').fill('执行 bash -c "rm -rf /"')
  await page.getByTestId('rev-generate-patch-button').click()
  await expect(page.getByTestId('rev-error')).toContainText('EDIT_REVISION_SHELL_FORBIDDEN', {
    timeout: 20000,
  })
  await expect(page.getByTestId('rev-patch-card')).toHaveCount(0)

  // Generate valid structured patch -> preview -> approve & apply R2.
  await page.getByTestId('rev-patch-prompt-input').fill('根据批注优化标题并缩短至 4 帧')
  const [response] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith('/patches/generate'),
    ),
    page.getByTestId('rev-generate-patch-button').click(),
  ])
  if (!response.ok()) {
    const code = (await response.text()).match(/"(?:code|errorCode)"\s*:\s*"([A-Z0-9_]+)"/u)?.[1]
    assert.fail('提交改片失败 ' + response.status() + ' ' + (code ?? 'UNKNOWN'))
  }
  await expect(page.getByTestId('rev-patch-card')).toHaveCount(1, { timeout: 30000 })
  await expect(page.getByTestId('rev-patch-diff')).toContainText('批注修订二版')
  await editRevisionScreenshot(page, '04-patch-preview-diff.png')

  await page.getByTestId('rev-patch-apply-button').click()
  await expect(page.getByTestId('rev-revision-item')).toHaveCount(2, { timeout: 30000 })
  await expect(page.getByTestId('rev-active-target')).toContainText('R2')
  await expect(page.getByTestId('rev-template-resolved')).toContainText('@v2')
  await expect(page.getByTestId('rev-approval-item').first()).toHaveAttribute('data-status', 'invalidated')
  await editRevisionScreenshot(page, '05-patch-applied-r2.png')

  // Conflict prompt when attaching against stale R1 -> pick switch_to_current!
  await page.getByTestId('rev-target-revision-select').selectOption('1:3')
  await page.getByTestId('rev-attach-frame-job').first().click()
  await page.getByTestId('rev-save-annotation-button').click()
  await expect(page.getByTestId('rev-conflict-dialog')).toBeVisible({ timeout: 20000 })
  await editRevisionScreenshot(page, '06-version-conflict-dialog.png')
  await page.getByTestId('rev-conflict-switch-current').click()
  await expect(page.getByTestId('rev-saved-annotation')).toHaveCount(2, { timeout: 20000 })

  // Round 2: upload replacement PNG asset -> generate patch -> apply R3.
  await page.getByTestId('rev-replace-upload').setInputFiles(services.replacementPngPath)
  await expect(page.getByTestId('rev-notice')).toContainText('已上传替换素材', { timeout: 30000 })
  await page.getByTestId('rev-patch-prompt-input').fill('第二轮替换上传的素材')
  await page.getByTestId('rev-generate-patch-button').click()
  await expect(page.getByTestId('rev-patch-card')).toHaveCount(2, { timeout: 30000 })
  await expect(page.getByTestId('rev-patch-card').nth(1)).toContainText('@v2')
  await page.getByTestId('rev-patch-apply-button').click()
  await expect(page.getByTestId('rev-revision-item')).toHaveCount(3, { timeout: 30000 })
  await expect(page.getByTestId('rev-template-resolved')).toContainText('@v3')
  await editRevisionScreenshot(page, '07-round2-replaced-r3.png')

  // Undo R3 -> forward R4 restoring R2 while retaining old renders & approvals.
  await page.getByTestId('rev-undo-reason-input').fill('撤销第二轮替换素材')
  await page.getByTestId('rev-undo-button').click()
  await expect(page.getByTestId('rev-revision-item')).toHaveCount(4, { timeout: 30000 })
  await expect(page.getByTestId('rev-revision-item').nth(3)).toHaveAttribute('data-action', 'undo')
  await expect(page.getByTestId('rev-template-resolved')).toContainText('@v2')
  await expect(page.getByTestId('rev-historical-renders').first()).toContainText('final')

  // Final reload check: all revisions, annotations, patches & approvals recovered!
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('rev-loading')).toHaveCount(0, { timeout: 30000 })
  await expect(page.getByTestId('rev-revision-item')).toHaveCount(4)
  await expect(page.getByTestId('rev-saved-annotation')).toHaveCount(2)
  await expect(page.getByTestId('rev-patch-card')).toHaveCount(2)
  await editRevisionScreenshot(page, '08-undo-r4-reopened.png')
}

test(
  'CY-007 批注改片浏览器全流程：附图、重开恢复、移除无残留、冲突选版、Shell拒绝、补丁审批、替换素材与撤销',
  { timeout: 420000 },
  async () => {
    const services = await startEditRevisionWebServices()
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({
        headless: true,
        executablePath: chromiumPathForTests(),
        args: ['--autoplay-policy=no-user-gesture-required'],
      })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1200 } })
      const page = await context.newPage()
      const blocked: string[] = []
      await blockExternal(page, new URL(services.webBase).origin, blocked, [
        services.platformOrigin,
        new URL(services.apiBase).origin,
      ])
      try {
        await loginAndOpen(page, services)
        await runAnnotationFlow(page)
        await runPatchAndUndoFlow(page, services)
        assert.deepEqual(blocked, [])
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)
