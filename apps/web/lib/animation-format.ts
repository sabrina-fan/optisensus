import type { PreviewAssetSummary } from './preview-model.ts'
import {
  ANIMATION_CONSISTENCY_CHECKS,
  ANIMATION_VERIFICATION_CHECKS,
  type AnimationAssetOption,
  type AnimationConsistency,
  type AnimationConsistencyCheck,
  type AnimationOutputForm,
  type AnimationRenderView,
  type AnimationTemplateSummary,
  type AnimationVerification,
  type AnimationVerificationCheck,
} from './animation-types.ts'

export type AnimationCheckView = { key: string; label: string; passed: boolean }

const VERIFICATION_LABELS: Record<AnimationVerificationCheck, string> = {
  snapshotDigest: '快照摘要',
  manifest: '渲染清单',
  renderRecipeDigest: '渲染配方摘要',
  recipeVersion: '配方版本',
  engine: '渲染引擎',
  templateVersion: '模板版本',
  effect: '动效',
  input: '输入素材',
  timeline: '时间轴',
  output: '输出规格',
  outputBytes: '输出字节与摘要',
  audio: '音频规格',
  font: '字体',
  fragment: '片段隔离',
  sandbox: '沙箱清理',
  license: '许可核准',
  storedRecord: '存储记录',
}

const CONSISTENCY_LABELS: Record<AnimationConsistencyCheck, string> = {
  sameSnapshot: '同一快照',
  sameRecipe: '同一配方摘要',
  sameTemplateVersion: '模板版本一致',
  sameEffect: '动效一致',
  sameTimeline: '时间轴一致',
  sameInput: '输入素材一致',
  sameOutputSpec: '输出规格一致',
  sameOutput: '输出文件一致',
  sameVersions: '引擎与配方版本一致',
  previewVerified: '预览核对通过',
  finalVerified: '正式核对通过',
}

const DEFAULT_OUTPUT: AnimationOutputForm = { width: 160, height: 90, fps: 2, frames: 2 }

export function defaultAnimationOutput(): AnimationOutputForm {
  return { ...DEFAULT_OUTPUT }
}

export function activeAnimationTemplates(
  templates: readonly AnimationTemplateSummary[],
): AnimationTemplateSummary[] {
  return templates.filter((entry) => entry.status === 'active')
}

export function defaultTemplateId(templates: readonly AnimationTemplateSummary[]): string {
  return activeAnimationTemplates(templates)[0]?.templateId ?? ''
}

export function animationAssetOptions(assets: readonly PreviewAssetSummary[]): AnimationAssetOption[] {
  const options: AnimationAssetOption[] = []
  for (const asset of assets) {
    const version = asset.currentVersion
    if (!version) continue
    const contentType = version.contentType.toLowerCase().trim()
    if (contentType !== 'image/png' && contentType !== 'image/jpeg') continue
    options.push({
      assetId: asset.id,
      versionId: version.versionId,
      name: asset.name,
      fileName: version.fileName,
      contentType,
      byteSize: version.byteSize,
      sha256: version.sha256,
    })
  }
  return options
}

export function assetSelectionKey(assetId: string, versionId: string): string {
  return `${assetId}:${versionId}`
}

export function findAnimationAsset(
  options: readonly AnimationAssetOption[],
  key: string,
): AnimationAssetOption | undefined {
  return options.find((entry) => assetSelectionKey(entry.assetId, entry.versionId) === key)
}

export type CreateSnapshotRequest = {
  template: { templateId: string; version: number }
  asset: { assetId: string; versionId: string }
  output: AnimationOutputForm
}

export function createSnapshotRequest(
  template: AnimationTemplateSummary | undefined,
  asset: AnimationAssetOption | undefined,
  output: AnimationOutputForm,
): CreateSnapshotRequest | undefined {
  if (!template || !asset) return undefined
  return {
    template: { templateId: template.templateId, version: template.latestVersion },
    asset: { assetId: asset.assetId, versionId: asset.versionId },
    output: { ...output },
  }
}

export function latestRenderOf(
  renders: readonly AnimationRenderView[],
  mode: 'preview' | 'final',
): AnimationRenderView | undefined {
  for (let index = renders.length - 1; index >= 0; index -= 1) {
    const render = renders[index]
    if (render?.mode === mode) return render
  }
  return undefined
}

export function verificationChecksOf(verification: AnimationVerification): AnimationCheckView[] {
  return ANIMATION_VERIFICATION_CHECKS.map((key) => ({
    key,
    label: VERIFICATION_LABELS[key],
    passed: verification.checks[key],
  }))
}

export function consistencyChecksOf(consistency: AnimationConsistency): AnimationCheckView[] {
  return ANIMATION_CONSISTENCY_CHECKS.map((key) => ({
    key,
    label: CONSISTENCY_LABELS[key],
    passed: consistency.checks[key],
  }))
}

export function passedCheckCount(checks: Readonly<Record<string, boolean>>): number {
  return Object.values(checks).filter((value) => value === true).length
}

export function checkCount(checks: Readonly<Record<string, boolean>>): number {
  return Object.keys(checks).length
}

export function verificationSummary(verification: AnimationVerification): string {
  if (verification.ok) {
    return `核对通过（${passedCheckCount(verification.checks)}/${checkCount(verification.checks)} 项）`
  }
  return `核对未通过：${verification.failures.join('、') || '存在失败项'}`
}

export function renderResultNotice(mode: 'preview' | 'final', verification: AnimationVerification): string {
  const label = animationModeLabel(mode)
  const passed = passedCheckCount(verification.checks)
  const total = checkCount(verification.checks)
  if (verification.ok) return `已生成${label}渲染，${passed}/${total} 项核对通过。`
  return `已生成${label}渲染，但核对未通过：${verification.failures.join('、') || '存在失败项'}。`
}

export function verifyResultNotice(mode: 'preview' | 'final', verification: AnimationVerification): string {
  const label = animationModeLabel(mode)
  const passed = passedCheckCount(verification.checks)
  const total = checkCount(verification.checks)
  if (verification.ok) return `${label}结果核对通过（${passed}/${total} 项）。`
  return `${label}结果核对未通过：${verification.failures.join('、') || '存在失败项'}。`
}

export function consistencySummary(consistency: AnimationConsistency): string {
  if (consistency.ok) {
    return `一致性核对通过（${passedCheckCount(consistency.checks)}/${checkCount(consistency.checks)} 项）`
  }
  return `一致性核对未通过：${consistency.failures.join('、') || '存在失败项'}`
}

export function shortDigest(digest: string, length = 12): string {
  return digest.length > length ? `${digest.slice(0, length)}…` : digest
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function formatDuration(seconds: number): string {
  return `${Number(seconds.toFixed(3))}s`
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', { hour12: false })
}

export function animationModeLabel(mode: 'preview' | 'final'): string {
  return mode === 'preview' ? '预览' : '正式'
}

export function recipeBadge(recipe: { id: string; version: number }): string {
  return `${recipe.id}@${recipe.version}`
}

export function templateBadge(template: { id: string; version: number }): string {
  return `${template.id}@${template.version}`
}
