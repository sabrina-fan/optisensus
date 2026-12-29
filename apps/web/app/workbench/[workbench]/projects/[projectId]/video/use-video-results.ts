'use client'

import { useCallback, useState, type Dispatch, type SetStateAction } from 'react'
import { triggerBrowserDownload } from '../../../../../../lib/delivery-download.ts'
import {
  fetchVideoReadGrant,
  videoClientErrorOf,
  videoFailureInfoOf,
} from '../../../../../../lib/video-generation-client.ts'
import type {
  VideoNotice,
  VideoRegistration,
  VideoTaskRecord,
} from '../../../../../../lib/video-generation-types.ts'
import type { VideoPreview, VideoWorkspaceController } from './video-workspace-types.ts'
import type { VideoSession } from './use-video-session.ts'
import { awaitWithSignal, throwIfAborted } from './video-request-control.ts'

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

type VideoResultsAction = {
  preview: VideoPreview | null
  publicState: Pick<VideoWorkspaceController, 'preview' | 'playResult' | 'downloadResult' | 'closePreview'>
}

type PlayOutcome =
  | { kind: 'idle' }
  | { kind: 'preview'; preview: VideoPreview }
  | { kind: 'failure'; message: string }

type DownloadOutcome =
  | { kind: 'idle' }
  | { kind: 'downloaded'; message: string }
  | { kind: 'failure'; message: string }

function assertGrant(
  grant: Awaited<ReturnType<typeof fetchVideoReadGrant>>,
  versionId: string,
  purpose: 'preview' | 'transfer',
): void {
  if (grant.versionId !== versionId || grant.purpose !== purpose)
    throw new Error('读取授权与目标版本或用途不一致')
}

async function downloadFromGrant(url: string, fileName: string, signal: AbortSignal): Promise<void> {
  const combined = AbortSignal.any([signal, AbortSignal.timeout(60_000)])
  let response: Response
  try {
    response = await fetch(url, { cache: 'no-store', signal: combined })
  } catch (caught) {
    if (signal.aborted) throw caught
    throw new Error('视频文件下载失败，请稍后重试')
  }
  throwIfAborted(signal)
  if (!response.ok) throw new Error(`视频文件下载失败（${response.status}）`)
  const blob = await awaitWithSignal(response.blob(), signal)
  throwIfAborted(signal)
  const blobUrl = URL.createObjectURL(blob)
  triggerBrowserDownload(blobUrl, fileName)
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
}

async function playOutcome(
  session: VideoSession,
  scope: string,
  task: VideoTaskRecord,
  registration: VideoRegistration,
  signal: AbortSignal,
): Promise<PlayOutcome> {
  try {
    const grant = await awaitWithSignal(
      fetchVideoReadGrant(
        { workspaceId: session.workspaceId, workbench: session.workbench },
        session.projectId,
        registration.assetId,
        registration.version.versionId,
        'preview',
      ),
      signal,
    )
    throwIfAborted(signal)
    assertGrant(grant, registration.version.versionId, 'preview')
    if (!session.isCurrent(scope)) return { kind: 'idle' }
    return { kind: 'preview', preview: previewFromGrant(task, registration, grant.url) }
  } catch (caught) {
    if (signal.aborted) throw caught
    return { kind: 'failure', message: videoClientErrorOf(caught, '视频播放授权失败').message }
  }
}

function presentPlayOutcome(
  outcome: PlayOutcome,
  signal: AbortSignal,
  setPreview: Dispatch<SetStateAction<VideoPreview | null>>,
  setNotice: Dispatch<SetStateAction<VideoNotice | null>>,
): void {
  if (signal.aborted || outcome.kind === 'idle') return
  if (outcome.kind === 'preview') setPreview(outcome.preview)
  else setNotice({ tone: 'error', text: `获取播放授权失败：${outcome.message}` })
}

function useVideoPlay(session: VideoSession) {
  const [preview, setPreview] = useState<VideoPreview | null>(null)
  const playResult = useCallback(
    async (task: VideoTaskRecord, registration: VideoRegistration) => {
      const scope = session.actionScope
      await session.run({
        activity: 'result:play',
        failureOf: videoFailureInfoOf,
        execute: (signal) => playOutcome(session, scope, task, registration, signal),
        onSuccess: (outcome, signal) => presentPlayOutcome(outcome, signal, setPreview, session.setNotice),
      })
    },
    [session],
  )
  return { preview, playResult, closePreview: useCallback(() => setPreview(null), []) }
}

async function downloadOutcome(
  session: VideoSession,
  scope: string,
  registration: VideoRegistration,
  signal: AbortSignal,
): Promise<DownloadOutcome> {
  session.setNotice(null)
  try {
    const grant = await awaitWithSignal(
      fetchVideoReadGrant(
        { workspaceId: session.workspaceId, workbench: session.workbench },
        session.projectId,
        registration.assetId,
        registration.version.versionId,
        'transfer',
      ),
      signal,
    )
    throwIfAborted(signal)
    assertGrant(grant, registration.version.versionId, 'transfer')
    await downloadFromGrant(grant.url, registration.version.fileName, signal)
    throwIfAborted(signal)
    if (!session.isCurrent(scope)) return { kind: 'idle' }
    return { kind: 'downloaded', message: `已获取下载授权并开始下载 ${registration.version.fileName}。` }
  } catch (caught) {
    if (signal.aborted) throw caught
    return { kind: 'failure', message: videoClientErrorOf(caught, '视频下载失败').message }
  }
}

function presentDownloadOutcome(
  outcome: DownloadOutcome,
  signal: AbortSignal,
  setNotice: Dispatch<SetStateAction<VideoNotice | null>>,
): void {
  if (signal.aborted || outcome.kind === 'idle') return
  if (outcome.kind === 'downloaded') setNotice({ tone: 'ok', text: outcome.message })
  else setNotice({ tone: 'error', text: `下载失败：${outcome.message}` })
}

function useVideoDownload(session: VideoSession) {
  return useCallback(
    async (registration: VideoRegistration) => {
      const scope = session.actionScope
      await session.run({
        activity: 'result:download',
        failureOf: videoFailureInfoOf,
        execute: (signal) => downloadOutcome(session, scope, registration, signal),
        onSuccess: (outcome, signal) => presentDownloadOutcome(outcome, signal, session.setNotice),
      })
    },
    [session],
  )
}

export function useVideoResults(session: VideoSession): VideoResultsAction {
  const { preview, playResult, closePreview } = useVideoPlay(session)
  const downloadResult = useVideoDownload(session)
  const publicState = { preview, playResult, downloadResult, closePreview }
  return { preview, publicState }
}
