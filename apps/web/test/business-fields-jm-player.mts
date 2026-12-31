import { expect, type Locator, type Page, type TestInfo } from '@playwright/test'
import { singlePortrait } from '../../api/test/support/jm-008-synthetic-portrait.mts'
import { syntheticClip } from '../../api/test/support/jm-014-composition-media.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { createLibrary } from './support/jm-001-narration-web-fixtures.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import {
  createGenerationTaskViaApi,
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  seedTourProgressProfile,
} from './support/jm-010-generation-web-flow.mts'
import { wavBytes } from './support/jm-013-segment-review-web-flow.mts'
import { uploadClipViaApi } from './support/jm-014-composition-web-flow.mts'
import { videoBill } from './support/jm-cny-gateway.mts'

export type PlayerLibraryUpload = {
  label: string
  role: 'person' | 'voice'
  file: { name: string; mimeType: string; buffer: Buffer }
}

type StudioTraffic = { writes: string[]; reads: string[] }
type GenerationGrant = { url: string; purpose: string; versionId: string }
type LibraryPreviewContext = {
  page: Page
  library: Locator
  reads: string[]
  grants: string[]
  webBase: string
}

export function startPlayerServices(info: TestInfo, batch: string, media: boolean) {
  return startNarrationWebServices({
    bill: videoBill(),
    batch,
    screenshotDir: info.outputDir,
    ...(media ? { media: true } : {}),
    partSizeBytes: 1048576,
  })
}

export async function seedPlayerModels(services: NarrationWebServices) {
  seedGenerationWebProfiles(services)
  await seedGenerationWebUsage(services)
}

export async function openPlayerPage(page: Page, services: NarrationWebServices, mobile = false) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  await loginNarration(page, services)
  if (mobile) await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(
    services.webBase +
      '/workbench/jm?projectId=' +
      services.projectId +
      '&workspaceId=' +
      services.workspaceId,
    {
      waitUntil: 'networkidle',
    },
  )
  return blocked
}

export async function prepareStudioFilm(services: NarrationWebServices, voiceWav?: Buffer) {
  seedGenerationWebProfiles(services)
  seedTourProgressProfile(services)
  await seedGenerationWebUsage(services)
  const tourLibrary = await createLibrary(services.apiBase, services.ownerCookie, services.workspaceId, {
    name: '分镜人物',
    ...(voiceWav ? { voiceWav } : {}),
    validUntil: null,
    tourPortrait: singlePortrait(),
  })
  const personTask = await createGenerationTaskViaApi(services, {
    name: '合成带看人物',
    tourLibrary,
    profileKey: 'tour-progress-async',
    segments: [
      { text: '从生产区出发。', duration: 5 },
      { text: '到达包装区。', duration: 5 },
    ],
  })
  const clipTask = await createGenerationTaskViaApi(services, {
    name: '合成带看片段',
    tourLibrary,
    profileKey: 'tour-progress-async',
    segments: [
      { text: '从生产区出发。', duration: 5 },
      { text: '到达包装区。', duration: 5 },
    ],
  })
  await uploadClipViaApi(services, clipTask, 1, syntheticClip({ color: 'blue', seconds: 4 }), '蓝色分镜.mp4')
  return { tourLibrary, personTask, clipTask }
}

export function trackStudioTraffic(page: Page): StudioTraffic {
  const writes: string[] = []
  const reads: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET') writes.push(new URL(request.url()).pathname)
    else if (request.resourceType() === 'media' || request.headers()['range']) reads.push(request.url())
  })
  return { writes, reads }
}

export async function previewStudioVideo(
  page: Page,
  video: Locator,
  reads: string[],
  input: { label: string; suffix: string; seconds: number; body: unknown },
) {
  const [issued] = await Promise.all([
    page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith(input.suffix),
    ),
    page.getByRole('button', { name: input.label, exact: true }).click(),
  ])
  expect(issued.request().postDataJSON()).toEqual(input.body)
  await expect(video).toHaveAttribute('aria-label', input.label)
  const url = await video.getAttribute('src')
  const payload: unknown = await issued.json()
  expect(payload).toMatchObject({ grant: { url, purpose: 'preview' } })
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.duration)).toBeCloseTo(input.seconds, 0)
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2)
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0)
  expect(reads).toContain(url)
  return url
}

export function trackMediaReads(page: Page) {
  const reads: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'GET' && (request.resourceType() === 'media' || request.headers()['range']))
      reads.push(request.url())
  })
  return reads
}

export async function createPlayerLibrary(page: Page) {
  await page.getByRole('button', { name: '管理人物与音色' }).click()
  const library = page.getByRole('dialog', { name: '人物与音色素材库' })
  await library.getByLabel('新素材名称').fill('播放器取证素材')
  await library.getByLabel('允许发送给授权模型').check()
  await library.getByRole('button', { name: '创建素材' }).click()
  await expect(library.getByLabel('管理素材')).toHaveValue(/.+/u)
  return library
}

export function playerLibraryUploads(): PlayerLibraryUpload[] {
  return [
    {
      label: '人物',
      role: 'person',
      file: {
        name: '合成人物.mp4',
        mimeType: 'video/mp4',
        buffer: syntheticClip({ color: 'green', seconds: 3 }),
      },
    },
    {
      label: '音色',
      role: 'voice',
      file: { name: '合成音色.wav', mimeType: 'audio/wav', buffer: wavBytes(330, 2) },
    },
  ]
}

export async function uploadPlayerLibrary(library: Locator, uploads: PlayerLibraryUpload[]) {
  for (const upload of uploads) {
    await library.getByLabel(upload.label + '文件').setInputFiles(upload.file)
    await library.getByRole('button', { name: '上传' + upload.label }).click()
    await expect(library.getByRole('button', { name: '预览' + upload.label })).toBeEnabled({
      timeout: 30_000,
    })
  }
}

async function assertPlayerUsesRead(player: Locator, grantUrl: string, reads: string[], webBase: string) {
  await expect(player).toHaveAttribute('src', grantUrl)
  const absolute = new URL(grantUrl, webBase).href
  await expect.poll(() => reads.includes(absolute)).toBe(true)
  return absolute
}

export async function previewLibraryMedia(
  context: LibraryPreviewContext,
  upload: PlayerLibraryUpload,
  selector: string,
  duration: number,
) {
  const suffix = '/media/' + upload.role + '/read-grants'
  const [issued] = await Promise.all([
    context.page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith(suffix),
    ),
    context.library.getByRole('button', { name: '预览' + upload.label, exact: true }).click(),
  ])
  context.grants.push(new URL(issued.url()).pathname)
  expect(issued.request().postDataJSON()).toEqual({ purpose: 'preview' })
  const payload = (await issued.json()) as { grant: { url: string; purpose: string } }
  expect(payload.grant.purpose).toBe('preview')
  const player = context.library.locator(selector)
  const absolute = await assertPlayerUsesRead(player, payload.grant.url, context.reads, context.webBase)
  await expect
    .poll(() =>
      player.evaluate((element) =>
        element instanceof HTMLVideoElement ? element.videoWidth : (element as HTMLAudioElement).duration,
      ),
    )
    .toBeGreaterThan(duration - 0.5)
  return absolute
}

export function captureGenerationPreview(page: Page) {
  const reads = trackMediaReads(page)
  const grants: GenerationGrant[] = []
  page.on('response', (response) => {
    if (response.request().method() !== 'POST' || !response.url().endsWith('/read-grants')) return
    void response.json().then((payload: unknown) => {
      const grant = (payload as { grant?: GenerationGrant }).grant
      if (grant) grants.push(grant)
    })
  })
  return { reads, grants }
}

export async function assertGenerationPlayer(
  player: Locator,
  grant: GenerationGrant,
  reads: string[],
  webBase: string,
) {
  await assertPlayerUsesRead(player, grant.url, reads, webBase)
  await expect
    .poll(() => player.evaluate((element) => (element as HTMLVideoElement).duration))
    .toBeGreaterThan(0)
}
