'use client'

import type { ChangeEvent } from 'react'
import { listReferences, uploadReferenceVideo } from '../../../lib/remake-client.ts'
import type { RemakeReference } from '../../../lib/remake-types.ts'
import { actionFailure } from './remake-workspace-model.ts'
import { isWriteDenied, unexpectedFailure } from './remake-request-control.ts'
import { clearFrameScope, type RemakeScope, type RemakeWorkspaceBindings } from './use-remake-state.ts'

async function reloadImportedReference(
  bindings: RemakeWorkspaceBindings,
  scope: RemakeScope,
  activeProjectId: string,
  imported: RemakeReference,
): Promise<void> {
  const state = bindings.state
  const listed = await listReferences(bindings.workspaceId, activeProjectId)
  if (!bindings.isScopeCurrent(scope)) return
  if (listed.ok) {
    state.setReferences(listed.value)
  } else {
    if (isWriteDenied(listed.error)) bindings.lockWrite()
    state.setReferences((current) =>
      current.some((item) => item.id === imported.id) ? current : [...current, imported],
    )
  }
  clearFrameScope(state, true)
  state.setSelectedReferenceId(imported.id)
}

async function performImport(
  bindings: RemakeWorkspaceBindings,
  file: File,
  activeProjectId: string,
  scope: RemakeScope,
): Promise<void> {
  const state = bindings.state
  state.setImportStatus({ state: 'loading', message: `正在上传并探测 ${file.name}…` })
  try {
    const result = await uploadReferenceVideo(bindings.workspaceId, activeProjectId, file)
    if (!bindings.isScopeCurrent(scope)) return
    if (!result.ok) {
      if (isWriteDenied(result.error)) bindings.lockWrite()
      state.setImportStatus(actionFailure('导入未完成：', result.error))
      return
    }
    if (!bindings.canWriteNow()) return
    const imported = result.value.reference
    state.setImportStatus({
      state: 'success',
      message: `已导入参考片「${imported.fileName}」，已锁定源版本 ${imported.sourceVersionId}`,
    })
    if (state.fileInputRef.current) state.fileInputRef.current.value = ''
    state.setSelectedFile(null)
    await reloadImportedReference(bindings, scope, activeProjectId, imported)
  } catch (error) {
    if (!bindings.isScopeCurrent(scope)) return
    state.setImportStatus(actionFailure('导入未完成：', unexpectedFailure('', error)))
  } finally {
    state.endBusy()
  }
}

export function useRemakeImportActions(bindings: RemakeWorkspaceBindings) {
  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    if (!bindings.canWriteNow()) return
    const file = event.target.files?.[0] ?? null
    const state = bindings.state
    state.setSelectedFile(file)
    state.setImportStatus((current) => (current.state === 'idle' ? current : { state: 'idle', message: '' }))
  }

  async function handleImport(): Promise<void> {
    const state = bindings.state
    const file = state.selectedFile
    if (
      !file ||
      !bindings.canWriteNow() ||
      state.busyRef.current !== null ||
      !state.projectId ||
      !bindings.isScopeCurrent(bindings.scope) ||
      !bindings.confirmDraftChange() ||
      !state.beginBusy('import')
    ) {
      return
    }
    await performImport(bindings, file, state.projectId, { ...bindings.scope })
  }

  function handleSelectReference(referenceId: string) {
    const state = bindings.state
    if (
      referenceId === state.selectedReferenceId ||
      state.busyRef.current !== null ||
      !bindings.isScopeCurrent(bindings.scope) ||
      !bindings.confirmDraftChange()
    ) {
      return
    }
    clearFrameScope(state, true)
    state.setSelectedReferenceId(referenceId)
  }

  return { handleFileChange, handleImport, handleSelectReference }
}
