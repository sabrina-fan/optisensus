'use client'

import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { asRecord } from '../../../lib/identity-client.ts'
import { requestImageJson } from '../../../lib/image-creation-http.ts'
import { uploadImageReference } from '../../../lib/image-creation-upload.ts'
import type {
  ImageCreationAsset,
  ImageCreationDraft,
  ImageCreationReference,
} from '../../../lib/image-creation-types.ts'
import type { ImageUploadStatus } from './image-creation-ui-types.ts'

const MAX_REFERENCES = 8

export type ImageReferenceBindings = {
  workspaceId: string
  projectId: string
  taskId: string | null
  canWrite: boolean
  draft: ImageCreationDraft
  setDraft: Dispatch<SetStateAction<ImageCreationDraft>>
  appendAsset: (asset: ImageCreationAsset) => void
}

function referenceOf(asset: ImageCreationAsset): ImageCreationReference {
  return {
    assetId: asset.id,
    versionId: asset.versionId,
    name: asset.name,
    contentType: asset.contentType,
  }
}

async function currentActor() {
  const session = await requestImageJson('/api/auth/get-session')
  const id = session.ok && asRecord(session.payload.user)?.id
  return typeof id === 'string' && id.trim() ? id : undefined
}

async function uploadFiles(
  bindings: ImageReferenceBindings,
  files: readonly File[],
  setUpload: (status: ImageUploadStatus) => void,
  signal: AbortSignal,
): Promise<void> {
  if (bindings.canWrite !== true || bindings.projectId === '') {
    setUpload({ state: 'error', code: 'IMAGE_READONLY', message: '当前账号不可写入项目' })
    return
  }
  if (bindings.draft.references.length + files.length > MAX_REFERENCES) {
    setUpload({ state: 'error', code: 'IMAGE_TOO_MANY_REFERENCES', message: '参考图最多 8 张' })
    return
  }
  setUpload({ state: 'uploading', code: '', message: `正在上传 ${files.length} 张参考图…` })
  const actorId = await currentActor()
  if (signal.aborted) return
  if (!actorId) {
    setUpload({ state: 'error', code: 'IMAGE_READONLY', message: '无法确认当前账号，请重新登录后重选参考图' })
    return
  }
  let uploaded = 0
  for (const file of files) {
    const result = await uploadImageReference(bindings.workspaceId, bindings.projectId, file, {
      signal,
      actorId,
      taskId: bindings.taskId,
    })
    if (signal.aborted) return
    if (!result.ok) {
      setUpload({
        state: 'error',
        code: result.error.code,
        message: result.closed
          ? '上传会话已结束，请重新选择原图开始新上传。'
          : result.error.message + '。请重新选择原图。',
      })
      return
    }
    uploaded += 1
    const { reference, asset } = result.value
    bindings.appendAsset(asset)
    bindings.setDraft((current) => {
      if (current.references.some((item) => item.assetId === reference.assetId)) return current
      return { ...current, references: [...current.references, reference] }
    })
  }
  setUpload({ state: 'success', code: '', message: `已上传并添加 ${uploaded} 张参考图` })
}

export function useImageReferenceActions(bindings: ImageReferenceBindings) {
  const [upload, setUpload] = useState<ImageUploadStatus>({ state: 'idle', code: '', message: '' })

  const active = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    setUpload({ state: 'idle', code: '', message: '' })
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [bindings.workspaceId, bindings.projectId, bindings.taskId, bindings.canWrite])

  function handleUploadFiles(files: readonly File[]): void {
    if (files.length === 0 || active.current) return
    const current = new AbortController()
    active.current = current
    void uploadFiles(bindings, files, setUpload, current.signal).finally(() => {
      if (active.current === current) active.current = null
    })
  }

  function toggleAsset(asset: ImageCreationAsset): void {
    if (bindings.canWrite !== true || bindings.projectId === '') return
    const exists = bindings.draft.references.some((item) => item.assetId === asset.id)
    if (exists) {
      bindings.setDraft((current) => ({
        ...current,
        references: current.references.filter((item) => item.assetId !== asset.id),
      }))
      return
    }
    if (bindings.draft.references.length >= MAX_REFERENCES) {
      setUpload({ state: 'error', code: 'IMAGE_TOO_MANY_REFERENCES', message: '参考图最多 8 张' })
      return
    }
    bindings.setDraft((current) => ({
      ...current,
      references: [...current.references, referenceOf(asset)],
    }))
    setUpload({ state: 'idle', code: '', message: '' })
  }

  function removeReference(assetId: string): void {
    if (bindings.canWrite !== true) return
    bindings.setDraft((current) => ({
      ...current,
      references: current.references.filter((item) => item.assetId !== assetId),
    }))
  }

  return { upload, handleUploadFiles, toggleAsset, removeReference }
}
