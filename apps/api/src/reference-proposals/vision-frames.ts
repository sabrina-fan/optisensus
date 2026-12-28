import type { VisionStage, VisionActor } from './vision-stage.js'
import type { VisionRun } from './vision-run.js'
import { mediaTimeSeconds, probeStartSeconds, subtractRational } from '../media-clock.js'
import type { AssetStore } from '../asset-store.js'
import type { ProbeResultV3 } from '../mp-003-contract.js'
import { mapPreviewTime } from '../mp-003-preview.js'
import { resolveAuthorizedSample } from '../mp-005-sample.js'
import { accessibleVideoLink, sourceSnapshot } from '../reference-http-records.js'
import type { ReferencePlatformService } from '../reference-platform.service.js'
import { ReferenceError } from './errors.js'
import type { ReferenceFrame } from './types.js'
import { visionPrompt, visionSeconds, type VisionInput } from './vision-input.js'

export type VisionFrames = Awaited<ReturnType<typeof visionFrames>>

function duration(probe: ProbeResultV3) {
  return (probe.durationPts * probe.timeBaseNumerator) / probe.timeBaseDenominator
}

function sampleTimes(length: number, fractions: number[], start = 0, end = length) {
  if (start >= length || end > length + 0.04)
    throw new ReferenceError('CY_REFERENCE_INTERVAL_OUT_OF_RANGE', '指定的参考时间超出参考片时长。')
  const span = Math.min(length, end) - start
  return fractions.map((f) => Math.min(start + span * f, Math.max(0, length - 0.08)))
}

function initialTimes(
  probes: Record<'video' | 'reference', ProbeResultV3>,
  interval: VisionInput['reference'],
) {
  const { startSeconds, endSeconds } = interval
  const video = sampleTimes(duration(probes.video), [0.15, 0.57, 0.83])
  const reference = sampleTimes(
    duration(probes.reference),
    [0.11, 0.33, 0.56, 0.78, 0.92],
    startSeconds,
    endSeconds,
  )
  return { video, reference }
}

export async function visionFrames(
  store: AssetStore,
  actor: VisionActor,
  platform: ReferencePlatformService,
  input: VisionInput,
  { stage, run }: { stage: VisionStage; run?: VisionRun },
) {
  const authorize = (role: 'video' | 'reference') => checkSource(store, actor, input[role])
  const links = { video: await authorize('video'), reference: await authorize('reference') }
  const probes = {
    video: await platform.probe(actor, links.video),
    reference: await platform.probe(actor, links.reference),
  }
  const { video, reference } = initialTimes(probes, input.reference)
  if (
    stage &&
    (stage.original.sha256 !== links.video.sha256 ||
      stage.original.byteSize !== links.video.byteSize ||
      stage.reference?.sha256 !== links.reference.sha256)
  )
    throw new ReferenceError('CY_REFERENCE_ASSET_VERSION_UNAVAILABLE', '片源版本已变化')
  async function recheck() {
    await stage?.recheck()
    for (const role of ['video', 'reference'] as const) {
      const fresh = await authorize(role)
      if (fresh.sha256 !== links[role].sha256 || fresh.byteSize !== links[role].byteSize)
        throw new ReferenceError('CY_REFERENCE_ASSET_VERSION_UNAVAILABLE', '素材版本已变化')
    }
  }
  const source = sourceSnapshot(
    (await accessibleVideoLink(store, actor, input.reference)).asset,
    links.reference,
    probes.reference,
  )
  const prompt = visionPrompt(input, video, reference)

  const sources: Sources = new Map([
    ['video', { link: links.video, probe: probes.video }],
    ['reference', { link: links.reference, probe: probes.reference }],
  ])
  const context = { platform, actor, sources, stage, run, recheck, interval: input.reference }
  await preflight(context, [
    { asset: 'video', times: video },
    { asset: 'reference', times: reference },
  ])
  return {
    video,
    reference,
    prompt,
    source,
    probe: probes.reference,
    recheck,
    aliases: [...(stage?.outputs.keys() ?? [])],
    preflight: (plans: Plan[]) => preflight(context, plans),
    ...captureFrames(context, reference),
  }
}

type Sources = Map<string, { link: Parameters<ReferencePlatformService['probe']>[1]; probe: ProbeResultV3 }>
type Plan = { asset: string; times: number[] }
type CaptureContext = {
  platform: ReferencePlatformService
  actor: VisionActor
  sources: Sources
  stage: VisionStage
  interval: VisionInput['reference']
  run: VisionRun | undefined
  recheck: () => Promise<void>
}

// 先量化到平台的毫秒和时间基，再核对实际请求点，避免 5.9999 被送成区间外的 6 秒。
function readableTime(probe: ProbeResultV3, time: number, interval?: VisionInput['reference']) {
  const seconds = visionSeconds(time, 3)
  const mapped = mapPreviewTime(probe, seconds)
  if (!mapped.ok || time >= duration(probe)) return false
  if (!interval) return true
  const { pts, timeBaseNumerator, timeBaseDenominator } = mapped.selection.point
  const point = (pts * timeBaseNumerator) / timeBaseDenominator
  return [time, Number(seconds), point].every((t) => t >= interval.startSeconds && t < interval.endSeconds)
}

// 先验证整批，避免后一个目标非法时已对前一个目标发出取帧任务。
async function preflight({ stage, platform, actor, sources, interval }: CaptureContext, plans: Plan[]) {
  for (const { asset, times } of plans) {
    const artifact = stage?.outputs.get(asset)
    if (stage && artifact && !sources.has(asset)) {
      const link = {
        platformVersionId: artifact.outputVersionId,
        sha256: artifact.outputSha256,
        byteSize: artifact.outputBytes,
      }
      const probe = await platform.probe(actor, link)
      for (const [name, entry] of stage.outputs) if (entry === artifact) sources.set(name, { link, probe })
    }
    const item = sources.get(asset)
    if (
      !item ||
      times.some((t) => !readableTime(item.probe, t, asset === 'reference' ? interval : undefined))
    )
      throw new ReferenceError('CY_REFERENCE_MODEL_OUTPUT_INVALID', '片源或时间超出当前阶段范围')
  }
}

function captureFrames({ sources, platform, actor, run, recheck }: CaptureContext, reference: number[]) {
  const initial: ReferenceFrame[] = []
  async function extract(role: string, times: number[]) {
    const item = sources.get(role)
    if (!item) throw new ReferenceError('CY_REFERENCE_MODEL_OUTPUT_INVALID', '片源不可用')
    const { link, probe } = item
    const images = []
    for (const [index, time] of times.entries()) {
      await recheck()
      const mapped = mapPreviewTime(probe, visionSeconds(time, 3))
      if (!mapped.ok) throw new ReferenceError('CY_REFERENCE_FRAME_PLAN_INVALID', '取帧时间无效')
      const { selection, requestedSeconds, pointSeconds } = mapped
      const capture = () =>
        platform.extractFrame(
          actor,
          link,
          probe,
          { index, fraction: time / duration(probe), selection, requestedSeconds, pointSeconds },
          true,
        )
      const key = [role, link.platformVersionId, index, requestedSeconds].join('/')
      const frame = run ? await run.capture(key, capture) : await capture()
      if (role === 'reference' && times === reference) initial.push(frame)
      images.push(visionImage(frame, probe))
    }
    return images
  }

  return { initial, extract }
}

function visionImage(frame: ReferenceFrame, probe: ProbeResultV3) {
  const offset = subtractRational(mediaTimeSeconds(frame.actual), probeStartSeconds(probe))
  const actual = Number(offset.n) / Number(offset.d)
  return {
    actual,
    image: {
      type: 'image_asset',
      sample: {
        assetVersionId: frame.versionId,
        digest: frame.output.sha256,
        mediaType: frame.output.contentType,
      },
    },
  }
}

async function checkSource(store: AssetStore, actor: VisionActor, source: VisionInput['video']) {
  const { link } = await accessibleVideoLink(store, actor, source)
  const sample = await resolveAuthorizedSample(store, actor, source.assetId, source.versionId)
  if (sample.digest !== link.sha256)
    throw new ReferenceError('CY_REFERENCE_ASSET_VERSION_UNAVAILABLE', '视频版本不一致')
  return link
}
