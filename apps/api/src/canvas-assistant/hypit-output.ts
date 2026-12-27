import { createHash } from 'node:crypto'
import { validMediaOutputV3 } from '../mp-003-output-v3.js'
import { validateOutputForRequest, type ExecutionV2, type ExecutionV3 } from '../mp-003-contract.js'
import { validateFrameInterval, mediaTimeSeconds } from '../media-clock.js'
import type { Artifact, Step } from './hypit-ledger.js'
import { byteLimit, invalidOutput, type Session } from './hypit-runtime.js'

type Frame = NonNullable<ExecutionV2['output']>
type Clip = NonNullable<ExecutionV3['output']>
export function sizing(cell: number) {
  return { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: cell }, quality: 85 } as const
}
function validateClip(s: Session, o: Clip) {
  if (
    !validMediaOutputV3(o) ||
    o.format !== 'mp4' ||
    o.byteSize > byteLimit ||
    o.sourceObjectVersions.length !== 1 ||
    o.sourceObjectVersions[0] !== s.order.versionId
  )
    return invalidOutput()
  const { durationPts, timeBaseNumerator, timeBaseDenominator } = o
  s.progress.duration = { durationPts, timeBaseNumerator, timeBaseDenominator }
}
function hit(s: Session, step: Step, o: Frame) {
  const clock = s.progress.clock
  if (!clock || !step.point || s.plan.action !== 'tiles') return invalidOutput()
  const writeGrant = { contentType: 'image/jpeg' as const, maxBytes: 4 * 1024 * 1024 }
  const request = {
    assetVersionId: s.order.versionId,
    output: sizing(s.plan.spec.cell),
    transfer: { writeGrant, readGrants: [{ objectVersion: s.order.versionId }] },
  }
  if (validateOutputForRequest(o, request).length) return invalidOutput()
  const { actual } = o
  if (
    actual.timeBaseNumerator !== clock.timeBaseNumerator ||
    actual.timeBaseDenominator !== clock.timeBaseDenominator
  )
    return invalidOutput()
  const checked = validateFrameInterval({
    actual,
    interval: o.frameInterval,
    point: mediaTimeSeconds(step.point),
  })
  if (
    !checked.ok ||
    checked.interval.firstPts !== clock.firstPts ||
    BigInt(checked.interval.endPts) > BigInt(clock.firstPts) + BigInt(clock.durationPts)
  )
    return invalidOutput()
  return { frameNumber: checked.interval.index, pts: actual.pts, endPts: checked.interval.endPts }
}
export async function registerOutput(s: Session, step: Step, o: Frame | Clip) {
  if (o.objectVersion !== step.writeId || !o.width || !o.height) return invalidOutput()
  const frame = 'actual' in o
  if (frame !== (s.order.action === 'tiles')) return invalidOutput()
  const mark = frame ? hit(s, step, o) : undefined
  if (!frame) validateClip(s, o)
  const artifact = await complete(s, o, o.width, o.height)
  if (mark) {
    step.hit = mark
    step.image = artifact
  } else s.progress.pages = [{ ...artifact, indexes: [] }]
}
async function complete(s: Session, o: Frame | Clip, width: number, height: number): Promise<Artifact> {
  const { caller, assets } = s.runtime
  const frame = 'actual' in o
  const { sha256, byteSize } = o
  const { version } = await assets.completeWrite(caller, o.objectVersion, {
    sha256,
    fileName: frame ? 'frame.jpg' : 'clip.mp4',
  })
  const { versionId } = version
  if (
    version.status !== 'ready' ||
    versionId === s.order.versionId ||
    version.contentType !== o.contentType ||
    version.byteSize !== byteSize ||
    version.sha256 !== sha256
  )
    return invalidOutput()
  return {
    versionId,
    sha256,
    byteSize,
    width,
    height,
    contentType: frame ? 'image/jpeg' : 'video/mp4',
  }
}
export async function readArtifact(
  platform: Session['platform'],
  caller: Session['runtime']['caller'],
  item: Artifact,
) {
  if (item.byteSize > byteLimit) return invalidOutput()
  const { bytes, version } = await platform.downloadInput(caller, item.versionId, 'POPOST_MEDIA_INVALID')
  if (
    version.status !== 'ready' ||
    version.versionId !== item.versionId ||
    version.contentType !== item.contentType ||
    version.sha256 !== item.sha256 ||
    version.byteSize !== item.byteSize
  )
    return invalidOutput()
  if (bytes.length !== item.byteSize || createHash('sha256').update(bytes).digest('hex') !== item.sha256)
    return invalidOutput()
  return bytes
}
