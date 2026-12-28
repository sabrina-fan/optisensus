import { inviteMember, acceptInvitation, createSessionAccount } from './support/permissions-web-api.mts'
import { readFile } from 'node:fs/promises'
import { expect, test as base, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startEditorWebServices, type EditorWebServices } from './support/editor-web-services.mts'
import {
  openEditor,
  initializeRevisionZero,
  fillRevisionOneDraft,
  saveRevisionOne,
} from './support/cy-001-editor-flow.mts'

async function downloadProject(page: Page, revision: number) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '下载工程 JSON' }).click(),
  ])
  expect(file.suggestedFilename().endsWith('r' + revision + '.json')).toBe(true)
  const raw = await readFile(await file.path(), 'utf8')
  expect(raw).not.toMatch(/https?:|file:|\/Users\/|preview|token|cookie|renderLog/iu)
  return JSON.parse(raw) as unknown
}

const old = '[data-testid="editor-history-select"][data-revision="0"]'
const copy = (page: Page) => page.getByRole('button', { name: '基于此版编辑', exact: true })

const test = base.extend<{ editor: EditorWebServices }>({
  editor: [
    async ({ page }, use) => {
      const services = await startEditorWebServices()
      try {
        const blocked: string[] = []
        const origins = [new URL(services.platform.url).origin, new URL(services.simulator.url).origin]
        await blockExternal(page, services.webBase, blocked, origins)
        await openEditor(page, services)
        await initializeRevisionZero(page)
        await fillRevisionOneDraft(page, services)
        await saveRevisionOne(page)
        await use(services)
        expect(blocked).toEqual([])
      } finally {
        await services.close()
      }
    },
    { auto: true },
  ],
})

test('CY-016 旧版回看与编辑副本分开，放弃返回未保存草稿', async ({ page }) => {
  const first = page.getByTestId('editor-draft-subtitle-text').first()
  await first.fill('保留这份未保存草稿')
  await page.locator(old).click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0')
  await expect(first).toHaveValue('保留这份未保存草稿')
  await expect(copy(page)).toBeVisible()
  await copy(page).click()
  await expect(first).toHaveValue('初版字幕：保留原音轨')
  await expect(page.getByTestId('editor-draft-counts')).toHaveText('0 处替换 · 1 条字幕')
  await page.getByRole('button', { name: '放弃副本，返回原草稿' }).click()
  await expect(first).toHaveValue('保留这份未保存草稿')
})

async function saveCopy(page: Page) {
  const first = page.getByTestId('editor-draft-subtitle-text').first()
  await page.setViewportSize({ width: 390, height: 844 })
  await first.fill('修订一的未保存修改')
  await page.locator(old).click()
  await expect(copy(page)).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: test.info().outputPath('review.png') })
  await copy(page).click()
  await expect(first).toHaveValue('初版字幕：保留原音轨')
  await first.fill('副本另存的字幕')
  const panel = page.getByTestId('editor-draft-panel')
  await expect(panel).toContainText('正在编辑修订 0 的副本')
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
    .toBeLessThanOrEqual(0)
  await page.getByTestId('editor-save').scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('copy.png') })
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '2')
  expect(await downloadProject(page, 2)).toMatchObject({
    snapshot: { replacements: [], subtitles: [{ text: '副本另存的字幕' }] },
  })
  await expect(first).toHaveValue('修订一的未保存修改')
  await page.getByRole('button', { name: '放弃原草稿，载入最新修订' }).click()
  await expect(first).toHaveValue('副本另存的字幕')
}

async function checkHistory(page: Page) {
  await page.reload()
  await expect(page.getByTestId('editor-history-count')).toHaveText('3 个修订')
  await page.locator('[data-testid="editor-history-select"][data-revision="1"]').click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '1')
  expect(await downloadProject(page, 1)).toMatchObject({
    snapshot: {
      replacements: [{ fromFrame: 0, toFrame: 30 }],
      subtitles: [{ text: '修订一：首秒替换字幕' }, { text: '修订一：后段保留原音轨' }],
    },
  })
  await copy(page).click()
  await expect(page.getByTestId('editor-draft-counts')).toHaveText('1 处替换 · 2 条字幕')
  await page.getByRole('button', { name: '放弃副本，返回原草稿' }).click()
  await page.locator(old).click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0')
  expect(await downloadProject(page, 0)).toMatchObject({
    snapshot: { replacements: [], subtitles: [{ text: '初版字幕：保留原音轨' }] },
  })
}

test('CY-016 窄屏基于修订 0 另存 2，原草稿可取回，三版独立导出', async ({ page }) => {
  await saveCopy(page)
  await checkHistory(page)
})

async function staleCopy(page: Page) {
  const peer = await page.context().newPage()
  try {
    await page.locator(old).click()
    await copy(page).click()
    const first = page.getByTestId('editor-draft-subtitle-text').first()
    await first.fill('副本冲突仍保留')
    await peer.goto(page.url())
    await peer.getByTestId('editor-draft-subtitle-text').first().fill('其他窗口已保存')
    await peer.getByTestId('editor-save').click()
    await expect(peer.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '2')
    const post = page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().endsWith('/editor/revisions'),
    )
    await page.getByTestId('editor-save').click()
    expect((await post).status()).toBe(409)
    await expect(page.getByTestId('editor-conflict')).toBeVisible()
    await expect(first).toHaveValue('副本冲突仍保留')
    await page.getByRole('button', { name: '放弃副本，返回原草稿' }).click()
    await expect(first).toHaveValue('修订一：首秒替换字幕')
    await page.getByTestId('editor-reload').click()
    await expect(first).toHaveValue('其他窗口已保存')
    await expect(page.getByTestId('editor-history-count')).toHaveText('3 个修订')
  } finally {
    await peer.close()
  }
}

async function readOnly(page: Page, s: EditorWebServices) {
  const viewer = await createSessionAccount(s.apiBase, 'editor-viewer@example.test', '只读成员')
  const invitation = await inviteMember(s.apiBase, s.cookie, s.workspaceId, viewer.email, 'viewer')
  await acceptInvitation(s.apiBase, viewer.cookie, invitation)
  const ctx = page.context()
  await ctx.clearCookies()
  const split = viewer.cookie.indexOf('=')
  await ctx.addCookies([
    { url: s.webBase, name: viewer.cookie.slice(0, split), value: viewer.cookie.slice(split + 1) },
  ])
  await page.reload()
  await expect(page.getByTestId('editor-workspace')).toHaveAttribute('data-can-write', 'false')
  await page.locator(old).click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0')
  await expect(copy(page)).toHaveCount(0)
  await expect(page.getByTestId('editor-save')).toHaveCount(0)
  const path =
    '/api/workbench/workspaces/' +
    s.workspaceId +
    '/workbenches/cy/projects/' +
    s.projectId +
    '/editor/revisions'
  const denied = await page.request.post(new URL(path, page.url()).href, {
    data: { expectedRevision: 2, replacements: [], subtitles: [] },
  })
  expect(denied.status()).toBe(403)
}

test('CY-016 副本保存碰到更新拒绝覆盖，回看只读不提供编辑入口', async ({ page, editor }) => {
  await staleCopy(page)
  await readOnly(page, editor)
})
