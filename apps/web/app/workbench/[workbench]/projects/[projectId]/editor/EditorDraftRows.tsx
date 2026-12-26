'use client'

import {
  assetKindLabel,
  replacementAssetChange,
  type EditorAssetOption,
} from '../../../../../../lib/editor-model.ts'
import type { DraftReplacementRow } from '../../../../../../lib/editor-types.ts'
import styles from './editor.module.css'

type ReplacementProps = {
  rows: readonly DraftReplacementRow[]
  assets: readonly EditorAssetOption[]
  busy: boolean
  onAdd: () => void
  onChange: (key: string, patch: Partial<DraftReplacementRow>) => void
  onRemove: (key: string) => void
}

function ReplacementAssetField({
  row,
  assets,
  busy,
  onChange,
}: {
  row: DraftReplacementRow
  assets: readonly EditorAssetOption[]
  busy: boolean
  onChange: (key: string, patch: Partial<DraftReplacementRow>) => void
}) {
  const selectAsset = (assetId: string) => {
    const asset = assets.find((entry) => entry.id === assetId)
    onChange(
      row.key,
      replacementAssetChange(row, asset ? { id: asset.id, versionId: asset.versionId } : undefined),
    )
  }
  return (
    <label className={`${styles.compactField} ${styles.grow}`}>
      替换素材
      <select
        value={row.assetId}
        disabled={busy}
        data-testid="editor-replacement-asset"
        onChange={(event) => selectAsset(event.target.value)}
      >
        <option value="">请选择图片或视频</option>
        {assets.map((asset) => (
          <option key={asset.id} value={asset.id}>
            {asset.name}（{assetKindLabel(asset.kind)}）
          </option>
        ))}
      </select>
    </label>
  )
}

function ReplacementRangeField({
  row,
  field,
  busy,
  onChange,
}: {
  row: DraftReplacementRow
  field: 'fromFrame' | 'toFrame'
  busy: boolean
  onChange: (key: string, patch: Partial<DraftReplacementRow>) => void
}) {
  const isStart = field === 'fromFrame'
  return (
    <label className={styles.compactField}>
      {isStart ? '起始帧' : '结束帧'}
      <input
        type="number"
        min={isStart ? 0 : 1}
        value={row[field]}
        disabled={busy}
        data-testid={`editor-replacement-${isStart ? 'from' : 'to'}`}
        onChange={(event) => onChange(row.key, { [field]: Number(event.target.value) })}
      />
    </label>
  )
}

function ReplacementRow({
  row,
  assets,
  busy,
  onChange,
  onRemove,
}: {
  row: DraftReplacementRow
  assets: readonly EditorAssetOption[]
  busy: boolean
  onChange: (key: string, patch: Partial<DraftReplacementRow>) => void
  onRemove: (key: string) => void
}) {
  return (
    <li className={styles.row} data-testid="editor-replacement-row" data-asset-id={row.assetId}>
      <ReplacementAssetField row={row} assets={assets} busy={busy} onChange={onChange} />
      <ReplacementRangeField row={row} field="fromFrame" busy={busy} onChange={onChange} />
      <ReplacementRangeField row={row} field="toFrame" busy={busy} onChange={onChange} />
      <button
        type="button"
        className="os-button os-button--ghost"
        disabled={busy}
        data-testid="editor-remove-replacement"
        onClick={() => onRemove(row.key)}
      >
        移除
      </button>
    </li>
  )
}

export function ReplacementEditor({ rows, assets, busy, onAdd, onChange, onRemove }: ReplacementProps) {
  return (
    <div className={styles.listBlock}>
      <div className={styles.listHead}>
        <span className={styles.fieldLabel}>素材替换片段（帧范围不得重叠）</span>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={busy || assets.length === 0}
          data-testid="editor-add-replacement"
          onClick={onAdd}
        >
          添加替换片段
        </button>
      </div>
      {rows.length === 0 ? (
        <p className={styles.emptyNote} data-testid="editor-replacements-empty">
          尚未添加替换片段；保存修订时保留完整源素材。
        </p>
      ) : (
        <ul className={styles.rows} data-testid="editor-replacement-list">
          {rows.map((row) => (
            <ReplacementRow
              key={row.key}
              row={row}
              assets={assets}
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
