'use client'

import { useToolOpen } from './StudioTool.tsx'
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
  type TourPlanField,
  type TourPlanRow,
} from '../../../../../../lib/narration-tour-form.ts'
import type {
  TourCatalog,
  TourSegmentSummary,
  TourSettings,
} from '../../../../../../lib/narration-tour-types.ts'
import { TourSelect } from './TourSelect.tsx'
import ui from './tour-layout.module.css'
import styles from './narration.module.css'

type SegmentPlanProps = {
  index: number
  row: TourPlanRow
  summary: TourSegmentSummary | undefined
  catalog: TourCatalog | null
  settings: TourSettings | null
  outfitConflict: boolean
  frozen: boolean
  disabled: boolean
  onFieldChange: (index: number, field: TourPlanField, value: string) => void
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

function SegmentHeader({ index, frozen, row, catalog }: SegmentPlanProps) {
  const destination =
    row.movement === 'walk' && row.end_area
      ? optionLabel(tourEndAreaOptions(catalog, row.theme, row.area), row.end_area)
      : ''
  return (
    <div className={styles.segmentHead}>
      <strong data-testid={`tour-plan-area-hint-${index}`}>
        第 {index + 1} 段{destination && ' · 步行至' + destination}
      </strong>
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
    <details className={ui.summary}>
      <summary>
        已存<span data-testid={`tour-segment-route-${index}`}>路线：{summary.route}</span> · 分镜与声音
      </summary>
      <p className={styles.selectedLine} data-testid={`tour-segment-area-${index}`}>
        区域：{summary.area_title}（{summary.area}）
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
    </details>
  )
}

type CutPlanProps = Pick<SegmentPlanProps, 'index' | 'row' | 'catalog' | 'disabled' | 'onFieldChange'>

function CutFields({ index, row, catalog, disabled, onFieldChange }: CutPlanProps) {
  const shotOptions = ensureOption(tourShotEndOptions(catalog, row.theme, row.area), row.shot_end_area)
  return (
    <div className={ui.pair}>
      <PlanInput
        label="省略过程说明"
        testId={`tour-plan-cut-reason-${index}`}
        value={row.cut_reason}
        maxLength={300}
        disabled={disabled || row.cut_policy === 'continuous'}
        onChange={(value) => onFieldChange(index, 'cut_reason', value)}
      />
      <TourSelect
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

function SceneFields(props: SegmentPlanProps) {
  const { index, row, catalog, disabled, onFieldChange } = props
  const areaOptions = ensureOption(tourAreaOptions(catalog, row.theme), row.area)
  function changeArea(value: string) {
    // 切换区域会重置路线字段和服装。服装及其手写说明由用户决定是否更换。
    onFieldChange(index, 'area', value)
    if (row.outfit_mode !== 'base') onFieldChange(index, 'outfit_mode', row.outfit_mode)
    if (row.outfit_custom) onFieldChange(index, 'outfit_custom', row.outfit_custom)
  }
  const fixed = fixedCamera(row.area)
  return (
    <>
      <div className={ui.pair}>
        <TourSelect
          label="本段区域"
          testId={`tour-plan-area-${index}`}
          value={row.area}
          options={areaOptions}
          disabled={disabled}
          onChange={changeArea}
        />
        <SegmentCamera {...props} />
      </div>
      {fixed && (
        <span className={styles.metaText}>
          {fixed === 'follow' ? '泳池边仅支持跟随他拍。' : '泳池内仅支持手持自拍。'}
        </span>
      )}
    </>
  )
}

function RouteEditFields({ index, row, catalog, disabled, onFieldChange }: SegmentPlanProps) {
  const theme = row.theme
  const endOptions = ensureOption(tourEndAreaOptions(catalog, theme, row.area), row.end_area)
  return (
    <div className={styles.formGrid}>
      <div className={ui.pair}>
        <TourSelect
          label="段落动线"
          testId={`tour-plan-movement-${index}`}
          value={row.movement}
          options={ensureOption(MOVEMENT_OPTIONS, row.movement)}
          disabled={disabled}
          onChange={(value) => onFieldChange(index, 'movement', value)}
        />
        {row.movement === 'walk' && (
          <TourSelect
            label="步行终点区域"
            testId={`tour-plan-end-area-${index}`}
            value={row.end_area}
            options={endOptions}
            disabled={disabled}
            onChange={(value) => onFieldChange(index, 'end_area', value)}
          />
        )}
        <TourSelect
          label="连贯方式"
          testId={`tour-plan-cut-policy-${index}`}
          value={row.cut_policy}
          options={ensureOption(CUT_POLICY_OPTIONS, row.cut_policy)}
          disabled={disabled}
          onChange={(value) => onFieldChange(index, 'cut_policy', value)}
        />
      </div>
      {row.cut_policy !== 'continuous' && (
        <CutFields
          index={index}
          row={row}
          catalog={catalog}
          disabled={disabled}
          onFieldChange={onFieldChange}
        />
      )}
    </div>
  )
}

function SegmentCamera({ index, row, disabled, onFieldChange }: SegmentPlanProps) {
  const fixed = fixedCamera(row.area)
  return (
    <TourSelect
      label="本段拍摄方式"
      testId={`tour-plan-camera-${index}`}
      value={fixed ?? row.camera}
      options={ensureOption(CAMERA_OPTIONS, row.camera)}
      disabled={disabled || !!fixed}
      onChange={(value) => onFieldChange(index, 'camera', value)}
    />
  )
}
function outfitChoices(catalog: TourCatalog | null, row: TourPlanRow) {
  const outfitOptions = tourOutfitOptions(catalog, row.theme, row.area)
  if (!outfitOptions.some((item) => item.value === row.outfit_mode)) {
    outfitOptions.push({
      value: row.outfit_mode,
      label: catalog?.outfits[row.outfit_mode] ?? row.outfit_mode,
    })
  }
  return outfitOptions
}

function LookEditFields(props: SegmentPlanProps) {
  const { index, row, catalog, disabled, onFieldChange } = props
  return (
    <div className={styles.formGrid}>
      <div className={ui.pair}>
        <TourSelect
          label="本段服装"
          testId={`tour-plan-outfit-${index}`}
          value={row.outfit_mode}
          options={outfitChoices(catalog, row)}
          invalid={props.outfitConflict}
          disabled={disabled}
          onChange={(value) => onFieldChange(index, 'outfit_mode', value)}
        />

        <TourSelect
          label="收尾姿态"
          testId={`tour-plan-ending-pose-${index}`}
          value={row.ending_pose}
          options={ensureOption(POSE_OPTIONS, row.ending_pose)}
          disabled={disabled}
          onChange={(value) => onFieldChange(index, 'ending_pose', value)}
        />
      </div>
      {props.outfitConflict && (
        <p className={styles.noticeError} role="alert" id={`tour-plan-outfit-${index}-error`}>
          当前服装不适用于此区域，请重新选择本段服装。
        </p>
      )}
      <PlanInput
        multiline
        label="本段补充要求"
        testId={`tour-plan-notes-${index}`}
        value={row.notes}
        maxLength={1000}
        disabled={disabled}
        onChange={(value) => onFieldChange(index, 'notes', value)}
      />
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
    </div>
  )
}

export function TourPlanSegment(props: SegmentPlanProps) {
  const { index, row, summary, settings, frozen } = props
  const theme = row.theme || settings?.theme || 'factory'
  const drawer = useToolOpen('tour')
  const areaTitle = optionLabel(tourAreaOptions(props.catalog, theme), row.area)
  return (
    <li
      className={ui.segment}
      data-testid={`tour-segment-card-${index}`}
      data-frozen={String(frozen)}
      data-area={row.area}
      data-movement={row.movement}
      data-cut-policy={row.cut_policy}
      data-route={summary?.route ?? ''}
      data-area-title={areaTitle}
    >
      <SegmentHeader {...props} />
      <SceneFields {...props} />
      <LookEditFields {...props} />
      <details className={ui.summary} open={!drawer}>
        <summary>段落动线与连贯方式</summary>
        <RouteEditFields {...props} />
      </details>
      <SegmentSummary index={index} summary={summary} />
    </li>
  )
}
