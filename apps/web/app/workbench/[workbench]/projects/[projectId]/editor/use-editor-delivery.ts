'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createEditorExport,
  createEditorHandoff,
  downloadEditorExportItem,
  fetchEditorExports,
  fetchEditorHandoffs,
  retryEditorExportItem,
  triggerDeliveryDownload,
} from '../../../../../../lib/editor-delivery-client.ts'
import {
  deliveryExportStatusLabel,
  formatByteSize,
  handoffPayloadOf,
} from '../../../../../../lib/editor-delivery-model.ts'
import type {
  DeliveryAttemptFailure,
  DeliveryExport,
  ExportResolution,
  DeliveryExportItem,
  HandoffForm,
  HandoffView,
} from '../../../../../../lib/editor-delivery-types.ts'

type HandoffNotice = {
  reused: boolean
  projectId: string
  projectName: string
  message: string
}

function failureOf(error: unknown, fallback: string): DeliveryAttemptFailure {
  if (error instanceof Error && error.message.length > 0) {
    const code = (error as { code?: unknown }).code
    return { code: typeof code === 'string' ? code : 'DELIVERY_REQUEST_FAILED', message: error.message }
  }
  return { code: 'DELIVERY_REQUEST_FAILED', message: fallback }
}

function mergeHandoff(list: readonly HandoffView[], handoff: HandoffView): HandoffView[] {
  return [handoff, ...list.filter((entry) => entry.id !== handoff.id)]
}

function replaceExport(list: readonly DeliveryExport[], next: DeliveryExport): DeliveryExport[] {
  const exists = list.some((entry) => entry.id === next.id)
  return exists ? list.map((entry) => (entry.id === next.id ? next : entry)) : [next, ...list]
}

function exportNoticeOf(exported: DeliveryExport): string {
  if (exported.items.some((item) => item.status === 'pending')) return '导出正在处理，请稍后刷新查看进度。'
  const failed = exported.items.filter((item) => item.status === 'failed').length
  if (failed > 0) {
    return `导出已生成，但有 ${failed} 项失败，请查看原因并单独重试；原工程与修订未受影响。`
  }
  return `已生成导出记录（修订 ${exported.revision}），MP4、SRT 与工程 ZIP 均可下载。`
}

function useDeliveryLists(base: string) {
  const [handoffs, setHandoffs] = useState<HandoffView[]>([])
  const [exports, setExports] = useState<DeliveryExport[]>([])
  const [loadErrors, setLoadErrors] = useState<{
    handoffs: DeliveryAttemptFailure | null
    exports: DeliveryAttemptFailure | null
  }>({ handoffs: null, exports: null })
  useEffect(() => {
    let cancelled = false
    setLoadErrors({ handoffs: null, exports: null })
    fetchEditorHandoffs(base)
      .then((list) => {
        if (!cancelled) setHandoffs(list)
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setLoadErrors((current) => ({ ...current, handoffs: failureOf(cause, '交接记录加载失败') }))
        }
      })
    fetchEditorExports(base)
      .then((list) => {
        if (!cancelled) setExports(list)
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setLoadErrors((current) => ({ ...current, exports: failureOf(cause, '导出历史加载失败') }))
        }
      })
    return () => {
      cancelled = true
    }
  }, [base])
  return { handoffs, setHandoffs, exports, setExports, loadErrors }
}

type DeliveryLists = ReturnType<typeof useDeliveryLists>

function useHandoffActions(base: string, lists: DeliveryLists) {
  const inFlight = useRef(false)
  const { setHandoffs } = lists
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<DeliveryAttemptFailure | null>(null)
  const [notice, setNotice] = useState<HandoffNotice | null>(null)
  const submit = useCallback(
    async (form: HandoffForm, asset: { id: string; versionId: string }): Promise<boolean> => {
      if (inFlight.current) return false
      inFlight.current = true
      setBusy(true)
      setError(null)
      setNotice(null)
      try {
        const result = await createEditorHandoff(base, handoffPayloadOf(form, asset))
        setHandoffs((current) => mergeHandoff(current, result.handoff))
        setNotice({
          reused: result.reused,
          projectId: result.project.id,
          projectName: result.project.name,
          message: result.reused
            ? `同版来源已存在交接工程，已复用「${result.project.name}」，未重复创建工程。`
            : `已生成可编辑交接工程「${result.project.name}」并保存初版修订 0。`,
        })
        return true
      } catch (cause) {
        setError(failureOf(cause, '任务交接失败'))
        return false
      } finally {
        inFlight.current = false
        setBusy(false)
      }
    },
    [base, setHandoffs],
  )
  return { busy, error, notice, submit }
}

type ExportFeedback = {
  setBusy: (value: boolean) => void
  setError: (value: DeliveryAttemptFailure | null) => void
  setNotice: (value: string | null) => void
}

function useExportRefresh(base: string, setExports: DeliveryLists['setExports']) {
  return useCallback(() => {
    fetchEditorExports(base)
      .then((list) => setExports(list))
      .catch(() => undefined)
  }, [base, setExports])
}

type ExportActionParams = {
  base: string
  setExports: DeliveryLists['setExports']
  refreshQuietly: () => void
  feedback: ExportFeedback
}

function useExportCreateAction({ base, setExports, refreshQuietly, feedback }: ExportActionParams) {
  const inFlight = useRef(false)
  const { setBusy, setError, setNotice } = feedback
  const attempts = useRef(new Map<string, string>())
  return useCallback(
    async (revision?: number, resolution?: ExportResolution): Promise<void> => {
      if (inFlight.current) return
      inFlight.current = true
      setBusy(true)
      setError(null)
      setNotice(null)
      try {
        const key = JSON.stringify([base, revision, resolution])
        const requestId = attempts.current.get(key) ?? crypto.randomUUID()
        attempts.current.set(key, requestId)
        const created = await createEditorExport(base, revision, resolution, requestId)
        attempts.current.delete(key)
        setExports((current) => replaceExport(current, created))
        setNotice(exportNoticeOf(created))
        refreshQuietly()
      } catch (cause) {
        setError(failureOf(cause, '成片与工程包导出失败'))
        refreshQuietly()
      } finally {
        inFlight.current = false
        setBusy(false)
      }
    },
    [base, refreshQuietly, setBusy, setError, setExports, setNotice],
  )
}

function useExportItemActions({ base, setExports, refreshQuietly, feedback }: ExportActionParams) {
  const inFlight = useRef(false)
  const { setError, setNotice } = feedback
  const [itemBusyKey, setItemBusyKey] = useState<string | null>(null)
  const retry = useCallback(
    async (exportId: string, itemId: string): Promise<void> => {
      if (inFlight.current) return
      inFlight.current = true
      const key = `retry:${exportId}:${itemId}`
      setItemBusyKey(key)
      setError(null)
      setNotice(null)
      try {
        const result = await retryEditorExportItem(base, exportId, itemId)
        setExports((current) => replaceExport(current, result.export))
        setNotice(
          `已重试导出项「${result.item.fileName}」，当前状态：${deliveryExportStatusLabel(result.item.status)}。`,
        )
      } catch (cause) {
        setError(failureOf(cause, '导出项重试失败'))
        refreshQuietly()
      } finally {
        inFlight.current = false
        setItemBusyKey(null)
      }
    },
    [base, refreshQuietly, setExports, setError, setNotice],
  )
  const download = useCallback(
    async (exportId: string, item: DeliveryExportItem): Promise<void> => {
      if (inFlight.current) return
      inFlight.current = true
      const key = `download:${exportId}:${item.id}`
      setItemBusyKey(key)
      setError(null)
      try {
        const result = await downloadEditorExportItem(base, exportId, item.id, item.fileName)
        triggerDeliveryDownload(result.blob, result.fileName)
        setNotice(`已下载 ${result.fileName}（${formatByteSize(result.blob.size)}）。`)
      } catch (cause) {
        setError(failureOf(cause, '导出文件下载失败'))
      } finally {
        inFlight.current = false
        setItemBusyKey(null)
      }
    },
    [base, setError, setNotice],
  )
  return { itemBusyKey, retry, download }
}

function useExportActions(base: string, lists: DeliveryLists) {
  const { setExports } = lists
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<DeliveryAttemptFailure | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const feedback = useMemo<ExportFeedback>(
    () => ({ setBusy, setError, setNotice }),
    [setBusy, setError, setNotice],
  )
  const refreshQuietly = useExportRefresh(base, setExports)
  const create = useExportCreateAction({ base, setExports, refreshQuietly, feedback })
  const items = useExportItemActions({ base, setExports, refreshQuietly, feedback })
  return {
    busy,
    itemBusyKey: items.itemBusyKey,
    error,
    notice,
    create,
    retry: items.retry,
    download: items.download,
  }
}

export function useEditorDelivery(base: string) {
  const lists = useDeliveryLists(base)
  const handoff = useHandoffActions(base, lists)
  const exports = useExportActions(base, lists)
  return {
    handoffs: lists.handoffs,
    exports: lists.exports,
    handoffLoadError: lists.loadErrors.handoffs,
    exportLoadError: lists.loadErrors.exports,
    handoff,
    exportsState: exports,
  }
}

export type EditorDeliveryState = ReturnType<typeof useEditorDelivery>
