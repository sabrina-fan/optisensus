'use client'

import { useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { createDeliveryArchive } from './delivery-client.ts'
import {
  buildDeliveryItemPayload,
  deliveryContentType,
  MAX_DELIVERY_ITEMS,
  sha256HexBytes,
  todayArchiveDate,
  validateDeliverySelection,
  type DeliveryArchiveView,
  type DeliveryItemPayload,
  type DeliveryKind,
  type DeliveryWorkbenchConfig,
  type DeliveryWorkbenchKind,
} from './delivery-model.ts'

type SelectedFile = { id: number; file: File; kind: DeliveryKind }

export type UploadMeta = {
  archiveDate: string
  setArchiveDate: (value: string) => void
  archiveKey: string
  setArchiveKey: (value: string) => void
}

export type FileSelection = {
  selected: SelectedFile[]
  addFiles: (event: ChangeEvent<HTMLInputElement>) => void
  setKind: (id: number, kind: DeliveryKind) => void
  remove: (id: number) => void
  reset: () => void
}

const ARCHIVE_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u

async function payloadsOf(selected: readonly SelectedFile[]): Promise<DeliveryItemPayload[]> {
  const payloads: DeliveryItemPayload[] = []
  for (const [index, entry] of selected.entries()) {
    const bytes = new Uint8Array(await entry.file.arrayBuffer())
    const sha256 = await sha256HexBytes(bytes)
    payloads.push(
      buildDeliveryItemPayload({
        index,
        kind: entry.kind,
        fileName: entry.file.name,
        contentType: deliveryContentType(entry.file.name, entry.file.type),
        bytes,
        sha256,
      }),
    )
  }
  return payloads
}

function nextSelection(
  previous: readonly SelectedFile[],
  files: readonly File[],
  config: DeliveryWorkbenchConfig,
): SelectedFile[] {
  const remaining = Math.max(0, MAX_DELIVERY_ITEMS - previous.length)
  return files.slice(0, remaining).map((file, offset) => ({
    id: Date.now() + previous.length + offset,
    file,
    kind: config.primaryKind,
  }))
}

function formError(
  selected: readonly SelectedFile[],
  archiveKey: string,
  workbench: DeliveryWorkbenchKind,
): string | undefined {
  const validation = validateDeliverySelection(
    selected.map((entry) => ({
      fileName: entry.file.name,
      byteSize: entry.file.size,
      kind: entry.kind,
    })),
    workbench,
  )
  if (validation) return validation
  if (archiveKey.length > 0 && !ARCHIVE_KEY_PATTERN.test(archiveKey)) {
    return '归档标识仅支持 1-128 位字母、数字、点、下划线、冒号和连字符'
  }
  return undefined
}

export function useUploadMeta(): UploadMeta {
  const [archiveDate, setArchiveDate] = useState(todayArchiveDate)
  const [archiveKey, setArchiveKey] = useState('')
  return { archiveDate, setArchiveDate, archiveKey, setArchiveKey }
}

export function useFileSelection(config: DeliveryWorkbenchConfig): FileSelection {
  const sequence = useRef(0)
  const [selected, setSelected] = useState<SelectedFile[]>([])
  function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (files.length === 0) return
    setSelected((previous) => [
      ...previous,
      ...nextSelection(previous, files, config).map((entry) => ({ ...entry, id: ++sequence.current })),
    ])
  }
  function setKind(id: number, kind: DeliveryKind) {
    setSelected((items) => items.map((item) => (item.id === id ? { ...item, kind } : item)))
  }
  function remove(id: number) {
    setSelected((items) => items.filter((item) => item.id !== id))
  }
  function reset() {
    setSelected([])
  }
  return { selected, addFiles, setKind, remove, reset }
}

type SubmissionInput = {
  basePath: string
  workbench: DeliveryWorkbenchKind
  archiveDate: string
  archiveKey: string
  selection: FileSelection
  onCreated: (archive: DeliveryArchiveView, reused: boolean) => void
}

type SubmitOutcome =
  | { ok: true; archive: DeliveryArchiveView; reused: boolean }
  | { ok: false; message: string }

async function submitUpload(input: SubmissionInput): Promise<SubmitOutcome> {
  const key = input.archiveKey.trim()
  const invalid = formError(input.selection.selected, key, input.workbench)
  if (invalid) return { ok: false, message: invalid }
  try {
    const items = await payloadsOf(input.selection.selected)
    const result = await createDeliveryArchive(input.basePath, {
      archiveDate: input.archiveDate,
      archiveKey: key,
      items,
    })
    return result.ok
      ? { ok: true, archive: result.data.archive, reused: result.data.reused }
      : { ok: false, message: result.message }
  } catch {
    return { ok: false, message: '读取所选文件失败，请重新选择' }
  }
}

export function useUploadSubmission(input: SubmissionInput) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const intent = useRef<{ key: string; pending: boolean } | undefined>(undefined)
  useLayoutEffect(() => {
    setBusy(false)
    setError('')
    return () => {
      intent.current = undefined
    }
  }, [input.basePath, input.archiveDate, input.archiveKey, input.selection.selected])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const request = (intent.current ??= {
      key: input.archiveKey.trim() || crypto.randomUUID(),
      pending: false,
    })
    if (request.pending) return
    request.pending = true
    setBusy(true)
    setError('')
    const result = await submitUpload({ ...input, archiveKey: request.key })
    if (request !== intent.current) return
    request.pending = false
    setBusy(false)
    if (!result.ok) {
      setError(result.message)
      return
    }
    input.selection.reset()
    input.onCreated(result.archive, result.reused)
  }
  return { error, busy, submit }
}
