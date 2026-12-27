import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { bundleClient, type BundleResource } from '../../../lib/bundles.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'

type Client = ReturnType<typeof bundleClient>
type Catalog = Awaited<ReturnType<Client['list']>>
type Action = () => Promise<BundleResource>
function errorText(error: unknown) {
  return error instanceof Error && error.constructor === Error ? error.message : '请求未完成，请刷新核对。'
}
function useCatalog(api: Client) {
  const [list, setList] = useState<Catalog>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selected, select] = useState<BundleResource>()
  const pending = useRef(false)
  const seq = useRef(0)
  const run = useCallback(
    async (action?: Action, readOnly = false) => {
      if (pending.current) return
      const n = ++seq.current
      pending.current = true
      setBusy(true)
      setError('')
      try {
        const item = await action?.()
        const rows = readOnly ? undefined : await api.list()
        if (n !== seq.current) return
        if (rows) setList(rows)
        select(item)
      } catch (e) {
        if (n !== seq.current) return
        setError(errorText(e))
        setList(undefined)
        select(undefined)
      } finally {
        if (n === seq.current) {
          pending.current = false
          setBusy(false)
        }
      }
    },
    [api],
  )
  const invalidate = useCallback(() => {
    seq.current++
    pending.current = false
  }, [])
  useEffect(() => {
    void run()
    return invalidate
  }, [run, invalidate])
  return { list, busy, error, selected, run }
}
export function useResources(detail: WorkbenchDetail) {
  const api = useMemo(
    () => bundleClient(detail.workspace.id, detail.workbench),
    [detail.workspace.id, detail.workbench],
  )
  const { list, busy, error, selected, run } = useCatalog(api)
  const attempt = useRef<{ id: string; requestId: string } | undefined>(undefined)
  function copy(item: BundleResource) {
    const request =
      attempt.current?.id === item.id ? attempt.current : { id: item.id, requestId: crypto.randomUUID() }
    attempt.current = request
    void run(async () => {
      const result = await api.copy(item.id, request.requestId)
      attempt.current = undefined
      return result
    })
  }
  return {
    items: list?.items,
    busy,
    error,
    selected,
    canWrite: detail.canWrite && list?.canWrite === true,
    reload: () => void run(),
    open: (id: string) => void run(() => api.detail(id), true),
    copy,
    rename: (item: BundleResource, title: string) => void run(() => api.save(item, title, item.payload)),
    mediaURL: (id: string, key: string) => api.mediaURL(id, key),
  }
}
