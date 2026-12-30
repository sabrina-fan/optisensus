import { verifiedCurrency } from './jm-cny.ts'
import { asRecord, type JsonRecord } from './identity-client.ts'
import { isNonEmptyText, isNonNegativeInt, isPositiveInt, isText } from './narration-parse-primitives.ts'
import type {
  JmRemakeBlocker,
  JmRemakeCompositionRelation,
  JmRemakeCost,
  JmRemakeCurrentVersion,
  JmRemakeHistoricalReason,
  JmRemakeModel,
  JmRemakeOtherSegment,
  JmRemakePlan,
  JmRemakePreview,
  JmRemakeStaleSegment,
} from './jm-generation-types.ts'

const REMAKE_STATUSES = ['current', 'historical'] as const
const REMAKE_HISTORICAL_REASONS = ['segment_changed', 'superseded'] as const
const REMAKE_PLAN_MODES = ['standard', 'draft'] as const
const REMAKE_PRICING_STATUSES = ['configured', 'unverified'] as const
const REMAKE_RESOLUTIONS: readonly JmRemakePlan['resolution'][] = ['480p', '720p', '1080p']
const REMAKE_PREVIEW_SIGNATURE = /^[a-f0-9]{64}$/u

function oneOf<T extends string>(value: unknown, values: readonly T[]): T | undefined {
  return values.find((item) => item === value)
}

function nullableOneOf<T extends string>(value: unknown, values: readonly T[]): T | null | undefined {
  if (value === null) return null
  return oneOf(value, values)
}

function nullableNonEmpty(value: unknown, max: number): string | null | undefined {
  if (value === null) return null
  return isNonEmptyText(value, max) ? value : undefined
}

function isSignedInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function nullablePositiveInt(value: unknown): number | null | undefined {
  if (value === null) return null
  return isPositiveInt(value) ? value : undefined
}

function nullableNonNegativeInt(value: unknown): number | null | undefined {
  if (value === null) return null
  return isNonNegativeInt(value) ? value : undefined
}

function nullableSignedInt(value: unknown): number | null | undefined {
  if (value === null) return null
  return isSignedInt(value) ? value : undefined
}

export function tailBindingHint(code: unknown, message: string) {
  if (code === 'JM_GENERATION_REFERENCE_INVALID' && message.startsWith('尾帧缓存与当前首段版本不一致')) {
    return '尾帧与当前首段版本不一致。请打开“复核片段”，在第 1 段选择“绑定当前首段并提取尾帧”。'
  }
  return message
}

function parseRemakeBlocker(value: unknown): JmRemakeBlocker | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const valid = [isNonEmptyText(record.code, 128), isText(record.message, 1000)].every(Boolean)
  if (!valid) return undefined
  return { code: record.code as string, message: tailBindingHint(record.code, record.message as string) }
}

function parseRemakeBlockers(value: unknown): JmRemakeBlocker[] | undefined {
  if (!Array.isArray(value)) return undefined
  const blockers: JmRemakeBlocker[] = []
  for (const item of value) {
    const blocker = parseRemakeBlocker(item)
    if (!blocker) return undefined
    blockers.push(blocker)
  }
  return blockers
}

function parseRemakeCurrentVersion(value: unknown): JmRemakeCurrentVersion | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const valid = [
    isNonEmptyText(record.versionId, 128),
    isPositiveInt(record.versionNumber),
    isNonEmptyText(record.sha256, 256),
    isNonEmptyText(record.fileName, 512),
    isNonEmptyText(record.contentType, 128),
    isNonNegativeInt(record.byteSize),
  ].every(Boolean)
  if (!valid) return undefined
  return {
    versionId: record.versionId as string,
    versionNumber: record.versionNumber as number,
    sha256: record.sha256 as string,
    fileName: record.fileName as string,
    contentType: record.contentType as string,
    byteSize: record.byteSize as number,
  }
}

function parseRemakeOtherSegment(value: unknown): JmRemakeOtherSegment | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const activeVersionId = nullableNonEmpty(record.activeVersionId, 128)
  const versionNumber = nullablePositiveInt(record.versionNumber)
  const sha256 = nullableNonEmpty(record.sha256, 256)
  const fileName = nullableNonEmpty(record.fileName, 512)
  const byteSize = nullableNonNegativeInt(record.byteSize)
  const valid = [
    isPositiveInt(record.segmentIndex),
    record.unchanged === true,
    activeVersionId !== undefined,
    versionNumber !== undefined,
    sha256 !== undefined,
    fileName !== undefined,
    byteSize !== undefined,
  ].every(Boolean)
  if (!valid) return undefined
  return {
    segmentIndex: record.segmentIndex as number,
    activeVersionId: activeVersionId as string | null,
    versionNumber: versionNumber as number | null,
    sha256: sha256 as string | null,
    fileName: fileName as string | null,
    byteSize: byteSize as number | null,
    unchanged: true,
  }
}

function parseRemakeOtherSegments(value: unknown): JmRemakeOtherSegment[] | undefined {
  if (!Array.isArray(value)) return undefined
  const segments: JmRemakeOtherSegment[] = []
  for (const item of value) {
    const segment = parseRemakeOtherSegment(item)
    if (!segment) return undefined
    segments.push(segment)
  }
  return segments
}

function parseRemakeStaleSegment(value: unknown): JmRemakeStaleSegment | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const activeVersionNumber = nullablePositiveInt(record.activeVersionNumber)
  const valid = [
    isPositiveInt(record.segmentIndex),
    isPositiveInt(record.composedVersionNumber),
    activeVersionNumber !== undefined,
  ].every(Boolean)
  if (!valid) return undefined
  return {
    segmentIndex: record.segmentIndex as number,
    composedVersionNumber: record.composedVersionNumber as number,
    activeVersionNumber: activeVersionNumber as number | null,
  }
}

function parseRemakeStaleSegments(value: unknown): JmRemakeStaleSegment[] | undefined {
  if (!Array.isArray(value)) return undefined
  const segments: JmRemakeStaleSegment[] = []
  for (const item of value) {
    const segment = parseRemakeStaleSegment(item)
    if (!segment) return undefined
    segments.push(segment)
  }
  return segments
}

function parseRemakeComposition(value: unknown): JmRemakeCompositionRelation | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const latestCompositionId = nullableNonEmpty(record.latestCompositionId, 128)
  const latestVersionNumber = nullablePositiveInt(record.latestVersionNumber)
  const latestStatus = nullableOneOf(record.latestStatus, REMAKE_STATUSES)
  const latestHistoricalReason = nullableOneOf(record.latestHistoricalReason, REMAKE_HISTORICAL_REASONS)
  const latestStaleSegments = parseRemakeStaleSegments(record.latestStaleSegments)
  const afterStatus = nullableOneOf(record.afterStatus, REMAKE_STATUSES)
  const afterHistoricalReason = nullableOneOf(record.afterHistoricalReason, REMAKE_HISTORICAL_REASONS)
  const afterStaleSegments = parseRemakeStaleSegments(record.afterStaleSegments)
  const valid = [
    latestCompositionId !== undefined,
    latestVersionNumber !== undefined,
    latestStatus !== undefined,
    latestHistoricalReason !== undefined,
    latestStaleSegments !== undefined,
    afterStatus !== undefined,
    afterHistoricalReason !== undefined,
    afterStaleSegments !== undefined,
    typeof record.becomesHistorical === 'boolean',
  ].every(Boolean)
  if (!valid) return undefined
  return {
    latestCompositionId: latestCompositionId as string | null,
    latestVersionNumber: latestVersionNumber as number | null,
    latestStatus: latestStatus as 'current' | 'historical' | null,
    latestHistoricalReason: latestHistoricalReason as JmRemakeHistoricalReason | null,
    latestStaleSegments: latestStaleSegments as JmRemakeStaleSegment[],
    afterStatus: afterStatus as 'current' | 'historical' | null,
    afterHistoricalReason: afterHistoricalReason as JmRemakeHistoricalReason | null,
    afterStaleSegments: afterStaleSegments as JmRemakeStaleSegment[],
    becomesHistorical: record.becomesHistorical as boolean,
  }
}

function parseRemakePlan(value: unknown): JmRemakePlan | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const resolution = oneOf(record.resolution, REMAKE_RESOLUTIONS)
  const mode = oneOf(record.mode, REMAKE_PLAN_MODES)
  const valid = [
    resolution !== undefined,
    mode !== undefined,
    record.aspectRatio === '9:16',
    isPositiveInt(record.durationSec),
    isText(record.prompt, 16_000),
  ].every(Boolean)
  if (!valid) return undefined
  return {
    resolution: resolution as JmRemakePlan['resolution'],
    aspectRatio: '9:16',
    durationSec: record.durationSec as number,
    mode: mode as JmRemakePlan['mode'],
    prompt: record.prompt as string,
  }
}

function parseRemakeModel(value: unknown): JmRemakeModel | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const valid = [
    isNonEmptyText(record.profileKey, 128),
    isPositiveInt(record.configVersion),
    isNonEmptyText(record.modelId, 256),
  ].every(Boolean)
  if (!valid) return undefined
  return {
    profileKey: record.profileKey as string,
    configVersion: record.configVersion as number,
    modelId: record.modelId as string,
  }
}

type CostPricing = Pick<
  JmRemakeCost,
  | 'unit'
  | 'additionalEstimatedAmount'
  | 'pricingStatus'
  | 'pricingRuleId'
  | 'pricingRuleVersion'
  | 'ratePerSecond'
>

type CostTotals = Pick<
  JmRemakeCost,
  | 'taskBudget'
  | 'committedAmount'
  | 'remainingBefore'
  | 'remainingAfter'
  | 'accountAvailableBefore'
  | 'accountAvailableAfter'
  | 'shortfall'
  | 'accountShortfall'
>

function parseRemakeCostPricing(record: JsonRecord): CostPricing | undefined {
  const additional = nullableNonNegativeInt(record.additionalEstimatedAmount)
  const pricingStatus = oneOf(record.pricingStatus, REMAKE_PRICING_STATUSES)
  const pricingRuleId = nullableNonEmpty(record.pricingRuleId, 128)
  const pricingRuleVersion = nullablePositiveInt(record.pricingRuleVersion)
  const ratePerSecond = nullableNonNegativeInt(record.ratePerSecond)
  const valid = [
    record.unit === 'provider_fee_micros',
    additional !== undefined,
    pricingStatus !== undefined,
    pricingRuleId !== undefined,
    pricingRuleVersion !== undefined,
    ratePerSecond !== undefined,
  ].every(Boolean)
  if (!valid) return undefined
  return {
    unit: 'provider_fee_micros',
    additionalEstimatedAmount: additional as number | null,
    pricingStatus: pricingStatus as JmRemakeCost['pricingStatus'],
    pricingRuleId: pricingRuleId as string | null,
    pricingRuleVersion: pricingRuleVersion as number | null,
    ratePerSecond: ratePerSecond as number | null,
  }
}

function parseRemakeCostTotals(record: JsonRecord): CostTotals | undefined {
  const taskBudget = isNonNegativeInt(record.taskBudget) ? record.taskBudget : undefined
  const committedAmount = isNonNegativeInt(record.committedAmount) ? record.committedAmount : undefined
  const remainingBefore = isSignedInt(record.remainingBefore) ? record.remainingBefore : undefined
  const remainingAfter = nullableSignedInt(record.remainingAfter)
  const accountAvailableBefore = nullableSignedInt(record.accountAvailableBefore)
  const accountAvailableAfter = nullableSignedInt(record.accountAvailableAfter)
  const shortfall = isNonNegativeInt(record.shortfall) ? record.shortfall : undefined
  const accountShortfall = isNonNegativeInt(record.accountShortfall) ? record.accountShortfall : undefined
  const valid = [
    taskBudget !== undefined,
    committedAmount !== undefined,
    remainingBefore !== undefined,
    remainingAfter !== undefined,
    accountAvailableBefore !== undefined,
    accountAvailableAfter !== undefined,
    shortfall !== undefined,
    accountShortfall !== undefined,
  ].every(Boolean)
  if (!valid) return undefined
  return {
    taskBudget: taskBudget as number,
    committedAmount: committedAmount as number,
    remainingBefore: remainingBefore as number,
    remainingAfter: remainingAfter as number | null,
    accountAvailableBefore: accountAvailableBefore as number | null,
    accountAvailableAfter: accountAvailableAfter as number | null,
    shortfall: shortfall as number,
    accountShortfall: accountShortfall as number,
  }
}

const moneyKeys = [
  'additionalEstimatedAmount',
  'ratePerSecond',
  'taskBudget',
  'committedAmount',
  'remainingBefore',
  'remainingAfter',
  'shortfall',
  'accountAvailableBefore',
  'accountAvailableAfter',
  'accountShortfall',
] as const
// 未核价时旧微元差额只能填 0，两个人民币差额均明确为 null 才按未知校验。
function remakeMoney(record: JsonRecord, unpriced: boolean) {
  if (!unpriced || record.remainingAfter !== null || record.accountAvailableAfter !== null) return record
  if (record.shortfall !== 0 || record.accountShortfall !== 0) return record
  if (record.shortfall_cny !== null || record.account_shortfall_cny !== null) return record
  return { ...record, shortfall: null, accountShortfall: null }
}

function parseRemakeCost(value: unknown): JmRemakeCost | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const pricing = parseRemakeCostPricing(record)
  const totals = parseRemakeCostTotals(record)
  if (pricing === undefined || totals === undefined) return undefined
  const unpriced = pricing.additionalEstimatedAmount === null && pricing.pricingStatus === 'unverified'
  const currency = verifiedCurrency(remakeMoney(record, unpriced), moneyKeys)
  if (!currency) return undefined
  if (record.price_source === 'unknown' && unpriced)
    return { ...pricing, ...totals, ...currency, price_source: 'unknown' }
  return { ...pricing, ...totals, ...currency }
}

type RemakePreviewFields = Omit<JmRemakePreview, 'relation' | 'previewSignature'> & {
  previewSignature: string
}

function parseRemakePreviewFields(record: JsonRecord): RemakePreviewFields | undefined {
  const blockers = parseRemakeBlockers(record.blockers)
  const currentVersion = parseRemakeCurrentVersion(record.currentVersion)
  const otherSegments = parseRemakeOtherSegments(record.otherSegments)
  const plan = parseRemakePlan(record.plan)
  const model = parseRemakeModel(record.model)
  const cost = parseRemakeCost(record.cost)
  const composition = parseRemakeComposition(record.composition)
  const signature = record.previewSignature
  const valid = [
    isNonEmptyText(record.taskId, 128),
    isPositiveInt(record.taskVersion),
    isPositiveInt(record.segmentIndex),
    typeof record.eligible === 'boolean',
    blockers !== undefined,
    currentVersion !== undefined,
    isPositiveInt(record.nextVersionNumber),
    record.relation === 'replace_active_keep_history',
    otherSegments !== undefined,
    plan !== undefined,
    model !== undefined,
    cost !== undefined,
    composition !== undefined,
    typeof signature === 'string' && REMAKE_PREVIEW_SIGNATURE.test(signature),
  ].every(Boolean)
  if (!valid) return undefined
  return {
    taskId: record.taskId as string,
    taskVersion: record.taskVersion as number,
    segmentIndex: record.segmentIndex as number,
    eligible: record.eligible as boolean,
    blockers: blockers as JmRemakeBlocker[],
    currentVersion: currentVersion as JmRemakeCurrentVersion | null,
    nextVersionNumber: record.nextVersionNumber as number,
    otherSegments: otherSegments as JmRemakeOtherSegment[],
    plan: plan as JmRemakePlan | null,
    model: model as JmRemakeModel | null,
    cost: cost as JmRemakeCost,
    composition: composition as JmRemakeCompositionRelation | null,
    previewSignature: signature as string,
  }
}

export function parseRemakePreviewEnvelope(payload: unknown): JmRemakePreview | undefined {
  const body = asRecord(payload)
  if (!body) return undefined
  if (body.status !== 'ok') return undefined
  const preview = asRecord(body.preview)
  if (!preview) return undefined
  const fields = parseRemakePreviewFields(preview)
  if (fields === undefined) return undefined
  return { ...fields, relation: 'replace_active_keep_history' }
}
