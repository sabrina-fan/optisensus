'use client'

import type { ChangeEvent } from 'react'
import type { ImageCreationAsset, ImageCreationReference } from '../../../lib/image-creation-types.ts'
import type { ImageCreationController } from './use-image-creation-workspace.ts'
import styles from './ImageCreationReferences.module.css'

function UploadControl({ controller, disabled }: { controller: ImageCreationController; disabled: boolean }) {
  function onChange(event: ChangeEvent<HTMLInputElement>): void {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    controller.handleUploadFiles(files)
  }
  return (
    <div className={styles.uploadRow}>
      <label className={styles.uploadButton} htmlFor="image-reference-file">
        ＋ 上传图片
        <input
          id="image-reference-file"
          className={styles.fileInput}
          data-testid="image-reference-file-input"
          type="file"
          accept="image/*"
          multiple
          onChange={onChange}
          disabled={disabled || controller.upload.state === 'uploading'}
        />
      </label>
      <div
        role="status"
        className={styles.uploadStatus}
        data-testid="image-upload-status"
        data-state={controller.upload.state}
        data-code={controller.upload.code}
      >
        {controller.upload.message}
      </div>
    </div>
  )
}

function AssetOption({
  asset,
  selected,
  disabled,
  onToggle,
}: {
  asset: ImageCreationAsset
  selected: boolean
  disabled: boolean
  onToggle: (asset: ImageCreationAsset) => void
}) {
  return (
    <button
      type="button"
      className={selected ? styles.referenceAssetSelected : styles.referenceAsset}
      data-testid="image-asset-option"
      data-asset-id={asset.id}
      data-version-id={asset.versionId}
      data-selected={String(selected)}
      aria-pressed={selected}
      onClick={() => onToggle(asset)}
      disabled={disabled}
    >
      <span className={styles.referenceAssetName}>{asset.name}</span>
      <span className={styles.referenceAssetMeta}>
        {selected ? '已选参考' : '选择'} · {asset.contentType} · {asset.versionId}
      </span>
    </button>
  )
}

function AssetList({ controller, disabled }: { controller: ImageCreationController; disabled: boolean }) {
  const { assets, draft } = controller
  if (controller.assetsLoading) return <p className={styles.fieldHint}>正在读取项目图片素材…</p>
  if (assets.length === 0) {
    return (
      <p className={styles.emptyInline} data-testid="image-reference-empty">
        当前项目暂无可用图片素材，可上传参考图。
      </p>
    )
  }
  return (
    <div className={styles.assetList}>
      {assets.map((asset) => (
        <AssetOption
          key={asset.id}
          asset={asset}
          selected={draft.references.some(
            (item) => item.assetId === asset.id && item.versionId === asset.versionId,
          )}
          disabled={disabled}
          onToggle={controller.toggleAsset}
        />
      ))}
    </div>
  )
}

function SelectedReference({
  reference,
  disabled,
  onRemove,
}: {
  reference: ImageCreationReference
  disabled: boolean
  onRemove: (assetId: string) => void
}) {
  return (
    <div
      className={styles.referenceChip}
      data-testid="image-reference-item"
      data-asset-id={reference.assetId}
      data-version-id={reference.versionId}
    >
      <span className={styles.referenceAssetName}>{reference.name}</span>
      <span className={styles.referenceAssetMeta}>{reference.versionId}</span>
      <button
        type="button"
        className={styles.smallButton}
        data-testid="image-reference-remove"
        data-asset-id={reference.assetId}
        onClick={() => onRemove(reference.assetId)}
        disabled={disabled}
      >
        移除
      </button>
    </div>
  )
}

function SelectedReferences({
  controller,
  disabled,
}: {
  controller: ImageCreationController
  disabled: boolean
}) {
  const refs = controller.draft.references
  if (refs.length === 0) {
    return (
      <p className={styles.emptyInline} data-testid="image-selected-reference-empty">
        未选参考图
      </p>
    )
  }
  return (
    <div className={styles.referenceList}>
      {refs.map((reference) => (
        <SelectedReference
          key={reference.assetId}
          reference={reference}
          disabled={disabled}
          onRemove={controller.removeReference}
        />
      ))}
    </div>
  )
}

export function ImageCreationReferencesPanel({ controller }: { controller: ImageCreationController }) {
  const disabled = !controller.canWrite || controller.busy
  return (
    <section id="references" tabIndex={-1} className={styles.references}>
      <div className={styles.panelHeader}>
        <h2>参考图</h2>
        <UploadControl controller={controller} disabled={disabled} />
        <span className={styles.toolbarTag} data-testid="image-reference-count">
          已选 {controller.draft.references.length}/8
        </span>
      </div>
      <SelectedReferences controller={controller} disabled={disabled} />
      <h3 className={styles.subHeading}>项目图片</h3>
      <AssetList controller={controller} disabled={disabled} />
    </section>
  )
}
