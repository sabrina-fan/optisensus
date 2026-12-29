'use client'
import { CyBundlePicker } from '../../../../gallery/CyBundlePicker.tsx'

import { ActionButton, FormMessage } from '@optisensus/ui'
import type { LibraryItem, LibraryJob, LibraryOptions } from '../../../../../../lib/library-types.ts'
import { SelectionJobCard } from './SelectionJobCard.tsx'
import { SelectionSceneEditor } from './SelectionSceneEditor.tsx'
import { isSelectableItem, type SelectionFormState } from './selection-model.ts'
import styles from './library.module.css'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { useSelectionController } from './useSelectionController.ts'

function SelectionHeader() {
  return (
    <div className={styles.panelHead}>
      <div>
        <h2>自动选镜</h2>
        <p className={styles.panelNote}>
          优先匹配翻书镜头。取消或到期会释放预留，提交后下次选镜会避开已用片段。
        </p>
      </div>
    </div>
  )
}

function SelectionConfigFields({
  bookField,
  form,
  options,
  onPatch,
}: {
  form: SelectionFormState
  bookField: RefObject<HTMLInputElement | null>
  options: LibraryOptions
  onPatch: (patch: Partial<SelectionFormState>) => void
}) {
  return (
    <div className={styles.fields}>
      <label className={styles.field}>
        图书编号（16 位十六进制）
        <input
          ref={bookField}
          data-testid="selection-book-id"
          value={form.bookId}
          maxLength={16}
          placeholder="abcdef0123456789"
          onChange={(event) => onPatch({ bookId: event.target.value })}
        />
      </label>
      <label className={styles.field}>
        匹配用途
        <select
          data-testid="selection-purpose"
          value={form.purpose}
          onChange={(event) => onPatch({ purpose: event.target.value })}
        >
          {options.purposes.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function SelectionTimingFields({
  form,
  matched,
  onPatch,
}: {
  form: SelectionFormState
  matched: number
  onPatch: (patch: Partial<SelectionFormState>) => void
}) {
  return (
    <div className={styles.fields}>
      <label className={styles.field}>
        帧率 fps
        <input
          data-testid="selection-fps"
          type="number"
          min={1}
          max={240}
          value={form.fps}
          onChange={(event) => onPatch({ fps: event.target.value })}
        />
      </label>
      <label className={styles.field}>
        批次编号（可选）
        <input
          data-testid="selection-batch-id"
          value={form.batchId}
          maxLength={128}
          onChange={(event) => onPatch({ batchId: event.target.value })}
        />
      </label>
      <div className={styles.field} data-testid="selection-matched-count">
        可参与选镜的素材：{matched} 条
        <span className={styles.muted}>
          图书自动选镜限 MP4，需已探测、未损坏，宽高均至少 300px，时长至少 0.5 秒。
        </span>
      </div>
    </div>
  )
}

function SelectionFeedback({ error, notice }: { error: string; notice: string }) {
  if (error) {
    return (
      <FormMessage kind="error" testId="selection-error">
        {error}
      </FormMessage>
    )
  }
  if (notice) {
    return (
      <FormMessage kind="success" testId="selection-notice">
        {notice}
      </FormMessage>
    )
  }
  return null
}

function JobList({
  jobs,
  items,
  canWrite,
  busyJobIds,
  onCommit,
  onCancel,
  onClear,
}: {
  jobs: readonly LibraryJob[]
  items: readonly LibraryItem[]
  canWrite: boolean
  busyJobIds: ReadonlySet<string>
  onCommit: (jobId: string) => void
  onCancel: (jobId: string) => void
  onClear: () => void
}) {
  if (!jobs.length && !canWrite) return null
  if (jobs.length === 0) {
    return (
      <p className={styles.panelNote} data-testid="selection-jobs-empty">
        设置图书和场景后，点击「准备选镜」查看方案。
      </p>
    )
  }
  return (
    <div className={styles.jobList} data-testid="selection-jobs">
      <div className={styles.actions}>
        <ActionButton label="清除已结束方案" variant="ghost" testId="jobs-clear" onClick={onClear} />
        <span className={styles.muted}>仅保留预留中的方案；提交、取消与过期记录已持久化或释放。</span>
      </div>
      {jobs.map((job) => (
        <SelectionJobCard
          key={job.id}
          job={job}
          items={items}
          canWrite={canWrite}
          busy={busyJobIds.has(job.id)}
          onCommit={onCommit}
          onCancel={onCancel}
        />
      ))}
    </div>
  )
}

type SelectionPanelProps = {
  workspaceId: string
  controller: ReturnType<typeof useSelectionController>
  items: readonly LibraryItem[]
  bookField: RefObject<HTMLInputElement | null>
  options: LibraryOptions
  canWrite: boolean
}

export function SelectionPanel(props: SelectionPanelProps) {
  const { workspaceId, controller, bookField, items, options, canWrite } = props
  const section = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (location.hash === '#auto-select') section.current?.scrollIntoView({ block: 'start' })
  }, [])
  const matched = items.filter((item) =>
    isSelectableItem(item, controller.form.bookId.trim(), controller.form.purpose),
  ).length
  const busy = controller.preparing || controller.busyJobIds.size > 0
  function patch(next: Partial<SelectionFormState>): void {
    controller.setForm((previous) => ({ ...previous, ...next }))
  }
  const fields = (
    <>
      <SelectionConfigFields bookField={bookField} form={controller.form} options={options} onPatch={patch} />
      <SelectionTimingFields form={controller.form} matched={matched} onPatch={patch} />
    </>
  )
  return (
    <section
      ref={section}
      className={styles.selection}
      id="auto-select"
      tabIndex={-1}
      data-testid="selection-panel"
    >
      {canWrite ? <SelectionHeader /> : <h2>选镜资料</h2>}
      <CyBundlePicker workspaceId={workspaceId} kind="cy-guide" />
      {canWrite ? (
        <>
          {fields}
          <SelectionActions controller={controller} disabled={busy} />
        </>
      ) : (
        <details className={styles.panelNote}>
          <summary>查看选镜范围和数量</summary>
          {fields}
        </details>
      )}
      <JobList
        jobs={controller.jobs}
        items={items}
        canWrite={canWrite}
        busyJobIds={controller.busyJobIds}
        onCommit={(jobId) => {
          void controller.runTransition(jobId, 'commit')
        }}
        onCancel={(jobId) => {
          void controller.runTransition(jobId, 'cancel')
        }}
        onClear={controller.clearFinished}
      />
    </section>
  )
}

function SelectionActions({
  controller,
  disabled,
}: {
  controller: ReturnType<typeof useSelectionController>
  disabled: boolean
}) {
  return (
    <>
      <SelectionSceneEditor scenes={controller.scenes} onChange={controller.setScenes} />
      <SelectionFeedback error={controller.error} notice={controller.notice} />
      <div className={styles.actions}>
        <ActionButton
          label="准备选镜"
          variant="primary"
          testId="selection-prepare"
          busy={controller.preparing}
          busyLabel="正在计算选镜方案…"
          disabled={disabled}
          onClick={() => void controller.runPrepare()}
        />
      </div>
    </>
  )
}
