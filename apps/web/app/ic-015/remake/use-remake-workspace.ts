'use client'

import { useEffect, useRef, useState, type ChangeEvent, type RefObject } from 'react'
import {
  createFrame,
  listFrames,
  listReferences,
  listRemakeProjects,
  reconcileFrame,
  uploadReferenceVideo,
} from '../../../lib/remake-client.ts'
import type {
  RemakeFrame,
  RemakeProjectOption,
  RemakeReference,
  RemakeWorkspaceOption,
} from '../../../lib/remake-types.ts'

export type StatusState = 'idle' | 'loading' | 'success' | 'error'

export type StatusLine = {
  state: StatusState
  message: string
  code?: string
}

export type BusyKind = 'import' | 'extract' | 'reconcile' | 'refresh' | null

const IDLE_STATUS: StatusLine = { state: 'idle', message: '' }

function rejectedFrameStatus(frame: RemakeFrame): StatusLine {
  const code = frame.error?.code ?? 'REMAKE_FRAME_REJECTED'
  return {
    state: 'error',
    code,
    message: `取帧未生成依据：${frame.error?.message ?? '取帧结果无效'}（${code}）`,
  }
}

export type RemakeWorkspaceController = ReturnType<typeof useRemakeWorkspace>

export function useRemakeWorkspace(options: {
  workspaceId: string
  workspaces: readonly RemakeWorkspaceOption[]
}) {
  const { workspaceId, workspaces } = options
  const activeWorkspace = workspaces.find((item) => item.id === workspaceId)
  const [busy, setBusy] = useState<BusyKind>(null)
  const [projects, setProjects] = useState<RemakeProjectOption[]>([])
  const [projectsCanWrite, setProjectsCanWrite] = useState<boolean | null>(null)
  const [projectsLoading, setProjectsLoading] = useState(true)
  const [projectsError, setProjectsError] = useState<string | null>(null)
  const [projectId, setProjectId] = useState('')
  const [references, setReferences] = useState<RemakeReference[]>([])
  const [referencesLoading, setReferencesLoading] = useState(false)
  const [referencesError, setReferencesError] = useState<string | null>(null)
  const [selectedReferenceId, setSelectedReferenceId] = useState<string | null>(null)
  const [frames, setFrames] = useState<RemakeFrame[]>([])
  const [framesLoading, setFramesLoading] = useState(false)
  const [framesError, setFramesError] = useState<string | null>(null)
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [importStatus, setImportStatus] = useState<StatusLine>(IDLE_STATUS)
  const [actionStatus, setActionStatus] = useState<StatusLine>(IDLE_STATUS)
  const fileInputRef: RefObject<HTMLInputElement | null> = useRef<HTMLInputElement | null>(null)

  const canWrite = activeWorkspace?.canWrite === true && projectsCanWrite !== false

  useEffect(() => {
    let active = true
    setProjectsLoading(true)
    setProjectsError(null)
    setProjects([])
    setProjectsCanWrite(null)
    setProjectId('')
    async function load() {
      const result = await listRemakeProjects(workspaceId)
      if (!active) return
      setProjectsLoading(false)
      if (!result.ok) {
        setProjectsError(result.error.message)
        return
      }
      setProjects(result.value.projects)
      setProjectsCanWrite(result.value.canWrite)
      setProjectId(result.value.projects[0]?.id ?? '')
    }
    void load()
    return () => {
      active = false
    }
  }, [workspaceId])

  useEffect(() => {
    let active = true
    setReferences([])
    setReferencesError(null)
    setSelectedReferenceId(null)
    setFrames([])
    setFramesError(null)
    setSelectedFrameId(null)
    setActionStatus(IDLE_STATUS)
    setImportStatus(IDLE_STATUS)
    if (!projectId) {
      setReferencesLoading(false)
      return
    }
    const activeProjectId = projectId
    setReferencesLoading(true)
    async function load() {
      const result = await listReferences(workspaceId, activeProjectId)
      if (!active) return
      setReferencesLoading(false)
      if (!result.ok) {
        setReferencesError(result.error.message)
        return
      }
      setReferences(result.value)
      setSelectedReferenceId(result.value[0]?.id ?? null)
    }
    void load()
    return () => {
      active = false
    }
  }, [workspaceId, projectId])

  useEffect(() => {
    let active = true
    setFrames([])
    setFramesError(null)
    setSelectedFrameId(null)
    setActionStatus(IDLE_STATUS)
    if (!projectId || !selectedReferenceId) {
      setFramesLoading(false)
      return
    }
    const activeProjectId = projectId
    const activeReferenceId = selectedReferenceId
    setFramesLoading(true)
    async function load() {
      const result = await listFrames(workspaceId, activeProjectId, activeReferenceId)
      if (!active) return
      setFramesLoading(false)
      if (!result.ok) {
        setFramesError(result.error.message)
        return
      }
      setFrames([...result.value].reverse())
    }
    void load()
    return () => {
      active = false
    }
  }, [workspaceId, projectId, selectedReferenceId])

  const selectedReference = references.find((item) => item.id === selectedReferenceId) ?? null

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    setSelectedFile(file)
    setImportStatus((current) => (current.state === 'idle' ? current : { state: 'idle', message: '' }))
  }

  async function handleImport(): Promise<void> {
    const file = selectedFile
    if (!file || !canWrite || busy !== null || !projectId) return
    const activeProjectId = projectId
    setBusy('import')
    setImportStatus({ state: 'loading', message: `正在上传并探测 ${file.name}…` })
    try {
      const result = await uploadReferenceVideo(workspaceId, activeProjectId, file)
      if (!result.ok) {
        setImportStatus({
          state: 'error',
          code: result.error.code,
          message: `导入未完成：${result.error.message}（${result.error.code}）`,
        })
        return
      }
      const imported = result.value.reference
      setImportStatus({
        state: 'success',
        message: `已导入参考片「${imported.fileName}」，已锁定源版本 ${imported.sourceVersionId}`,
      })
      if (fileInputRef.current) fileInputRef.current.value = ''
      setSelectedFile(null)
      const listed = await listReferences(workspaceId, activeProjectId)
      if (listed.ok) {
        setReferences(listed.value)
      } else {
        setReferences((current) =>
          current.some((item) => item.id === imported.id) ? current : [...current, imported],
        )
      }
      setSelectedReferenceId(imported.id)
    } finally {
      setBusy(null)
    }
  }

  function handleSelectReference(referenceId: string) {
    if (busy !== null) return
    setSelectedReferenceId(referenceId)
  }

  async function handleExtract(timeSeconds: string, requestKey: string): Promise<boolean> {
    const trimmedTime = timeSeconds.trim()
    if (!canWrite || busy !== null || !projectId || !selectedReferenceId || trimmedTime.length === 0) {
      return false
    }
    const activeProjectId = projectId
    const activeReferenceId = selectedReferenceId
    setBusy('extract')
    setActionStatus({ state: 'loading', message: '正在提交取帧请求…' })
    try {
      const input: { timeSeconds: string; requestKey?: string } = { timeSeconds: trimmedTime }
      const trimmedKey = requestKey.trim()
      if (trimmedKey.length > 0) input.requestKey = trimmedKey
      const result = await createFrame(workspaceId, activeProjectId, activeReferenceId, input)
      if (!result.ok) {
        setActionStatus({
          state: 'error',
          code: result.error.code,
          message: `取帧未生成依据：${result.error.message}（${result.error.code}）`,
        })
        return false
      }
      const frame = result.value
      setFrames((current) => [frame, ...current.filter((item) => item.id !== frame.id)])
      setSelectedFrameId(frame.id)
      if (frame.status === 'ready') {
        setActionStatus({ state: 'success', message: `取帧完成，已生成依据（${frame.id}）` })
      } else if (frame.status === 'rejected') {
        setActionStatus(rejectedFrameStatus(frame))
      } else {
        setActionStatus({
          state: 'success',
          message: `取帧任务已提交，等待完成后刷新状态（${frame.executionId ?? frame.taskId}）`,
        })
      }
      return true
    } finally {
      setBusy(null)
    }
  }

  async function handleReconcile(frameId: string): Promise<void> {
    if (!canWrite || busy !== null || !projectId || !selectedReferenceId) return
    const activeProjectId = projectId
    const activeReferenceId = selectedReferenceId
    setBusy('reconcile')
    setActionStatus({ state: 'loading', message: '正在刷新取帧状态…' })
    try {
      const result = await reconcileFrame(workspaceId, activeProjectId, activeReferenceId, frameId)
      if (!result.ok) {
        setActionStatus({
          state: 'error',
          code: result.error.code,
          message: `刷新取帧状态失败：${result.error.message}（${result.error.code}）`,
        })
        return
      }
      const frame = result.value
      setFrames((current) => current.map((item) => (item.id === frame.id ? frame : item)))
      setSelectedFrameId(frame.id)
      if (frame.status === 'ready') {
        setActionStatus({ state: 'success', message: `取帧完成，已生成依据（${frame.id}）` })
      } else if (frame.status === 'rejected') {
        setActionStatus(rejectedFrameStatus(frame))
      } else {
        setActionStatus({ state: 'success', message: '取帧仍在处理中，请稍后再次刷新状态' })
      }
    } finally {
      setBusy(null)
    }
  }

  async function handleRefresh(): Promise<void> {
    if (busy !== null || !projectId) return
    const activeProjectId = projectId
    setBusy('refresh')
    try {
      const listed = await listReferences(workspaceId, activeProjectId)
      if (!listed.ok) {
        setReferencesError(listed.error.message)
        return
      }
      setReferences(listed.value)
      const currentId = selectedReferenceId
      const keep = listed.value.find((item) => item.id === currentId)
      if (!keep) {
        setSelectedReferenceId(listed.value[0]?.id ?? null)
        return
      }
      const framesListed = await listFrames(workspaceId, activeProjectId, keep.id)
      if (!framesListed.ok) {
        setFramesError(framesListed.error.message)
        return
      }
      setFrames([...framesListed.value].reverse())
    } finally {
      setBusy(null)
    }
  }

  return {
    activeWorkspace,
    canWrite,
    busy,
    projects,
    projectsLoading,
    projectsError,
    projectId,
    setProjectId,
    references,
    referencesLoading,
    referencesError,
    selectedReferenceId,
    selectedReference,
    frames,
    framesLoading,
    framesError,
    selectedFrameId,
    selectedFile,
    importStatus,
    actionStatus,
    fileInputRef,
    handleFileChange,
    handleImport,
    handleSelectReference,
    handleExtract,
    handleReconcile,
    handleRefresh,
  }
}
