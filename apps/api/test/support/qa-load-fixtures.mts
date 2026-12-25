import { execFile } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import type { ApiResponse } from './identity-http-client.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import { uploadNewAsset, type UploadedAsset } from './assets-http-flow.mts'
import { importStudioBook } from './book-studio-http-client.mts'
import { studioPdf } from './book-studio-fixture.mts'
import { createDraftWithAudio, freshAudioBytes } from './book-studio-creation-http-support.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'

const execute = promisify(execFile)

export const CONCURRENT_PREVIEW_COUNT = 4
export const CONCURRENT_DEPTH_COUNT = 8
export const BASELINE_DEPTH_FRAMES = 8
export const BATCH_DRAFTS = 6
export const QUEUE_BOOK_DRAFTS = 2
export const PLATFORM_QUEUE_VIDEO_COUNT = 7

export type BookFixture = {
  readonly bookId: string
  readonly drafts: readonly { readonly id: string; readonly audioByteSize: number }[]
}

export type CanvasFixture = {
  readonly id: string
  readonly version: number
}

export type QaLoadFixtures = {
  readonly mediaDir: string
  readonly projectIc: ProjectIdentity
  readonly baselineVideo: UploadedAsset
  readonly queuePreviewVideo: UploadedAsset
  readonly concurrentVideos: readonly UploadedAsset[]
  readonly platformQueueVideos: readonly UploadedAsset[]
  readonly books: {
    readonly baseline: BookFixture
    readonly concurrent: BookFixture
    readonly queue: BookFixture
  }
  readonly canvases: {
    readonly baseline: CanvasFixture
    readonly concurrent: readonly CanvasFixture[]
    readonly cancel: CanvasFixture
    readonly timeout: CanvasFixture
  }
}

function projectFromScope(scope: { projectId: string; projectName: string }): ProjectIdentity {
  return {
    id: scope.projectId,
    name: scope.projectName,
    version: 1,
    updatedAt: '2026-12-24T00:00:00.000Z',
    canWrite: true,
  }
}

const PLATFORM_QUEUE_VIDEO_DURATIONS = [240, 60, 16, 240, 60, 240, 240] as const

async function generateVideo(
  path: string,
  hue: number,
  options: { size?: string; duration?: number; crf?: number } = {},
): Promise<void> {
  await execute(
    process.env.HYPIT_FFMPEG ?? 'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=${options.size ?? '640x360'}:rate=24:duration=${options.duration ?? 2}`,
      '-vf',
      `hue=h=${hue}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      ...(options.crf === undefined ? [] : ['-crf', String(options.crf)]),
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      path,
    ],
    { timeout: 60000 },
  )
}

function canvasDocumentOf(video: UploadedAsset): Record<string, unknown> {
  const version = video.version
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
    showImageInfo: true,
    nodes: [
      {
        id: 'video-src',
        type: 'video',
        title: version.fileName,
        position: { x: 10, y: 20 },
        width: 340,
        height: 160,
        ports: [
          { id: 'in', direction: 'input', mediaType: 'video' },
          { id: 'out', direction: 'output', mediaType: 'video' },
        ],
        metadata: {
          storageKey: 'video:source',
          status: 'success',
          mimeType: 'video/mp4',
          bytes: version.byteSize,
          assetReference: { assetId: video.asset.id, versionId: version.versionId },
        },
      },
    ],
    edges: [],
    media: [
      {
        storageKey: 'video:source',
        path: `projects/${video.asset.id}/files/${version.fileName}`,
        mimeType: 'video/mp4',
        bytes: version.byteSize,
        sha256: version.sha256,
      },
    ],
  }
}

async function createCanvas(
  ctx: FlowContext,
  group: SyntheticGroup,
  video: UploadedAsset,
  name: string,
): Promise<CanvasFixture> {
  const response = await ctx.client.request(
    `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/canvases`,
    {
      method: 'POST',
      cookie: group.account.cookie,
      body: { name, document: canvasDocumentOf(video) },
    },
  )
  if (response.status !== 201) {
    throw new Error(`创建合成画布失败：${response.status} ${response.text.slice(0, 300)}`)
  }
  const body = response.body as { canvas?: { id?: string; version?: number } }
  const canvas = body.canvas
  if (canvas?.id === undefined || typeof canvas.version !== 'number') {
    throw new Error(`画布响应缺少标识：${response.text.slice(0, 200)}`)
  }
  return { id: canvas.id, version: canvas.version }
}

async function createBook(
  env: QaLoadEnvironment,
  markerStart: number,
  draftCount: number,
): Promise<BookFixture> {
  const group = env.groups.cy
  const book = await importStudioBook(env.ctx, group, studioPdf(), `qa-load-${env.runId}.pdf`)
  const drafts: { id: string; audioByteSize: number }[] = []
  for (let index = 0; index < draftCount; index += 1) {
    const draft = await createDraftWithAudio(env.ctx, group, book.id, freshAudioBytes(markerStart + index))
    if (draft.audio === null) throw new Error('合成草稿缺少音频摘要')
    drafts.push({ id: draft.id, audioByteSize: draft.audio.byteSize })
  }
  return { bookId: book.id, drafts }
}

async function prepareVideos(mediaDir: string): Promise<void> {
  const totalVideos = 1 + 1 + CONCURRENT_PREVIEW_COUNT + PLATFORM_QUEUE_VIDEO_COUNT
  for (let index = 0; index < totalVideos; index += 1) {
    const path = resolve(mediaDir, `synthetic-video-${index + 1}.mp4`)
    const slowIndex = index - (2 + CONCURRENT_PREVIEW_COUNT)
    const slow = slowIndex >= 0
    const slowDuration = PLATFORM_QUEUE_VIDEO_DURATIONS[slowIndex] ?? 16
    await generateVideo(
      path,
      (index * 53 + 17) % 360,
      slow ? { size: '1280x720', duration: slowDuration, crf: 42 } : {},
    )
  }
}

async function uploadVideoSet(
  env: QaLoadEnvironment,
  mediaDir: string,
  projectIc: ProjectIdentity,
): Promise<{
  baselineVideo: UploadedAsset
  queuePreviewVideo: UploadedAsset
  concurrentVideos: UploadedAsset[]
  platformQueueVideos: UploadedAsset[]
}> {
  const uploadAt = async (index: number): Promise<UploadedAsset> => {
    const fileName = `synthetic-video-${index}.mp4`
    const bytes = await readFile(resolve(mediaDir, fileName))
    return uploadNewAsset(env.ctx, env.groups.ic, projectIc, {
      fileName,
      contentType: 'video/mp4',
      bytes,
      name: `合成视频 ${index}`,
      category: 'video',
      purpose: 'source',
    })
  }
  const baselineVideo = await uploadAt(1)
  const queuePreviewVideo = await uploadAt(2)
  const concurrentVideos: UploadedAsset[] = []
  for (let index = 0; index < CONCURRENT_PREVIEW_COUNT; index += 1) {
    concurrentVideos.push(await uploadAt(3 + index))
  }
  const platformQueueVideos: UploadedAsset[] = []
  for (let index = 0; index < PLATFORM_QUEUE_VIDEO_COUNT; index += 1) {
    platformQueueVideos.push(await uploadAt(3 + CONCURRENT_PREVIEW_COUNT + index))
  }
  return { baselineVideo, queuePreviewVideo, concurrentVideos, platformQueueVideos }
}

async function prepareBooks(env: QaLoadEnvironment): Promise<QaLoadFixtures['books']> {
  return {
    baseline: await createBook(env, 1, BATCH_DRAFTS),
    concurrent: await createBook(env, 11, BATCH_DRAFTS),
    queue: await createBook(env, 21, QUEUE_BOOK_DRAFTS),
  }
}

async function prepareCanvases(
  env: QaLoadEnvironment,
  baselineVideo: UploadedAsset,
): Promise<QaLoadFixtures['canvases']> {
  const baseline = await createCanvas(env.ctx, env.groups.ic, baselineVideo, 'QA-LOAD 基线画布')
  const concurrent: CanvasFixture[] = []
  for (let index = 0; index < CONCURRENT_DEPTH_COUNT; index += 1) {
    concurrent.push(
      await createCanvas(env.ctx, env.groups.ic, baselineVideo, `QA-LOAD 并发画布 ${index + 1}`),
    )
  }
  const cancel = await createCanvas(env.ctx, env.groups.ic, baselineVideo, 'QA-LOAD 取消画布')
  const timeout = await createCanvas(env.ctx, env.groups.ic, baselineVideo, 'QA-LOAD 超时画布')
  return { baseline, concurrent, cancel, timeout }
}

export async function prepareQaLoadFixtures(env: QaLoadEnvironment): Promise<QaLoadFixtures> {
  const mediaDir = resolve(env.workspace, 'fixtures', 'media')
  await mkdir(mediaDir, { recursive: true, mode: 0o700 })
  const icScope = env.context.state.scopes.find((s) => s.identityKey === 'ic' && s.workbench === 'ic')
  if (icScope === undefined) throw new Error('缺少 IC 合成项目夹具')
  const projectIc = projectFromScope(icScope)
  await prepareVideos(mediaDir)
  const videos = await uploadVideoSet(env, mediaDir, projectIc)
  const books = await prepareBooks(env)
  const canvases = await prepareCanvases(env, videos.baselineVideo)
  return { mediaDir, projectIc, ...videos, books, canvases }
}

export function batchRequestOf(
  book: BookFixture,
  batchId: string,
): {
  batchId: string
  items: { draftId: string; mode: 'pick'; styleIds: string[] }[]
} {
  const styles = ['STY-02', 'STY-03', 'STY-04', 'STY-02', 'STY-03'] as const
  return {
    batchId,
    items: book.drafts.flatMap((draft) =>
      styles.map((styleId) => ({ draftId: draft.id, mode: 'pick' as const, styleIds: [styleId] })),
    ),
  }
}

export function depthJobBody(
  video: UploadedAsset,
  canvas: CanvasFixture,
  input: { idempotencyKey: string; profileKey?: string; frameCount?: number },
): Record<string, unknown> {
  return {
    trigger: 'canvas',
    idempotencyKey: input.idempotencyKey,
    profileKey: input.profileKey ?? 'depth-track',
    assetId: video.asset.id,
    versionId: video.version.versionId,
    frameCount: input.frameCount ?? BASELINE_DEPTH_FRAMES,
    frameIntervalMs: 100,
    canvasId: canvas.id,
    sourceNodeId: 'video-src',
    expectedVersion: canvas.version,
  }
}

export async function postDepth(
  ctx: FlowContext,
  group: SyntheticGroup,
  projectId: string,
  body: Record<string, unknown>,
  options: { suffix?: string; method?: 'POST' | 'GET' } = {},
): Promise<ApiResponse> {
  const method = options.method ?? 'POST'
  const suffix = options.suffix ?? ''
  return ctx.client.request(
    `/v1/workbench/workspaces/${group.workspaceId}/workbenches/ic/projects/${projectId}/depth-jobs${suffix}`,
    { method, cookie: group.account.cookie, ...(method === 'GET' ? {} : { body }) },
  )
}
