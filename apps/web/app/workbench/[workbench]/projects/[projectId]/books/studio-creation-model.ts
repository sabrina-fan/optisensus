import { feeUnit, usageAmount, usageText, usageUnit } from '../../../../../../lib/usage-amount.ts'
import { unitLabel } from '../../../../../../lib/usage-units.ts'
import type {
  CreationBilling,
  CreationBillingTerm,
  CreationCatalog,
  CreationConfirmation,
  CreationFreeMeta,
  CreationModeId,
  CreationRun,
} from '../../../../../../lib/book-studio-creation-client.ts'

export type CreationAudio = {
  profile: import('../../../../../../lib/sound-types.ts').SoundProfile | ''
  online: boolean
}
export type CreationFormValues = {
  audio?: CreationAudio
  mode: CreationModeId
  styleIds: string[]
  sourceExportId: string
  brief: string
  profileKey: string
}

export type RequestBuild = { ok: true; request: Record<string, unknown> } | { ok: false; message: string }

function validBrief(brief: string) {
  return brief === '' || (brief.trim().length > 0 && Array.from(brief).length <= 500)
}

function allowsFootage(category?: string) {
  return category === 'live' || category === 'mixed'
}
export function buildCreationRequest(
  values: CreationFormValues,
  maxStyles: number,
  scope?: { projectId: string; category: string | undefined },
): RequestBuild {
  const result = buildModeRequest(values, maxStyles)
  if (result.ok && values.mode !== 'free' && scope && allowsFootage(scope.category))
    result.request.footageProjectId = scope.projectId
  if (!result.ok || !values.audio?.profile) return result
  const { profile, online } = values.audio
  return {
    ok: true,
    request: { ...result.request, soundProfile: profile, soundOnline: profile !== 'off' && online },
  }
}

function buildModeRequest(values: CreationFormValues, maxStyles: number): RequestBuild {
  if (values.mode === 'pick') {
    if (values.styleIds.length < 1 || values.styleIds.length > maxStyles) {
      return { ok: false, message: `请从风格图鉴中选择 1 至 ${maxStyles} 款不同风格。` }
    }
    return { ok: true, request: { mode: 'pick', styleIds: [...values.styleIds] } }
  }
  if (values.mode === 'follow') {
    if (values.sourceExportId.length === 0) {
      return { ok: false, message: '请选择本书可延续的历史成片。' }
    }
    return { ok: true, request: { mode: 'follow', sourceExportId: values.sourceExportId } }
  }
  if (values.mode === 'free') {
    if (!validBrief(values.brief)) {
      return { ok: false, message: '请填写不超过 500 字的自由创作要求。' }
    }
    if (values.profileKey.length === 0) {
      return { ok: false, message: '请选择可用的自由创作模型。' }
    }
    return {
      ok: true,
      request: { mode: 'free', brief: values.brief, profileKey: values.profileKey },
    }
  }
  return { ok: true, request: { mode: values.mode } }
}

const MODE_NAMES: Record<CreationModeId, string> = {
  smart: '智能匹配',
  random: '全库随机',
  pick: '指定风格',
  follow: '爆款延续',
  free: '自由创作',
}

export function modeNameOf(mode: CreationModeId): string {
  return MODE_NAMES[mode]
}

export function modeLabelOf(catalog: CreationCatalog | null, mode: CreationModeId): string {
  return catalog?.modes.find((entry) => entry.id === mode)?.label ?? modeNameOf(mode)
}

export function styleLabelOf(catalog: CreationCatalog | null, styleId: string): string {
  const style = catalog?.styles.find((entry) => entry.id === styleId)
  return style === undefined ? styleId : `${style.id} ${style.name}`
}

export function statusLabelOf(status: CreationRun['status']): string {
  if (status === 'awaiting-confirmation') return '待确认模型与计费'
  if (status === 'completed') return '已完成'
  return '已失败'
}

export function runModeSummary(run: CreationRun, catalog: CreationCatalog | null): string {
  const mode = modeLabelOf(catalog, run.mode)
  const batch = run.batchIndex === null ? '' : ` · 批量第 ${run.batchIndex} 条`
  return `${mode}${batch}`
}

export function confirmationBodyOf(
  confirmation: CreationConfirmation | null | undefined,
): { confirmationId: string; billingDigest: string; confirmed: true } | null {
  if (confirmation === null || confirmation === undefined) return null
  return {
    confirmationId: confirmation.id,
    billingDigest: confirmation.digest,
    confirmed: true,
  }
}

export function billingTermText(term: CreationBillingTerm): string {
  const amount = usageAmount(term, 'estimateAmount')
  if (amount === undefined) return '报价金额不一致或无效'
  if (amount === null) return '预估金额待核对'
  const label = term.unit === feeUnit ? usageUnit(term.unit) : unitLabel(term.unit)
  return formatTerm(term, label, usageText(term.unit, amount))
}

function formatTerm(term: CreationBillingTerm, label: string, estimate: string) {
  if (term.multiplierNumerator === term.multiplierDenominator && term.multiplierDenominator > 0) {
    return `${label}：按预估 ${estimate} 预留，按实际用量结算`
  }
  return `${label}：预留 ${estimate}，结算按实际用量 × ${term.multiplierNumerator}/${term.multiplierDenominator} 向上取整`
}

export function legacyBillingTerms(terms: readonly CreationBillingTerm[]) {
  return terms.flatMap((term) => {
    if (
      term.unit !== feeUnit ||
      term.estimateAmount == null ||
      usageAmount(term, 'estimateAmount') === undefined
    )
      return []
    return [formatTerm(term, unitLabel(term.unit), String(term.estimateAmount))]
  })
}

export function billingDescription(billing: CreationBilling) {
  if (billing.status === 'usage_only' || (billing.status === 'unmetered' && !billing.terms.length)) {
    return billing.description.includes('待核') ? billing.description : '费用待核。' + billing.description
  }
  let text = billing.description
  for (const term of billing.terms) {
    if (term.unit !== feeUnit || term.estimateAmount == null) continue
    const legacy = formatTerm(term, unitLabel(term.unit), String(term.estimateAmount))
    text = text.replaceAll(legacy, billingTermText(term))
    if (term.estimateAmountCny) {
      const current = formatTerm(term, usageUnit(term.unit), term.estimateAmountCny.amount)
      text = text.replaceAll(current, billingTermText(term))
    }
  }
  return text
}

export function showsBillingTerms(billing: CreationBilling): boolean {
  return billing.terms.length > 0 && (billing.status === undefined || billing.status === 'priced')
}

export function billingSummary(billing: CreationBilling | null | undefined): string {
  if (billing === null || billing === undefined) return '未提供计费条件'
  if (!showsBillingTerms(billing)) return billingDescription(billing) || '未配置定价规则'
  return billing.terms.map(billingTermText).join('；')
}

function modelEvidenceLines(free: CreationFreeMeta): string[] {
  if (free.model === undefined) return []
  const model = free.model
  return [`模型：${model.displayName}（${model.modelId}，${model.provider}）`]
}

function billingEvidenceLines(free: CreationFreeMeta): string[] {
  if (free.billing === undefined) return []
  const billing = free.billing
  return [`计费摘要：${billingDescription(billing)}`, `计费摘要值：${billing.digest}`]
}

function confirmationEvidenceLines(free: CreationFreeMeta): string[] {
  if (free.confirmation === undefined) return []
  const confirmation = free.confirmation
  const time = confirmation.confirmedAt === null ? '' : ` @ ${confirmation.confirmedAt}`
  return [`确认：${confirmation.id}${time}`]
}

function astEvidenceLines(free: CreationFreeMeta): string[] {
  if (free.ast === undefined) return []
  const ast = free.ast
  return [
    `AST：${ast.exports?.join(' / ') ?? ''} · 指纹 ${ast.fingerprint ?? ''} · 节点 ${String(ast.nodes ?? '')}`,
  ]
}

function sandboxEvidenceOf(free: CreationFreeMeta): string[] {
  const sandbox = free.sandbox
  if (sandbox === undefined) return []
  return [
    `沙箱：${sandbox.sandboxProfile ?? ''} · 帧 ${String(sandbox.frames ?? '')} · 外联拦截 ${String(sandbox.blockedRequests ?? 0)} · 临时目录已清理 ${String(sandbox.scratchCleaned === true)} · 可发布文件 ${String(sandbox.publishableFiles ?? 0)}`,
  ]
}

export function sandboxEvidenceLines(free: CreationFreeMeta | undefined): string[] {
  if (free === undefined) return []
  return [
    ...modelEvidenceLines(free),
    ...billingEvidenceLines(free),
    ...confirmationEvidenceLines(free),
    ...astEvidenceLines(free),
    ...sandboxEvidenceOf(free),
  ]
}
