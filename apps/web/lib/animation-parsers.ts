import {
  ANIMATION_CONSISTENCY_CHECKS,
  ANIMATION_VERIFICATION_CHECKS,
  type AnimationConsistency,
  type AnimationRecipeView,
  type AnimationRenderView,
  type AnimationSnapshotDetail,
  type AnimationSnapshotView,
  type AnimationTemplateDocument,
  type AnimationTemplateSummary,
  type AnimationTimeline,
  type AnimationVerification,
} from './animation-types.ts'

type RecordValue = Record<string, unknown>

function isObject(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function obj(value: unknown): RecordValue | undefined {
  return isObject(value) ? value : undefined
}

function hasNumbers(value: unknown, keys: readonly string[]): boolean {
  return isObject(value) && keys.every((key) => isNumber(value[key]))
}

function textArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

function checksRecord<K extends string>(value: unknown, keys: readonly K[]): Record<K, boolean> {
  if (!isObject(value)) throw new Error('动画核对响应异常')
  const result = {} as Record<K, boolean>
  for (const key of keys) {
    const checked = value[key]
    if (typeof checked !== 'boolean') throw new Error('动画核对响应异常')
    result[key] = checked
  }
  return result
}

type Checks = (record: RecordValue) => boolean[]

function shapeOk(value: unknown, checks: Checks): boolean {
  return isObject(value) && checks(value).every(Boolean)
}

function assertTimeline(value: unknown): asserts value is AnimationTimeline {
  if (!hasNumbers(value, ['width', 'height', 'fps', 'frames', 'durationSeconds'])) {
    throw new Error('动画时间线响应异常')
  }
}

function templateDocumentChecks(record: RecordValue): boolean[] {
  const recipe = obj(record.recipe)
  const font = obj(record.font)
  const audio = obj(record.audio)
  return [
    isText(record.format),
    isText(record.effect),
    isText(record.title),
    isText(recipe?.id),
    isNumber(recipe?.version),
    isText(font?.family),
    isText(audio?.mode),
  ]
}

function assertTemplateDocument(value: unknown): asserts value is AnimationTemplateDocument {
  if (!shapeOk(value, templateDocumentChecks)) throw new Error('动画模板快照响应异常')
}

function templateSnapshotChecks(record: RecordValue): boolean[] {
  return [
    isObject(record.snapshot),
    isText(record.templateId),
    isNumber(record.version),
    isText(record.name),
    isText(record.kind),
    isText(record.snapshotHash),
  ]
}

function assertTemplateSnapshot(value: unknown): void {
  if (!shapeOk(value, templateSnapshotChecks)) throw new Error('动画模板快照响应异常')
  const record = value as RecordValue
  assertTemplateDocument(record.snapshot)
}

function snapshotScalarChecks(record: RecordValue): boolean[] {
  return [
    isText(record.snapshotId),
    isText(record.snapshotDigest),
    isText(record.createdAt),
    isText(record.createdByUserId),
    isNumber(record.formatVersion),
    isText(record.engine),
    isText(record.effect),
    isText(record.title),
    isNumber(record.timeoutMs),
  ]
}

function snapshotRecipeChecks(record: RecordValue): boolean[] {
  const recipe = obj(record.recipe)
  const renderTemplate = obj(record.renderTemplate)
  const font = obj(record.font)
  const audio = obj(record.audio)
  return [
    isText(recipe?.id),
    isNumber(recipe?.version),
    isText(recipe?.label),
    isText(renderTemplate?.id),
    isNumber(renderTemplate?.version),
    isText(font?.family),
    isText(audio?.mode),
  ]
}

function snapshotInputChecks(record: RecordValue): boolean[] {
  const input = obj(record.input)
  const asset = obj(input?.asset)
  return [isText(input?.path), isObject(input?.asset), isText(asset?.assetId), isText(asset?.versionId)]
}

function snapshotChecks(record: RecordValue): boolean[] {
  return [...snapshotScalarChecks(record), ...snapshotRecipeChecks(record), ...snapshotInputChecks(record)]
}

function assertSnapshot(value: unknown): asserts value is AnimationSnapshotView {
  if (!shapeOk(value, snapshotChecks)) throw new Error('动画快照响应异常')
  const record = value as RecordValue
  assertTimeline(record.timeline)
  assertTemplateSnapshot(record.template)
}

function verificationChecks(record: RecordValue): boolean[] {
  return [
    typeof record.ok === 'boolean',
    textArray(record.failures),
    isText(record.snapshotDigest),
    isText(record.recipeDigest),
    isText(record.outputSha256),
    isNumber(record.outputBytes),
  ]
}

function assertVerification(value: unknown): asserts value is AnimationVerification {
  if (!shapeOk(value, verificationChecks)) throw new Error('动画核对响应异常')
  checksRecord((value as RecordValue).checks, ANIMATION_VERIFICATION_CHECKS)
}

function manifestTopChecks(record: RecordValue): boolean[] {
  return [
    isObject(record.template),
    isObject(record.versions),
    isObject(record.output),
    isObject(record.input),
    isObject(record.checks),
    isText(record.format),
    isNumber(record.version),
    typeof record.ok === 'boolean',
  ]
}

function manifestNestedChecks(record: RecordValue): boolean[] {
  const template = obj(record.template)
  return [
    isText(template?.id),
    isNumber(template?.version),
    isObject(record.sandbox),
    isObject(record.license),
  ]
}

function manifestChecks(record: RecordValue): boolean[] {
  return [...manifestTopChecks(record), ...manifestNestedChecks(record)]
}

function assertManifest(value: unknown): void {
  if (!shapeOk(value, manifestChecks)) throw new Error('动画渲染清单响应异常')
}

function playbackChecks(record: RecordValue): boolean[] {
  return [isText(record.url), isText(record.expiresAt)]
}

function assertPlayback(value: unknown): void {
  if (!shapeOk(value, playbackChecks)) throw new Error('动画播放授权响应异常')
}

function renderTopChecks(record: RecordValue): boolean[] {
  return [
    isObject(record.template),
    isObject(record.output),
    isText(record.renderId),
    isText(record.snapshotId),
    isText(record.snapshotDigest),
    record.mode === 'preview' || record.mode === 'final',
    isText(record.recipeDigest),
    isText(record.outputVersionId),
    isText(record.outputSha256),
    isNumber(record.outputBytes),
    isText(record.fileName),
    isText(record.createdAt),
  ]
}

function assertRender(value: unknown): asserts value is AnimationRenderView {
  if (!shapeOk(value, renderTopChecks)) throw new Error('动画渲染响应异常')
  const record = value as RecordValue
  assertVerification(record.verification)
  assertManifest(record.manifest)
  if (record.playback !== undefined) assertPlayback(record.playback)
}

function comparisonChecks(record: RecordValue): boolean[] {
  return [
    isObject(record.timeline),
    isText(record.renderId),
    isText(record.outputSha256),
    isNumber(record.outputBytes),
    typeof record.verificationOk === 'boolean',
    isObject(record.template),
    isNumber(obj(record.template)?.version),
  ]
}

function assertComparison(value: unknown): void {
  if (!shapeOk(value, comparisonChecks)) throw new Error('动画一致性响应异常')
  assertTimeline((value as RecordValue).timeline)
}

function consistencyChecks(record: RecordValue): boolean[] {
  return [
    typeof record.ok === 'boolean',
    textArray(record.failures),
    isText(record.snapshotId),
    isText(record.snapshotDigest),
    isObject(record.template),
  ]
}

function assertConsistency(value: unknown): asserts value is AnimationConsistency {
  if (!shapeOk(value, consistencyChecks)) throw new Error('动画一致性响应异常')
  const record = value as RecordValue
  checksRecord(record.checks, ANIMATION_CONSISTENCY_CHECKS)
  assertComparison(record.preview)
  assertComparison(record.final)
  assertTimeline(record.timeline)
}

function recipeEntryChecks(record: RecordValue): boolean[] {
  const effect = obj(record.effect)
  const font = obj(record.font)
  return [
    isText(record.id),
    isNumber(record.version),
    isText(record.label),
    isText(record.engine),
    isObject(record.effect),
    isText(effect?.id),
    isText(effect?.label),
    isObject(record.font),
    isText(font?.family),
    isObject(record.limits),
  ]
}

function templateEntryChecks(record: RecordValue): boolean[] {
  return [
    isText(record.templateId),
    isText(record.name),
    isNumber(record.latestVersion),
    record.status === 'active' || record.status === 'retired',
  ]
}

export function parseAnimationRecipes(payload: Record<string, unknown>): AnimationRecipeView[] {
  if (payload.status !== 'ok' || !Array.isArray(payload.recipes)) {
    throw new Error('动画配方响应异常')
  }
  return payload.recipes.map((raw) => {
    if (!shapeOk(raw, recipeEntryChecks)) throw new Error('动画配方响应异常')
    return raw as unknown as AnimationRecipeView
  })
}

export function parseAnimationTemplates(payload: Record<string, unknown>): AnimationTemplateSummary[] {
  if (payload.status !== 'ok' || !Array.isArray(payload.templates)) {
    throw new Error('动画模板列表响应异常')
  }
  return payload.templates.map((raw) => {
    if (!shapeOk(raw, templateEntryChecks)) throw new Error('动画模板列表响应异常')
    return raw as unknown as AnimationTemplateSummary
  })
}

export function parseAnimationSnapshots(payload: Record<string, unknown>): AnimationSnapshotView[] {
  if (payload.status !== 'ok' || !Array.isArray(payload.snapshots)) {
    throw new Error('动画快照列表响应异常')
  }
  return payload.snapshots.map((raw) => {
    assertSnapshot(raw)
    return raw
  })
}

export function parseAnimationSnapshotPayload(payload: Record<string, unknown>): AnimationSnapshotView {
  if (payload.status !== 'ok') throw new Error('动画快照响应异常')
  assertSnapshot(payload.snapshot)
  return payload.snapshot
}

export function parseAnimationSnapshotDetail(payload: Record<string, unknown>): AnimationSnapshotDetail {
  if (payload.status !== 'ok' || !Array.isArray(payload.renders)) {
    throw new Error('动画快照详情响应异常')
  }
  assertSnapshot(payload.snapshot)
  const renders = payload.renders.map((raw) => {
    assertRender(raw)
    return raw
  })
  return { snapshot: payload.snapshot, renders }
}

export function parseAnimationRenderPayload(payload: Record<string, unknown>): AnimationRenderView {
  if (payload.status !== 'ok') throw new Error('动画渲染响应异常')
  assertRender(payload.render)
  return payload.render
}

export function parseAnimationVerificationPayload(payload: Record<string, unknown>): AnimationVerification {
  if (payload.status !== 'ok') throw new Error('动画核对响应异常')
  assertVerification(payload.verification)
  return payload.verification
}

export function parseAnimationConsistencyPayload(payload: Record<string, unknown>): AnimationConsistency {
  if (payload.status !== 'ok') throw new Error('动画一致性响应异常')
  assertConsistency(payload.consistency)
  return payload.consistency
}
