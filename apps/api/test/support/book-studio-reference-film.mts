import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { syntheticSpeechWav } from './book-studio-fixture.mts'
export function ffmpeg(args: string[], input?: Buffer) {
  return execFileSync('ffmpeg', ['-v', 'error', ...args, 'pipe:1'], {
    input,
    timeout: 15000,
    maxBuffer: 8 * 1024 * 1024,
  })
}
export async function renderFilm(
  out: import('../../src/books/studio-types.ts').StudioDraft,
  color: string,
  styled: boolean,
  hash: (x: Buffer) => string,
) {
  const { BookStudioRenderer } = (await import(
    new URL('../../dist/book-studio-renderer.js', import.meta.url).href
  )) as typeof import('../../src/book-studio-renderer.ts')
  const { filmRenderRequest } = (await import(
    new URL('../../dist/book-studio-finalize-support.js', import.meta.url).href
  )) as typeof import('../../src/book-studio-finalize-support.ts')
  const wav = syntheticSpeechWav(6)
  const request = filmRenderRequest(
    { ...out, title: '图书', audio: { ...out.audio!, fileName: 'voice.wav', contentType: 'audio/wav' } },
    { option: 0, label: '节点', ...out.layouts[0]!.palette! },
    wav,
  )
  const film = await new BookStudioRenderer().renderFilm(request)
  assert.equal(film.frames, 180)
  const pcm = ffmpeg(['-i', 'pipe:0', '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-f', 's16le'], film.bytes)
  assert.ok(pcm.length >= 192000 && pcm.some((x) => x !== 0))
  const frame = ffmpeg(
    ['-i', 'pipe:0', '-vf', 'select=eq(n\\,30),scale=360:640', '-fps_mode', 'vfr', '-f', 'mjpeg'],
    film.bytes,
  )
  if (process.env.BOOK_FRAME_EVIDENCE)
    writeFileSync(process.env.BOOK_FRAME_EVIDENCE + color + String(styled) + '.jpg', frame)
  return { frame: hash(frame), pcm: hash(pcm), bytes: pcm.length }
}
import { createHash } from 'node:crypto'
export const filesForPaper = {
  projectId: 'p',
  selection: null,
  files: ['source', 'guide', 'preview'].map((kind) => ({
    entryId: 'paper',
    kind,
    assetId: 'a',
    versionId: kind === 'preview' ? 'av_1' : kind,
  })),
}
function fileFixture() {
  const texts = new Map([
    ['source', Buffer.from('书'.repeat(6501))],
    ['guide', Buffer.from('📖'.repeat(6501))],
  ])
  function version(id: string) {
    const data = texts.get(id)
    return data
      ? {
          ...link,
          platformVersionId: id,
          contentType: 'text/plain',
          byteSize: data.length,
          sha256: createHash('sha256').update(data).digest('hex'),
        }
      : link
  }
  const link = {
    id: 'v',
    assetId: 'a',
    platformVersionId: 'av_1',
    sha256: 'hash',
    byteSize: 80,
    contentType: 'video/mp4',
  }
  return { texts, version }
}

export function syntheticFrames(color: string) {
  const clip = ffmpeg([
    '-f',
    'lavfi',
    '-i',
    'color=' +
      color +
      ':s=480x270:r=25:d=4[bg];color=white:s=34x34:r=25:d=4[dot];[bg][dot]overlay=x=100*t:y=110',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-f',
    'matroska',
  ])
  const frames = [0, 10, 20, 52, 62, 72].map((index) =>
    ffmpeg(['-i', 'pipe:0', '-vf', 'select=eq(n\\,' + index + ')', '-fps_mode', 'vfr', '-f', 'mjpeg'], clip),
  )
  assert.equal(new Set(frames.map((b) => b.toString('base64'))).size, 6)
  return frames
}
export function observedColor(body: string, frames: Buffer[]) {
  const message = JSON.parse(body) as {
    content: { type: string; sample: { assetVersionId: string; digest: string; mediaType: string } }[]
  }
  const parts = message.content
    .filter((p) => p.type === 'image_asset')
    .map(({ sample }, i) => {
      const frame = frames[Number(sample.assetVersionId.slice('av_frame_'.length))]!
      assert.deepEqual(sample, {
        assetVersionId: 'av_frame_' + i,
        digest: createHash('sha256').update(frame).digest('hex'),
        mediaType: 'image/jpeg',
      })
      return frame
    })
  assert.deepEqual(parts, frames)
  const pixels = ffmpeg(
    ['-f', 'mjpeg', '-i', 'pipe:0', '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo'],
    Buffer.concat(parts),
  )
  assert.equal(pixels.length, 18)
  const red = [0, 3, 6, 9, 12, 15].every((i) => pixels[i]! > pixels[i + 2]!)
  return red ? '#ffd3c5' : '#c5daff'
}
import { probeBase } from './frame-studio-policy-fixtures.mts'
export function mediaFixture(points: number[], frames: Buffer[]) {
  const { texts, version } = fileFixture()
  return {
    access: { store: () => ({ projectFor: () => ({ id: 'p' }) }) },
    draftIndex: () => 0,
    callerOf: () => ({}),
    audit: () => {},
    assets: {
      store: () => ({
        assetById: () => ({ status: 'active', projectId: 'p', currentVersionLinkId: 'v' }),
        versionLinkByPlatformId: version,
        referenceFor: () => ({ state: 'active', versionLinkId: 'v' }),
      }),
    },
    gallery: {
      store: () => ({
        entryByKey: () => ({
          authorization: { status: 'authorized', expiresAt: null },
          previewSource: 'source',
          name: '纸张',
          note: '折页',
          family: '书',
        }),
      }),
    },
    platform: platformFixture(version, texts, frames),
    referenceMedia: {
      probe: () => ({ ...probeBase, codedHeight: 1080, durationPts: 1200000 }),
      extractFrame: (
        _: unknown,
        _link: unknown,
        _probe: unknown,
        p: { index: number; selection: { point: { pts: number } } },
      ) => {
        points.push(p.selection.point.pts / 300000)
        const frame = frames[p.index]!
        return {
          versionId: 'av_frame_' + p.index,
          output: {
            sha256: createHash('sha256').update(frame).digest('hex'),
            byteSize: frame.length,
            width: 480,
            height: 270,
          },
        }
      },
    },
  }
}

function platformFixture(
  version: ReturnType<typeof fileFixture>['version'],
  texts: Map<string, Buffer>,
  frames: Buffer[],
) {
  const resized: Buffer[] = []
  const data = (id: string) =>
    texts.get(id) ??
    (id.startsWith('av_frame_')
      ? frames[Number(id.slice(9))]
      : id.startsWith('av_scaled_')
        ? resized[Number(id.slice(10))]
        : undefined)
  return {
    getVersion: async (_: unknown, id: string) => {
      const bytes = data(id)
      const metadata =
        bytes && !texts.has(id)
          ? {
              contentType: 'image/jpeg',
              sha256: createHash('sha256').update(bytes).digest('hex'),
              byteSize: bytes.length,
            }
          : version(id)
      return { ...metadata, versionId: id, status: 'ready' }
    },
    downloadTransfer: (_: unknown, id: string) => Promise.resolve(data(id)),
    upload: (_: unknown, input: { bytes: Buffer }) => ({
      versionId: 'av_scaled_' + (resized.push(input.bytes) - 1),
    }),
    acquireHold: () => {},
  }
}
import { uploadNewAsset } from './assets-http-flow.mts'
export async function uploadReference({
  ctx,
  g,
  project,
  media,
}: {
  ctx: Parameters<typeof uploadNewAsset>[0]
  g: Parameters<typeof uploadNewAsset>[1]
  project: Parameters<typeof uploadNewAsset>[2]
  media: import('./mp-003-simulator.mts').Mp003Simulator
}) {
  const video = ffmpeg([
    '-f',
    'lavfi',
    '-i',
    'color=blue:s=480x270:r=25:d=4',
    '-c:v',
    'libx264',
    '-movflags',
    'frag_keyframe+empty_moov',
    '-f',
    'mp4',
  ])
  const bytes = ffmpeg(['-i', 'pipe:0', '-vf', 'select=eq(n\\,0)', '-fps_mode', 'vfr', '-f', 'mjpeg'], video)
  const uploaded = await uploadNewAsset(ctx, g, project, {
    fileName: 'ref.mp4',
    contentType: 'video/mp4',
    bytes: video,
    name: '合成参考',
    category: 'video',
    purpose: 'source',
  })
  const versionId = uploaded.version.versionId
  media.setProbe(versionId, {
    width: 480,
    height: 270,
    codedWidth: 480,
    codedHeight: 270,
    rotation: 0,
    firstPts: 0,
    durationPts: 100,
    timeBaseNumerator: 1,
    timeBaseDenominator: 25,
    frameRateNumerator: 25,
    frameRateDenominator: 1,
    endConfirmed: true,
    hasAudio: false,
    videoCodec: 'h264',
  })
  media.setFrameFixture(versionId, { bytes, width: 480, height: 270 })
  const referenceVideo = { projectId: project.id, assetId: uploaded.asset.id, versionId }
  return { referenceVideo, bytes }
}

export async function localFilm(t: import('node:test').TestContext) {
  const { chromiumPathForTests } = await import('./hypit-fixtures.mts')
  for (const [key, value] of Object.entries({
    HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
  })) {
    const old = process.env[key]
    process.env[key] = value
    t.after(() => {
      if (old === undefined) delete process.env[key]
      else process.env[key] = old
    })
  }
}
