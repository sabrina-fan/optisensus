'use client'

import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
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
import { useFrameChoice } from './RevisionPatchVision.tsx'
import { useEditRevisionRequestControl } from './edit-revision-request-control.ts'
import type { PatchGenerateInput } from './use-edit-revision-workspace.ts'
import styles from './edit-revision.module.css'

type Props = {
  workspaceId: string
  projectId: string
  data: RevisionWorkspaceData
  canWrite: boolean
  busy: string | null
  onGenerate: (input: PatchGenerateInput) => Promise<boolean>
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
  requestScope: string,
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
  const requestControl = useEditRevisionRequestControl(requestScope)
  useEffect(() => {
    setUploading(false)
  }, [requestScope])
  const handleUpload = async (file: File | undefined) => {
    if (!file) return
    if (file.type !== 'image/png' && file.type !== 'image/jpeg')
      return onError('替换素材仅支持 PNG 或 JPEG 图片')
    const lease = requestControl.begin()
    if (!lease) return
    setUploading(true)
    try {
      const up = await uploadProjectImage(workspaceId, projectId, {
        bytes: file,
        fileName: file.name,
        contentType: file.type,
        name: `替换素材 ${file.name}`,
      })
      if (!requestControl.isCurrent(lease)) return
      setUploadedAsset({ assetId: up.assetId, versionId: up.versionId, fileName: up.fileName })
      setReplacementKey(`${up.assetId}:${up.versionId}`)
      onNotice(`已上传替换素材：${up.fileName}`)
    } catch (error) {
      if (requestControl.isCurrent(lease)) {
        onError(error instanceof Error ? error.message : '替换素材上传失败')
      }
    } finally {
      if (requestControl.isCurrent(lease)) {
        setUploading(false)
        requestControl.finish(lease)
      }
    }
  }
  const reset = () => {
    setUploadedAsset(null)
    setReplacementKey('')
  }
  return { replacementKey, setReplacementKey, uploading, uploadedAsset, handleUpload, reset }
}

function usePatchTemplate(data: RevisionWorkspaceData) {
  const [templateSelection, setTemplateSelection] = useState<PatchTemplateSelection | null>(null)
  useEffect(() => {
    setTemplateSelection(null)
  }, [data.currentRevision.revision])
  const { templateId, templateVersion } = resolvePatchTemplateSelection(data, templateSelection)
  const changeTemplate = (id: string, ver?: number) => {
    const latest = data.templates.find((item) => item.templateId === id)?.latestVersion
    setTemplateSelection({
      templateId: id,
      templateVersion: ver ?? latest ?? data.currentRevision.templateVersion,
    })
  }
  return { templateId, templateVersion, changeTemplate }
}

function replacementScope(workspaceId: string, projectId: string, data: RevisionWorkspaceData) {
  return JSON.stringify([
    workspaceId,
    projectId,
    data.edit.editId,
    data.edit.version,
    data.currentRevision.revision,
  ])
}

type PatchSubmitterInput = {
  readonly onGenerate: Props['onGenerate']
  readonly onNotice: (message: string) => void
  readonly frames: ReturnType<typeof useFrameChoice>
  readonly uploader: ReturnType<typeof useReplacementUploader>
  readonly templateId: string
  readonly templateVersion: number
  readonly profileKey: string
  readonly prompt: string
  readonly selectedAnnotations: string[]
  readonly setPrompt: Dispatch<SetStateAction<string>>
}

function createPatchSubmitter(input: PatchSubmitterInput) {
  const { onGenerate, onNotice, frames, uploader, templateId, templateVersion, profileKey, prompt } = input
  return async () => {
    const ok = await onGenerate({
      templateId,
      templateVersion,
      profileKey,
      prompt,
      annotationIds: input.selectedAnnotations,
      ...frames.fields,
      replacementAsset: parseReplacementKey(uploader.replacementKey),
    })
    if (!ok) {
      if ('visionMode' in frames.fields && frames.fields.visionMode) {
        frames.clear()
        onNotice('视觉授权已清除。如需重试相同请求，请重新勾选视觉改片。')
      }
      return
    }
    input.setPrompt((current) => (current === prompt ? '' : current))
    frames.clear()
    uploader.reset()
  }
}

function usePatchDraft(props: Props) {
  const { workspaceId, projectId, data, onGenerate, onNotice, onError } = props
  const [chosen, setProfileKey] = useState<string | null>(null)
  const preferred =
    chosen ?? data.selectedPatchProfileKey ?? data.modelProfiles.find((p) => p.available)?.profileKey
  const profileKey =
    data.modelProfiles.find((p) => p.profileKey === preferred && p.available)?.profileKey ?? ''
  const { templateId, templateVersion, changeTemplate } = usePatchTemplate(data)
  const [prompt, setPrompt] = useState('')
  const [selectedAnnotations, setSelectedAnnotations] = useState<string[]>([])
  const frames = useFrameChoice(props, profileKey, selectedAnnotations)
  const uploader = useReplacementUploader(
    workspaceId,
    projectId,
    replacementScope(workspaceId, projectId, data),
    onNotice,
    onError,
  )
  const submit = createPatchSubmitter({
    onGenerate,
    onNotice,
    frames,
    uploader,
    templateId,
    templateVersion,
    profileKey,
    prompt,
    selectedAnnotations,
    setPrompt,
  })
  const toggleAnnotation = (id: string, checked: boolean) => {
    frames.clear()
    setSelectedAnnotations((prev) => (checked ? [...prev, id] : prev.filter((item) => item !== id)))
  }
  return {
    templateId,
    templateVersion,
    profileKey,
    frameControl: frames.control,
    preparing: frames.pending,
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

function illustrationChoices(data: RevisionWorkspaceData) {
  const slots = data.currentRevision.recipe.look?.illustrations ?? []
  return slots
    .filter((s) => !s.hidden)
    .map((s) => {
      const range = '第 ' + (s.fromFrame + 1) + '–' + s.toFrame + ' 帧'
      return ['隐藏插画 · ' + range, '只隐藏 ' + s.nodeId + ' / ' + s.instance + ' ' + range + ' 的独立插画']
    })
}
function LookChoices({
  data,
  disabled,
  prompt,
  onChange,
}: {
  data: RevisionWorkspaceData
  disabled: boolean
  prompt: string
  onChange: (value: string) => void
}) {
  const { stage } = data.edit
  if (stage === 'screenshots') return null
  const actions = [
    ...(stage === 'sample'
      ? [
          ['暖白', '全段改为暖白配色'],
          ['冷白', '全段改为冷白配色'],
          ['深色', '全段改为深色配色'],
        ]
      : []),
    ['放大字幕', '全段放大字幕'],
    ['缩小字幕', '全段缩小字幕'],
    ['加快动效', '全段加快已有动效'],
    ['放慢动效', '全段放慢已有动效'],
    ...(stage === 'final' ? illustrationChoices(data) : []),
  ] as [string, string][]
  const preset = actions.some(([, text]) => text === prompt)
  return (
    <div className={styles.field}>
      <span>画面调整</span>
      <div className={styles.actions}>
        {actions.map(([label, text]) => (
          <button
            key={label}
            type="button"
            className="os-button os-button--ghost"
            aria-pressed={prompt === text}
            disabled={disabled}
            onClick={() => onChange(!prompt || preset ? text : prompt + '，' + text)}
          >
            {label}
          </button>
        ))}
      </div>
      <span className={styles.note}>
        只填入改片说明。局部调速请注明秒数，原声和片长保持不变。
        {stage === 'final' ? '隐藏插画需单独提交。' : ''}
      </span>
    </div>
  )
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
          {busy === 'generate' ? '正在生成预览…' : '生成改片预览'}
        </button>
      </div>
    </>
  )
}

export function RevisionPatchPanel(props: Props) {
  const { data, canWrite, busy, onApply, onReject } = props
  const s = usePatchDraft(props)
  return (
    <section className={styles.panel} id="cy-preview" tabIndex={-1} data-testid="rev-patch-panel">
      <PreviewHeading count={data.patches.length} />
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
      {canWrite && (
        <LookChoices data={data} disabled={busy !== null} prompt={s.prompt} onChange={s.setPrompt} />
      )}
      <PatchPromptControls
        limit={data.patchInputVersion === 2 ? 14_000 : 4000}
        canWrite={canWrite}
        busy={busy}
        uploading={s.uploader.uploading || s.preparing}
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

function PreviewHeading({ count }: { count: number }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>02 · 预览后确认</p>
        <h2>改片预览</h2>
      </div>
      <span className={styles.badge} data-testid="rev-patch-count">
        {count} 个方案
      </span>
    </div>
  )
}
