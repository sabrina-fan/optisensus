'use client'
import { useEffect, useRef } from 'react'
import type { WorkbenchDetail } from '../../lib/workbench-model.ts'
import { preflight, confirm, getImport, mountHistoryImport } from '../../lib/history-import-client.ts'
export function HistoryImport({ detail }: { detail: WorkbenchDetail }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const root = ref.current
    if (!root) return
    const controller = new AbortController()
    mountHistoryImport(root, {
      detail,
      api: { preflight, confirm, getImport },
      run: async (action, show) => {
        const result = await action(controller.signal)
        if (!controller.signal.aborted) show(result)
      },
    })
    return () => {
      controller.abort()
      root.replaceChildren()
    }
  }, [detail])
  return <main ref={ref} className="history-import" />
}
