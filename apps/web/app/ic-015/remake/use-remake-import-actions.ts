'use client'

import type { ChangeEvent } from 'react'
import { listReferences, uploadReferenceVideo } from '../../../lib/remake-client.ts'
import { actionFailure } from './remake-workspace-model.ts'
import type { RemakeWorkspaceBindings } from './use-remake-state.ts'

async function performImport(
  bindings: RemakeWorkspaceBindings,
  file: File,
  activeProjectId: string,
): Promise<void> {
  const state = bindings.state
  state.setBusy('import')
  state.setImportStatus({ state: 'loading', message: `正在上传并探测 ${file.name}…` })
  try {
    const result = await uploadReferenceVideo(bindings.workspaceId, activeProjectId, file)
    if (!result.ok) {
      state.setImportStatus(actionFailure('导入未完成：', result.error))
      return
    }
    const imported = result.value.reference
    state.setImportStatus({
      state: 'success',
      message: `已导入参考片「${imported.fileName}」，已锁定源版本 ${imported.sourceVersionId}`,
    })
    if (state.fileInputRef.current) state.fileInputRef.current.value = ''
    state.setSelectedFile(null)
    const listed = await listReferences(bindings.workspaceId, activeProjectId)
    if (listed.ok) {
      state.setReferences(listed.value)
    } else {
      state.setReferences((current) =>
        current.some((item) => item.id === imported.id) ? current : [...current, imported],
      )
    }
    state.setSelectedReferenceId(imported.id)
  } finally {
    state.setBusy(null)
  }
}

export function useRemakeImportActions(bindings: RemakeWorkspaceBindings) {
  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    const state = bindings.state
    state.setSelectedFile(file)
    state.setImportStatus((current) => (current.state === 'idle' ? current : { state: 'idle', message: '' }))
  }

  async function handleImport(): Promise<void> {
    const state = bindings.state
    const file = state.selectedFile
    if (!file || !bindings.canWrite || state.busy !== null || !state.projectId) return
    await performImport(bindings, file, state.projectId)
  }

  function handleSelectReference(referenceId: string) {
    if (bindings.state.busy !== null) return
    bindings.state.setSelectedReferenceId(referenceId)
  }

  return { handleFileChange, handleImport, handleSelectReference }
}
