'use client'

import type { PreviewAssetSummary, PreviewMapping } from '../../../../../../lib/preview-model.ts'
import { mappingText } from '../../../../../../lib/preview-model.ts'
import styles from './preview.module.css'
import type { MapFailure } from './preview-error.ts'

function AssetSelectField({
  assets,
  assetId,
  onSelect,
}: {
  assets: PreviewAssetSummary[]
  assetId: string
  onSelect: (assetId: string) => void
}) {
  return (
    <label className={styles.field}>
      <span>素材</span>
      <select
        data-testid="preview-asset-select"
        value={assetId}
        onChange={(event) => onSelect(event.target.value)}
      >
        {assets.map((asset) => (
          <option key={asset.id} value={asset.id}>
            {asset.name}
          </option>
        ))}
      </select>
    </label>
  )
}

export function PreviewControls({
  assets,
  assetId,
  versionId,
  canWrite,
  busy,
  onSelect,
  onEnsure,
}: {
  assets: PreviewAssetSummary[]
  assetId: string
  versionId: string
  canWrite: boolean
  busy: boolean
  onSelect: (assetId: string) => void
  onEnsure: () => void
}) {
  const selected = assets.find((asset) => asset.id === assetId)
  return (
    <section className={styles.panel} data-testid="preview-controls">
      <div>
        <p className={styles.eyebrow}>浏览器预览</p>
        <h2>原片与低清代理</h2>
      </div>
      <AssetSelectField assets={assets} assetId={assetId} onSelect={onSelect} />
      <p className={styles.note} data-testid="preview-version-info">
        版本：{selected?.currentVersion?.fileName ?? '未选择'} ·{' '}
        {selected?.currentVersion?.versionId ?? '无可用版本'}
      </p>
      {canWrite ? (
        <button
          type="button"
          className="os-button"
          data-testid="preview-ensure"
          disabled={busy || versionId === ''}
          onClick={onEnsure}
        >
          {busy ? '正在准备代理…' : '生成或复用预览代理'}
        </button>
      ) : (
        <p className={styles.warning}>只读成员可查看与映射已有预览，但不能生成或清理代理。</p>
      )}
      <p className={styles.guarantee} data-testid="preview-export-guarantee">
        正式导出只读取原版本，代理仅用于浏览器预览。
      </p>
    </section>
  )
}

function MappingOutcome({
  mapping,
  failure,
}: {
  mapping: PreviewMapping | null
  failure: MapFailure | null
}) {
  if (mapping) {
    return (
      <p
        className={styles.resultOk}
        data-testid="preview-map-result"
        data-status="ok"
        data-point-pts={String(mapping.selection.point.pts)}
        data-point-seconds={mapping.pointSeconds}
      >
        {mappingText(mapping)}（请求 {mapping.requestedSeconds} 秒）
      </p>
    )
  }
  if (failure) {
    return (
      <p
        className={styles.resultError}
        data-testid="preview-map-result"
        data-status="error"
        data-code={failure.code}
      >
        {failure.text}
      </p>
    )
  }
  return null
}

export function PreviewMappingPanel({
  ready,
  seconds,
  busy,
  mapping,
  failure,
  onSeconds,
  onSubmit,
}: {
  ready: boolean
  seconds: string
  busy: boolean
  mapping: PreviewMapping | null
  failure: MapFailure | null
  onSeconds: (value: string) => void
  onSubmit: () => void
}) {
  return (
    <section className={styles.panel} data-testid="preview-map-panel">
      <h2>预览时间映射到原片</h2>
      <p className={styles.note}>
        按源片时间基与首帧偏移映射，不依赖平均帧率；落入缺帧区间或越界会明确拒绝。
      </p>
      <div className={styles.toolbar}>
        <label className={styles.field}>
          <span>预览时间（秒）</span>
          <input
            data-testid="preview-map-seconds"
            value={seconds}
            onChange={(event) => onSeconds(event.target.value)}
            inputMode="decimal"
          />
        </label>
        <button
          type="button"
          className="os-button"
          data-testid="preview-map-submit"
          disabled={!ready || busy}
          onClick={onSubmit}
        >
          映射到原片
        </button>
      </div>
      <MappingOutcome mapping={mapping} failure={failure} />
    </section>
  )
}
