'use client'

import {
  assetKindLabel,
  replacementAssetChange,
  type EditorAssetOption,
} from '../../../../../../lib/editor-model.ts'
import type { DraftReplacementRow, EditorLayer } from '../../../../../../lib/editor-types.ts'
import styles from './editor.module.css'

type ReplacementProps = {
  rows: readonly DraftReplacementRow[]
  assets: readonly EditorAssetOption[]
  layers: readonly EditorLayer[]
  busy: boolean
  onAdd: () => void
  onChange: (key: string, patch: Partial<DraftReplacementRow>) => void
  onRemove: (key: string) => void
}

function ReplacementLayerField({
  row,
  layers,
  busy,
  onChange,
}: {
  row: DraftReplacementRow
  layers: readonly EditorLayer[]
  busy: boolean
  onChange: (key: string, patch: Partial<DraftReplacementRow>) => void
}) {
  const selectedKey = `${row.nodeId}/${row.instance}`
  return (
    <label className={`${styles.compactField} ${styles.grow}`}>
      替换图层（节点 / 实例）
      <select
        value={selectedKey}
        disabled={busy}
        data-testid="editor-replacement-layer"
        onChange={(event) => {
          const layer = layers.find((entry) => `${entry.nodeId}/${entry.instance}` === event.target.value)
          if (layer) onChange(row.key, { nodeId: layer.nodeId, instance: layer.instance })
        }}
      >
        {layers.map((layer) => (
          <option key={`${layer.nodeId}:${layer.instance}`} value={`${layer.nodeId}/${layer.instance}`}>
            {layer.label} · {layer.nodeId} / {layer.instance}
          </option>
        ))}
      </select>
    </label>
  )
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
        value={row[field] ?? 50}
        disabled={busy}
        data-testid={`editor-replacement-${isStart ? 'from' : 'to'}`}
        onChange={(event) => onChange(row.key, { [field]: Number(event.target.value) })}
      />
    </label>
  )
}

function ReplacementFocusField({
  row,
  field,
  busy,
  onChange,
}: {
  row: DraftReplacementRow
  field: 'x' | 'y'
  busy: boolean
  onChange: (key: string, patch: Partial<DraftReplacementRow>) => void
}) {
  const label = field === 'x' ? '横向焦点' : '纵向焦点'
  return (
    <label className={styles.compactField}>
      {label}（{row[field] ?? 50}%）
      <input
        type="range"
        min={0}
        max={100}
        value={row[field] ?? 50}
        disabled={busy}
        aria-label={label}
        data-testid={`editor-replacement-focus-${field}`}
        onChange={(event) => onChange(row.key, { [field]: Number(event.target.value) })}
      />
    </label>
  )
}

function VideoTiming({
  row,
  busy,
  onChange,
}: Pick<ReplacementProps, 'busy' | 'onChange'> & { row: DraftReplacementRow }) {
  const timing = row.timing
  const update = (patch: DraftReplacementRow['timing']) =>
    onChange(row.key, { timing: { ...timing, ...patch } })
  return (
    <fieldset disabled={busy} className={styles.listBlock}>
      <label>
        <input
          type="checkbox"
          checked={!!timing}
          onChange={(event) =>
            onChange(row.key, {
              timing: event.target.checked
                ? { sourceIn: 0, sourceFrames: Math.max(1, row.toFrame - row.fromFrame), endMode: 'loop' }
                : undefined,
            })
          }
        />
        指定视频选段
      </label>
      {timing && (
        <>
          <label className={styles.compactField}>
            入点帧
            <input
              type="number"
              min={0}
              value={timing.sourceIn}
              onChange={(event) => update({ sourceIn: Number(event.target.value) })}
            />
          </label>
          <label className={styles.compactField}>
            源总帧数
            <input
              type="number"
              min={1}
              value={timing.sourceFrames}
              onChange={(event) => update({ sourceFrames: Number(event.target.value) })}
            />
          </label>
          <label className={styles.compactField}>
            片尾
            <select
              value={timing.endMode}
              onChange={(event) => update({ endMode: event.target.value === 'hold' ? 'hold' : 'loop' })}
            >
              <option value="loop">循环</option>
              <option value="hold">停留末帧</option>
            </select>
          </label>
        </>
      )}
    </fieldset>
  )
}

function ReplacementRow({
  row,
  assets,
  layers,
  busy,
  onChange,
  onRemove,
}: {
  row: DraftReplacementRow
  assets: readonly EditorAssetOption[]
  layers: readonly EditorLayer[]
  busy: boolean
  onChange: (key: string, patch: Partial<DraftReplacementRow>) => void
  onRemove: (key: string) => void
}) {
  return (
    <li
      className={styles.row}
      data-testid="editor-replacement-row"
      data-asset-id={row.assetId}
      data-node-id={row.nodeId}
      data-instance={row.instance}
    >
      <ReplacementLayerField row={row} layers={layers} busy={busy} onChange={onChange} />
      <ReplacementAssetField row={row} assets={assets} busy={busy} onChange={onChange} />
      <ReplacementRangeField row={row} field="fromFrame" busy={busy} onChange={onChange} />
      <ReplacementRangeField row={row} field="toFrame" busy={busy} onChange={onChange} />
      {assets.find((asset) => asset.id === row.assetId)?.kind === 'video' && (
        <VideoTiming row={row} busy={busy} onChange={onChange} />
      )}
      <ReplacementFocusField row={row} field="x" busy={busy} onChange={onChange} />
      <ReplacementFocusField row={row} field="y" busy={busy} onChange={onChange} />
      <span className={styles.grow} data-testid="editor-replacement-target-summary">
        {layers.find((layer) => layer.nodeId === row.nodeId && layer.instance === row.instance)?.label ??
          '未知图层'}{' '}
        · {row.nodeId} / {row.instance} · {row.fromFrame}–{row.toFrame} 帧
      </span>
      <button
        type="button"
        className="os-button os-button--ghost"
        disabled={busy}
        data-testid="editor-remove-replacement"
        onClick={() => onRemove(row.key)}
      >
        还原此层
      </button>
    </li>
  )
}

export function ReplacementEditor({
  rows,
  assets,
  layers,
  busy,
  onAdd,
  onChange,
  onRemove,
}: ReplacementProps) {
  return (
    <div className={styles.listBlock}>
      <div className={styles.listHead}>
        <span className={styles.fieldLabel}>同一节点与实例不可重叠，不同图层可同帧叠放</span>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={busy || assets.length === 0 || layers.length === 0}
          data-testid="editor-add-replacement"
          onClick={onAdd}
        >
          添加替换片段
        </button>
      </div>
      {rows.length === 0 ? (
        <p className={styles.emptyNote} data-testid="editor-replacements-empty">
          未替换，保留原片。
        </p>
      ) : (
        <ul className={styles.rows} data-testid="editor-replacement-list">
          {rows.map((row) => (
            <ReplacementRow
              key={row.key}
              row={row}
              assets={assets}
              layers={layers}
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
