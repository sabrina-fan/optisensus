import { diagnosticOf } from '../hypit/errors.js'
import { nextTilePoint } from '../hypit/assistant-tiles.js'
import { probeVideoSize } from '../hypit-remake/inspect.js'
import { advance } from './hypit-jobs.js'
import { readArtifact } from './hypit-output.js'
import { byteLimit, invalidOutput, unavailable, type Session } from './hypit-runtime.js'
import type { Page, Mark } from './hypit-ledger.js'

async function framesFor(s: Session, indexes: number[]) {
  const frames: (Mark & { jpeg: Buffer })[] = []
  let remaining = byteLimit
  for (const index of indexes) {
    if (frames.length && frames.length % 4 === 0) {
      await s.authorize()
      await s.checkpoint()
    }
    const step = s.progress.jobs[index]
    if (!step?.image || !step.hit || step.image.byteSize > remaining) return invalidOutput()
    remaining -= step.image.byteSize
    const jpeg = await readArtifact(s.platform, s.runtime.caller, step.image)
    frames.push({ ...step.hit, jpeg })
  }
  return frames
}
async function page(s: Session, indexes: number[]): Promise<Page> {
  const { tiles, plan, progress } = s
  if (!tiles || plan.action !== 'tiles' || !progress.clock) return unavailable()
  await s.authorize()
  const frames = await framesFor(s, indexes)
  const { bytes, width, height } = await tiles
    .renderTilePage({ frames, spec: plan.spec, clock: progress.clock })
    .catch(() => unavailable())
  checkSize(progress.pages, bytes, width, height)
  await s.authorize()
  return upload(s, bytes, width, height, indexes)
}
function checkSize(pages: Page[], bytes: Buffer, width: number, height: number) {
  const total = pages.reduce((n, p) => n + p.byteSize, bytes.length)
  if (!bytes.length || total > byteLimit || width > 8192 || height > 8192 || width * height > 16000000)
    return invalidOutput()
  if (!Number.isSafeInteger(width) || width <= 0 || !Number.isSafeInteger(height) || height <= 0)
    return invalidOutput()
}
async function upload(
  s: Session,
  bytes: Buffer,
  width: number,
  height: number,
  indexes: number[],
): Promise<Page> {
  const {
    platform,
    runtime: { caller },
  } = s
  const contentType = 'image/jpeg'
  const { version } = await platform.uploadOutput(caller, bytes, 'tiles.jpg', contentType, {
    retentionClass: 'temp',
  })
  const { versionId, sha256, byteSize } = version
  if (
    versionId === s.order.versionId ||
    version.contentType !== contentType ||
    byteSize !== bytes.length ||
    version.status !== 'ready'
  )
    return invalidOutput()
  return { versionId, sha256, byteSize, contentType, width, height, indexes }
}
async function pages(s: Session, indexes: number[], size: number) {
  const { progress, order } = s
  if (!indexes.length || Math.ceil(indexes.length / size) > order.maxPages) return invalidOutput()
  const start = progress.pages.length * size
  if (start >= indexes.length) return true
  progress.pages.push(await page(s, indexes.slice(start, start + size)))
  await s.checkpoint()
  return start + size >= indexes.length
}
export async function tilesOutput(s: Session) {
  const { progress, plan, tiles } = s
  if (!tiles || plan.action !== 'tiles') return unavailable()
  if (!progress.clock) {
    const { probe } = await probeVideoSize(s.runtime).catch((error: unknown) => {
      if (diagnosticOf(error).code === 'MEDIA_INVALID') return invalidOutput('media_probe_invalid')
      throw error
    })
    const { firstPts, durationPts, timeBaseNumerator, timeBaseDenominator, endConfirmed } = probe
    progress.clock = { firstPts, durationPts, timeBaseNumerator, timeBaseDenominator, endConfirmed }
    await s.checkpoint()
  }
  const { spec } = plan
  const { clock } = progress
  for (let i = 0; i < 4; i++) {
    const hits = progress.jobs.flatMap((j) => (j.hit ? [j.hit] : []))
    const next = nextTilePoint({ spec, clock, hits })
    if (next.kind === 'failed') return invalidOutput(next.code)
    if (next.kind === 'done') {
      if (next.indexes.length > spec.frames || hits.length !== progress.jobs.length) return invalidOutput()
      progress.truncated = next.truncated
      return pages(s, next.indexes, spec.columns * spec.rows)
    }
    if (!(await advance(s, hits.length, next.point))) return false
  }
  return false
}
