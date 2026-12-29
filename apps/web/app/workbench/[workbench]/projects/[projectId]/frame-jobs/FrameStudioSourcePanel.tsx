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
        <h2>视频来源</h2>
      </div>
      <label className={styles.fieldInline}>
        <span>视频类型</span>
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
        <span>项目视频</span>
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
        核对版本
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
        <span>本地视频 · 续传时请重选原文件</span>
        <span className={styles.pick}>
          选择视频文件
          <input
            ref={fileInputRef}
            data-testid="studio-source-file"
            type="file"
            accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
            onChange={onFileSelected}
            disabled={busy}
          />
        </span>
      </label>
      <label className={styles.checkbox}>
        <input
          type="checkbox"
          data-testid="studio-upload-as-version"
          checked={uploadAsNewVersion}
          onChange={(event) => onUploadAsNewVersion(event.target.checked)}
          disabled={busy || selectedAssetId.length === 0}
        />
        <span>作为所选素材的新版本</span>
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
        上传视频
      </button>
      {pendingUpload ? (
        <button
          type="button"
          className={styles.secondaryButton}
          data-testid="studio-resume-upload"
          disabled={busy || selectedFile === null}
          onClick={onResumeUpload}
        >
          继续上传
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
      <strong>上传中断</strong>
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
        上传未开始
      </p>
    )
  }
  return (
    <p
      className={uploadFlow.status === 'failed' ? styles.errorText : styles.okText}
      role="status"
      data-testid="studio-upload-status"
      data-status={uploadFlow.status}
      data-upload-id={uploadFlow.upload.uploadId}
      data-uploaded-parts={uploadFlow.upload.uploadedParts.length}
      data-part-count={uploadFlow.upload.partCount}
    >
      {uploadFlow.status === 'completed' ? '视频上传完成' : uploadFlow.message}
      {uploadFlow.status !== 'completed'
        ? ` · 已上传 ${uploadFlow.upload.uploadedParts.length}/${uploadFlow.upload.partCount} 片`
        : ''}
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
      {props.canWrite && (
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
          busy={props.busy}
        />
      )}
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
