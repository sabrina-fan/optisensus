'use client'

import { useEffect, useRef, useState } from 'react'
import { post, type Catalog, type Project, type Source } from '../../../../../../lib/hypit.ts'
import {
  personalAssetsBasePath,
  type PersonalAssetEntryView,
} from '../../../../../../lib/personal-assets-model.ts'
import { readPersonalGrant } from '../../../../../../lib/personal-assets-client.ts'
import { uploadAssetMedia } from '../../../../../../lib/remake-upload.ts'
import { isPendingTask, type DraftController } from './use-draft.ts'

const MAX_SOURCE_BYTES = 100 * 1024 * 1024

type SourceReplacement =
  | { kind: 'file'; file: File }
  | { kind: 'link'; url: string }
  | { kind: 'project'; assetId: string; versionId: string }
  | { kind: 'personal'; entryId: string }

function replacementMessage(replacement: SourceReplacement): { running: string; done: string } {
  if (replacement.kind === 'file') return { running: '正在上传原片', done: '已导入原片' }
  if (replacement.kind === 'link') return { running: '正在导入链接原片', done: '已导入原片' }
  if (replacement.kind === 'personal') return { running: '正在复制个人素材', done: '已复制个人视频' }
  return { running: '正在选择项目视频', done: '已选择项目视频' }
}

async function copyPersonalSource(project: Project, entry: PersonalAssetEntryView): Promise<Source> {
  if (!entry.file) throw new Error('个人素材缺少视频文件')
  if (entry.file.byteSize > MAX_SOURCE_BYTES) throw new Error('原片不能超过 100 MB')
  const base = personalAssetsBasePath(project.workspaceId)
  const grant = await readPersonalGrant(base, entry.id, 'transfer')
  if (!grant.ok) throw new Error(grant.message)
  const response = await fetch(grant.data.url, {
    method: 'GET',
    cache: 'no-store',
    signal: AbortSignal.timeout(120_000),
  })
  if (!response.ok) throw new Error('个人视频读取失败，请稍后重试')
  const blob = await response.blob()
  if (blob.size > MAX_SOURCE_BYTES) throw new Error('原片不能超过 100 MB')
  const file = new File([blob], entry.file.fileName || entry.title + '.mp4', {
    type: entry.file.contentType || blob.type || 'video/mp4',
  })
  const uploaded = await uploadAssetMedia(project.workspaceId, project.projectId, file, 'video')
  if (!uploaded.ok) throw new Error(uploaded.error.message)
  return { assetId: uploaded.value.assetId, versionId: uploaded.value.versionId }
}

async function resolveReplacement(
  project: Project,
  replacement: SourceReplacement,
  items: Catalog,
): Promise<{ source: Source; refresh: boolean }> {
  if (replacement.kind === 'project') {
    return {
      source: { assetId: replacement.assetId, versionId: replacement.versionId },
      refresh: false,
    }
  }
  if (replacement.kind === 'personal') {
    const entry = items.personalVideos.find((item) => item.id === replacement.entryId)
    if (!entry) throw new Error('个人视频不存在或已更新，请重新选择')
    return { source: await copyPersonalSource(project, entry), refresh: true }
  }
  if (replacement.kind === 'link') {
    const response = await post<{ source: Source }>(project, 'import', { url: replacement.url })
    return { source: response.source, refresh: true }
  }
  if (replacement.file.size > MAX_SOURCE_BYTES) throw new Error('原片不能超过 100 MB')
  const uploaded = await uploadAssetMedia(project.workspaceId, project.projectId, replacement.file, 'video')
  if (!uploaded.ok) throw new Error(uploaded.error.message)
  return {
    source: { assetId: uploaded.value.assetId, versionId: uploaded.value.versionId },
    refresh: true,
  }
}

export function useSource(project: Project, state: DraftController) {
  const { draft, items, patch, action, reload, show } = state
  const [pendingReplace, setPendingReplace] = useState<SourceReplacement | null>(null)
  const pendingReplaceRef = useRef<SourceReplacement | null>(null)

  function updatePending(replacement: SourceReplacement | null) {
    pendingReplaceRef.current = replacement
    setPendingReplace(replacement)
  }

  useEffect(() => {
    updatePending(null)
  }, [project.projectId, project.storageKey, project.workspaceId])

  function replaceSource(replacement: SourceReplacement) {
    const messages = replacementMessage(replacement)
    return action(messages.running, async (operation) => {
      const resolved = await resolveReplacement(project, replacement, items)
      if (!operation.isActive()) return
      operation.patch({ source: resolved.source, plan: null, task: null, run: '' })
      if (resolved.refresh) await reload(operation.isActive)
      operation.show(messages.done)
    })
  }

  function requestSource(replacement: SourceReplacement): Promise<void> {
    if (state.isBusy() || pendingReplaceRef.current || isPendingTask(draft)) return Promise.resolve()
    if (!draft.plan) return replaceSource(replacement).then(() => undefined)
    updatePending(replacement)
    return Promise.resolve()
  }

  function confirmReplace(): Promise<void> {
    const replacement = pendingReplaceRef.current
    updatePending(null)
    return replacement ? replaceSource(replacement).then(() => undefined) : Promise.resolve()
  }

  function removeSource() {
    patch({ source: null, brief: '', plan: null, task: null, run: '' })
    show('已移除参考视频，返回案例')
  }

  return {
    pendingReplace,
    requestSource,
    confirmReplace,
    cancelReplace: () => updatePending(null),
    removeSource,
  }
}
