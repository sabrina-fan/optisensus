'use client'

import { useEffect, useState } from 'react'
import { uploadProjectImage } from '../../../../../../lib/edit-revision-client.ts'
import {
  resolvePatchTemplateSelection,
  type PatchTemplateSelection,
} from '../../../../../../lib/edit-revision-model.ts'
import type { RevisionWorkspaceData } from '../../../../../../lib/edit-revision-types.ts'
import {
  AnnotationCheckboxes,
  PatchCard,
  PatchConfigSelectors,
  ReplacementAssetPicker,
} from './RevisionPatchSections.tsx'
import styles from './edit-revision.module.css'

type Props = {
  workspaceId: string
  projectId: string
  data: RevisionWorkspaceData
  canWrite: boolean
  busy: string | null
  onGenerate: (input: {
    templateId: string
    templateVersion: number
    profileKey: string
    prompt: string
    includeCurrentFrames?: true
    annotationIds: string[]
    replacementAsset: { assetId: string; versionId: string } | null
  }) => Promise<boolean>
  onApply: (patchId: string, note: string) => void
  onReject: (patchId: string, reason: string) => void
  onNotice: (message: string) => void
  onError: (message: string) => void
}

function parseReplacementKey(value: string): { assetId: string; versionId: string } | null {
  const [assetId, versionId] = value.split(':')
  return assetId && versionId ? { assetId, versionId } : null
}

function useReplacementUploader(
  workspaceId: string,
  projectId: string,
  onNotice: (m: string) => void,
  onError: (m: string) => void,
) {
  const [replacementKey, setReplacementKey] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadedAsset, setUploadedAsset] = useState<{
    assetId: string
    versionId: string
    fileName: string
  } | null>(null)
  const handleUpload = async (file: File | undefined) => {
    if (!file) return
    if (file.type !== 'image/png' && file.type !== 'image/jpeg')
      return onError('替换素材仅支持 PNG 或 JPEG 图片')
    setUploading(true)
    try {
      const up = await uploadProjectImage(workspaceId, projectId, {
        bytes: file,
        fileName: file.name,
        contentType: file.type,
        name: `替换素材 ${file.name}`,
      })
      setUploadedAsset({ assetId: up.assetId, versionId: up.versionId, fileName: up.fileName })
      setReplacementKey(`${up.assetId}:${up.versionId}`)
      onNotice(`已上传替换素材：${up.fileName}`)
    } catch (error) {
      onError(error instanceof Error ? error.message : '替换素材上传失败')
    } finally {
      setUploading(false)
    }
  }
  const reset = () => {
    setUploadedAsset(null)
    setReplacementKey('')
  }
  return { replacementKey, setReplacementKey, uploading, uploadedAsset, handleUpload, reset }
}

function frameSelection(data: RevisionWorkspaceData, profileKey: string, ids: string[]) {
  const profile = data.modelProfiles.find((p) => p.profileKey === profileKey && p.available)
  const frames = ids
    .flatMap((id) => data.annotations.find((a) => a.id === id)?.attachments ?? [])
    .filter((att) => !att.isHistorical && att.kind !== 'static')
  const overLimit = frames.length > 3 || frames.reduce((sum, f) => sum + f.byteSize, 0) > 8 * 1024 * 1024
  const visible = data.patchInputVersion === 2 && profile && frames.length > 0
  const key =
    visible && profile.supportsFrames && !overLimit
      ? JSON.stringify([
          data.edit.editId,
          data.currentRevision.revision,
          data.edit.version,
          profileKey,
          profile.configVersion,
          ids,
          frames.map((f) => [f.id, f.versionId, f.sha256]),
        ])
      : null
  return { key, count: frames.length, visible, exceedsLimit: profile?.supportsFrames && overLimit }
}

function useFrameChoice(data: RevisionWorkspaceData, profileKey: string, ids: string[]) {
  const [approval, approve] = useState<string | null>(null)
  const { key, count, visible, exceedsLimit } = frameSelection(data, profileKey, ids)
  const checked = key !== null && approval === key
  const clear = () => approve(null)
  const control = !visible ? null : exceedsLimit ? (
    <p className={styles.note}>每次最多发送 3 张画面，合计不超过 8 MiB。请减少所选批注，或继续只发送文字。</p>
  ) : key === null ? (
    <p className={styles.note}>此模型仅接收批注文字和定位信息</p>
  ) : (
    <div>
      <label className={styles.checkLabel}>
        <input type="checkbox" checked={checked} onChange={(e) => approve(e.target.checked ? key : null)} />
        向模型发送 {count} 张当前画面
      </label>
      <p className={styles.note}>仅发送所选批注中的当前画面。历史画面仅用于定位，替换素材不会发送。</p>
    </div>
  )
  return { checked, control, clear }
}

function usePatchDraft(props: Props) {
  const { workspaceId, projectId, data, onGenerate, onNotice, onError } = props
  const [chosen, setProfileKey] = useState<string | null>(null)
  const preferred =
    chosen ?? data.selectedPatchProfileKey ?? data.modelProfiles.find((p) => p.available)?.profileKey
  const profileKey =
    data.modelProfiles.find((p) => p.profileKey === preferred && p.available)?.profileKey ?? ''
  const [templateSelection, setTemplateSelection] = useState<PatchTemplateSelection | null>(null)
  useEffect(() => {
    setTemplateSelection(null)
  }, [data.currentRevision.revision])
  const { templateId, templateVersion } = resolvePatchTemplateSelection(data, templateSelection)
  const [prompt, setPrompt] = useState('')
  const [selectedAnnotations, setSelectedAnnotations] = useState<string[]>([])
  const frames = useFrameChoice(data, profileKey, selectedAnnotations)
  const uploader = useReplacementUploader(workspaceId, projectId, onNotice, onError)
  const submit = async () => {
    const ok = await onGenerate({
      templateId,
      templateVersion,
      profileKey,
      prompt,
      annotationIds: selectedAnnotations,
      ...(frames.checked ? { includeCurrentFrames: true } : {}),
      replacementAsset: parseReplacementKey(uploader.replacementKey),
    })
    if (!ok) return
    setPrompt((current) => (current === prompt ? '' : current))
    frames.clear()
    uploader.reset()
  }
  const toggleAnnotation = (id: string, checked: boolean) => {
    frames.clear()
    setSelectedAnnotations((prev) => (checked ? [...prev, id] : prev.filter((item) => item !== id)))
  }
  const changeTemplate = (id: string, ver?: number) => {
    const latest = data.templates.find((item) => item.templateId === id)?.latestVersion
    setTemplateSelection({
      templateId: id,
      templateVersion: ver ?? latest ?? data.currentRevision.templateVersion,
    })
  }
  return {
    templateId,
    templateVersion,
    profileKey,
    frameControl: frames.control,
    setProfileKey: (value: string) => {
      frames.clear()
      setProfileKey(value)
    },
    prompt,
    setPrompt,
    selectedAnnotations,
    uploader,
    submit,
    toggleAnnotation,
    changeTemplate,
  }
}

function PatchPromptControls({
  limit,
  canWrite,
  busy,
  uploading,
  prompt,
  profileKey,
  onPrompt,
  onSubmit,
}: {
  canWrite: boolean
  busy: string | null
  limit: number
  uploading: boolean
  prompt: string
  profileKey: string
  onPrompt: (v: string) => void
  onSubmit: () => void
}) {
  const disabled =
    !canWrite ||
    busy !== null ||
    uploading ||
    prompt.trim().length === 0 ||
    prompt.length > limit ||
    profileKey.length === 0
  return (
    <>
      <label className={styles.field}>
        <span>
          改片说明（{prompt.length}/{limit}）
        </span>
        <textarea
          rows={3}
          aria-invalid={prompt.length > limit}
          value={prompt}
          disabled={!canWrite}
          onChange={(e) => onPrompt(e.target.value)}
          placeholder="例如：根据批注修改标题并缩短时长至 4 帧，或替换已上传的新素材"
          data-testid="rev-patch-prompt-input"
        />
        {prompt.length > limit && <span role="alert">请删减 {prompt.length - limit} 个字符后再提交</span>}
      </label>
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--primary"
          disabled={disabled}
          onClick={onSubmit}
          data-testid="rev-generate-patch-button"
        >
          {busy === 'generate' ? '正在生成补丁预览…' : '生成补丁预览'}
        </button>
      </div>
    </>
  )
}

export function RevisionPatchPanel(props: Props) {
  const { data, canWrite, busy, onApply, onReject } = props
  const s = usePatchDraft(props)
  return (
    <section className={styles.panel} data-testid="rev-patch-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>CY-007-B · 结构化配方补丁</p>
          <h2>模板与模型生成补丁（禁止任意 Shell）</h2>
        </div>
        <span className={styles.badge} data-testid="rev-patch-count">
          {data.patches.length} 个补丁
        </span>
      </div>
      <PatchConfigSelectors
        data={data}
        templateId={s.templateId}
        templateVersion={s.templateVersion}
        profileKey={s.profileKey}
        onTemplateChange={s.changeTemplate}
        onProfileChange={s.setProfileKey}
      />
      <ReplacementAssetPicker
        data={data}
        canWrite={canWrite && busy !== 'generate'}
        uploading={s.uploader.uploading}
        replacementKey={s.uploader.replacementKey}
        uploadedAsset={s.uploader.uploadedAsset}
        onUpload={(file) => void s.uploader.handleUpload(file)}
        onSelect={s.uploader.setReplacementKey}
      />
      <AnnotationCheckboxes data={data} selected={s.selectedAnnotations} onToggle={s.toggleAnnotation} />
      {canWrite && s.frameControl}
      <PatchPromptControls
        limit={data.patchInputVersion === 2 ? 14_000 : 4000}
        canWrite={canWrite}
        busy={busy}
        uploading={s.uploader.uploading}
        prompt={s.prompt}
        profileKey={s.profileKey}
        onPrompt={s.setPrompt}
        onSubmit={() => void s.submit()}
      />
      <ul className={styles.list} data-testid="rev-patches-list">
        {data.patches.map((patch) => (
          <PatchCard
            key={patch.id}
            patch={patch}
            canWrite={canWrite}
            busy={busy}
            onApply={onApply}
            onReject={onReject}
          />
        ))}
      </ul>
    </section>
  )
}
