'use client'

import type { ReferenceCropDraft, ReferenceTrimDraft } from '../../../../../../lib/jm-reference-types.ts'
import styles from './narration.module.css'

type CropFieldProps = {
  label: string
  testId: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
}

function CropField(props: CropFieldProps) {
  return (
    <label className={styles.field}>
      <span>{props.label}</span>
      <input
        className={styles.input}
        data-testid={props.testId}
        value={props.value}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </label>
  )
}

type ReferenceCropFieldsProps = {
  testIdPrefix: string
  labelPrefix?: string
  crop: ReferenceCropDraft
  disabled: boolean
  onCropChange: (field: keyof ReferenceCropDraft, value: string) => void
  trim?: ReferenceTrimDraft | undefined
  onTrimChange?: ((field: keyof ReferenceTrimDraft, value: string) => void) | undefined
}

export function ReferenceCropFields(props: ReferenceCropFieldsProps) {
  const { testIdPrefix, labelPrefix = '', crop, disabled, onCropChange, trim, onTrimChange } = props
  return (
    <div className={styles.formGrid}>
      <CropField
        label={`${labelPrefix}裁切起点 X`}
        testId={`${testIdPrefix}-crop-x`}
        value={crop.x}
        disabled={disabled}
        onChange={(value) => onCropChange('x', value)}
      />
      <CropField
        label={`${labelPrefix}裁切起点 Y`}
        testId={`${testIdPrefix}-crop-y`}
        value={crop.y}
        disabled={disabled}
        onChange={(value) => onCropChange('y', value)}
      />
      <CropField
        label={`${labelPrefix}裁切宽度`}
        testId={`${testIdPrefix}-crop-width`}
        value={crop.width}
        disabled={disabled}
        onChange={(value) => onCropChange('width', value)}
      />
      <CropField
        label={`${labelPrefix}裁切高度`}
        testId={`${testIdPrefix}-crop-height`}
        value={crop.height}
        disabled={disabled}
        onChange={(value) => onCropChange('height', value)}
      />
      {trim && onTrimChange ? (
        <>
          <CropField
            label="裁短起点（秒）"
            testId={`${testIdPrefix}-trim-start`}
            value={trim.start}
            disabled={disabled}
            onChange={(value) => onTrimChange('start', value)}
          />
          <CropField
            label="裁短时长（秒）"
            testId={`${testIdPrefix}-trim-duration`}
            value={trim.duration}
            disabled={disabled}
            onChange={(value) => onTrimChange('duration', value)}
          />
        </>
      ) : null}
    </div>
  )
}
