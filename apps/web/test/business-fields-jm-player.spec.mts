import { expect, test } from '@playwright/test'
import { submitOperationCount } from './support/jm-011-remake-web-flow.mts'
import { verifyProgress } from './support/jm-progress.mts'
import {
  assertGenerationPlayer,
  captureGenerationPreview,
  createPlayerLibrary,
  openPlayerPage,
  playerLibraryUploads,
  prepareStudioFilm,
  previewLibraryMedia,
  previewStudioVideo,
  seedPlayerModels,
  startPlayerServices,
  trackMediaReads,
  trackStudioTraffic,
  uploadPlayerLibrary,
} from './business-fields-jm-player.mts'

test.use({ actionTimeout: 8000 })
test('JM-002/013 分镜从人物参考切到当前片段，每次只签发一次并读取对应视频', async ({ page }, info) => {
  const s = await startPlayerServices(info, 'jmclips', true)
  try {
    const { tourLibrary, personTask, clipTask } = await prepareStudioFilm(s)
    const blocked = await openPlayerPage(page, s, true)
    const { writes, reads } = trackStudioTraffic(page)
    const video = page.getByRole('region', { name: '分镜预览' }).locator('video')
    const person = '/jm/library/' + tourLibrary + '/media/person/read-grants'
    const segment = '/jm/tasks/' + clipTask + '/segments/1/read-grants'
    const personItem = page.locator('[data-task-id="' + personTask + '"][data-testid="narration-task-item"]')
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/jm/tasks/' + personTask)),
      personItem.click(),
    ])
    await page.getByRole('button', { name: '试看本段', exact: true }).press('Enter')
    const current = page.getByLabel('当前分镜')
    await current.selectOption('0')
    expect(writes).toEqual([])
    const first = await previewStudioVideo(page, video, reads, {
      label: '查看人物参考',
      suffix: person,
      seconds: 3,
      body: { purpose: 'preview' },
    })
    await current.selectOption('1')
    await expect(video).toHaveCount(0)
    const clipItem = page.locator('[data-task-id="' + clipTask + '"][data-testid="narration-task-item"]')
    if (!(await clipItem.isVisible()))
      await page.getByRole('button', { name: '切换任务与更多' }).press('Enter')
    await expect(clipItem).toBeVisible()
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/jm/tasks/' + clipTask + '/segment-reviews')),
      clipItem.click(),
    ])
    await expect(page.getByTestId('segment-preview-button-1')).toBeEnabled()
    const versionId = await page.getByTestId('segment-card-1').getAttribute('data-active-version-id')
    expect(versionId).toBeTruthy()
    await page.getByRole('button', { name: '试看本段', exact: true }).press('Enter')
    await current.selectOption('0')
    await current.selectOption('1')
    await expect(video).toHaveCount(0)
    const next = await previewStudioVideo(page, video, reads, {
      label: '播放第 2 段',
      suffix: segment,
      seconds: 4,
      body: { purpose: 'preview', versionId },
    })
    expect(next).not.toBe(first)
    expect(writes.map((path) => path.slice(path.lastIndexOf('/jm/')))).toEqual([person, segment])
    expect(submitOperationCount(s)).toBe(0)
    expect(blocked).toEqual([])
    await video.scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath('segment.png') })
  } finally {
    await s.close()
  }
})

test('JM-002 素材库人物视频和音色音频分别预览并读取本次授权地址', async ({ page }, info) => {
  const s = await startPlayerServices(info, 'jmplayerlibrary', true)
  try {
    await seedPlayerModels(s)
    const blocked = await openPlayerPage(page, s)
    const reads = trackMediaReads(page)
    const library = await createPlayerLibrary(page)
    const uploads = playerLibraryUploads()
    await uploadPlayerLibrary(library, uploads)
    const grants: string[] = []
    const context = { page, library, reads, grants, webBase: s.webBase }
    const person = await previewLibraryMedia(context, uploads[0]!, 'video', 3)
    const voice = await previewLibraryMedia(context, uploads[1]!, 'audio', 2)
    expect(voice).not.toBe(person)
    expect(grants.map((path) => path.slice(path.lastIndexOf('/media/')))).toEqual([
      '/media/person/read-grants',
      '/media/voice/read-grants',
    ])
    expect(submitOperationCount(s)).toBe(0)
    expect(blocked).toEqual([])
    await page.screenshot({ path: info.outputPath('library.png') })
  } finally {
    await s.close()
  }
})

test('JM-010 生成结果成片播放器核验签发版本后读取本次授权视频', async ({ page }, info) => {
  const s = await startPlayerServices(info, 'jmplayerresult', false)
  try {
    await seedPlayerModels(s)
    const { reads, grants } = captureGenerationPreview(page)
    await verifyProgress(page, s, info)
    await expect.poll(() => grants).toHaveLength(1)
    const grant = grants[0]!
    expect(grant.purpose).toBe('preview')
    const player = page.getByTestId('generation-result-player')
    await assertGenerationPlayer(player, grant, reads, s.webBase)
    expect(submitOperationCount(s)).toBe(1)
    await player.scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath('generation-result.png') })
  } finally {
    await s.close()
  }
})
