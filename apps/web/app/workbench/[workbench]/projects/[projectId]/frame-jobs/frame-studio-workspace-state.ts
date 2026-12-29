'use client'

import { useRef, useState } from 'react'
import type {
  StudioAsset,
  StudioClientError,
  StudioJobEvent,
  StudioJobView,
  StudioReadinessResponse,
} from '../../../../../../lib/frame-studio-api.ts'
import {
  EMPTY_ATTACHMENT_STATE,
  type StudioAttachmentState,
} from '../../../../../../lib/frame-studio-attachments.ts'
import type { StudioSourceKind } from '../../../../../../lib/frame-studio-job.ts'
import type { FrameMapping, FrameMediaTime } from '../../../../../../lib/frame-studio-rational.ts'
import type {
  FrameObservation,
  FrameProofState,
  PreviewView,
  PreviewWaiters,
  SourceSelection,
  UploadFlowState,
} from './frame-studio-workspace-model.ts'

export function useStudioNoticeState() {
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState<StudioClientError | null>(null)
  const setNoticeSafe = (message: string): void => {
    setNotice(message)
    setActionError(null)
  }
  return { notice, actionError, setActionError, setNoticeSafe }
}

export function useStudioSourceState() {
  const [assets, setAssets] = useState<StudioAsset[]>([])
  const [selectedAssetId, setSelectedAssetId] = useState('')
  const [sourceKind, setSourceKind] = useState<StudioSourceKind>('sample')
  const [uploadAsNewVersion, setUploadAsNewVersion] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [selectedSource, setSelectedSource] = useState<SourceSelection | null>(null)
  const [readiness, setReadiness] = useState<StudioReadinessResponse | null>(null)
  const [readinessError, setReadinessError] = useState<StudioClientError | null>(null)
  const [sourceBusy, setSourceBusy] = useState(false)
  const [uploadFlow, setUploadFlow] = useState<UploadFlowState | null>(null)
  const [pendingUpload, setPendingUpload] = useState<UploadFlowState | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const selectedSourceRef = useRef<SourceSelection | null>(selectedSource)
  selectedSourceRef.current = selectedSource
  return {
    assets,
    setAssets,
    selectedAssetId,
    setSelectedAssetId,
    sourceKind,
    setSourceKind,
    uploadAsNewVersion,
    setUploadAsNewVersion,
    selectedFile,
    setSelectedFile,
    selectedSource,
    setSelectedSource,
    readiness,
    setReadiness,
    readinessError,
    setReadinessError,
    sourceBusy,
    setSourceBusy,
    uploadFlow,
    setUploadFlow,
    pendingUpload,
    setPendingUpload,
    fileInputRef,
    selectedSourceRef,
  }
}

export function useStudioPlayerState() {
  const [pointInput, setPointInput] = useState('0')
  const [point, setPoint] = useState<FrameMediaTime | null>(null)
  const [mapping, setMapping] = useState<FrameMapping | null>(null)
  const [mappingError, setMappingError] = useState('')
  const [locatingBusy, setLocatingBusy] = useState(false)
  const [observation, setObservation] = useState<FrameObservation | null>(null)
  const [callbackSupported, setCallbackSupported] = useState(true)
  const [videoError, setVideoError] = useState('')
  const [proof, setProof] = useState<FrameProofState>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const observationWaitersRef = useRef<PreviewWaiters[]>([])
  const lastObservationRef = useRef<FrameObservation | null>(null)
  const firstMediaTimeRef = useRef<number | null>(null)
  const locateTokenRef = useRef(0)
  return {
    pointInput,
    setPointInput,
    point,
    setPoint,
    mapping,
    setMapping,
    mappingError,
    setMappingError,
    locatingBusy,
    setLocatingBusy,
    observation,
    setObservation,
    callbackSupported,
    setCallbackSupported,
    videoError,
    setVideoError,
    proof,
    setProof,
    videoRef,
    observationWaitersRef,
    lastObservationRef,
    firstMediaTimeRef,
    locateTokenRef,
  }
}

export function useStudioAttachmentState() {
  const [attachmentState, setAttachmentState] = useState<StudioAttachmentState>(EMPTY_ATTACHMENT_STATE)
  const [attachmentPreviews, setAttachmentPreviews] = useState<Record<string, string>>({})
  const [attachmentError, setAttachmentError] = useState('')
  const attachmentStateRef = useRef<StudioAttachmentState>(EMPTY_ATTACHMENT_STATE)
  const attachmentCounterRef = useRef(0)
  const attachmentBusyRef = useRef(false)
  const previewUrlsRef = useRef<Record<string, string>>({})
  const currentAttachmentPointRef = useRef<{ id: string; versionId: string; pts: number } | null>(null)
  const staticInputRef = useRef<HTMLInputElement | null>(null)
  const pasteRef = useRef<HTMLDivElement | null>(null)
  return {
    attachmentState,
    setAttachmentState,
    attachmentPreviews,
    setAttachmentPreviews,
    attachmentError,
    setAttachmentError,
    attachmentStateRef,
    attachmentCounterRef,
    attachmentBusyRef,
    previewUrlsRef,
    currentAttachmentPointRef,
    staticInputRef,
    pasteRef,
  }
}

export function useStudioJobState() {
  const [history, setHistory] = useState<StudioJobView[]>([])
  const [activeJob, setActiveJob] = useState<StudioJobView | null>(null)
  const [events, setEvents] = useState<StudioJobEvent[]>([])
  const [submitBusy, setSubmitBusy] = useState(false)
  const [preview, setPreview] = useState<PreviewView | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [historyBusy, setHistoryBusy] = useState(false)
  const [lifecycleBusy, setLifecycleBusy] = useState<'renew' | 'cancel' | 'retry' | null>(null)
  const activeJobIdRef = useRef('')
  return {
    history,
    setHistory,
    activeJob,
    setActiveJob,
    events,
    setEvents,
    submitBusy,
    setSubmitBusy,
    preview,
    setPreview,
    previewBusy,
    setPreviewBusy,
    historyBusy,
    setHistoryBusy,
    lifecycleBusy,
    setLifecycleBusy,
    activeJobIdRef,
  }
}

export type StudioNoticeState = ReturnType<typeof useStudioNoticeState>
export type StudioSourceState = ReturnType<typeof useStudioSourceState>
export type StudioPlayerState = ReturnType<typeof useStudioPlayerState>
export type StudioAttachmentStateValue = ReturnType<typeof useStudioAttachmentState>
export type StudioJobState = ReturnType<typeof useStudioJobState>
