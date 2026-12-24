'use client'

import type { DraftSubtitleRow } from '../../../../../../lib/editor-types.ts'
import styles from './editor.module.css'

function SubtitleRow({
  row,
  prefix,
  busy,
  onChange,
  onRemove,
}: {
  row: DraftSubtitleRow
  prefix: string
  busy: boolean
  onChange: (key: string, patch: Partial<DraftSubtitleRow>) => void
  onRemove: (key: string) => void
}) {
  return (
    <li className={styles.row} data-testid={`${prefix}-row`} data-subtitle-id={row.id ?? ''}>
      <label className={styles.compactField}>
        起始帧
        <input
          type="number"
          min={0}
          value={row.fromFrame}
          disabled={busy}
          data-testid={`${prefix}-from`}
          onChange={(event) => onChange(row.key, { fromFrame: Number(event.target.value) })}
        />
      </label>
      <label className={styles.compactField}>
        结束帧
        <input
          type="number"
          min={1}
          value={row.toFrame}
          disabled={busy}
          data-testid={`${prefix}-to`}
          onChange={(event) => onChange(row.key, { toFrame: Number(event.target.value) })}
        />
      </label>
      <label className={`${styles.compactField} ${styles.grow}`}>
        字幕文本
        <input
          type="text"
          value={row.text}
          disabled={busy}
          placeholder="输入字幕"
          data-testid={`${prefix}-text`}
          onChange={(event) => onChange(row.key, { text: event.target.value })}
        />
      </label>
      <button
        type="button"
        className="os-button os-button--ghost"
        disabled={busy}
        data-testid={`${prefix}-remove`}
        onClick={() => onRemove(row.key)}
      >
        移除
      </button>
    </li>
  )
}

export function EditorSubtitleList({
  rows,
  prefix,
  busy,
  addLabel,
  onAdd,
  onChange,
  onRemove,
}: {
  rows: readonly DraftSubtitleRow[]
  prefix: string
  busy: boolean
  addLabel?: string
  onAdd: () => void
  onChange: (key: string, patch: Partial<DraftSubtitleRow>) => void
  onRemove: (key: string) => void
}) {
  return (
    <div className={styles.listBlock}>
      <div className={styles.listHead}>
        <span className={styles.fieldLabel}>字幕（帧范围与文本）</span>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={busy}
          data-testid={`${prefix}-add`}
          onClick={onAdd}
        >
          {addLabel ?? '新增字幕'}
        </button>
      </div>
      {rows.length === 0 ? (
        <p className={styles.emptyNote} data-testid={`${prefix}-empty`}>
          尚未添加字幕。
        </p>
      ) : (
        <ul className={styles.rows} data-testid={`${prefix}-list`}>
          {rows.map((row) => (
            <SubtitleRow
              key={row.key}
              row={row}
              prefix={prefix}
              busy={busy}
              onChange={onChange}
              onRemove={onRemove}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
