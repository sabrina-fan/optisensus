import { useState } from 'react'
import { runNodes, nodeErrorMessage as message, type NodeRun } from './canvas-node-client.ts'
function hasWritten(rows: Awaited<ReturnType<typeof runNodes>>, version: number) {
  return rows.some((row) => 'version' in row && typeof row.version === 'number' && row.version > version)
}
function bindChange(clear: (value: undefined) => void, setError: (value: string) => void) {
  return function change<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value)
      clear(undefined)
      setError('')
    }
  }
}
export function useSubmission(disabled: boolean) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Awaited<ReturnType<typeof runNodes>>>()
  const [retryKey, setRetryKey] = useState<string>()
  async function submit(run: NodeRun | undefined) {
    if (!run || busy || disabled) return
    setBusy(true)
    setError('')
    try {
      if (run.regeneration) setRetryKey(run.regeneration)
      const key = run.regeneration ?? retryKey
      const rows = await runNodes(
        key ? { ...run, regeneration: key } : run,
        run.regeneration ? undefined : result,
      )
      setResult(rows)
      await refreshWritten(run, rows)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return {
    busy,
    setBusy,
    error,
    result,
    submit,
    setError,
    change: bindChange(() => {
      setResult(undefined)
      setRetryKey(undefined)
    }, setError),
  }
}

async function refreshWritten(run: NodeRun, rows: Awaited<ReturnType<typeof runNodes>>) {
  if (hasWritten(rows, run.canvas.version)) await run.onWritten?.()
}
