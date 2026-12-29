'use client'

import { fixedCamera } from './tour-camera.ts'
import {
  CAMERA_OPTIONS,
  CUT_POLICY_LABEL_MAP,
  CUT_POLICY_OPTIONS,
  MOVEMENT_LABEL_MAP,
  MOVEMENT_OPTIONS,
  POSE_OPTIONS,
  ensureOption,
  optionLabel,
  tourAreaOptions,
  tourEndAreaOptions,
  tourOutfitOptions,
  tourShotEndOptions,
  type TourOption,
  type TourPlanField,
  type TourPlanRow,
} from '../../../../../../lib/narration-tour-form.ts'
import type {
  TourCatalog,
  TourSegmentSummary,
  TourSettings,
} from '../../../../../../lib/narration-tour-types.ts'
import styles from './narration.module.css'

export type SegmentPlanProps = {
  index: number
  row: TourPlanRow
  summary: TourSegmentSummary | undefined
  catalog: TourCatalog | null
  settings: TourSettings | null
  frozen: boolean
  disabled: boolean
  onFieldChange: (index: number, field: TourPlanField, value: string) => void
}

type PlanSelectProps = {
  label: string
  testId: string
  value: string
  options: readonly TourOption[]
  disabled: boolean
  onChange: (value: string) => void
}

function PlanSelect({ label, testId, value, options, disabled, onChange }: PlanSelectProps) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <select
        className={styles.select}
        data-testid={testId}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

type PlanInputProps = {
  label: string
  testId: string
  value: string
  disabled: boolean
  multiline?: boolean
  maxLength?: number
  onChange: (value: string) => void
}

function PlanInput({ label, testId, value, disabled, maxLength, multiline, onChange }: PlanInputProps) {
  const Field = multiline ? 'textarea' : 'input'
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <Field
        className={multiline ? styles.textarea : styles.input}
        data-testid={testId}
        value={value}
        maxLength={maxLength}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function SegmentHeader({ index, frozen }: { index: number; frozen: boolean }) {
  return (
    <div className={styles.segmentHead}>
      <strong>第 {index + 1} 段</strong>
      <span className={frozen ? styles.okBadge : styles.badge} data-testid={`tour-segment-status-${index}`}>
        {frozen ? '已生成 · 冻结' : '待生成'}
      </span>
    </div>
  )
}

function SegmentSummary({ index, summary }: { index: number; summary: TourSegmentSummary | undefined }) {
  if (!summary) {
    return (
      <p className={styles.metaText} data-testid={`tour-segment-missing-${index}`}>
        当前分段尚未生成带看分镜，请先保存草稿并完成分段规划。
      </p>
    )
  }
  const shots = summary.shots.map((shot) => shot.description).join(' ')
  return (
    <div className={styles.formGrid}>
      <p className={styles.selectedLine} data-testid={`tour-segment-area-${index}`}>
        区域：{summary.area_title}（{summary.area}）
      </p>
      <p className={styles.selectedLine} data-testid={`tour-segment-route-${index}`}>
        路线：{summary.route}
      </p>
      <p className={styles.metaText} data-testid={`tour-segment-movement-${index}`}>
        动线：{MOVEMENT_LABEL_MAP[summary.movement] ?? summary.movement} · 连贯方式：
        {CUT_POLICY_LABEL_MAP[summary.cut_policy] ?? summary.cut_policy}
        {summary.cut_reason ? `（${summary.cut_reason}）` : ''}
        {summary.shot_end_area ? ` · 第二镜：${summary.shot_end_area}` : ''}
      </p>
      <p className={styles.metaText} data-testid={`tour-segment-action-${index}`}>
        动作：{summary.action}
      </p>
      <p className={styles.metaText} data-testid={`tour-segment-sound-${index}`}>
        声音：{summary.sound}
      </p>
      <p className={styles.metaText} data-testid={`tour-segment-shots-${index}`}>
        分镜 {summary.shots.length} 镜：{shots}
      </p>
      <p className={styles.metaText} data-testid={`tour-segment-text-${index}`}>
        台词：{summary.text}
      </p>
    </div>
  )
}

type CutPlanProps = Pick<SegmentPlanProps, 'index' | 'row' | 'catalog' | 'disabled' | 'onFieldChange'>

function CutFields({ index, row, catalog, disabled, onFieldChange }: CutPlanProps) {
  const shotOptions = ensureOption(tourShotEndOptions(catalog, row.theme, row.area), row.shot_end_area)
  return (
    <div className={styles.twoColumns}>
      <PlanInput
        label="省略过程说明"
        testId={`tour-plan-cut-reason-${index}`}
        value={row.cut_reason}
        maxLength={300}
        disabled={disabled || row.cut_policy === 'continuous'}
        onChange={(value) => onFieldChange(index, 'cut_reason', value)}
      />
      <PlanSelect
        label="第二镜区域"
        testId={`tour-plan-shot-end-area-${index}`}
        value={row.shot_end_area}
        options={shotOptions}
        disabled={disabled || row.cut_policy !== 'reframe'}
        onChange={(value) => onFieldChange(index, 'shot_end_area', value)}
      />
    </div>
  )
}

function RouteEditFields({ index, row, catalog, disabled, onFieldChange }: SegmentPlanProps) {
  const theme = row.theme
  const areaOptions = ensureOption(tourAreaOptions(catalog, theme), row.area)
  const endOptions = ensureOption(tourEndAreaOptions(catalog, theme, row.area), row.end_area)
  return (
    <div className={styles.formGrid}>
      <div className={styles.twoColumns}>
        <PlanSelect
          label="本段区域"
          testId={`tour-plan-area-${index}`}
          value={row.area}
          options={areaOptions}
          disabled={disabled}
          onChange={(value) => onFieldChange(index, 'area', value)}
        />
        <PlanSelect
          label="段落动线"
          testId={`tour-plan-movement-${index}`}
          value={row.movement}
          options={ensureOption(MOVEMENT_OPTIONS, row.movement)}
          disabled={disabled}
          onChange={(value) => onFieldChange(index, 'movement', value)}
        />
      </div>
      <div className={styles.twoColumns}>
        <PlanSelect
          label="步行终点区域"
          testId={`tour-plan-end-area-${index}`}
          value={row.end_area}
          options={endOptions}
          disabled={disabled || row.movement !== 'walk'}
          onChange={(value) => onFieldChange(index, 'end_area', value)}
        />
        <PlanSelect
          label="连贯方式"
          testId={`tour-plan-cut-policy-${index}`}
          value={row.cut_policy}
          options={ensureOption(CUT_POLICY_OPTIONS, row.cut_policy)}
          disabled={disabled}
          onChange={(value) => onFieldChange(index, 'cut_policy', value)}
        />
      </div>
      <CutFields
        index={index}
        row={row}
        catalog={catalog}
        disabled={disabled}
        onFieldChange={onFieldChange}
      />
    </div>
  )
}

function SegmentCamera({ index, row, disabled, onFieldChange }: SegmentPlanProps) {
  const fixed = fixedCamera(row.area)
  return (
    <PlanSelect
      label="本段拍摄方式"
      testId={`tour-plan-camera-${index}`}
      value={fixed ?? row.camera}
      options={ensureOption(CAMERA_OPTIONS, row.camera)}
      disabled={disabled || !!fixed}
      onChange={(value) => onFieldChange(index, 'camera', value)}
    />
  )
}
function LookEditFields(props: SegmentPlanProps) {
  const { index, row, catalog, disabled, onFieldChange } = props
  const theme = row.theme
  const outfitOptions = ensureOption(tourOutfitOptions(catalog, theme, row.area), row.outfit_mode)
  return (
    <div className={styles.formGrid}>
      <div className={styles.twoColumns}>
        <PlanSelect
          label="本段服装"
          testId={`tour-plan-outfit-${index}`}
          value={row.outfit_mode}
          options={outfitOptions}
          disabled={disabled}
          onChange={(value) => onFieldChange(index, 'outfit_mode', value)}
        />
        <SegmentCamera {...props} />
      </div>
      <div className={styles.twoColumns}>
        <PlanSelect
          label="收尾姿态"
          testId={`tour-plan-ending-pose-${index}`}
          value={row.ending_pose}
          options={ensureOption(POSE_OPTIONS, row.ending_pose)}
          disabled={disabled}
          onChange={(value) => onFieldChange(index, 'ending_pose', value)}
        />
        <PlanInput
          multiline
          label="本段补充要求"
          testId={`tour-plan-notes-${index}`}
          value={row.notes}
          maxLength={1000}
          disabled={disabled}
          onChange={(value) => onFieldChange(index, 'notes', value)}
        />
      </div>
      {row.outfit_mode === 'custom' ? (
        <PlanInput
          multiline
          label="自定义服装说明"
          testId={`tour-plan-outfit-custom-${index}`}
          value={row.outfit_custom}
          maxLength={1000}
          disabled={disabled}
          onChange={(value) => onFieldChange(index, 'outfit_custom', value)}
        />
      ) : null}
      <p className={styles.metaText} data-testid={`tour-plan-area-hint-${index}`}>
        当前区域：{optionLabel(tourAreaOptions(catalog, theme), row.area)}
        {row.movement === 'walk' && row.end_area
          ? ` → ${optionLabel(tourEndAreaOptions(catalog, theme, row.area), row.end_area)}`
          : ''}
      </p>
    </div>
  )
}

export function TourPlanSegment(props: SegmentPlanProps) {
  const { index, row, summary, settings, frozen } = props
  const theme = row.theme || settings?.theme || 'factory'
  const areaTitle = summary?.area_title || optionLabel(tourAreaOptions(props.catalog, theme), row.area)
  return (
    <li
      className={styles.segmentRow}
      data-testid={`tour-segment-card-${index}`}
      data-frozen={String(frozen)}
      data-area={row.area}
      data-movement={row.movement}
      data-cut-policy={row.cut_policy}
      data-route={summary?.route ?? ''}
      data-area-title={areaTitle}
    >
      <SegmentHeader index={index} frozen={frozen} />
      <SegmentSummary index={index} summary={summary} />
      <RouteEditFields {...props} />
      <LookEditFields {...props} />
    </li>
  )
}
