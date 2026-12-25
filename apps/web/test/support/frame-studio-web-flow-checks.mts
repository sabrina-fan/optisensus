import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { imagePixel, assertRoleColor } from './frame-studio-web-fixtures.mts'

export type JobExpectation = {
  readonly actualPts: number
  readonly marker: string
  readonly color: 'red' | 'green' | 'blue'
  readonly attachmentsCount: number
  readonly savedSeconds?: string
  readonly frameIndex?: number
  readonly expectedVersionId?: string
}

export async function waitUntilIso(iso: string, extraMs = 150): Promise<void> {
  const delay = Date.parse(iso) - Date.now() + extraMs
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
}

export async function waitForLocatable(page: Page): Promise<void> {
  await expect(page.getByTestId('studio-readiness')).toHaveAttribute('data-state', 'locatable', {
    timeout: 25_000,
  })
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-ok', 'true', {
    timeout: 15_000,
  })
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-actual-pts', '0')
}

export async function locateAt(
  page: Page,
  seconds: string,
  expected: { readonly frameIndex: number; readonly pts: number; readonly actualPts: number },
): Promise<void> {
  await page.getByTestId('studio-point-seconds').fill(seconds)
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-ok', 'pending')
  await page.getByTestId('studio-locate').click()
  await expect(page.getByTestId('studio-frame-position')).toHaveAttribute(
    'data-frame-index',
    String(expected.frameIndex),
  )
  await expect(page.getByTestId('studio-request-point')).toHaveAttribute('data-pts', String(expected.pts))
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-ok', 'true', {
    timeout: 15_000,
  })
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute(
    'data-actual-pts',
    String(expected.actualPts),
  )
}

export async function waitForJobSucceeded(page: Page, previousJobId = ''): Promise<string> {
  const panel = page.getByTestId('studio-job-panel')
  await expect.poll(async () => (await panel.getAttribute('data-job-id')) ?? '').not.toBe(previousJobId)
  await expect.poll(async () => (await panel.getAttribute('data-job-id')) ?? '').not.toBe('')
  const jobId = await panel.getAttribute('data-job-id')
  assert.ok(jobId, '任务面板应有 jobId')
  await expect(panel).toHaveAttribute('data-status', 'succeeded', { timeout: 20_000 })
  await expect(page.getByTestId('studio-job-status')).toHaveText('已完成')
  return jobId
}

async function assertOutputVerification(
  page: Page,
  expected: JobExpectation,
  savedSeconds: string,
): Promise<void> {
  const verification = page.getByTestId('studio-output-verification')
  await expect(verification).toHaveAttribute('data-verified', 'true')
  await expect(verification).toHaveAttribute('data-format', 'jpeg')
  await expect(verification).toHaveAttribute('data-width', '1280')
  await expect(verification).toHaveAttribute('data-height', '720')
  await expect(verification).toHaveAttribute('data-saved-seconds', savedSeconds)
  await expect(verification).toHaveAttribute('data-marker', expected.marker)
  await expect(verification).toHaveAttribute('data-actual-pts', String(expected.actualPts))
  await expect(page.getByTestId('studio-output-actual')).toContainText(`PTS ${expected.actualPts}`)
}

async function assertOutputRegistration(
  page: Page,
  expected: JobExpectation,
  savedSeconds: string,
  frameIndex: number,
): Promise<void> {
  const outputPrefix = `frame-${frameIndex}_${savedSeconds.replace(/^0\./u, '')}s-`
  const registration = page.getByTestId('studio-output-registration')
  await expect(registration).toHaveAttribute('data-registered', 'true')
  await expect(registration).toContainText('image/output')
  await expect(registration).toContainText(outputPrefix)
  await expect(page.getByTestId('studio-job-attachments')).toHaveAttribute(
    'data-count',
    String(expected.attachmentsCount),
  )
}

async function assertReservationsAndEvents(page: Page): Promise<void> {
  const providerFee = page.locator('[data-testid="studio-reservation"][data-unit="provider_fee_micros"]')
  await expect(providerFee).toHaveAttribute('data-status', 'settled')
  await expect(providerFee).toHaveAttribute('data-settled-amount', '360')
  const compute = page.locator('[data-testid="studio-reservation"][data-unit="compute_ms"]')
  await expect(compute).toHaveAttribute('data-status', 'settled')
  await expect(compute).toHaveAttribute('data-settled-amount', '1200')
  await expect(page.locator('[data-testid="studio-event"][data-type="frame.output_verified"]')).toHaveCount(
    1,
    {
      timeout: 10_000,
    },
  )
  await expect(page.locator('[data-testid="studio-event"][data-type="frame.output_registered"]')).toHaveCount(
    1,
  )
  await expect(page.locator('[data-testid="studio-event"][data-type="frame.output_rejected"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="studio-event"][data-type="task.terminal"]')).toHaveCount(1)
}

async function openIssuePreview(page: Page, expected: JobExpectation): Promise<string> {
  const issue = page.getByTestId('studio-preview-issue')
  await issue.click()
  const meta = page.getByTestId('studio-preview-meta')
  await expect(meta).toHaveAttribute('data-status', '200')
  await expect(meta).toHaveAttribute('data-ttl', '2')
  await expect(meta).toHaveAttribute('data-reexecuted', 'false')
  const issueOutput = await meta.getAttribute('data-output-object-version')
  assert.ok(issueOutput, '预览链接应绑定输出对象版本')
  const metaVersion = await meta.getAttribute('data-asset-version-id')
  assert.ok(metaVersion !== null)
  if (expected.expectedVersionId !== undefined) {
    assert.equal(metaVersion, expected.expectedVersionId, '预览链接应绑定原单素材版本')
  }
  await expect(page.getByTestId('studio-preview-image')).toBeVisible()
  const pixel = await imagePixel(page.getByTestId('studio-preview-image'))
  assertRoleColor(pixel, expected.color)
  return issueOutput
}

export async function assertJobSucceeded(
  page: Page,
  expected: JobExpectation,
): Promise<{ readonly jobId: string; readonly outputObjectVersion: string; readonly fee: number }> {
  const parent = page.getByTestId('studio-job-panel')
  const savedSeconds = expected.savedSeconds ?? '0.042'
  const frameIndex = expected.frameIndex ?? 0
  const jobId = (await parent.getAttribute('data-job-id')) ?? ''
  assert.ok(jobId.length > 0)
  await expect(parent).toHaveAttribute('data-status', 'succeeded')
  await assertOutputVerification(page, expected, savedSeconds)
  await assertOutputRegistration(page, expected, savedSeconds, frameIndex)
  await assertReservationsAndEvents(page)
  const outputObjectVersion = await openIssuePreview(page, expected)
  return { jobId, outputObjectVersion, fee: 360 }
}

export async function submitAndReadJobId(page: Page, previousJobId: string): Promise<string> {
  const submit = page.getByTestId('studio-submit')
  await expect(submit).toBeEnabled()
  await submit.click()
  const panel = page.getByTestId('studio-job-panel')
  await expect
    .poll(async () => (await panel.getAttribute('data-job-id')) ?? '', { timeout: 10_000 })
    .not.toBe(previousJobId)
  await expect.poll(async () => (await panel.getAttribute('data-job-id')) ?? '').not.toBe('')
  const jobId = await panel.getAttribute('data-job-id')
  assert.ok(jobId, '提交后任务面板应有 jobId')
  return jobId
}

export async function uploadSourceViaUi(page: Page, filePath: string, fileName: string): Promise<string> {
  const fileInput = page.getByTestId('studio-source-file')
  await fileInput.setInputFiles(filePath)
  await expect(page.getByTestId('studio-selected-file')).toContainText(fileName)
  await page.getByTestId('studio-start-upload').click()
  const sourceVersion = page.getByTestId('studio-source-version')
  await expect
    .poll(async () => (await sourceVersion.getAttribute('data-version-id')) ?? '', { timeout: 30_000 })
    .not.toBe('')
  await expect(page.getByTestId('studio-upload-status')).toHaveAttribute('data-status', 'completed', {
    timeout: 30_000,
  })
  const versionId = await sourceVersion.getAttribute('data-version-id')
  assert.ok(versionId, '上传完成后应显示素材版本')
  return versionId
}
