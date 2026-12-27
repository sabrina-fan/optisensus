'use client'

import type { ChangeEvent, RefObject } from 'react'
import type {
  StudioAsset,
  StudioClientError,
  StudioReadinessResponse,
} from '../../../../../../lib/frame-studio-api.ts'
import { STUDIO_SOURCE_KINDS, type StudioSourceKind } from '../../../../../../lib/frame-studio-job.ts'
import styles from './frame-studio.module.css'
import { ReadinessBox } from './FrameStudioReadinessBox.tsx'
import {
  probeDisplayOf,
  uploadSummary,
  type SourceSelection,
  type UploadFlowState,
} from './frame-studio-workspace-model.ts'

export type SourcePanelProps = {
  canWrite: boolean
  assets: readonly StudioAsset[]
  selectedAssetId: string
  onSelectAsset: (assetId: string) => void
  onCheckAsset: () => void
  sourceKind: StudioSourceKind
  onSourceKind: (kind: StudioSourceKind) => void
  uploadAsNewVersion: boolean
  onUploadAsNewVersion: (value: boolean) => void
  fileInputRef: RefObject<HTMLInputElement | null>
  onFileSelected: (event: ChangeEvent<HTMLInputElement>) => void
  selectedFile: File | null
  onStartUpload: () => void
  pendingUpload: UploadFlowState | null
  onResumeUpload: () => void
  uploadFlow: UploadFlowState | null
  busy: boolean
  readiness: StudioReadinessResponse | null
  readinessError: StudioClientError | null
  selectedSource: SourceSelection | null
  sourceKindLabel: string
}

function SourcePanelHead({
  sourceKind,
  onSourceKind,
  busy,
}: Pick<SourcePanelProps, 'sourceKind' | 'onSourceKind' | 'busy'>) {
  return (
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>CY · Studio · 版本探测与就绪</p>
        <h2>当前样片 / 预览 / 成片 / 输出是否可取帧</h2>
        <p className={styles.note}>
          已登记版本直接核对源对象；首次素材走通用分片上传，断传可续签续传同一上传，不重新发起另一上传。
        </p>
      </div>
      <label className={styles.fieldInline}>
        <span>当前视频角色</span>
        <select
          data-testid="studio-source-kind"
          value={sourceKind}
          onChange={(event) => onSourceKind(event.target.value as StudioSourceKind)}
          disabled={busy}
        >
          {STUDIO_SOURCE_KINDS.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function SourceAssetPicker({
  assets,
  selectedAssetId,
  onSelectAsset,
  onCheckAsset,
  busy,
}: Pick<SourcePanelProps, 'assets' | 'selectedAssetId' | 'onSelectAsset' | 'onCheckAsset' | 'busy'>) {
  const videoAssets = assets.filter(
    (asset) => asset.category === 'video' && asset.currentVersion !== null && asset.status === 'active',
  )
  return (
    <div className={styles.sourceRow}>
      <label className={styles.field}>
        <span>项目内已登记视频素材</span>
        <select
          data-testid="studio-asset-select"
          value={selectedAssetId}
          onChange={(event) => onSelectAsset(event.target.value)}
          disabled={busy}
        >
          <option value="">选择已登记视频版本…</option>
          {videoAssets.map((asset) => (
            <option key={asset.id} value={asset.id}>
              {asset.name} · {asset.currentVersion?.fileName} · v{asset.currentVersion?.versionNumber} ·{' '}
              {asset.currentVersion?.versionId}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className={styles.secondaryButton}
        data-testid="studio-check-asset"
        disabled={busy || !selectedAssetId}
        onClick={onCheckAsset}
      >
        直接核对所选版本（无需重传）
      </button>
    </div>
  )
}

function UploadControls({
  fileInputRef,
  onFileSelected,
  uploadAsNewVersion,
  onUploadAsNewVersion,
  selectedAssetId,
  selectedFile,
  pendingUpload,
  busy,
  onStartUpload,
  onResumeUpload,
}: Pick<
  SourcePanelProps,
  | 'fileInputRef'
  | 'onFileSelected'
  | 'uploadAsNewVersion'
  | 'onUploadAsNewVersion'
  | 'selectedAssetId'
  | 'selectedFile'
  | 'pendingUpload'
  | 'busy'
  | 'onStartUpload'
  | 'onResumeUpload'
>) {
  return (
    <div className={styles.uploadRow}>
      <label className={styles.field}>
        <span>上传视频片源 / 恢复上传时重选同一文件</span>
        <input
          ref={fileInputRef}
          data-testid="studio-source-file"
          type="file"
          accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
          onChange={onFileSelected}
          disabled={busy}
        />
      </label>
      <label className={styles.checkbox}>
        <input
          type="checkbox"
          data-testid="studio-upload-as-version"
          checked={uploadAsNewVersion}
          onChange={(event) => onUploadAsNewVersion(event.target.checked)}
          disabled={busy || selectedAssetId.length === 0}
        />
        <span>登记为所选素材的新版本（同名异内容另建版本）</span>
      </label>
      <UploadActionRow
        pendingUpload={pendingUpload}
        busy={busy}
        selectedFile={selectedFile}
        onStartUpload={onStartUpload}
        onResumeUpload={onResumeUpload}
      />
    </div>
  )
}

function UploadActionRow({
  pendingUpload,
  busy,
  selectedFile,
  onStartUpload,
  onResumeUpload,
}: Pick<SourcePanelProps, 'pendingUpload' | 'busy' | 'selectedFile' | 'onStartUpload' | 'onResumeUpload'>) {
  return (
    <div className={styles.buttonRow}>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="studio-start-upload"
        disabled={busy || selectedFile === null || pendingUpload !== null}
        onClick={onStartUpload}
      >
        发起分片上传
      </button>
      {pendingUpload ? (
        <button
          type="button"
          className={styles.secondaryButton}
          data-testid="studio-resume-upload"
          disabled={busy || selectedFile === null}
          onClick={onResumeUpload}
        >
          续传同一上传（同 uploadId）
        </button>
      ) : null}
    </div>
  )
}

function PendingUploadBox({ pendingUpload }: { pendingUpload: UploadFlowState }) {
  return (
    <div
      className={styles.pendingBox}
      data-testid="studio-pending-upload"
      data-upload-id={pendingUpload.upload.uploadId}
    >
      <strong>待续传上传</strong>
      <span>
        uploadId <code>{pendingUpload.upload.uploadId}</code> · {uploadSummary(pendingUpload.upload)}
      </span>
      <span>
        已传分片：{pendingUpload.upload.uploadedParts.map((part) => part.partNumber).join(', ') || '无'}
        ；有效权限内续签同一上传。
      </span>
    </div>
  )
}

function UploadStatusLine({ uploadFlow }: { uploadFlow: UploadFlowState | null }) {
  if (!uploadFlow) {
    return (
      <p className={styles.note} data-testid="studio-upload-status" data-status="idle">
        上传状态：未开始
      </p>
    )
  }
  return (
    <p
      className={uploadFlow.status === 'failed' ? styles.errorText : styles.okText}
      data-testid="studio-upload-status"
      data-status={uploadFlow.status}
      data-upload-id={uploadFlow.upload.uploadId}
      data-uploaded-parts={uploadFlow.upload.uploadedParts.length}
      data-part-count={uploadFlow.upload.partCount}
    >
      上传状态：{uploadFlow.status} · {uploadSummary(uploadFlow.upload)}
      {uploadFlow.message ? ` · ${uploadFlow.message}` : ''}
    </p>
  )
}

function SourceUploadBox(props: {
  fileInputRef: RefObject<HTMLInputElement | null>
  onFileSelected: (event: ChangeEvent<HTMLInputElement>) => void
  uploadAsNewVersion: boolean
  onUploadAsNewVersion: (value: boolean) => void
  selectedAssetId: string
  selectedFile: File | null
  onStartUpload: () => void
  pendingUpload: UploadFlowState | null
  onResumeUpload: () => void
  uploadFlow: UploadFlowState | null
  busy: boolean
}) {
  return (
    <div className={styles.uploadBox} data-testid="studio-upload-panel">
      <UploadControls {...props} />
      <p className={styles.note} data-testid="studio-selected-file">
        已选文件：
        {props.selectedFile
          ? `${props.selectedFile.name} · ${props.selectedFile.size} 字节 · ${props.selectedFile.type || '未声明类型'}`
          : '尚未选择'}
      </p>
      {props.pendingUpload ? <PendingUploadBox pendingUpload={props.pendingUpload} /> : null}
      <UploadStatusLine uploadFlow={props.uploadFlow} />
    </div>
  )
}

export function SourcePanel(props: SourcePanelProps) {
  const { view, probe, display } = probeDisplayOf(props.readiness)
  return (
    <section className={styles.panel} data-testid="studio-source-panel">
      <SourcePanelHead sourceKind={props.sourceKind} onSourceKind={props.onSourceKind} busy={props.busy} />
      <SourceAssetPicker
        assets={props.assets}
        selectedAssetId={props.selectedAssetId}
        onSelectAsset={props.onSelectAsset}
        onCheckAsset={props.onCheckAsset}
        busy={props.busy}
      />
      <SourceUploadBox
        fileInputRef={props.fileInputRef}
        onFileSelected={props.onFileSelected}
        uploadAsNewVersion={props.uploadAsNewVersion}
        onUploadAsNewVersion={props.onUploadAsNewVersion}
        selectedAssetId={props.selectedAssetId}
        selectedFile={props.selectedFile}
        onStartUpload={props.onStartUpload}
        pendingUpload={props.pendingUpload}
        onResumeUpload={props.onResumeUpload}
        uploadFlow={props.uploadFlow}
        busy={props.busy || !props.canWrite}
      />
      <ReadinessBox
        view={view}
        probe={probe}
        display={display}
        source={props.readiness?.source}
        readiness={props.readiness}
        readinessError={props.readinessError}
        selectedSource={props.selectedSource}
        sourceKindLabel={props.sourceKindLabel}
      />
    </section>
  )
}
