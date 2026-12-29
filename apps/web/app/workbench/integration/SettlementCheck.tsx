import styles from './integration.module.css'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation.js'
import { loadUsageSummary } from '../../../lib/integration-client.ts'
import type { IntegrationScope, UsageSummary } from '../../../lib/integration-types.ts'

// 任务成功与账本结算分两次提交。只重读账本，不再触发对账操作。
const delays = [250, 500, 1000, 2000, 4000]

export function SettlementCheck({
  scope: { workspaceId, workbench, projectId },
  taskId,
  onUsage,
  initialError,
  onError,
}: {
  scope: IntegrationScope
  taskId: string
  initialError: string
  onError: (message: string) => void
  onUsage: (value: UsageSummary) => void
}) {
  const router = useRouter()
  const [step, setStep] = useState<number | 'manual' | 'idle'>(initialError ? 'idle' : 0)
  useEffect(() => {
    if (step === 'idle') return
    const controller = new AbortController()
    async function read() {
      const result = await loadUsageSummary({ workspaceId, workbench, projectId }, taskId, controller.signal)
      if (controller.signal.aborted) return
      if (result.kind === 'redirect') {
        router.replace(result.to)
        return
      }
      if (result.kind === 'error') {
        onError(result.message)
        setStep('idle')
        return
      }
      onError('')
      onUsage(result.data)
      setStep(typeof step === 'number' && step + 1 < delays.length ? step + 1 : 'idle')
    }
    const timer = window.setTimeout(() => void read(), step === 'manual' ? 0 : delays[step])
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [workspaceId, workbench, projectId, taskId, step, router, onUsage, onError])
  return (
    <div className={styles.actions}>
      <span role="status">任务已成功，结算待核对。{step === 'idle' ? '' : '正在查询账本…'}</span>
      <button
        type="button"
        className="os-button"
        disabled={step !== 'idle'}
        onClick={() => setStep('manual')}
      >
        重查账本
      </button>
    </div>
  )
}
