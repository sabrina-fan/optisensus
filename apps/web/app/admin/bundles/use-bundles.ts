import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BundleFailure,
  canPublish,
  detail,
  listBatches,
  preview,
  publish,
  releasePattern,
  withdraw,
  type Batch,
  type Report,
  type Preview,
} from '../../../lib/bundle-admin.ts'
import type { AdminNotice } from '../../workbench/admin/admin-console-ui.ts'

type Selection = { mode: 'publish'; report: Preview } | { mode: 'withdraw'; report: Report }
type Operation = 'list' | 'preview' | 'detail' | 'write'

function errorText(e: unknown, write: boolean) {
  if (e instanceof BundleFailure) {
    if (e.status === 401) return '登录已失效，请重新登录。'
    if (e.status === 403) return '仅平台管理员可管理资料批次。'
    if (e.status === 409) return '批次已变化，请刷新记录并重新预检。'
    if (e.status === 404 || e.status === 422 || e.status === 400)
      return '未找到有效批次，请核对摘要及审批结果。'
  }
  return write ? '操作结果未确认，请先刷新发布记录。' : '无法核对批次，请检查后重试。'
}

async function commit(selection: Selection) {
  const text =
    selection.mode === 'publish' ? await publish(selection.report) : await withdraw(selection.report.release)
  const list = await listBatches()
  const { release, source, version } = selection.report
  const recorded = list.find((row) => row.release === release)
  const expected = selection.mode === 'publish' ? 'active' : 'withdrawn'
  if (
    !recorded ||
    recorded.source !== source ||
    recorded.version !== version ||
    recorded.status !== expected
  ) {
    throw new Error('BATCH_NOT_CONFIRMED')
  }
  return { list, text }
}
function useRequest() {
  const [input, setInput] = useState('')
  const [batches, setBatches] = useState<Batch[]>()
  const [selection, select] = useState<Selection>()
  const [notice, setNotice] = useState<AdminNotice | null>(null)
  const [busy, setBusy] = useState<Operation>()
  const active = useRef<Operation | undefined>(undefined)
  const sequence = useRef(0)

  const invalidate = useCallback(() => {
    sequence.current++
    active.current = undefined
  }, [])
  function change(value: string) {
    if (active.current === 'preview') {
      invalidate()
      setBusy(undefined)
    }
    setInput(value)
    select(undefined)
    setNotice(null)
  }
  const run = useCallback(async (op: Operation, load: () => Promise<() => void>) => {
    if (active.current) return
    active.current = op
    const id = ++sequence.current
    setBusy(op)
    setNotice(null)
    select(undefined)
    try {
      const apply = await load()
      if (sequence.current === id) apply()
    } catch (error) {
      if (sequence.current !== id) return
      if (
        op === 'list' ||
        op === 'write' ||
        (error instanceof BundleFailure && [401, 403, 409].includes(error.status))
      )
        setBatches(undefined)
      setNotice({ tone: 'error', text: errorText(error, op === 'write') })
    } finally {
      if (sequence.current === id) {
        active.current = undefined
        setBusy(undefined)
      }
    }
  }, [])
  return { input, batches, selection, busy, notice, change, run, invalidate, setBatches, select, setNotice }
}
export function useBundles() {
  const { input, batches, selection, busy, notice, change, run, invalidate, setBatches, select, setNotice } =
    useRequest()
  const refresh = useCallback(() => {
    return run('list', async () => {
      const list = await listBatches()
      return () => setBatches(list)
    })
  }, [run, setBatches])
  useEffect(() => {
    void refresh()
    return invalidate
  }, [refresh, invalidate])
  function inspect() {
    if (!batches || !releasePattern.test(input)) return
    return run('preview', async () => {
      const report = await preview(input)
      return () => select({ mode: 'publish', report })
    })
  }
  function view(batch: Batch) {
    return run('detail', async () => {
      const report = await detail(batch)
      return () => {
        change(report.release)
        select({ mode: 'withdraw', report })
      }
    })
  }
  const allowed =
    selection?.mode === 'publish'
      ? selection.report.release === input && canPublish(selection.report)
      : selection?.report.status === 'active'
  function confirm() {
    if (!allowed || !selection || !batches) return
    return run('write', async () => {
      const { list, text } = await commit(selection)
      return () => {
        setBatches(list)
        setNotice({ tone: 'ok', text })
      }
    })
  }
  return { input, batches, selection, busy, notice, allowed, refresh, inspect, view, confirm, change }
}
