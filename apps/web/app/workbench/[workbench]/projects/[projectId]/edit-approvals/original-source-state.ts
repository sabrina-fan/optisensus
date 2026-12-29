import { useEffect, useRef, useState } from 'react'
import {
  fetchEditApprovalOriginalPreview,
  fetchEditApprovalOriginals,
  fetchProposalReferenceAsset,
  type EditOriginalChoice,
} from '../../../../../../lib/edit-approval-original-client.ts'
import type { EditReferenceInterval } from '../../../../../../lib/edit-approval-types.ts'

type OriginalInput = {
  version: 1
  assetId: string
  versionId: string
  range?: EditReferenceInterval
}
export type PreviewResource = {
  duration: number | null
  setDuration: (value: number | null) => void
  previewUrl: string
  setPreviewUrl: (value: string) => void
  expiresAt: number
  setExpiresAt: (value: number) => void
  message: string | null
  setMessage: (value: string | null) => void
}
type VideoRefs = {
  renewOnPlay: { current: boolean }
  stoppedAt: { current: number | null }
  requestedRange: { current: EditReferenceInterval | null }
}

async function loadOriginalChoices(base: string, workspaceId: string, projectId: string, proposalId: string) {
  const [rows, blocked] = await Promise.all([
    fetchEditApprovalOriginals(base, projectId),
    fetchProposalReferenceAsset(workspaceId, projectId, proposalId),
  ])
  return { rows, blocked }
}

export function useOriginalChoices(base: string, workspaceId: string, projectId: string, proposalId: string) {
  const [choices, setChoices] = useState<EditOriginalChoice[] | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [blockedAssetId, setBlockedAssetId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    setLoadError(null)
    setChoices(null)
    setBlockedAssetId(null)
    void loadOriginalChoices(base, workspaceId, projectId, proposalId).then(
      ({ rows, blocked }) => {
        if (!active) return
        setChoices(rows)
        setBlockedAssetId(blocked)
        setSelectedId((current) =>
          rows.some((row) => row.id === current && row.assetId !== blocked) ? current : '',
        )
      },
      () => {
        if (!active) return
        setChoices([])
        setLoadError('原片列表或提案参考片核对失败，请刷新后重试。')
      },
    )
    return () => {
      active = false
    }
  }, [base, workspaceId, projectId, proposalId])
  return { choices, selectedId, setSelectedId, blockedAssetId, loadError }
}

export function usePreviewResource(base: string, selected: EditOriginalChoice | undefined) {
  const [duration, setDuration] = useState<number | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [expiresAt, setExpiresAt] = useState(0)
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    setDuration(null)
    setPreviewUrl('')
    setExpiresAt(0)
    setMessage(null)
    if (!selected) return
    void fetchEditApprovalOriginalPreview(base, selected).then(
      (grant) => {
        if (!active) return
        setPreviewUrl(grant.url)
        setExpiresAt(Date.parse(grant.expiresAt))
      },
      () => {
        if (active) setMessage('预览授权已失效，请重新选择原片。')
      },
    )
    return () => {
      active = false
    }
  }, [base, selected])
  return { duration, setDuration, previewUrl, setPreviewUrl, expiresAt, setExpiresAt, message, setMessage }
}

type RenewPreviewInput = {
  readonly base: string
  readonly selected: EditOriginalChoice
  readonly resource: PreviewResource
  readonly refs: VideoRefs
  readonly play: boolean
  readonly range: EditReferenceInterval | null
  readonly isCurrent: () => boolean
}

async function renewPreview(input: RenewPreviewInput) {
  const { base, selected, resource, refs, play, range, isCurrent } = input
  refs.renewOnPlay.current = play
  refs.requestedRange.current = range
  resource.setMessage(null)
  try {
    const grant = await fetchEditApprovalOriginalPreview(base, selected)
    if (!isCurrent()) return
    resource.setPreviewUrl(grant.url)
    resource.setExpiresAt(Date.parse(grant.expiresAt))
  } catch {
    if (!isCurrent()) return
    refs.renewOnPlay.current = false
    resource.setMessage('预览授权不可用，请重新选择原片。')
  }
}

function beginPlayback(
  video: HTMLVideoElement,
  range: EditReferenceInterval | null,
  refs: VideoRefs,
  setMessage: (value: string | null) => void,
) {
  video.currentTime = range?.startSeconds ?? 0
  refs.stoppedAt.current = range?.endSeconds ?? null
  void video.play().catch(() => setMessage('浏览器未能播放原片，请重试。'))
}

function restorePreview(video: HTMLVideoElement, resource: PreviewResource, refs: VideoRefs) {
  if (!Number.isFinite(video.duration) || video.duration <= 0) {
    resource.setMessage('原片时长读取失败，请重新选择。')
    return
  }
  resource.setDuration(video.duration)
  if (refs.stoppedAt.current !== null) video.currentTime = refs.stoppedAt.current
  refs.stoppedAt.current = null
  if (refs.renewOnPlay.current) {
    refs.renewOnPlay.current = false
    beginPlayback(video, refs.requestedRange.current, refs, resource.setMessage)
  }
}

function stopAtEnd(event: React.SyntheticEvent<HTMLVideoElement>, stoppedAt: { current: number | null }) {
  const stop = stoppedAt.current
  if (stop !== null && event.currentTarget.currentTime >= stop) {
    event.currentTarget.pause()
    event.currentTarget.currentTime = stop
  }
}

export function useOriginalVideo(
  base: string,
  selected: EditOriginalChoice | undefined,
  resource: PreviewResource,
) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  const mountedRef = useRef(true)
  const requestSeqRef = useRef(0)
  const refs: VideoRefs = {
    renewOnPlay: useRef(false),
    stoppedAt: useRef<number | null>(null),
    requestedRange: useRef<EditReferenceInterval | null>(null),
  }
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      requestSeqRef.current += 1
    }
  }, [])
  useEffect(() => {
    requestSeqRef.current += 1
    refs.renewOnPlay.current = false
    refs.stoppedAt.current = null
    refs.requestedRange.current = null
  }, [selected?.id, refs.renewOnPlay, refs.requestedRange, refs.stoppedAt])
  const renew = (range: EditReferenceInterval | null, play: boolean) => {
    if (!selected) return
    const requestSeq = ++requestSeqRef.current
    const isCurrent = () =>
      mountedRef.current &&
      requestSeqRef.current === requestSeq &&
      selectedRef.current?.id === selected.id &&
      selectedRef.current?.versionId === selected.versionId
    void renewPreview({ base, selected, resource, refs, play, range, isCurrent })
  }
  const play = (range: EditReferenceInterval | null, rangeError: string | null) => {
    const video = videoRef.current
    if (!video || resource.duration === null || rangeError || !selected) return
    if (resource.expiresAt <= Date.now()) {
      renew(range, true)
      return
    }
    beginPlayback(video, range, refs, resource.setMessage)
  }
  const onLoadedMetadata = (event: React.SyntheticEvent<HTMLVideoElement>) =>
    restorePreview(event.currentTarget, resource, refs)
  const onTimeUpdate = (event: React.SyntheticEvent<HTMLVideoElement>) => stopAtEnd(event, refs.stoppedAt)
  const onError = () => {
    if (selected && resource.previewUrl) renew(null, false)
  }
  return { videoRef, play, onLoadedMetadata, onTimeUpdate, onError }
}

export function rangeOf(duration: number | null, start: string, end: string): EditReferenceInterval | null {
  if (duration === null || duration < 12 || start === '' || end === '') return null
  return { startSeconds: Number(start), endSeconds: Number(end) }
}

export async function createOriginal(
  base: string,
  projectId: string,
  selected: EditOriginalChoice,
  input: { blockedAssetId: string | null; duration: number; range: EditReferenceInterval | null },
): Promise<OriginalInput | string> {
  const { blockedAssetId, duration, range } = input
  try {
    const fresh = await fetchEditApprovalOriginals(base, projectId)
    if (!fresh.some((item) => item.id === selected.id) || selected.assetId === blockedAssetId) {
      return '原片版本或项目引用已变更，请重新选择。'
    }
    return {
      version: 1,
      assetId: selected.assetId,
      versionId: selected.versionId,
      ...(duration < 12 ? {} : { range: range as EditReferenceInterval }),
    }
  } catch {
    return '无法重新核对原片授权，请重试。'
  }
}
