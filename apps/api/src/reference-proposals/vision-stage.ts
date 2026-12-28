import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { activeScreenshotApprovalOf } from '../edit-approval/approvals.js'
import type { EditApprovalFlowRecord, RenderArtifact } from '../edit-approval/types.js'
import type { ReferenceContextService } from '../reference-context.service.js'
import { ReferenceError } from './errors.js'
import type { ReferenceScope } from './types.js'
import type { VisionInput } from './vision-input.js'

export type VisionActor = ReferenceScope & { userId: string }

function unavailable(): never {
  throw new ReferenceError(
    'CY_REFERENCE_ASSET_VERSION_UNAVAILABLE',
    '当前阶段成果不可用，请重新打开已授权版本',
  )
}

type StageInput = Pick<VisionInput, 'video' | 'reference'> &
  (
    | Pick<VisionInput, 'project' | 'session'>
    | { session: NonNullable<VisionInput['session']>; project?: never }
  )
function matches(flow: EditApprovalFlowRecord, actor: VisionActor, input: StageInput) {
  const { scope } = flow
  return (
    scope.workspaceId === actor.workspaceId &&
    scope.ownerNamespace === actor.ownerNamespace &&
    scope.workbench === actor.workbench &&
    scope.projectId === actor.projectId &&
    flow.createdByUserId === actor.userId &&
    sameFootage(flow.state, input)
  )
}
function sameFootage(state: EditApprovalFlowRecord['state'], input: StageInput) {
  const { original, referenceSource, referenceInterval } = state.binding
  return (
    original?.assetId === input.video.assetId &&
    original.versionId === input.video.versionId &&
    referenceSource?.assetId === input.reference.assetId &&
    referenceSource.versionId === input.reference.versionId &&
    referenceInterval?.startSeconds === input.reference.startSeconds &&
    referenceInterval.endSeconds === input.reference.endSeconds
  )
}

function checkedSample(state: EditApprovalFlowRecord['state']) {
  const { sample, screenshotSnapshot: snapshot } = state
  const approval = activeScreenshotApprovalOf(state)
  if (!sample || !snapshot || !approval || !isDeepStrictEqual(snapshot.binding, state.binding)) unavailable()
  if (
    !sameSample(approval, sample) ||
    sample.flowVersion !== snapshot.approvedVersion ||
    sample.approvalId !== null ||
    sample.approvedByUserId !== null ||
    sample.actorUserId !== approval.actorUserId
  )
    unavailable()
  return { sample, snapshot }
}

function checkedFinal({ state, version }: EditApprovalFlowRecord, sample: RenderArtifact, digest: string) {
  const { final } = state
  const decision = state.approvals.find(
    (a) => a.stage === 'sample' && a.status === 'active' && a.decision === 'approved',
  )
  if (
    !final ||
    !decision ||
    decision.id !== final.approvalId ||
    decision.actorUserId !== final.approvedByUserId ||
    decision.actorUserId !== final.actorUserId ||
    decision.version !== final.flowVersion ||
    final.flowVersion + 1 !== version ||
    decision.snapshotDigest !== digest ||
    !sameSample(decision, sample)
  )
    unavailable()

  return final
}
function sameSample(decision: EditApprovalFlowRecord['state']['approvals'][number], sample: RenderArtifact) {
  return decision.sampleRenderId === sample.renderId && decision.sampleOutputSha256 === sample.outputSha256
}

function checkedOutputs(flow: EditApprovalFlowRecord) {
  const { state, stage, version } = flow
  const { sample, snapshot } = checkedSample(state)
  const outputs = new Map<string, RenderArtifact>()
  function add(role: string, artifact: RenderArtifact) {
    if (
      !artifact.verification.ok ||
      artifact.verification.failures.length ||
      artifact.snapshotDigest !== state.binding.animationSnapshotDigest ||
      artifact.screenshotSnapshotDigest !== snapshot.digest ||
      !artifact.outputVersionId ||
      !/^[^/\\<>:"|?*\p{Cc}]{1,110}\.mp4$/iu.test(artifact.fileName)
    )
      unavailable()
    const alias = 'out/' + artifact.fileName
    if (outputs.has(alias)) unavailable()
    outputs.set(role, artifact)
    outputs.set(alias, artifact)
  }

  add('preview', sample)
  if (stage === 'final') {
    const final = checkedFinal(flow, sample, snapshot.digest)
    if (final.flowVersion !== sample.flowVersion + 1) unavailable()
    add('final', final)
  } else if (stage !== 'sample' || state.final || sample.flowVersion + 1 !== version) unavailable()
  return outputs
}

function stageToken(flow: EditApprovalFlowRecord, outputs: Map<string, RenderArtifact>, referenceId: string) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        flow.id,
        flow.version,
        flow.stage,
        referenceId,
        [...outputs].map(([key, a]) => [
          key,
          a.outputVersionId,
          a.outputSha256,
          a.outputBytes,
          a.screenshotSnapshotDigest,
        ]),
      ]),
    )
    .digest('hex')
}

export type VisionStage = Awaited<ReturnType<typeof visionStage>>

// 旧工程入口显式给出审批单和版本。网页只在原片、参考区间和本人项目唯一匹配时绑定。
export async function visionStage(context: ReferenceContextService, actor: VisionActor, input: StageInput) {
  const explicit = !input.session && input.project?.taskId.startsWith('eda_') ? input.project : undefined
  if (!explicit && !input.session) return
  const store = await context.approvalStore()
  async function current() {
    if (explicit) {
      const flow = await store.findFlow(actor, explicit.taskId)
      if (
        !flow ||
        flow.id !== explicit.taskId ||
        String(flow.version) !== explicit.version ||
        !matches(flow, actor, input)
      )
        unavailable()
      return flow
    }
    const rows = (await store.listFlows(actor)).filter((flow) => matches(flow, actor, input))
    return rows.length === 1 && rows[0]?.stage !== 'screenshots' ? rows[0] : undefined
  }
  async function resolve() {
    const flow = await current()
    if (!flow) return
    const outputs = checkedOutputs(flow)
    const original = flow.state.binding.original
    const assets = await context.assetStore()
    const ref = await assets.referenceFor(
      actor.projectId,
      input.video.assetId,
      actor.workspaceId,
      actor.ownerNamespace,
    )
    if (
      !original ||
      !ref ||
      ref.state !== 'active' ||
      ref.id !== original.referenceId ||
      ref.platformVersionId !== original.versionId
    )
      unavailable()
    const token = stageToken(flow, outputs, original.referenceId)
    return { outputs, token, original, reference: flow.state.binding.referenceSource }
  }
  const locked = await resolve()
  if (!locked) return
  return {
    ...locked,
    async recheck() {
      if ((await resolve())?.token !== locked.token) unavailable()
    },
  }
}
