import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { createSnapshotOne, openAnimation } from './support/cy-003-animation-flow.mts'
import { startAnimationWebServices } from './support/animation-web-services.mts'
import { readExternalState, startEditorWebServices } from './support/editor-web-services.mts'
import {
  fillRevisionOneDraft,
  initializeRevisionZero,
  openEditor,
  waitReadyPreview,
} from './support/cy-001-editor-flow.mts'

function requestCounts(page: Page) {
  const counts = { preview: 0, editorRevision: 0, soundRevision: 0, soundExport: 0 }
  page.on('request', (request) => {
    if (request.method() !== 'POST') return
    const path = new URL(request.url()).pathname
    if (/\/assets\/[^/]+\/versions\/[^/]+\/preview$/u.test(path)) counts.preview += 1
    if (path.endsWith('/editor/revisions')) counts.editorRevision += 1
    if (path.endsWith('/editor/sound/revisions')) counts.soundRevision += 1
    if (/\/editor\/sound\/revisions\/[^/]+\/exports$/u.test(path)) counts.soundExport += 1
  })
  return counts
}

async function doubleClick(locator: ReturnType<Page['getByTestId']>) {
  await locator.evaluate((node) => {
    const button = node as HTMLButtonElement
    button.click()
    button.click()
  })
}

test('CY 剪辑页写操作保持单飞，双击不重复创建预览、修订或音效导出', async ({ page }) => {
  const services = await startEditorWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(
      page,
      services.webBase,
      blocked,
      [services.platform.url, services.simulator.url].map((url) => new URL(url).origin),
    )
    await openEditor(page, services)
    await initializeRevisionZero(page)
    await waitReadyPreview(page)

    const counts = requestCounts(page)
    await doubleClick(page.getByTestId('editor-preview-ensure'))
    await page.waitForTimeout(300)
    expect(counts.preview).toBe(1)
    await expect(page.getByTestId('editor-preview-status')).toHaveAttribute('data-state', 'ready')
    await expect(page.getByTestId('editor-preview-error')).toHaveCount(0)

    await fillRevisionOneDraft(page, services)
    await doubleClick(page.getByTestId('editor-save'))
    await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1')
    await page.waitForTimeout(300)
    expect(counts.editorRevision).toBe(1)
    await expect(page.getByTestId('editor-error')).toHaveCount(0)
    expect((await readExternalState(services)).revisions).toHaveLength(2)

    const soundSave = page.getByTestId('editor-sound-save')
    await expect(soundSave).toBeEnabled({ timeout: 15000 })
    await doubleClick(soundSave)
    await expect(page.getByTestId('editor-sound-notice')).toContainText('已保存音效修订')
    await page.waitForTimeout(300)
    expect(counts.soundRevision).toBe(1)
    await expect(page.getByTestId('editor-sound-error')).toHaveCount(0)
    await expect(page.getByTestId('editor-sound-revision-item')).toHaveCount(1)

    await page.route('**/editor/sound/revisions/*/exports', (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      return route.fulfill({
        status: 503,
        json: { code: 'SYNTHETIC_EXPORT_STOP', message: '合成导出中断' },
      })
    })
    const exportButton = page.getByTestId('editor-sound-export')
    await expect(exportButton).toBeEnabled({ timeout: 15000 })
    await doubleClick(exportButton)
    await expect(page.getByTestId('editor-sound-error')).toContainText('合成导出中断')
    await page.waitForTimeout(300)
    expect(counts.soundExport).toBe(1)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function verifyStaleRevisionIgnored(page: Page) {
  let releaseRead: () => void = () => {}
  let markPending: () => void = () => {}
  const pending = new Promise<void>((resolve) => {
    markPending = resolve
  })
  const gate = new Promise<void>((resolve) => {
    releaseRead = resolve
  })
  await page.route('**/editor/revisions/1', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    markPending()
    await gate
    return route.continue()
  })
  const staleResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname.endsWith('/editor/revisions/1'),
  )
  await page.evaluate(() => {
    const history = document.querySelector<HTMLButtonElement>(
      '[data-testid="editor-history-select"][data-revision="1"]',
    )
    const latest = document.querySelector<HTMLButtonElement>('[data-testid="editor-view-latest"]')
    history?.click()
    latest?.click()
  })
  await pending
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '2')
  releaseRead()
  await staleResponse
  await page.waitForTimeout(200)
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('editor-save')).toBeEnabled()
}

test('CY 剪辑页迟到修订回执不覆盖最新版，切换版本不残留旧授权错误', async ({ page }) => {
  const services = await startEditorWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(
      page,
      services.webBase,
      blocked,
      [services.platform.url, services.simulator.url].map((url) => new URL(url).origin),
    )
    await openEditor(page, services)
    await initializeRevisionZero(page)
    await waitReadyPreview(page)

    await page.route('**/read-grants', (route) =>
      route.fulfill({
        status: 503,
        json: { code: 'SYNTHETIC_GRANT_FAILURE', message: '合成素材授权暂不可用' },
      }),
    )
    await fillRevisionOneDraft(page, services)
    await page.getByTestId('editor-save').click()
    await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1')
    await expect(page.getByTestId('editor-preview-grant-error')).toContainText('合成素材授权暂不可用')

    await page.locator('[data-testid="editor-history-select"][data-revision="0"]').click()
    await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0')
    await expect(page.getByTestId('editor-preview-grant-error')).toHaveCount(0)

    await page.unroute('**/read-grants')
    await page.locator('[data-testid="editor-history-select"][data-revision="1"]').click()
    await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '1')
    await expect(page.getByTestId('editor-preview-replacement-image')).toBeVisible({ timeout: 15000 })

    const subtitle = page.getByTestId('editor-draft-subtitle-text').first()
    await subtitle.fill('修订二：最新版草稿')
    await page.getByTestId('editor-save').click()
    await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '2')
    await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '2')

    await page.locator('[data-testid="editor-history-select"][data-revision="0"]').click()
    await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0')

    await verifyStaleRevisionIgnored(page)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('CY 动画刷新换选快照时，详情失败不沿用上一快照内容', async ({ page }) => {
  const services = await startAnimationWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [new URL(services.platform.url).origin])
    await openAnimation(page, services)
    await createSnapshotOne(page, services)
    const firstId = (await page.getByTestId('animation-snapshot-item').getAttribute('data-snapshot-id')) ?? ''

    await page.getByTestId('animation-frames').fill('4')
    await page.getByTestId('animation-create-snapshot').click()
    await expect(page.getByTestId('animation-snapshot-count')).toHaveText('2 个快照')
    await expect(page.getByTestId('animation-snapshot-item')).toHaveCount(2)
    const active = page.locator('[data-testid="animation-snapshot-item"][data-active="true"]')
    const secondId = (await active.getAttribute('data-snapshot-id')) ?? ''
    expect(secondId).not.toBe('')
    expect(secondId).not.toBe(firstId)

    await page.locator(`[data-testid="animation-snapshot-item"][data-snapshot-id="${firstId}"]`).click()
    await expect(page.getByTestId('animation-snapshot-detail')).toHaveAttribute('data-snapshot-id', firstId)

    await page.route('**/animations/snapshots', async (route) => {
      if (route.request().method() !== 'GET') return route.continue()
      const response = await route.fetch()
      const body = (await response.json()) as Record<string, unknown> & {
        snapshots: Record<string, unknown>[]
      }
      await route.fulfill({
        response,
        json: {
          ...body,
          snapshots: body.snapshots.filter((entry) => entry.snapshotId === secondId),
        },
      })
    })
    await page.route(`**/animations/snapshots/${secondId}`, (route) =>
      route.fulfill({
        status: 503,
        json: { code: 'SYNTHETIC_DETAIL_FAILURE', message: '合成快照详情暂不可用' },
      }),
    )

    await page.getByTestId('animation-refresh').click()
    await expect(page.getByTestId('animation-error')).toContainText('合成快照详情暂不可用')
    await expect(active).toHaveAttribute('data-snapshot-id', secondId)
    await expect(page.getByTestId('animation-snapshot-detail')).toHaveCount(0)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
