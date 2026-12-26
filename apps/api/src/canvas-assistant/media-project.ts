import { remakeScenes } from './media-scenes.js'
import { asset } from './media-assets.js'
import type { AccessResult } from '../access-policy.js'
import type { DepthJobView } from '../depth-views.js'
import type { detailView } from '../remake-plan/views.js'
import type { MediaRequest, Outcome, Source } from './media-action.js'
import { deniedMedia, invalidMedia, identifier } from './media.js'
import { assistantFail } from './errors.js'

export function business<T>(response: AccessResult): T {
  if (response.status >= 500) return assistantFail('ASSISTANT_INVOCATION_FAILED', '媒体服务异常')
  if (response.status === 403 || response.status === 404) return deniedMedia()
  if (response.status >= 400) return invalidMedia()
  return response.body as T
}

export async function capture(req: MediaRequest, source: Source): Promise<Outcome> {
  const { services, route, args, options, key, canvas } = req
  const body = {
    ...options,
    trigger: 'canvas',
    idempotencyKey: key,
    assetId: source.assetId,
    versionId: source.versionId,
    canvasId: canvas.id,
    sourceNodeId: args.nodeId,
    expectedVersion: req.expectedVersion,
  }
  const read = (response: AccessResult) => business<{ job: DepthJobView }>(response).job
  let job = read(await services.depth.submit(route, body))
  if (req.recovering && job.status !== 'succeeded' && job.status !== 'failed' && job.status !== 'cancelled') {
    job = read(await services.depth.reconcileJob(route, job.id))
  }
  const { id, status, videoAvailable, writeback } = job
  return {
    jobId: id,
    status: status === 'succeeded' || status === 'failed' || status === 'cancelled' ? status : 'pending',
    videoAvailable,
    writeback: writebackSummary(writeback),
    code: job.error?.code,
  }
}

export async function analyze(req: MediaRequest, source: Source): Promise<Outcome> {
  const { services, route, key } = req
  const { assetId, versionId } = source
  const { reference } = business<{ reference: { id: string; sourceVersionId: string } }>(
    await services.remake.importReference(route, { assetId, versionId }),
  )
  if (reference.sourceVersionId !== versionId) deniedMedia()
  const { plan, version } = business<ReturnType<typeof detailView>>(
    await services.plans.createPlan(route, {
      requestKey: key,
      referenceId: reference.id,
      name: '画布参考片分析',
    }),
  )
  const { analysisStatus, planId, analysis } = plan
  const sound = analysis?.sound
  if (analysisStatus === 'pending' || analysisStatus === 'analyzing') return { status: 'pending', planId }
  if (analysisStatus === 'failed' || analysisStatus === 'cancelled') return { status: analysisStatus, planId }

  req.binding.analysisKey = key
  const shots = version.snapshot.shots.map(({ index, startFrame, endFrame, cameraLabel, confidence }) => ({
    index,
    startFrame,
    endFrame,
    cameraLabel,
    confidence,
  }))
  return {
    status: 'succeeded',
    fps: version.snapshot.fps,
    sound: sound
      ? { hasAudio: sound.hasAudio, silent: sound.silent, waveform: sound.waveform.slice(0, 512) }
      : null,
    analysisStatus,
    planId,
    nodeId: req.args.nodeId,
    sourceVersion: versionId,
    version: version.version,
    shots,
  }
}

export async function bindShots(req: MediaRequest) {
  const shots: Patches = []
  for (const { media, patch } of remakeScenes(req.args)) {
    if (!media) {
      shots.push(patch)
      continue
    }
    const sample = await asset(req, media, ['image', 'video'])
    shots.push({ ...patch, replacement: { assetId: sample.assetId, versionId: sample.assetVersionId } })
  }
  return shots
}
type Patches = Array<
  Record<string, unknown> & { index: number; replacement?: { assetId: string; versionId: string } }
>
type Snapshot = ReturnType<typeof detailView>['version']['snapshot']
function matchesDraft(snapshot: Snapshot, shots: Patches, args: MediaRequest['args']) {
  if (args.title !== undefined && snapshot.name !== args.title) return false
  if (args.sound !== undefined && snapshot.audio.sound !== args.sound) return false
  if (args.volume !== undefined && snapshot.audio.volume !== args.volume) return false
  return shots.every((patch) => {
    const saved = snapshot.shots[patch.index]
    return (
      saved &&
      Object.entries(patch).every(([k, v]) =>
        k === 'replacement'
          ? 'replacement' in patch && saved.replacement?.versionId === patch.replacement?.versionId
          : Reflect.get(saved, k) === v,
      )
    )
  })
}
export async function remakeDraft(
  req: MediaRequest,
  previous: Record<string, unknown>,
  shots: Patches,
): Promise<Outcome> {
  const {
    services: { plans },
    route,
    args,
  } = req
  const planId = identifier(previous.planId)
  const { version } = business<ReturnType<typeof detailView>>(await plans.getPlan(route, planId))
  const { snapshot } = version
  if (snapshot.sourceVersionId !== previous.sourceVersion) deniedMedia()
  if (snapshot.shots.length !== shots.length) return { status: 'failed', code: 'SHOT_COUNT_MISMATCH' }
  if (version.version !== previous.version) {
    if (
      !req.recovering ||
      version.version !== Number(previous.version) + 1 ||
      !matchesDraft(snapshot, shots, args)
    )
      return { status: 'failed', code: 'VERSION_CONFLICT' }
    return { status: 'succeeded', planId, version: version.version, requiresReview: true }
  }
  const audio = { sound: args.sound ?? snapshot.audio.sound, volume: args.volume ?? snapshot.audio.volume }
  const draft = business<ReturnType<typeof detailView>>(
    await plans.updatePlan(route, planId, {
      expectedVersion: version.version,
      name: args.title,
      shots,
      audio,
    }),
  )
  return { status: 'succeeded', planId, version: draft.version.version, requiresReview: true }
}

function writebackSummary(value: unknown) {
  if (!value || typeof value !== 'object') return null
  const { status, canvasVersion, nodeIds, edgeIds } = value as Record<string, unknown>
  return { status, canvasVersion, nodeIds, edgeIds }
}
