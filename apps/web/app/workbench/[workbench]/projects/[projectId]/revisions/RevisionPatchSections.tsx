'use client'

import { useState } from 'react'
import {
  patchStatusLabel,
  shortDigest,
  summarizeDiffEntry,
} from '../../../../../../lib/edit-revision-model.ts'
import type { RevisionPatch, RevisionWorkspaceData } from '../../../../../../lib/edit-revision-types.ts'
import { hasOriginalVision, imageLabel } from './RevisionPatchVision.tsx'
import styles from './edit-revision.module.css'

export function PatchCard({
  patch,
  canWrite,
  busy,
  onApply,
  onReject,
}: {
  patch: RevisionPatch
  canWrite: boolean
  busy: string | null
  onApply: (patchId: string, note: string) => void
  onReject: (patchId: string, reason: string) => void
}) {
  const [note, setNote] = useState('')
  const pending = patch.status === 'preview'
  return (
    <li
      className={styles.item}
      data-testid="rev-patch-card"
      data-patch-id={patch.id}
      data-status={patch.status}
    >
      <div className={styles.itemHead}>
        <strong>{patch.summary}</strong>
        <span className={pending ? styles.tagActive : styles.tagMuted}>{patchStatusLabel(patch.status)}</span>
      </div>
      <span className={styles.note}>
        依据 R{patch.baseRevision} · 模板 v{patch.templateVersion}
      </span>
      <PatchDiagnostics patch={patch} />
      <ul className={styles.diffList} data-testid="rev-patch-diff">
        {patch.diff.map((entry) => (
          <li key={entry.field}>{summarizeDiffEntry(entry)}</li>
        ))}
      </ul>
      {pending ? (
        <PatchCardActions
          note={note}
          canWrite={canWrite}
          busy={busy}
          onNote={setNote}
          onApply={() => onApply(patch.id, note)}
          onReject={() => onReject(patch.id, note)}
        />
      ) : (
        <span className={styles.note}>
          {patch.appliedRevision
            ? `已应用为 R${patch.appliedRevision}（流程 v${patch.appliedFlowVersion}）`
            : (patch.decisionReason ?? '已处理')}
        </span>
      )}
    </li>
  )
}

function PatchCardActions({
  note,
  canWrite,
  busy,
  onNote,
  onApply,
  onReject,
}: {
  note: string
  canWrite: boolean
  busy: string | null
  onNote: (value: string) => void
  onApply: () => void
  onReject: () => void
}) {
  return (
    <div className={styles.stack}>
      <label className={styles.field}>
        <span>审批备注 / 驳回原因</span>
        <input
          type="text"
          value={note}
          disabled={!canWrite}
          onChange={(event) => onNote(event.target.value)}
          placeholder="应用可留空，驳回须填写原因"
          data-testid="rev-patch-note-input"
        />
      </label>
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--primary"
          disabled={!canWrite || busy !== null}
          onClick={onApply}
          data-testid="rev-patch-apply-button"
        >
          确认并应用改片
        </button>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={!canWrite || busy !== null}
          onClick={onReject}
          data-testid="rev-patch-reject-button"
        >
          驳回方案
        </button>
      </div>
    </div>
  )
}

export function PatchConfigSelectors({
  data,
  templateId,
  templateVersion,
  profileKey,
  onTemplateChange,
  onProfileChange,
}: {
  data: RevisionWorkspaceData
  templateId: string
  templateVersion: number
  profileKey: string
  onTemplateChange: (templateId: string, latestVersion?: number) => void
  onProfileChange: (profileKey: string) => void
}) {
  return (
    <div className={styles.stack}>
      <div className={styles.row}>
        <label className={styles.field}>
          <span>改片模板</span>
          <select
            value={templateId}
            onChange={(event) => {
              const next = data.templates.find((item) => item.templateId === event.target.value)
              onTemplateChange(event.target.value, next?.latestVersion)
            }}
            data-testid="rev-template-select"
          >
            {data.templates.map((tpl) => (
              <option key={tpl.templateId} value={tpl.templateId}>
                {tpl.name}（最新 v{tpl.latestVersion}）
              </option>
            ))}
          </select>
        </label>
        <ModelSelector data={data} profileKey={profileKey} onProfileChange={onProfileChange} />
      </div>
      <details className={styles.diagnostics}>
        <summary>当前模板 · v{templateVersion}</summary>
        <span className={styles.code} data-testid="rev-template-resolved">
          当前使用模板 {templateId}@v{templateVersion}
        </span>
      </details>
    </div>
  )
}

export function ReplacementAssetPicker({
  data,
  canWrite,
  uploading,
  replacementKey,
  uploadedAsset,
  onUpload,
  onSelect,
}: {
  data: RevisionWorkspaceData
  canWrite: boolean
  uploading: boolean
  replacementKey: string
  uploadedAsset: { assetId: string; versionId: string; fileName: string } | null
  onUpload: (file: File | undefined) => void
  onSelect: (value: string) => void
}) {
  return (
    <div className={styles.row}>
      <label className={styles.field}>
        <span>上传替换素材（可选，PNG/JPEG）</span>
        <input
          type="file"
          accept="image/png,image/jpeg"
          disabled={!canWrite || uploading}
          onChange={(event) => onUpload(event.target.files?.[0])}
          data-testid="rev-replace-upload"
        />
      </label>
      <label className={styles.field}>
        <span>或选择已有替换素材</span>
        <select
          disabled={!canWrite || uploading}
          value={replacementKey}
          onChange={(event) => onSelect(event.target.value)}
          data-testid="rev-replace-select"
        >
          <option value="">不替换素材</option>
          {uploadedAsset ? (
            <option value={`${uploadedAsset.assetId}:${uploadedAsset.versionId}`}>
              [新上传] {uploadedAsset.fileName}
            </option>
          ) : null}
          {data.availableAssets.map((asset) => (
            <option key={asset.versionId} value={`${asset.assetId}:${asset.versionId}`}>
              {asset.fileName} (v{asset.versionNumber})
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function AnnotationCheckboxes({
  data,
  selected,
  onToggle,
}: {
  data: RevisionWorkspaceData
  selected: string[]
  onToggle: (id: string, checked: boolean) => void
}) {
  if (data.annotations.length === 0) return null
  return (
    <div className={styles.actions}>
      {data.annotations.map((ann) => (
        <label key={ann.id} className={styles.checkLabel}>
          <input
            type="checkbox"
            checked={selected.includes(ann.id)}
            onChange={(event) => onToggle(ann.id, event.target.checked)}
          />
          <span>
            引用 R{ann.targetRevision} 批注（{ann.attachments.length} 图）
            {hasOriginalVision(data) && (
              <>
                {' '}
                {ann.attachments.map(imageLabel).join('、')} ·{' '}
                {ann.attachments
                  .reduce((text, image) => text.replace(image.marker, ''), ann.body)
                  .trim()
                  .slice(0, 45)}
              </>
            )}
          </span>
        </label>
      ))}
    </div>
  )
}

function ModelSelector({
  data,
  profileKey,
  onProfileChange,
}: {
  data: RevisionWorkspaceData
  profileKey: string
  onProfileChange: (profileKey: string) => void
}) {
  return (
    <label className={styles.field}>
      <span>已授权模型</span>
      <select
        value={profileKey}
        onChange={(event) => onProfileChange(event.target.value)}
        data-testid="rev-model-select"
      >
        {!profileKey && (
          <option value="" disabled>
            {data.modelProfiles.some((p) => p.available) ? '原档案不可用，请重新选择' : '无可用补丁模型'}
          </option>
        )}
        {data.modelProfiles.map((profile) => (
          <option key={profile.profileKey} value={profile.profileKey} disabled={!profile.available}>
            {profile.displayName}（{profile.profileKey}）
          </option>
        ))}
      </select>
    </label>
  )
}

function PatchDiagnostics({ patch }: { patch: RevisionPatch }) {
  return (
    <details className={styles.diagnostics}>
      <summary>模板与调用记录</summary>
      <span className={styles.code}>
        基线 R{patch.baseRevision}（v{patch.baseFlowVersion}）· 模板 {patch.templateId}@v
        {patch.templateVersion}（{shortDigest(patch.templateSnapshotHash)}）
      </span>
      <span className={styles.code}>
        模型 {patch.modelInvocation.profileKey} · {patch.modelInvocation.modelId} · 调用{' '}
        {patch.modelInvocation.invocationId}
      </span>
    </details>
  )
}
