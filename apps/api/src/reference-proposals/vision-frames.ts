import type { VisionRun } from './vision-run.js'
import { mediaTimeSeconds, probeStartSeconds, subtractRational } from '../media-clock.js'
import type { AssetStore } from '../asset-store.js'
import type { ProbeResultV3 } from '../mp-003-contract.js'
import { mapPreviewTime } from '../mp-003-preview.js'
import { resolveAuthorizedSample } from '../mp-005-sample.js'
import { accessibleVideoLink, sourceSnapshot } from '../reference-http-records.js'
import type { ReferencePlatformService } from '../reference-platform.service.js'
import { ReferenceError } from './errors.js'
import type { ReferenceFrame, ReferenceScope } from './types.js'
import { visionPrompt, visionSeconds, type VisionInput } from './vision-input.js'

export type VisionActor = ReferenceScope & { userId: string }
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

export async function visionFrames(
  store: AssetStore,
  actor: VisionActor,
  platform: ReferencePlatformService,
  input: VisionInput,
  run?: VisionRun,
) {
  const authorize = (role: 'video' | 'reference') => checkSource(store, actor, input[role])
  const links = { video: await authorize('video'), reference: await authorize('reference') }
  const probes = {
    video: await platform.probe(actor, links.video),
    reference: await platform.probe(actor, links.reference),
  }
  const { startSeconds, endSeconds } = input.reference
  const video = sampleTimes(duration(probes.video), [0.15, 0.57, 0.83])
  const reference = sampleTimes(
    duration(probes.reference),
    [0.11, 0.33, 0.56, 0.78, 0.92],
    startSeconds,
    endSeconds,
  )
  const initial: ReferenceFrame[] = []
  const source = sourceSnapshot(
    (await accessibleVideoLink(store, actor, input.reference)).asset,
    links.reference,
    probes.reference,
  )
  const prompt = visionPrompt(input, video, reference)
  async function extract(role: 'video' | 'reference', times: number[]) {
    const images = []
    for (const [index, time] of times.entries()) {
      const mapped = mapPreviewTime(probes[role], visionSeconds(time, 3))
      if (!mapped.ok) throw new ReferenceError('CY_REFERENCE_FRAME_PLAN_INVALID', '取帧时间无效')
      const { selection, requestedSeconds, pointSeconds } = mapped
      const capture = () =>
        platform.extractFrame(
          actor,
          links[role],
          probes[role],
          { index, fraction: time / duration(probes[role]), selection, requestedSeconds, pointSeconds },
          true,
        )
      const key = [role, links[role].platformVersionId, index, requestedSeconds].join('/')
      const frame = run ? await run.capture(key, capture) : await capture()
      if (role === 'reference' && times === reference) initial.push(frame)
      images.push(visionImage(frame, probes[role]))
    }
    return images
  }
  async function recheck() {
    await authorize('video')
    await authorize('reference')
  }
  return { video, reference, prompt, extract, recheck, initial, source, probe: probes.reference }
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
