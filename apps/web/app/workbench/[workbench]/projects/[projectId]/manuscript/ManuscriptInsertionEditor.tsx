'use client'

import type { InsertionDraft } from '../../../../../../lib/manuscript-types.ts'
import type { ManuscriptWorkspaceState } from './use-manuscript-workspace.ts'
import styles from './manuscript.module.css'

type InsertionRowProps = {
  row: InsertionDraft
  state: ManuscriptWorkspaceState
  startFrame: number | null
}

function InsertionAssetField({ row, state }: { row: InsertionDraft; state: ManuscriptWorkspaceState }) {
  const selectAsset = (assetId: string) => {
    const asset = state.assetOptions.find((entry) => entry.assetId === assetId)
    state.updateInsertion(row.key, { assetId, versionId: asset?.versionId ?? '' })
  }
  return (
    <label className={`${styles.compactField} ${styles.grow}`}>
      插图素材
      <select
        value={row.assetId}
        disabled={state.busy}
        data-testid="manuscript-insertion-asset"
        onChange={(event) => selectAsset(event.target.value)}
      >
        <option value="">请选择图片素材</option>
        {state.assetOptions.map((asset) => (
          <option key={asset.assetId} value={asset.assetId}>
            {asset.name}（{asset.fileName}）
          </option>
        ))}
      </select>
    </label>
  )
}

function InsertionTimingFields({ row, state }: { row: InsertionDraft; state: ManuscriptWorkspaceState }) {
  const update = (patch: Partial<InsertionDraft>) => state.updateInsertion(row.key, patch)
  return (
    <>
      <label className={styles.compactField}>
        截图时间（秒）
        <input
          type="text"
          inputMode="decimal"
          value={row.atSeconds}
          disabled={state.busy}
          data-testid="manuscript-insertion-at"
          placeholder="留空自动匹配"
          onChange={(event) => update({ atSeconds: event.target.value })}
        />
      </label>
      <label className={styles.compactField}>
        显示时长（秒，可选）
        <input
          type="text"
          inputMode="decimal"
          value={row.durationSeconds}
          disabled={state.busy}
          data-testid="manuscript-insertion-duration"
          placeholder="默认 3.24"
          onChange={(event) => update({ durationSeconds: event.target.value })}
        />
      </label>
      <label className={styles.compactField}>
        图片说明（可选）
        <input
          type="text"
          value={row.label}
          disabled={state.busy}
          data-testid="manuscript-insertion-label"
          placeholder="用户提供的截图"
          onChange={(event) => update({ label: event.target.value })}
        />
      </label>
    </>
  )
}

function InsertionRow({ row, state, startFrame }: InsertionRowProps) {
  const frameText = startFrame === null ? '待有效时间' : `起点帧 ${startFrame}`
  return (
    <li className={styles.insertionRow} data-testid="manuscript-insertion-row" data-key={row.key}>
      <div className={styles.insertionMeta}>
        <span
          className={styles.frameChip}
          data-testid="manuscript-insertion-frame"
          data-start-frame={startFrame ?? ''}
        >
          {frameText}
        </span>
        <span className={styles.hint}>帧号从 0 起计，按帧率四舍六入五成双取整</span>
      </div>
      <div className={styles.insertionFields}>
        <InsertionAssetField row={row} state={state} />
        <InsertionTimingFields row={row} state={state} />
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={state.busy}
          data-testid="manuscript-insertion-remove"
          onClick={() => state.removeInsertion(row.key)}
        >
          移除
        </button>
      </div>
    </li>
  )
}

export function ManuscriptInsertionEditor({ state }: { state: ManuscriptWorkspaceState }) {
  const { insertions } = state.draft
  const startFrames = new Map<string, number>()
  for (const item of state.planPreview?.insertions ?? []) startFrames.set(item.key, item.startFrame)
  return (
    <section className={styles.panel} data-testid="manuscript-insertion-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>定时插图</h2>
          <details className={styles.note}>
            <summary>插图时段规则</summary>
            同一时间线可添加多张图片并设置不同显示时长；时段不能重叠，片尾不足 0.65 秒时自动贴合片尾。
          </details>
        </div>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={state.busy || state.assetOptions.length === 0}
          data-testid="manuscript-insertion-add"
          onClick={state.addInsertion}
        >
          添加定时插图
        </button>
      </div>
      {state.assetOptions.length === 0 ? (
        <p className={styles.warning} data-testid="manuscript-no-image-assets">
          请先在素材库上传图片。
        </p>
      ) : null}
      {insertions.length === 0 && state.assetOptions.length === 0 ? null : insertions.length === 0 ? (
        <p className={styles.emptyNote} data-testid="manuscript-insertions-empty">
          尚未添加定时插图；保存后按完整原片顺序保留。
        </p>
      ) : (
        <ul className={styles.rows} data-testid="manuscript-insertion-list">
          {insertions.map((row) => (
            <InsertionRow
              key={row.key}
              row={row}
              state={state}
              startFrame={startFrames.get(row.key) ?? null}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
