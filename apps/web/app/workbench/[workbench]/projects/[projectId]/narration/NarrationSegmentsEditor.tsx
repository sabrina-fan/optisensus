'use client'

import type { JmTask, JmTaskSegment } from '../../../../../../lib/narration-types.ts'
import type { SegmentDraft } from './use-narration-segmentation.ts'
import styles from './narration.module.css'

type SegmentRowProps = {
  index: number
  draft: SegmentDraft
  saved: JmTaskSegment | undefined
  disabled: boolean
  onChange: (index: number, field: keyof SegmentDraft, value: string) => void
}

function segmentRate(saved: JmTaskSegment | undefined): number | null {
  return typeof saved?.speech_rate === 'number' ? saved.speech_rate : null
}

function SegmentRow({ index, draft, saved, disabled, onChange }: SegmentRowProps) {
  const manual = saved?.manual === true
  const rate = segmentRate(saved)
  return (
    <li className={styles.segmentRow} data-testid={`narration-segment-row-${index}`}>
      <div className={styles.segmentHead}>
        <strong>第 {index + 1} 段</strong>
        {manual ? (
          <span className={styles.okBadge} data-testid={`narration-segment-manual-${index}`}>
            手动分段
          </span>
        ) : null}
        {rate !== null ? (
          <span className={styles.metaText} data-testid={`narration-segment-rate-${index}`}>
            {rate} 字/秒
          </span>
        ) : null}
      </div>
      <textarea
        className={styles.textarea}
        data-testid={`narration-segment-text-${index}`}
        aria-label={`第 ${index + 1} 段台词`}
        rows={2}
        value={draft.text}
        disabled={disabled}
        onChange={(event) => onChange(index, 'text', event.target.value)}
      />
      <label className={styles.segmentDuration}>
        <span>时长（秒）</span>
        <input
          className={styles.input}
          data-testid={`narration-segment-duration-${index}`}
          type="number"
          step="0.1"
          min="0"
          value={draft.duration}
          disabled={disabled}
          onChange={(event) => onChange(index, 'duration', event.target.value)}
        />
      </label>
    </li>
  )
}

type SegmentsEditorProps = {
  currentTask: JmTask | null
  drafts: SegmentDraft[]
  disabled: boolean
  onChange: (index: number, field: keyof SegmentDraft, value: string) => void
  onSave: () => void
}

export function NarrationSegmentsEditor({
  currentTask,
  drafts,
  disabled,
  onChange,
  onSave,
}: SegmentsEditorProps) {
  const savedSegments = currentTask?.segments ?? []
  return (
    <div className={styles.sectionBlock} data-testid="narration-segments-panel">
      <div className={styles.subHead}>
        <h3>分段台词与时长</h3>
        <span className={styles.metaText}>{drafts.length} 段</span>
      </div>
      {drafts.length === 0 ? (
        <p className={styles.metaText} data-testid="narration-segments-empty">
          保存带文案的草稿后，可规划或手动填写分段。
        </p>
      ) : (
        <ol className={styles.segmentList} data-testid="narration-segment-list">
          {drafts.map((draft, index) => (
            <SegmentRow
              key={index}
              index={index}
              draft={draft}
              saved={savedSegments[index]}
              disabled={disabled}
              onChange={onChange}
            />
          ))}
        </ol>
      )}
      <div className={styles.actions}>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid="narration-segments-save"
          disabled={disabled || !currentTask || drafts.length === 0}
          onClick={onSave}
        >
          保存分段
        </button>
        <span className={styles.metaText}>
          只修改有问题的段落；手动保存的段落会在后续重新规划或校准语速时保留。
        </span>
      </div>
    </div>
  )
}
