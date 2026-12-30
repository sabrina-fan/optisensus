import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react'
import type { IntegrationScope, UsageSummary } from '../../../lib/integration-types.ts'
import type { IntegrationFailure } from '../../../lib/integration-failure.ts'
import { loadUsageSummary } from '../../../lib/integration-request.ts'
import styles from './integration.module.css'

// 任务成功与账本结算分两次提交。只重读账本，不再触发对账操作。
const delays = [250, 500, 1000, 2000, 4000]

type Step = number | 'manual' | 'idle'

type SettlementProps = {
  scope: IntegrationScope
  taskId: string
  onUsage: (value: UsageSummary) => void
  initialError: boolean
  onError: (error: IntegrationFailure | undefined) => void
  onForbidden: (failure: IntegrationFailure) => void
  onRedirect: (to: '/login' | '/change-password') => void
}

function nextStep(step: Step): Step {
  return typeof step === 'number' && step + 1 < delays.length ? step + 1 : 'idle'
}

function useSettlementFocus(
  step: Step,
  manualInFlight: RefObject<boolean>,
  retryRef: RefObject<HTMLButtonElement | null>,
) {
  useEffect(() => {
    if (step !== 'idle' || !manualInFlight.current) return
    manualInFlight.current = false
    const active = document.activeElement
    if (active === null || active === document.body) retryRef.current?.focus({ preventScroll: true })
  }, [manualInFlight, retryRef, step])
}

function useSettlementState(initialError: boolean) {
  const [step, setStep] = useState<Step>(initialError ? 'idle' : 0)
  const retryRef = useRef<HTMLButtonElement>(null)
  const manualInFlight = useRef<boolean>(false)
  useSettlementFocus(step, manualInFlight, retryRef)
  const retry = useCallback(() => {
    if (manualInFlight.current || step !== 'idle') return
    manualInFlight.current = true
    setStep('manual')
  }, [step])
  return { step, setStep, retryRef, retry }
}

function useSettlementPolling(
  {
    scope: { workspaceId, workbench, projectId },
    taskId,
    onUsage,
    onError,
    onForbidden,
    onRedirect,
  }: SettlementProps,
  step: Step,
  setStep: Dispatch<SetStateAction<Step>>,
) {
  useEffect(() => {
    if (step === 'idle') return
    const controller = new AbortController()
    let cancelled = false
    async function read() {
      const result = await loadUsageSummary({ workspaceId, workbench, projectId }, taskId, controller.signal)
      if (cancelled || controller.signal.aborted || result.kind === 'cancelled') return
      if (result.kind === 'redirect') {
        onRedirect(result.to)
        return
      }
      if (result.kind === 'error') {
        if (result.error.kind === 'forbidden') {
          onForbidden(result.error)
          return
        }
        onError(result.error)
        setStep('idle')
        return
      }
      onError(undefined)
      onUsage(result.data)
      setStep(nextStep(step))
    }
    const timer = window.setTimeout(() => void read(), step === 'manual' ? 0 : delays[step])
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [workspaceId, workbench, projectId, taskId, step, setStep, onUsage, onError, onForbidden, onRedirect])
}

export function SettlementCheck(props: SettlementProps) {
  const { step, setStep, retryRef, retry } = useSettlementState(props.initialError)
  useSettlementPolling(props, step, setStep)

  return (
    <div className={styles.actions}>
      <span role="status">任务已成功，结算待核对。{step === 'idle' ? '' : '正在查询账本…'}</span>
      <button ref={retryRef} type="button" className="os-button" disabled={step !== 'idle'} onClick={retry}>
        重查账本
      </button>
    </div>
  )
}
