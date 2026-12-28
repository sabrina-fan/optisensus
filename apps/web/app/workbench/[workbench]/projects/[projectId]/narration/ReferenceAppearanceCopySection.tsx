'use client'
import { yuan } from '../../../../../../lib/jm-cny.ts'
import { useJmCny } from './JmMoney.tsx'

import { useState } from 'react'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import {
  appearanceRelationLabel,
  buildAppearanceCopyRequest,
  promptHistoryReasonLabel,
  referenceStatusLabel,
  referenceRoleLabel,
} from '../../../../../../lib/jm-reference-form.ts'
import type {
  AppearanceCopy,
  AppearanceCopyMode,
  AppearanceCopyRow,
} from '../../../../../../lib/jm-reference-types.ts'
import type { ReferenceEditorState } from './use-reference-state.ts'
import styles from './narration.module.css'

type CopyRow = { mode: AppearanceCopyMode; custom: string }

type CopyRowPatch = Partial<CopyRow>

type AppearanceCopySectionProps = {
  currentTask: JmTask
  state: NonNullable<ReferenceEditorState['state']>
  reference: ReferenceEditorState
  disabled: boolean
  onOpenTask: (taskId: string) => void
}

function useAppearanceCopyDraft(
  segmentCount: number,
  reference: Pick<ReferenceEditorState, 'reportCopyError' | 'copy'>,
) {
  const [name, setName] = useState('')
  const [rows, setRows] = useState<Record<number, CopyRow>>({})
  const rowOf = (segmentNumber: number): CopyRow => rows[segmentNumber] ?? { mode: 'keep', custom: '' }
  const setRow = (segmentNumber: number, patch: CopyRowPatch) => {
    setRows((previous) => ({
      ...previous,
      [segmentNumber]: { ...rowOf(segmentNumber), ...patch },
    }))
  }
  const submit = () => {
    const list: AppearanceCopyRow[] = []
    for (let segmentNumber = 2; segmentNumber <= segmentCount; segmentNumber += 1) {
      const row = rowOf(segmentNumber)
      list.push({ segmentNumber, mode: row.mode, custom: row.custom })
    }
    const built = buildAppearanceCopyRequest({ name, rows: list })
    if (!built.ok) {
      reference.reportCopyError(built.message)
      return
    }
    reference.copy({ name: built.value.name, segmentOutfits: built.value.segmentOutfits })
  }
  return { name, setName, rowOf, setRow, submit }
}

function AppearanceCopyRowEditor(props: {
  segmentNumber: number
  row: CopyRow
  disabled: boolean
  onChange: (patch: CopyRowPatch) => void
}) {
  const { segmentNumber, row, disabled, onChange } = props
  return (
    <div className={styles.segmentRow} data-testid={`jm-appearance-copy-segment-${segmentNumber}`}>
      <span className={styles.segmentHead}>第 {segmentNumber} 段</span>
      <label className={styles.field}>
        <span>服装模式</span>
        <select
          className={styles.select}
          data-testid={`jm-appearance-copy-mode-${segmentNumber}`}
          value={row.mode}
          disabled={disabled}
          onChange={(event) => onChange({ mode: event.target.value as AppearanceCopyMode })}
        >
          <option value="keep">保持原服装</option>
          <option value="base">基础服装</option>
          <option value="custom">自定义服装</option>
          <option value="pool">服装池</option>
        </select>
      </label>
      {row.mode === 'custom' ? (
        <label className={styles.field}>
          <span>自定义服装</span>
          <input
            className={styles.input}
            data-testid={`jm-appearance-copy-custom-${segmentNumber}`}
            value={row.custom}
            disabled={disabled}
            onChange={(event) => onChange({ custom: event.target.value })}
          />
        </label>
      ) : null}
    </div>
  )
}

function AppearanceCopyRowList(props: {
  segmentCount: number
  disabled: boolean
  rowOf: (segmentNumber: number) => CopyRow
  setRow: (segmentNumber: number, patch: CopyRowPatch) => void
}) {
  const { segmentCount, disabled, rowOf, setRow } = props
  const segmentNumbers = Array.from({ length: Math.max(0, segmentCount - 1) }, (_, offset) => offset + 2)
  return (
    <>
      {segmentNumbers.map((segmentNumber) => (
        <AppearanceCopyRowEditor
          key={segmentNumber}
          segmentNumber={segmentNumber}
          row={rowOf(segmentNumber)}
          disabled={disabled}
          onChange={(patch) => setRow(segmentNumber, patch)}
        />
      ))}
    </>
  )
}

function AppearanceCopyPromptHistory(props: { history: AppearanceCopy['promptHistory'] }) {
  const { history } = props
  return (
    <ul className={styles.compactList} data-testid="jm-appearance-copy-prompt-history">
      {history.length === 0 ? (
        <li>无提示词修改历史</li>
      ) : (
        history.map((entry, index) => (
          <li
            key={`${entry.version}-${entry.segmentIndex}-${entry.at}-${index}`}
            data-reason={entry.reason}
            data-segment={entry.segmentIndex}
          >
            v{entry.version} · 第 {entry.segmentIndex} 段 · {promptHistoryReasonLabel(entry.reason)} ·{' '}
            {entry.at}
          </li>
        ))
      )}
    </ul>
  )
}

function AppearanceCopySegmentMap(props: { segmentMap: AppearanceCopy['segmentMap'] }) {
  return (
    <ul className={styles.compactList} data-testid="jm-appearance-copy-segment-map">
      {props.segmentMap.map((entry) => (
        <li
          key={`${entry.sourceIndex}-${entry.targetIndex}`}
          data-testid={`jm-appearance-copy-map-${entry.sourceIndex + 1}`}
          data-changed={String(entry.outfitChanged)}
        >
          第 {entry.sourceIndex + 1} 段 → 第 {entry.targetIndex + 1} 段 ·{' '}
          {entry.outfitChanged ? '已换装' : '保持原服装'}
        </li>
      ))}
    </ul>
  )
}

function AppearanceCopyReferences(props: { copy: AppearanceCopy }) {
  const { copy } = props
  const views = [...copy.sourceReferences, ...copy.targetReferences]
  return (
    <ul className={styles.compactList} data-testid="jm-appearance-copy-references">
      {views.map((view, index) => {
        const side = index < copy.sourceReferences.length ? 'source' : 'target'
        return (
          <li
            key={`${side}-${view.role}`}
            data-testid="jm-appearance-copy-reference"
            data-side={side}
            data-role={view.role}
            data-revision={view.revision}
            data-asset-version={view.processed.platformVersionId}
          >
            {side === 'source' ? '源任务' : '目标任务'} {referenceRoleLabel(view.role)} r{view.revision} ·
            资产版本 {view.processed.platformVersionId} · {view.processed.fileName} ·{' '}
            {referenceStatusLabel(view)}
          </li>
        )
      })}
    </ul>
  )
}

function AppearanceCopyRecord(props: { copy: AppearanceCopy; onOpenTask: (taskId: string) => void }) {
  const { copy, onOpenTask } = props
  return (
    <li
      className={styles.promptSubCard}
      data-testid="jm-appearance-copy-item"
      data-copy-id={copy.copyId}
      data-source-task-id={copy.sourceTaskId}
      data-target-task-id={copy.targetTaskId}
    >
      <div className={styles.subHead}>
        <h5>复制换装记录</h5>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid="jm-appearance-copy-open"
          onClick={() => onOpenTask(copy.sourceTaskId)}
        >
          打开源任务 {copy.sourceTaskId}
        </button>
      </div>
      <p className={styles.metaText} data-testid="jm-appearance-copy-budget">
        {useJmCny() ? (
          <>
            源预算 {yuan(copy.budget.sourceBudgetCny)} · 源已花费 {yuan(copy.budget.sourceSpentCny)} ·
            目标预算 {yuan(copy.budget.targetBudgetCny)} · 目标已花费 {yuan(copy.budget.targetSpentCny)}{' '}
            ·{' '}
          </>
        ) : (
          <>
            源预算 {copy.budget.sourceBudget} · 源已花费 {copy.budget.sourceSpent} · 目标预算{' '}
            {copy.budget.targetBudget} · 目标已花费 {copy.budget.targetSpent} ·{' '}
          </>
        )}
        {appearanceRelationLabel(copy.budget.relation)}
      </p>
      <AppearanceCopyPromptHistory history={copy.promptHistory} />
      <AppearanceCopySegmentMap segmentMap={copy.segmentMap} />
      <AppearanceCopyReferences copy={copy} />
      <p className={styles.metaText}>创建于 {copy.createdAt}</p>
    </li>
  )
}

export function AppearanceCopySection(props: AppearanceCopySectionProps) {
  const { currentTask, state, reference, disabled, onOpenTask } = props
  const segmentCount = currentTask.segments.length
  const { name, setName, rowOf, setRow, submit } = useAppearanceCopyDraft(segmentCount, reference)
  return (
    <div className={styles.promptSubCard} data-testid="jm-appearance-copy-section">
      <div className={styles.subHead}>
        <h4>复制换装（保留素材、提示词、历史与费用关系）</h4>
      </div>
      <label className={styles.field}>
        <span>换装副本名称（留空将使用默认名称）</span>
        <input
          className={styles.input}
          data-testid="jm-appearance-copy-name"
          value={name}
          disabled={disabled}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <AppearanceCopyRowList segmentCount={segmentCount} disabled={disabled} rowOf={rowOf} setRow={setRow} />
      <div className={styles.actions}>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid="jm-appearance-copy-submit"
          disabled={disabled}
          onClick={submit}
        >
          复制为新任务
        </button>
      </div>
      {reference.copyError ? (
        <p className={styles.noticeError} data-testid="jm-appearance-copy-error">
          {reference.copyError}
        </p>
      ) : null}
      <ul className={styles.compactList} data-testid="jm-appearance-copies">
        {state.appearanceCopies.map((copy) => (
          <AppearanceCopyRecord key={copy.copyId} copy={copy} onOpenTask={onOpenTask} />
        ))}
      </ul>
    </div>
  )
}
