import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { diffRmsBetween, independentDecodeAudio } from '../../api/test/support/sound-http-media.mts'
import { initializeRevisionZero, openEditor } from './support/cy-001-editor-flow.mts'
import { openStudio, startStudioWebServices, uploadPdf } from './support/cy-011-book-studio-flow.mts'
import { waitExportCreated, waitSaveDone, waitSoundReady } from './support/cy-014-sound-core.mts'
import { prepareDraft } from './support/cy-015-book-studio-batch-flow.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startSoundWebServices } from './support/sound-web-services.mts'
import { checkMediaGrant } from './business-fields-cy-grants.mts'

async function prepareBatch(page: Page) {
  await uploadPdf(page)
  await prepareDraft(page)
  const draftId = await page.getByTestId('book-studio-draft').getAttribute('data-draft-id')
  expect(draftId).toBeTruthy()
  const by = (name: string) => page.getByTestId('creation-' + name)
  const writes: unknown[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/creation/batch')) writes.push(r.postDataJSON())
  })
  const profile = by('sound-profile')
  await profile.selectOption('soft')
  await by('sound-online').check()
  await by('batch-add').click()
  await profile.selectOption('off')
  await expect(by('sound-online')).toHaveCount(0)
  await by('batch-add').click()
  await profile.selectOption('')
  const plan = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/creation/plan'))
  await by('plan').click()
  const body: unknown = (await plan).postDataJSON()
  expect(body).not.toHaveProperty('soundProfile')
  expect(body).not.toHaveProperty('soundOnline')
  await expect(by('plan-request')).toBeVisible()
  await expect(by('batch-item')).toHaveCount(2)
  return { draftId, writes }
}

async function readBatchTracks(page: Page): Promise<Float32Array[]> {
  await page.getByTestId('creation-batch-submit').click()
  await expect(page.getByTestId('creation-batch-summary')).toHaveAttribute('data-status', 'completed', {
    timeout: 120000,
  })
  await page.reload()
  const cards = page.getByTestId('book-studio-export')
  await expect(cards).toHaveCount(2)
  const tracks: Float32Array[] = []
  for (const label of ['轻柔', '关闭']) {
    const card = cards.filter({ hasText: '动作音效' + label })
    await expect(card).toHaveCount(1)
    const sound = card.getByTestId('book-studio-film-sound')
    await expect(sound).toContainText('原配音已绑定')
    if (label === '轻柔') await expect(sound).toContainText('检索失败，已回退本地')
    const pending = page.waitForEvent('download')
    await card.getByRole('button', { name: '下载 MP4' }).click()
    const bytes = await readFile(await (await pending).path())
    expect(bytes.toString('ascii', 4, 8)).toBe('ftyp')
    tracks.push(independentDecodeAudio(bytes))
    await sound.screenshot({ path: '../../.cache/business-fields-cy-' + label + '.png' })
  }
  return tracks
}

test('CY-014 同一工程改音效和首镜开关，重开只导出新修订一次', async ({ page }) => {
  const s = await startSoundWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.platform.url, s.simulatorUrl, s.gatewayUrl])
    await openEditor(page, s)
    await initializeRevisionZero(page)
    await waitSoundReady(page)
    const writes: unknown[] = []
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname.split('/editor/sound/')[1]
      if (path && r.method() === 'POST') writes.push([path, r.postDataJSON()])
    })
    const by = (name: string) => page.getByTestId('editor-sound-' + name)
    await by('save').click()
    await waitSaveDone(page, 1)
    await by('profile').selectOption('soft')
    await by('shot-toggle').first().check()
    await by('save').click()
    await waitSaveDone(page, 2)
    await page.reload()
    await waitSoundReady(page)
    await expect(by('profile')).toHaveValue('soft')
    await expect(by('shot-toggle').first()).toBeChecked()
    await expect(by('cue')).toHaveAttribute('data-action-id', 'act-1-1')
    await expect(by('cue')).toHaveAttribute('data-gain-db', '-14.5')
    await expect(by('revision-item')).toHaveCount(2)
    await by('export').click()
    await waitExportCreated(page, 1)
    const item = by('export-item')
    await expect(item).toHaveAttribute('data-revision', '2')
    await expect(item).toHaveAttribute('data-profile', 'soft')
    await expect(item).toHaveAttribute('data-muted-shots', '0')
    await expect(item).toHaveAttribute('data-cue-count', '1')
    await expect(item).toHaveAttribute('data-ok', 'true')
    await expect(item).toHaveAttribute('data-voice-preserved', 'true')
    await expect(item).toHaveAttribute('data-output-sha256', /^[a-f0-9]{64}$/u)
    await checkMediaGrant(by('export-video'), s.platform, await item.getAttribute('data-output-sha256'))
    const common = { editorRevision: 0, externalSounds: [] }
    expect(writes).toEqual([
      ['revisions', { ...common, expectedRevision: 0, profile: 'natural', mutedShots: [] }],
      ['revisions', { ...common, expectedRevision: 1, profile: 'soft', mutedShots: [0] }],
      ['revisions/2/exports', {}],
    ])
    expect(blocked).toEqual([])
    await item.screenshot({ path: '../../.cache/business-fields-cy-editor.png' })
  } finally {
    await s.close()
  }
})

test('CY-012/014/015 同稿入队保留各自动作音效，切回默认后批量只提交一次', async ({ page }) => {
  const s = await startStudioWebServices({ apiEnv: { OPTISENSUS_CY_CC0_SEARCH: 'fixture-offline' } })
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, s.allowedOrigins)
    await openStudio(page, s)
    const { draftId, writes } = await prepareBatch(page)
    const tracks = await readBatchTracks(page)
    expect(tracks[0]!.length).toBe(tracks[1]!.length)
    expect(diffRmsBetween(tracks[0]!, tracks[1]!, 0, tracks[0]!.length / 2)).toBeGreaterThan(0.0001)
    expect(writes).toMatchObject([
      {
        items: [
          { draftId, soundProfile: 'soft', soundOnline: true },
          { draftId, soundProfile: 'off', soundOnline: false },
        ],
      },
    ])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
