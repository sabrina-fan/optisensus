'use client'

import { useCallback, useState } from 'react'
import { triggerBrowserDownload } from '../../../../../../lib/delivery-download.ts'
import { fetchVideoReadGrant, videoClientErrorOf } from '../../../../../../lib/video-generation-client.ts'
import type { VideoRegistration, VideoTaskRecord } from '../../../../../../lib/video-generation-types.ts'
import type { VideoPreview, VideoWorkspaceController } from './video-workspace-types.ts'
import type { VideoSession } from './use-video-session.ts'

function previewFromGrant(task: VideoTaskRecord, registration: VideoRegistration, url: string): VideoPreview {
  return {
    taskId: task.id,
    index: registration.index,
    assetId: registration.assetId,
    versionId: registration.version.versionId,
    fileName: registration.version.fileName,
    url,
  }
}

export type VideoResultsAction = {
  preview: VideoPreview | null
  publicState: Pick<VideoWorkspaceController, 'preview' | 'playResult' | 'downloadResult' | 'closePreview'>
}

async function downloadFromGrant(url: string, fileName: string): Promise<void> {
  let response: Response
  try {
    response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(60_000),
    })
  } catch {
    throw new Error('视频文件下载失败，请稍后重试')
  }
  if (!response.ok) throw new Error(`视频文件下载失败（${response.status}）`)
  const blob = await response.blob()
  const blobUrl = URL.createObjectURL(blob)
  triggerBrowserDownload(blobUrl, fileName)
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
}

export function useVideoResults(session: VideoSession): VideoResultsAction {
  const { workspaceId, projectId, busyKey, setBusyKey, setNotice } = session
  const [preview, setPreview] = useState<VideoPreview | null>(null)
  const playResult = async (task: VideoTaskRecord, registration: VideoRegistration) => {
    if (busyKey !== null) return
    setBusyKey('result:play')
    try {
      const grant = await fetchVideoReadGrant(
        workspaceId,
        projectId,
        registration.assetId,
        registration.version.versionId,
        'preview',
      )
      setPreview(previewFromGrant(task, registration, grant.url))
    } catch (caught) {
      setNotice({
        tone: 'error',
        text: `获取播放授权失败：${videoClientErrorOf(caught, '视频播放授权失败').message}`,
      })
    } finally {
      setBusyKey(null)
    }
  }
  const downloadResult = async (registration: VideoRegistration) => {
    if (busyKey !== null) return
    setBusyKey('result:download')
    setNotice(null)
    try {
      const grant = await fetchVideoReadGrant(
        workspaceId,
        projectId,
        registration.assetId,
        registration.version.versionId,
        'transfer',
      )
      await downloadFromGrant(grant.url, registration.version.fileName)
      setNotice({
        tone: 'ok',
        text: `已获取下载授权并开始下载 ${registration.version.fileName}。`,
      })
    } catch (caught) {
      setNotice({
        tone: 'error',
        text: `下载失败：${videoClientErrorOf(caught, '视频下载失败').message}`,
      })
    } finally {
      setBusyKey(null)
    }
  }
  const closePreview = useCallback(() => setPreview(null), [])
  const publicState = { preview, playResult, downloadResult, closePreview }
  return { preview, publicState }
}
