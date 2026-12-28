import { visionStage, type VisionActor } from './vision-stage.js'
import { VisionRun, isStudyComplete, withVisionOrder } from './vision-run.js'
import { createHash, randomUUID } from 'node:crypto'
import { canonicalJson } from '../mp-003-contract.js'
import { hasExactKeys, isRecord, matchesPattern, MP005_PATTERNS } from '../mp-005-contract-base.js'
import type { ReferenceContextService } from '../reference-context.service.js'
import type { ReferenceModelService } from '../reference-model.service.js'
import type { ReferencePlatformService } from '../reference-platform.service.js'
import { accessibleVideoLink } from '../reference-http-records.js'
import type { ReferenceAnalysisRecord } from './types.js'
import { ReferenceError } from './errors.js'
import { visionFrames } from './vision-frames.js'
import { visionInput, type VisionInput } from './vision-input.js'

type Study = Awaited<ReturnType<ReferenceModelService['vision']>>['body']
type Session = Study & {
  id: string
  createdAt: string
  profileKey: string
  configVersion: number
  parentId: string | null
  script: string
  video: VisionInput['video']
  reference: VisionInput['reference']
}
type Services = {
  context: ReferenceContextService
  platform: ReferencePlatformService
  model: ReferenceModelService
}

function invalid(): never {
  throw new ReferenceError('CY_REFERENCE_INVALID_INPUT', '图文研究请求无效')
}
function conflict(): never {
  throw new ReferenceError('CY_REFERENCE_REQUEST_CONFLICT', '请重新打开当前版本')
}
function hash(value: unknown) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex')
}

function sessionOf(record: ReferenceAnalysisRecord) {
  const source = record.source as typeof record.source & { vision?: Session }
  if (!source.vision || source.vision.id !== record.id) invalid()
  return source.vision
}

function stageKey(record: ReferenceAnalysisRecord) {
  return (record.source as { stageKey?: string }).stageKey
}

async function authorize(context: ReferenceContextService, actor: VisionActor, row: ReferenceAnalysisRecord) {
  const entry = sessionOf(row)
  const expected = stageKey(row)
  const assets = await context.assetStore()
  await accessibleVideoLink(assets, actor, entry.video)
  await accessibleVideoLink(assets, actor, entry.reference)
  if (expected) {
    const stage = await visionStage(context, actor, {
      video: entry.video,
      reference: entry.reference,
      session: { configVersion: entry.configVersion },
    })
    if (stage?.token !== expected)
      throw new ReferenceError('CY_REFERENCE_ASSET_VERSION_UNAVAILABLE', '阶段版本已更新')
  }
}

export async function history(context: ReferenceContextService, actor: VisionActor) {
  const rows = await (await context.store()).visionHistory(actor, actor.userId)
  const sessions: Session[] = []
  for (const row of rows) {
    try {
      await authorize(context, actor, row)
      sessions.push(sessionOf(row))
    } catch (error) {
      if (!(error instanceof ReferenceError) || !error.code.startsWith('CY_REFERENCE_ASSET_')) throw error
    }
  }
  return { status: 200, body: { status: 'ok', sessions } }
}

function webInput(raw: Record<string, unknown>) {
  if (!hasExactKeys(raw, ['video', 'reference', 'profileKey', 'idempotencyKey', 'command', 'draft']))
    invalid()
  const { draft, command } = raw
  if (!isRecord(draft) || !hasExactKeys(draft, ['ack', 'parentId', 'configVersion', 'script'])) invalid()
  const { parentId, configVersion, script } = readDraft(draft)
  if (
    command === 'start'
      ? parentId !== null
      : command !== 'rechoose' || !matchesPattern(parentId, MP005_PATTERNS.profileKey)
  )
    invalid()
  return { parentId: parentId as string | null, configVersion, script }
}

async function prepare(
  services: Services,
  actor: VisionActor,
  raw: Record<string, unknown>,
  draft: ReturnType<typeof webInput>,
) {
  const { video, reference, profileKey, idempotencyKey } = raw
  if (
    !isRecord(video) ||
    !matchesPattern(video.assetId, MP005_PATTERNS.profileKey) ||
    !matchesPattern(video.versionId, MP005_PATTERNS.profileKey)
  )
    invalid()
  const assets = await services.context.assetStore()
  const { link } = await accessibleVideoLink(assets, actor, {
    assetId: video.assetId,
    versionId: video.versionId,
  })
  const probe = await services.platform.probe(actor, link)
  const fps = probe.frameRateNumerator / probe.frameRateDenominator
  const frames = Math.round(((probe.durationPts * probe.timeBaseNumerator) / probe.timeBaseDenominator) * fps)
  const version = hash([video, reference, draft.script, draft.parentId]).slice(0, 16)
  const project = {
    taskId: actor.projectId,
    version,
    frames,
    fps,
    width: probe.width,
    height: probe.height,
    script: draft.script,
    captions: [],
    seen: [],
    options: [],
  }
  const input: VisionInput = visionInput({
    video,
    reference,
    profileKey,
    idempotencyKey,
    command: 'start',
    project,
  })
  input.session = { configVersion: draft.configVersion }
  if (draft.parentId) await resume(services, actor, input, draft.parentId)
  return input
}

export async function runVision(services: Services, actor: VisionActor, body: unknown) {
  const { context, platform, model } = services
  const assets = await context.assetStore()
  if (!isRecord(body) || !Object.hasOwn(body, 'draft')) {
    const input = visionInput(body)
    const stage = await visionStage(context, actor, input)
    return model.vision(actor, input, await visionFrames(assets, actor, platform, input, { stage }))
  }
  const draft = webInput(body)
  if (!matchesPattern(body.idempotencyKey, MP005_PATTERNS.profileKey)) invalid()
  const order = hash([
    actor.workspaceId,
    actor.ownerNamespace,
    actor.projectId,
    actor.userId,
    body.idempotencyKey,
  ])
  return withVisionOrder(order, () => study(services, actor, body, draft))
}

async function prepareBound(
  services: Services,
  actor: VisionActor,
  body: Record<string, unknown>,
  draft: ReturnType<typeof webInput>,
  existing: ReferenceAnalysisRecord | null,
) {
  const input = await prepare(services, actor, body, draft)
  const stage = await visionStage(services.context, actor, input)
  if (existing && stageKey(existing) !== stage?.token) conflict()
  if (draft.parentId && input.session?.parentStage !== stage?.token) conflict()
  return { input, stage }
}

async function study(
  services: Services,
  actor: VisionActor,
  body: Record<string, unknown>,
  draft: ReturnType<typeof webInput>,
) {
  const { context, platform, model } = services
  const store = await context.store()
  const requestKey = 'vision/' + hash([actor.userId, body.idempotencyKey])
  const bindingKey = hash(body)
  const existing = await store.findAnalysisByRequestKey(actor, requestKey)
  if (existing && (existing.bindingKey !== bindingKey || existing.createdByUserId !== actor.userId))
    conflict()
  if (existing && isStudyComplete(existing)) {
    const session = sessionOf(existing)
    await authorize(context, actor, existing)
    return { status: 200, body: { status: 'ok', session, replayed: true } }
  }
  const { input, stage } = await prepareBound(services, actor, body, draft, existing)
  const run = new VisionRun(store)
  const frames = await visionFrames(await context.assetStore(), actor, platform, input, { stage, run })
  const entry: ReferenceAnalysisRecord = {
    scope: actor,
    id: existing?.id ?? 'cyref-vis-' + randomUUID(),
    requestKey,
    bindingKey,
    source: { ...frames.source, ...(stage && { stageKey: stage.token }) },
    probe: frames.probe,
    interval: input.reference,
    frames: [],
    createdByUserId: actor.userId,
    createdAt: new Date().toISOString(),
  }
  await run.acquire(entry, existing)
  try {
    const result = await model.vision(actor, input, frames)
    await frames.recheck()
    const session: Session = {
      ...result.body,
      ...draft,
      id: entry.id,
      createdAt: new Date().toISOString(),
      video: input.video,
      reference: input.reference,
      profileKey: input.profileKey,
    }
    const source = { ...entry.source, vision: session }
    await run.publish({ ...entry, source, createdAt: session.createdAt, frames: frames.initial })
    return { status: 201, body: { status: 'ok', session, replayed: false } }
  } catch (error) {
    await run.suspend()
    throw error
  }
}

export async function sessionFrames(
  context: ReferenceContextService,
  platform: ReferencePlatformService,
  actor: VisionActor,
  id: string,
) {
  const row = (await (await context.store()).visionHistory(actor, actor.userId)).find(
    (entry) => entry.id === id,
  )
  if (!row) throw new ReferenceError('CY_REFERENCE_ANALYSIS_NOT_FOUND', '研究记录不存在或无权访问')
  await authorize(context, actor, row)
  const granted = await platform.framePlaybacks(actor, row.frames)
  const frames = row.frames.map((f) => ({ time: f.actualSeconds, url: granted.get(f.index)?.url }))
  return { status: 200, body: { status: 'ok', frames } }
}

function readDraft(draft: Record<string, unknown>) {
  if (draft.ack !== true || typeof draft.script !== 'string' || Array.from(draft.script).length > 9000)
    invalid()
  const { parentId, configVersion, script } = draft
  if (typeof configVersion !== 'number' || !Number.isSafeInteger(configVersion) || configVersion < 1)
    invalid()
  return { parentId, configVersion, script }
}

async function resume(services: Services, actor: VisionActor, input: VisionInput, parentId: string) {
  if (!input.session) invalid()
  const previous = (await (await services.context.store()).visionHistory(actor, actor.userId)).find(
    (row) => row.id === parentId,
  )
  if (!previous) conflict()
  const parent = sessionOf(previous)
  if (
    parent.profileKey !== input.profileKey ||
    parent.configVersion !== input.session.configVersion ||
    parent.script !== input.project.script ||
    hash([parent.video, parent.reference]) !== hash([input.video, input.reference])
  )
    conflict()
  input.command = 'rechoose'
  input.project.seen = [parent.id]
  const previousStage = stageKey(previous)
  if (previousStage) input.session.parentStage = previousStage
  input.session.previous = JSON.stringify(parent.analysis)
}
