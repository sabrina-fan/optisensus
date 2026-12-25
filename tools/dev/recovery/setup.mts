import { resolve } from 'node:path'
import { createDraft, createGenericTask, draftAction, expectStatus, getAsset } from './business.mts'
import { configureUsage, loginBusiness, uploadSyntheticVideo } from './api-helpers.mts'
import { mappingFromProbe, probeSource, readinessEnvelope, readinessInner } from './frame-helpers.mts'
import { generateSyntheticClip, generateSyntheticJpeg } from './media-fixtures.mts'
import { assertRecord } from './provider.mts'
import { addTimeline, check, futureIso, type DrillState } from './state.mts'
import { draftOfResponse } from './values.mts'

async function setupMedia(state: DrillState): Promise<void> {
  const mediaDir = resolve(state.env.runRoot, 'media')
  const [clipV1, clipV2, clipMissing, outputJpeg] = await Promise.all([
    generateSyntheticClip(mediaDir, 'source-v1', 'red', 1),
    generateSyntheticClip(mediaDir, 'source-v2', 'blue', 1),
    generateSyntheticClip(mediaDir, 'source-missing', 'green', 0.6),
    generateSyntheticJpeg(mediaDir, 'provider-output', 'blue'),
  ])
  state.media = { clipV1, clipV2, clipMissing, outputJpeg }
}

async function uploadSourceVersions(state: DrillState): Promise<void> {
  const v1 = await uploadSyntheticVideo(state, state.media.clipV1, '恢复演练源素材')
  addTimeline(state, 'core', 'asset_v1_uploaded', { assetId: v1.asset.id, versionId: v1.versionId })
  const v2 = await uploadSyntheticVideo(state, state.media.clipV2, '恢复演练源素材', String(v1.asset.id))
  addTimeline(state, 'core', 'asset_v2_uploaded', {
    assetId: v2.asset.id,
    versionId: v2.versionId,
    versionNumber: v2.version.versionNumber ?? null,
  })
  check(state, '素材 v1 已登记', v1.versionId.length > 0)
  state.source = { assetId: String(v1.asset.id), v1, v2 }
  const assetDetail = await getAsset(state.biz, state.source.assetId)
  const asset = assertRecord(assetDetail.asset, '素材详情')
  const versions = Array.isArray(asset.versions) ? asset.versions.filter((item) => item !== null) : []
  check(state, '素材版本历史包含 v1 与 v2', versions.length >= 2, `versions=${versions.length}`)
}

async function probeAndMapSource(state: DrillState): Promise<void> {
  const { probe, display, envelope } = await probeSource(
    state,
    state.source.assetId,
    state.source.v2.versionId,
  )
  state.probe = probe
  state.display = display
  state.sourceReadinessEnvelope = envelope
  state.mapping = mappingFromProbe(probe)
  state.requestPoint = {
    pts: state.mapping.frameStartPts,
    timeBaseNumerator: state.mapping.timeBaseNumerator,
    timeBaseDenominator: state.mapping.timeBaseDenominator,
  }
  const locatable = await readinessEnvelope(state, {
    kind: 'version',
    assetId: state.source.assetId,
    versionId: state.source.v2.versionId,
    mapping: state.mapping,
    requestPoint: state.requestPoint,
  })
  const inner = readinessInner(locatable)
  check(state, '源素材 v2 精确就绪', inner.state === 'locatable', JSON.stringify(inner).slice(0, 400))
  addTimeline(state, 'core', 'readiness_locatable', {
    versionId: state.source.v2.versionId,
    width: state.display.displayWidth ?? null,
    height: state.display.displayHeight ?? null,
  })
}

async function publishInitialDraft(state: DrillState): Promise<void> {
  const draftResponse = await createDraft(state.biz, {
    title: '恢复演练草稿',
    text: '断网前已发布内容',
    references: [{ assetId: state.source.assetId }],
  })
  const draft = draftOfResponse(draftResponse, '创建草稿', [201])
  const draftId = String(draft.draftId)
  const published = draftOfResponse(await draftAction(state.biz, draftId, 'publish', {}), '发布草稿', [200])
  check(state, '草稿发布成功', published.status === 'published', `status=${String(published.status)}`)
  state.ids.draft1 = draftId
  addTimeline(state, 'core', 'draft_published', { draftId, status: published.status })
}

function approvalTaskBody(state: DrillState) {
  return {
    contractVersion: '0.2.0',
    taskKind: 'node_frame',
    operation: 'media.frame',
    source: {
      assetId: state.source.assetId,
      versionId: state.source.v2.versionId,
      sha256: state.source.v2.sha256,
      byteSize: state.source.v2.byteSize,
      objectVersion: state.source.v2.versionId,
      authorizationExpiresAt: futureIso(),
      width: Number(state.display.displayWidth),
      height: Number(state.display.displayHeight),
    },
    selection: { strategy: 'timestamp', point: { ...state.requestPoint } },
    output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 88 },
    write: { contentType: 'image/jpeg', maxBytes: 8_388_608 },
    retryPolicy: {
      maxAttempts: 4,
      baseDelayMs: 100,
      maxDelayMs: 1000,
      retryOn: ['RATE_LIMITED', 'UNAVAILABLE', 'TIMEOUT'],
    },
    requiresApproval: true,
  }
}

async function createApprovalTask(state: DrillState, suffix: string, intentKey: string): Promise<string> {
  const response = await createGenericTask(state.biz, { ...approvalTaskBody(state), intentKey })
  const body = expectStatus(response, [201], `创建${suffix}审批任务`)
  return String(assertRecord(body.task, `${suffix}任务`).id)
}

async function createApprovalTasks(state: DrillState): Promise<void> {
  const rejectTaskId = await createApprovalTask(state, '待拒绝', `qa-rec-approval-reject-${state.env.runId}`)
  const approveTaskId = await createApprovalTask(
    state,
    '待批准',
    `qa-rec-approval-approve-${state.env.runId}`,
  )
  state.ids.taskReject = rejectTaskId
  state.ids.taskApprove = approveTaskId
  addTimeline(state, 'core', 'approval_tasks_created', {
    taskReject: rejectTaskId,
    taskApprove: approveTaskId,
  })
}

export async function setupCoreState(state: DrillState): Promise<void> {
  await loginBusiness(state)
  state.phases.usageConfig = await configureUsage(state)
  await setupMedia(state)
  await uploadSourceVersions(state)
  await probeAndMapSource(state)
  await publishInitialDraft(state)
  await createApprovalTasks(state)
}
