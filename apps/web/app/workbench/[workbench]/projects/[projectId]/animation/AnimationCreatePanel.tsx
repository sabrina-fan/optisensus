'use client'

import { formatDuration } from '../../../../../../lib/animation-model.ts'
import type { AnimationOutputForm } from '../../../../../../lib/animation-types.ts'
import type { useAnimationSelection } from './use-animation-selection.ts'
import styles from './animation.module.css'

type SelectionState = ReturnType<typeof useAnimationSelection>

function outputSummary(output: AnimationOutputForm): string {
  const fps = output.fps > 0 ? output.fps : 1
  const seconds = Number.isFinite(output.frames / fps) ? output.frames / fps : 0
  return `${output.width}×${output.height} · ${output.fps}fps · ${output.frames} 帧 · ${formatDuration(seconds)}`
}

function OutputFields({
  output,
  busy,
  onPatch,
}: {
  output: AnimationOutputForm
  busy: string | null
  onPatch: (patch: Partial<AnimationOutputForm>) => void
}) {
  const fields = [
    ['width', '宽度（像素）', 'animation-width'],
    ['height', '高度（像素）', 'animation-height'],
    ['fps', '帧率（fps）', 'animation-fps'],
    ['frames', '总帧数', 'animation-frames'],
  ] as const
  return (
    <div className={styles.fieldGrid}>
      {fields.map(([key, label, testId]) => (
        <label key={key} className={styles.field}>
          {label}
          <input
            type="number"
            min={1}
            value={output[key]}
            disabled={busy !== null}
            data-testid={testId}
            onChange={(event) => onPatch({ [key]: Number(event.target.value) })}
          />
        </label>
      ))}
    </div>
  )
}

function SelectionFields({ selection, busy }: { selection: SelectionState; busy: string | null }) {
  const disabled = busy !== null || !selection.request
  return (
    <div className={styles.selectGrid}>
      <label className={styles.field}>
        编辑风格模板（自动取最新版本）
        <select
          value={selection.templateId}
          disabled={disabled || selection.activeTemplates.length === 0}
          data-testid="animation-template-select"
          data-version={selection.selectedTemplate?.latestVersion ?? ''}
          onChange={(event) => selection.setTemplateId(event.target.value)}
        >
          {selection.activeTemplates.map((template) => (
            <option key={template.templateId} value={template.templateId}>
              {template.name} · v{template.latestVersion}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        图片素材（冻结当前版本）
        <select
          value={selection.assetKey}
          disabled={disabled || selection.assetOptions.length === 0}
          data-testid="animation-asset-select"
          data-version-id={selection.selectedAsset?.versionId ?? ''}
          onChange={(event) => selection.setAssetKey(event.target.value)}
        >
          {selection.assetOptions.map((asset) => (
            <option key={`${asset.assetId}:${asset.versionId}`} value={`${asset.assetId}:${asset.versionId}`}>
              {asset.name} · {asset.fileName}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function AvailabilityWarnings({ selection }: { selection: SelectionState }) {
  return (
    <>
      {selection.activeTemplates.length === 0 ? (
        <p className={styles.warning} data-testid="animation-no-templates">
          项目暂无启用中的编辑风格模板，请先在模板页创建合法的动画配方模板。
        </p>
      ) : null}
      {selection.assetOptions.length === 0 ? (
        <p className={styles.warning} data-testid="animation-no-assets">
          项目暂无 PNG 或 JPEG 图片素材，请先在素材页上传图片后再创建动画快照。
        </p>
      ) : null}
    </>
  )
}

export function AnimationCreatePanel({
  selection,
  busy,
  canWrite,
  onCreate,
}: {
  selection: SelectionState
  busy: string | null
  canWrite: boolean
  onCreate: () => Promise<void>
}) {
  const template = selection.selectedTemplate
  const asset = selection.selectedAsset
  const buttonDisabled = !canWrite || busy !== null || !selection.request
  return (
    <section className={styles.panel} data-testid="animation-create-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>参数快照</p>
          <h2>创建冻结快照</h2>
          <p className={styles.note}>
            快照会冻结模板版本、模板内容摘要、素材版本与时间线参数；之后修改或停用模板都不改变既有快照与旧结果。
          </p>
        </div>
      </div>
      <AvailabilityWarnings selection={selection} />
      <SelectionFields selection={selection} busy={busy} />
      <OutputFields output={selection.output} busy={busy} onPatch={selection.patchOutput} />
      <div className={styles.summaryRow}>
        <span data-testid="animation-output-summary">{outputSummary(selection.output)}</span>
        <span className={styles.hint}>
          模板 {template?.name ?? '—'} v{template?.latestVersion ?? '—'} · 素材 {asset?.name ?? '—'}
        </span>
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--primary"
          disabled={buttonDisabled}
          data-testid="animation-create-snapshot"
          onClick={() => void onCreate()}
        >
          {busy === 'creating' ? '创建中…' : '创建参数快照'}
        </button>
        <span className={styles.hint}>创建后自动选中新快照，可分别生成预览与正式渲染。</span>
      </div>
    </section>
  )
}
