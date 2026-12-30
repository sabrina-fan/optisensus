import { expect, test, type Page } from '@playwright/test'
import { syntheticVideo } from '../../api/test/support/jm-008-reference-http-media.mts'
import { galleryBasePath, galleryProjectBasePath } from '../lib/gallery-model.ts'
import {
  openStudio,
  startStudioWebServices,
  uploadPdf,
  type StudioWebServices,
} from './support/cy-011-book-studio-flow.mts'
import { authorized, seedClip, seedEntry, seedTemplate } from './support/gallery-web-api.mts'
import { blockExternal } from './support/identity-web-support.mts'

async function seedOptions(page: Page, s: StudioWebServices) {
  const cookie = (await page.context().cookies(s.apiBase)).map((c) => c.name + '=' + c.value).join('; ')
  const { apiBase, workspaceId, projectId } = s
  const clip = await seedClip(apiBase, cookie, workspaceId, projectId, {
    title: '旧片',
    version: 2,
    authorization: authorized('LIC-BOOK-CLIP'),
  })
  const entryId = 'LOCAL-BOOK'
  await seedEntry(apiBase, cookie, workspaceId, {
    entryKey: entryId,
    library: 'local',
    name: '纸感留白',
    family: 'LOCAL',
    note: '合成风格',
    coverSource: 'illustration',
    previewSource: null,
    authorization: authorized('LIC-BOOK'),
  })
  const template = await seedTemplate(apiBase, cookie, workspaceId, { name: '纸书方案', entryId })
  const project = galleryProjectBasePath(galleryBasePath(workspaceId), projectId)
  const task = await page.request.post(s.webBase + project + '/tasks', {
    data: {
      title: '新任务',
      templateId: template.templateId,
      templateVersion: template.version,
      items: [{ itemKey: 'item-1', label: '新行', binding: { kind: 'gallery-style', entryId } }],
    },
  })
  expect(task.status()).toBe(201)
  return clip.clipId
}

test('CY-011 同稿从历史片换成任务行，重开保留自有视频，清空后不回填旧关联', async ({ page }) => {
  const s = await startStudioWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, s.allowedOrigins)
    await openStudio(page, s)
    const clipId = await seedOptions(page, s)
    await uploadPdf(page)
    await page.getByTestId('book-studio-generate-ideas').click()
    await page.getByTestId('book-studio-select-idea').first().click()
    const toggle = page.getByRole('button', { name: '视觉参考' })
    await toggle.click()
    const picker = page.getByLabel('图鉴模板与关联')
    await expect(picker.getByRole('option', { name: '历史 · 旧片 v2' })).toBeDisabled()
    const writes: unknown[] = []
    page.on('request', (r) => {
      if (r.method() === 'PATCH' && r.url().includes('/drafts/')) writes.push(r.postDataJSON())
    })
    const draft = page.getByTestId('book-studio-draft')
    await page.getByLabel('上传自有视频').setInputFiles({
      name: '自有镜头.mp4',
      mimeType: 'video/mp4',
      buffer: syntheticVideo({ width: 320, height: 180, seconds: 4, color: 'blue' }),
    })
    await expect(draft).toHaveAttribute('data-revision', '1', { timeout: 60000 })
    const video = page.getByLabel('项目参考视频')
    const versionId = await video.inputValue()
    expect(versionId).toBeTruthy()
    await picker.selectOption({ label: '历史 · 旧片 v2' })
    await expect(draft).toHaveAttribute('data-revision', '2')
    await expect(picker).toHaveValue('history/' + clipId + '/2')
    const task = page.getByLabel('浏览图鉴任务')
    await task.selectOption({ label: '新任务 · 纸书方案 v1' })
    const taskId = await task.inputValue()
    await page.getByLabel('应用任务行').selectOption('item-1')
    await expect(draft).toHaveAttribute('data-revision', '3')
    await page.reload()
    await toggle.click()
    await expect(video).toHaveValue(versionId)
    await expect(picker).toHaveValue('task/' + taskId + '/item-1')
    await expect(picker.locator('option:checked')).toContainText('新任务 · 新行')
    await expect(page.getByText('生效风格 · 纸感留白')).toBeVisible()
    await page.getByRole('button', { name: '清除全部参考' }).click()
    await expect(draft).toHaveAttribute('data-revision', '4')
    await page.reload()
    await toggle.click()
    await expect(picker).toHaveValue('')
    await expect(video).toHaveValue('')
    await expect(page.getByTestId('book-visual-reference')).not.toContainText('新任务 · 新行')
    expect(writes).toMatchObject([
      { revision: 0, referenceVideo: { versionId } },
      { revision: 1, gallery: { selection: { kind: 'history', clipId, version: 2 } } },
      { revision: 2, gallery: { selection: { kind: 'task', taskId, itemKey: 'item-1' } } },
      { revision: 3, gallery: null, referenceVideo: null, styleIds: [] },
    ])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
