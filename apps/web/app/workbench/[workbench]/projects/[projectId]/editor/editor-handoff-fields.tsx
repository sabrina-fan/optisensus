'use client'

import type { EditorAssetOption } from '../../../../../../lib/editor-model.ts'
import type { DeliverySourceKind, HandoffForm } from '../../../../../../lib/editor-delivery-types.ts'
import styles from './editor.module.css'
import delivery from './editor-delivery.module.css'

type InputFieldProps = {
  label: string
  testId: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
}

function InputField({ label, testId, value, onChange, placeholder }: InputFieldProps) {
  return (
    <label className={delivery.deliveryField}>
      <span>{label}</span>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        data-testid={testId}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

type NumberFieldProps = {
  label: string
  testId: string
  value: number
  onChange: (value: number) => void
  step?: number
}

function NumberField({ label, testId, value, onChange, step }: NumberFieldProps) {
  return (
    <label className={delivery.deliveryField}>
      <span>{label}</span>
      <input
        type="number"
        min={1}
        step={step ?? 1}
        value={Number.isFinite(value) ? value : ''}
        data-testid={testId}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </label>
  )
}

export function validateHandoff(form: HandoffForm, hasVideo: boolean): string | null {
  if (!hasVideo) return '项目中没有可用的视频素材，请先上传源成片后再交接。'
  if (form.sourceId.trim().length === 0) return '请填写来源任务编号。'
  if (form.sourceKind === 'book-draft' && form.bookId.trim().length === 0) {
    return '图书草稿交接需要填写图书编号。'
  }
  const positiveInts = [form.sourceVersion, form.width, form.height, form.frameCount]
  if (!positiveInts.every((value) => Number.isSafeInteger(value) && value >= 1)) {
    return '来源版本、画幅与总帧数需为正整数。'
  }
  if (!Number.isFinite(form.fps) || form.fps <= 0) return '帧率需为大于 0 的数字。'
  return null
}

type Patch = (patch: Partial<HandoffForm>) => void

export function HandoffSelectFields({
  form,
  videos,
  selectedId,
  onPatch,
}: {
  form: HandoffForm
  videos: readonly EditorAssetOption[]
  selectedId: string
  onPatch: Patch
}) {
  return (
    <div className={delivery.deliveryGrid}>
      <label className={delivery.deliveryField}>
        <span>来源类型</span>
        <select
          value={form.sourceKind}
          data-testid="editor-handoff-kind"
          onChange={(event) => onPatch({ sourceKind: event.target.value as DeliverySourceKind })}
        >
          <option value="auto-edit">自动剪辑（auto-edit）</option>
          <option value="book-draft">图书草稿（book-draft）</option>
        </select>
      </label>
      <label className={delivery.deliveryField}>
        <span>源成片视频素材</span>
        <select
          value={selectedId}
          data-testid="editor-handoff-source-asset"
          onChange={(event) => onPatch({ sourceAssetId: event.target.value })}
        >
          {videos.length === 0 ? <option value="">暂无可用视频素材</option> : null}
          {videos.map((asset) => (
            <option key={asset.id} value={asset.id}>
              {asset.name} · {asset.currentVersion.fileName}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function HandoffTaskFields({ form, onPatch }: { form: HandoffForm; onPatch: Patch }) {
  return (
    <>
      <InputField
        label="来源任务编号"
        testId="editor-handoff-source-id"
        value={form.sourceId}
        placeholder="例如 auto-task-1 或 book-draft-1"
        onChange={(sourceId) => onPatch({ sourceId })}
      />
      <NumberField
        label="来源版本"
        testId="editor-handoff-source-version"
        value={form.sourceVersion}
        onChange={(sourceVersion) => onPatch({ sourceVersion })}
      />
      <InputField
        label="来源任务标题"
        testId="editor-handoff-source-title"
        value={form.sourceTitle}
        onChange={(sourceTitle) => onPatch({ sourceTitle })}
      />
      {form.sourceKind === 'book-draft' ? (
        <InputField
          label="图书编号"
          testId="editor-handoff-book-id"
          value={form.bookId}
          placeholder="图书详情返回的 book id"
          onChange={(bookId) => onPatch({ bookId })}
        />
      ) : null}
    </>
  )
}

export function HandoffMetaFields({ form, onPatch }: { form: HandoffForm; onPatch: Patch }) {
  return (
    <>
      <InputField
        label="交接工程名称（可选）"
        testId="editor-handoff-project-name"
        value={form.projectName}
        placeholder="留空则由服务端生成"
        onChange={(projectName) => onPatch({ projectName })}
      />
      <InputField
        label="初版字幕（可选）"
        testId="editor-handoff-subtitle"
        value={form.initialSubtitle}
        placeholder="写入修订 0 的首条字幕"
        onChange={(initialSubtitle) => onPatch({ initialSubtitle })}
      />
    </>
  )
}

export function HandoffSizeFields({ form, onPatch }: { form: HandoffForm; onPatch: Patch }) {
  return (
    <div className={styles.fieldGrid}>
      <NumberField
        label="画幅宽度"
        testId="editor-handoff-width"
        value={form.width}
        onChange={(width) => onPatch({ width })}
      />
      <NumberField
        label="画幅高度"
        testId="editor-handoff-height"
        value={form.height}
        onChange={(height) => onPatch({ height })}
      />
      <NumberField
        label="帧率"
        testId="editor-handoff-fps"
        value={form.fps}
        step={0.01}
        onChange={(fps) => onPatch({ fps })}
      />
      <NumberField
        label="总帧数"
        testId="editor-handoff-frame-count"
        value={form.frameCount}
        onChange={(frameCount) => onPatch({ frameCount })}
      />
    </div>
  )
}
