'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  addPersonalReference,
  createPersonalText,
  deletePersonalEntry,
  deletePersonalReference,
  exportPersonalAssets,
  importPersonalAssets,
  listPersonalAssets,
  reconcilePersonalAssets,
  syncPersonalEntries,
  updatePersonalEntry,
  type PersonalAssetsResult,
} from './personal-assets-client.ts'
import { readFileAsBase64, triggerBase64Download } from './personal-assets-files.ts'
import type { PersonalAssetEntryView, PersonalAssetReceiptView } from './personal-assets-model.ts'
import { loadEntryPreviews, type PersonalAssetPreviewMap } from './personal-assets-previews.ts'

export type PersonalAssetsNotice = { tone: 'success' | 'error' | 'info'; text: string }

export type PersonalAssetsExportSummary = {
  fileName: string
  sha256: string
  byteSize: number
  fileCount: number
  assetCount: number
}

export type PersonalAssetsDraft = {
  title: string
  content?: string
  tags: string[]
  category: string | null
}

type SetNotice = Dispatch<SetStateAction<PersonalAssetsNotice | undefined>>
type SetSelected = Dispatch<SetStateAction<string[]>>
type MutationRunner = <T>(
  key: string,
  action: () => Promise<PersonalAssetsResult<T>>,
  finish: (data: T) => Promise<void> | void,
) => Promise<boolean>

function successNotice(text: string): PersonalAssetsNotice {
  return { tone: 'success', text }
}

function errorNotice(text: string): PersonalAssetsNotice {
  return { tone: 'error', text }
}

function useLibrary(base: string, setNotice: SetNotice, setSelected: SetSelected) {
  const sequence = useRef(0)
  const [entries, setEntries] = useState<PersonalAssetEntryView[]>([])
  const [receipt, setReceipt] = useState<PersonalAssetReceiptView | null>(null)
  const [previews, setPreviews] = useState<PersonalAssetPreviewMap>({})
  const [loading, setLoading] = useState(false)

  const reload = useCallback(async (): Promise<void> => {
    const token = ++sequence.current
    setLoading(true)
    const result = await listPersonalAssets(base)
    if (sequence.current !== token) return
    if (!result.ok) {
      setLoading(false)
      setNotice(errorNotice(result.message))
      return
    }
    setEntries(result.data.entries)
    setReceipt(result.data.receipt)
    setSelected((current) => current.filter((id) => result.data.entries.some((entry) => entry.id === id)))
    const nextPreviews = await loadEntryPreviews(base, result.data.entries)
    if (sequence.current !== token) return
    setPreviews(nextPreviews)
    setLoading(false)
  }, [base, setNotice, setSelected])

  useEffect(() => {
    void reload()
  }, [reload])

  return { entries, receipt, previews, loading, setReceipt, reload }
}

function useMutationRunner(reload: () => Promise<void>, setNotice: SetNotice) {
  const busy = useRef(false)
  const [busyKey, setBusyKey] = useState<string | undefined>(undefined)
  async function mutate<T>(
    key: string,
    action: () => Promise<PersonalAssetsResult<T>>,
    finish: (data: T) => Promise<void> | void,
  ): Promise<boolean> {
    if (busy.current) return false
    busy.current = true
    setBusyKey(key)
    setNotice(undefined)
    const result = await action()
    if (!result.ok) {
      busy.current = false
      setBusyKey(undefined)
      setNotice(errorNotice(result.message))
      return false
    }
    await finish(result.data)
    await reload()
    busy.current = false
    setBusyKey(undefined)
    return true
  }
  return { busyKey, mutate: mutate as MutationRunner }
}

function useEntryWriteActions(input: {
  base: string
  canWrite: boolean
  mutate: MutationRunner
  setNotice: SetNotice
}) {
  const { base, canWrite, mutate, setNotice } = input
  async function importFile(file: File): Promise<boolean> {
    if (!canWrite) return false
    return mutate(
      'import',
      async () => {
        try {
          const contentBase64 = await readFileAsBase64(file)
          return await importPersonalAssets(base, { fileName: file.name, contentBase64 })
        } catch {
          return { ok: false as const, message: '无法读取本地素材压缩包' }
        }
      },
      (data) => {
        setNotice(successNotice(`已导入 ${data.importedCount ?? 0} 条素材，条目 ID 独立生成。`))
      },
    )
  }
  async function createText(draft: PersonalAssetsDraft): Promise<boolean> {
    if (!canWrite) return false
    return mutate(
      'create-text',
      () =>
        createPersonalText(base, {
          title: draft.title,
          content: draft.content ?? '',
          tags: draft.tags,
          category: draft.category,
        }),
      (data) => {
        setNotice(successNotice(`已保存文字素材「${data.entry?.title ?? draft.title}」。`))
      },
    )
  }
  async function updateEntry(entryId: string, draft: PersonalAssetsDraft): Promise<boolean> {
    if (!canWrite) return false
    return mutate(
      `update:${entryId}`,
      () =>
        updatePersonalEntry(base, entryId, {
          title: draft.title,
          ...(draft.content === undefined ? {} : { content: draft.content }),
          tags: draft.tags,
          category: draft.category,
        }),
      (data) => {
        setNotice(successNotice(`已更新素材「${data.entry?.title ?? draft.title}」。`))
      },
    )
  }
  return { importFile, createText, updateEntry }
}

function useEntryRemoveActions(input: {
  base: string
  canWrite: boolean
  mutate: MutationRunner
  setNotice: SetNotice
  setSelected: SetSelected
}) {
  const { base, canWrite, mutate, setNotice, setSelected } = input
  async function deleteEntry(entryId: string): Promise<void> {
    if (!canWrite) return
    await mutate(
      `delete:${entryId}`,
      () => deletePersonalEntry(base, entryId),
      (data) => {
        setSelected((current) => current.filter((id) => id !== entryId))
        setNotice(successNotice(`已删除条目并释放持有，待同步项 ${data.outbox?.pending ?? 0}。`))
      },
    )
  }
  async function deleteSelected(selected: readonly string[]): Promise<void> {
    if (!canWrite || selected.length === 0) return
    const removed = [...selected]
    await mutate(
      'delete-selected',
      () => syncPersonalEntries(base, { edits: {}, removed, reportMissing: false }),
      (data) => {
        setSelected([])
        setNotice(
          successNotice(
            `同步删除 ${data.removed?.length ?? 0} 条素材，待同步项 ${data.outbox?.pending ?? 0}。`,
          ),
        )
      },
    )
  }
  return { deleteEntry, deleteSelected }
}

function useSyncActions(input: { base: string; mutate: MutationRunner; setNotice: SetNotice }) {
  const { base, mutate, setNotice } = input
  async function syncCheck(): Promise<void> {
    await mutate(
      'sync-check',
      () => syncPersonalEntries(base, { edits: {}, removed: [], reportMissing: true }),
      (data) => {
        const missing = Object.keys(data.missing ?? {}).length
        setNotice(
          successNotice(`同步核对完成，缺失版本 ${missing} 项，当前 ${data.receipt.entryCount} 条素材。`),
        )
      },
    )
  }
  async function reconcile(): Promise<void> {
    await mutate(
      'reconcile',
      () => reconcilePersonalAssets(base),
      (data) => {
        setNotice(
          successNotice(
            `持有关系核对完成，释放 ${data.outbox.drained} 项，待重试 ${data.outbox.pending} 项。`,
          ),
        )
      },
    )
  }
  return { syncCheck, reconcile }
}

function useReferenceActions(input: {
  base: string
  canWrite: boolean
  mutate: MutationRunner
  setNotice: SetNotice
}) {
  const { base, canWrite, mutate, setNotice } = input
  async function addReference(entryId: string, target: string): Promise<boolean> {
    if (!canWrite) return false
    const trimmed = target.trim()
    if (trimmed.length === 0) {
      setNotice(errorNotice('请填写引用目标'))
      return false
    }
    return mutate(
      `reference-add:${entryId}`,
      () => addPersonalReference(base, entryId, trimmed),
      (data) => {
        setNotice(successNotice(`已登记引用「${data.reference.target}」，持有按引用独立维护。`))
      },
    )
  }
  async function removeReference(entryId: string, referenceId: string): Promise<void> {
    if (!canWrite) return
    await mutate(
      `reference-remove:${entryId}:${referenceId}`,
      () => deletePersonalReference(base, entryId, referenceId),
      (data) => {
        setNotice(successNotice(`已移除引用「${data.reference.target}」并登记释放。`))
      },
    )
  }
  return { addReference, removeReference }
}

function useExportAction(input: {
  base: string
  mutate: MutationRunner
  setNotice: SetNotice
  setReceipt: Dispatch<SetStateAction<PersonalAssetReceiptView | null>>
  selected: readonly string[]
  setLastExport: Dispatch<SetStateAction<PersonalAssetsExportSummary | undefined>>
}) {
  const { base, mutate, setNotice, setReceipt, selected, setLastExport } = input
  async function exportSelection(): Promise<void> {
    const entryIds = selected.length > 0 ? [...selected] : undefined
    await mutate(
      'export',
      async () => {
        const result = await exportPersonalAssets(base, entryIds)
        if (!result.ok) return result
        const pkg = result.data.package
        triggerBase64Download(pkg.fileName, pkg.mimeType, pkg.contentBase64)
        return result
      },
      (data) => {
        const pkg = data.package
        setReceipt(data.receipt)
        setLastExport({
          fileName: pkg.fileName,
          sha256: pkg.sha256,
          byteSize: pkg.byteSize,
          fileCount: pkg.files.length,
          assetCount: pkg.assets.length,
        })
        setNotice(
          successNotice(
            `已导出 ${pkg.assets.length} 条素材（${pkg.files.length} 个文件，SHA-256 ${pkg.sha256.slice(0, 12)}…）。`,
          ),
        )
      },
    )
  }
  return exportSelection
}

export function usePersonalAssetsState(base: string, canWrite: boolean) {
  const [notice, setNotice] = useState<PersonalAssetsNotice | undefined>(undefined)
  const [selected, setSelected] = useState<string[]>([])
  const [lastExport, setLastExport] = useState<PersonalAssetsExportSummary | undefined>(undefined)
  const library = useLibrary(base, setNotice, setSelected)
  const { busyKey, mutate } = useMutationRunner(library.reload, setNotice)
  const writes = useEntryWriteActions({ base, canWrite, mutate, setNotice })
  const removals = useEntryRemoveActions({ base, canWrite, mutate, setNotice, setSelected })
  const sync = useSyncActions({ base, mutate, setNotice })
  const references = useReferenceActions({ base, canWrite, mutate, setNotice })
  const exportSelection = useExportAction({
    base,
    mutate,
    setNotice,
    setReceipt: library.setReceipt,
    selected,
    setLastExport,
  })

  function toggleSelect(entryId: string): void {
    setSelected((current) =>
      current.includes(entryId) ? current.filter((id) => id !== entryId) : [...current, entryId],
    )
  }

  function clearSelection(): void {
    setSelected([])
  }

  return {
    entries: library.entries,
    receipt: library.receipt,
    previews: library.previews,
    selected,
    loading: library.loading,
    busyKey,
    notice,
    lastExport,
    reload: library.reload,
    toggleSelect,
    clearSelection,
    importFile: writes.importFile,
    createText: writes.createText,
    updateEntry: writes.updateEntry,
    deleteEntry: removals.deleteEntry,
    deleteSelected: () => removals.deleteSelected(selected),
    syncCheck: sync.syncCheck,
    reconcile: sync.reconcile,
    addReference: references.addReference,
    removeReference: references.removeReference,
    exportSelection,
  }
}
