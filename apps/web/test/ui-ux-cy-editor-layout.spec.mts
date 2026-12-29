import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { readExternalState, startEditorWebServices } from './support/editor-web-services.mts'
import {
  fillRevisionOneDraft,
  initializeRevisionZero,
  openEditor,
  saveRevisionOne,
  waitReadyPreview,
} from './support/cy-001-editor-flow.mts'

async function capture(page: Page, state: 'history' | 'load-error' | 'sound') {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
      if (state === 'sound') {
        await page.getByTestId('editor-sound-panel').evaluate((el) => el.scrollIntoView())
        await expect(page.getByTestId('editor-sound-profile')).toBeInViewport()
        await expect(page.getByTestId('editor-sound-music')).toBeInViewport()
      } else {
        await page.evaluate(() => window.scrollTo(0, 0))
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      if (state === 'history') {
        const stage = await page.getByTestId('editor-preview-stage').boundingBox()
        const panel = await page.getByRole('region', { name: '剪辑参数与修订' }).boundingBox()
        if (!stage || !panel) throw new Error('缺少预览或修订参数')
        if (width === 1440) expect(panel.x).toBeGreaterThanOrEqual(stage.x + stage.width)
        else expect(panel.y).toBeGreaterThanOrEqual(stage.y + stage.height)
        await expect(page.getByTestId('editor-preview-stage')).toBeInViewport()
        await expect(page.getByRole('button', { name: '播放工程预览' })).toBeInViewport()
        await expect(page.getByRole('link', { name: '音效与配乐' })).toBeInViewport()
      }
      if (process.env.CY_CAPTURE) {
        await page.screenshot({
          path: `../../.cache/ux-cy-editor/${process.env.CY_CAPTURE}/${state}-${width}-${colorScheme}.png`,
          animations: 'disabled',
        })
      }
    }
  }
}

async function checkPanels(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 })
  const navigation = page.getByRole('button', { name: '项目导航' })
  const menu = page.getByRole('navigation', { name: '项目导航' })
  await navigation.press('Enter')
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(navigation).toBeFocused()

  const inspection = page.getByText(/片段计划与音轨核对 ·/u)
  await inspection.press('Enter')
  await expect(page.getByTestId('editor-audio-track')).toBeVisible()
  await inspection.press('Enter')
  await expect(page.getByTestId('editor-audio-track')).toBeHidden()
  await page.getByRole('link', { name: '音效与配乐' }).press('Enter')
  await expect(page.getByTestId('editor-sound-panel')).toBeFocused()
  await expect(page.getByTestId('editor-sound-profile')).toBeInViewport()
}

async function recoverEditor(page: Page, projectId: string) {
  await page.route(
    `**/api/**/projects/${projectId}/editor`,
    (route) => route.fulfill({ status: 503, json: {} }),
    { times: 1 },
  )
  await page.reload()
  await expect(page.getByTestId('editor-load-error')).toBeVisible()
  await expect(page.getByTestId('editor-save')).toHaveCount(0)
  await capture(page, 'load-error')
  await page.reload()
  await waitReadyPreview(page)
  await expect(page.getByTestId('editor-load-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-preview-replacement-image')).toBeVisible()
}

test('CY-001 加载恢复后切换修订、宽度和面板保留草稿，只读取一次旧修订', async ({ page }) => {
  const s = await startEditorWebServices()
  try {
    const blocked: string[] = []
    const origins = [s.platform.url, s.simulator.url].map((url) => new URL(url).origin)
    await blockExternal(page, s.webBase, blocked, origins)
    await openEditor(page, s)
    await initializeRevisionZero(page)
    await waitReadyPreview(page)
    await fillRevisionOneDraft(page, s)
    await saveRevisionOne(page)
    await recoverEditor(page, s.projectId)
    const thumbnail = page.getByRole('button', { name: '插入 首秒替换图' }).locator('img')
    await expect(thumbnail).toBeVisible()
    const saved = await readExternalState(s)
    const requests: string[] = []
    const project = `/api/workbench/workspaces/${s.workspaceId}/workbenches/cy/projects/${s.projectId}`
    const revisionRead = `GET ${project}/editor/revisions/0`
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (path.startsWith('/api/')) requests.push(request.method() + ' ' + path)
    })
    const draft = page.getByTestId('editor-draft-subtitle-text').first()
    const text = '未提交的长字幕'.repeat(25)
    await draft.fill(text)
    await checkPanels(page)
    await capture(page, 'sound')
    await page.getByRole('button', { name: '折叠剪辑参数与修订' }).press('Enter')
    await expect(draft).toBeHidden()
    await page.getByRole('button', { name: '展开剪辑参数与修订' }).press('Enter')
    await expect(draft).toHaveValue(text)
    expect(requests).toEqual([])
    await page.locator('[data-testid="editor-history-select"][data-revision="0"]').press('Enter')
    const revision = page.getByTestId('editor-preview-revision')
    await expect(revision).toHaveAttribute('data-revision', '0')
    await capture(page, 'history')
    expect(requests).toEqual([revisionRead])
    await page.getByTestId('editor-view-latest').press('Enter')
    await expect(revision).toHaveAttribute('data-revision', '1')
    await expect(draft).toHaveValue(text)
    await expect(page.getByTestId('editor-preview-replacement-image')).toBeVisible()
    // 切回最新后，工程素材重新挂载，缩略图进入视口才申请读取授权。
    await page.getByRole('button', { name: '插入 首秒替换图' }).scrollIntoViewIfNeeded()
    await expect(thumbnail).toBeVisible()
    expect(await readExternalState(s)).toEqual(saved)
    expect(requests).toEqual([
      revisionRead,
      `POST ${project}/assets/${s.imageAssetId}/versions/${s.imageVersionId}/read-grants`,
    ])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
