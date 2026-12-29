'use client'

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'

type CanvasActionGate = {
  beginAction: () => boolean
  endAction: () => void
  beginSelection: () => number | null
  endSelection: (token: number) => void
}

const CanvasActionGateContext = createContext<CanvasActionGate | null>(null)

function createCanvasActionGate(): CanvasActionGate {
  const state = { action: false, selection: 0, sequence: 0 }
  return {
    beginAction: () => {
      if (state.action || state.selection !== 0) return false
      state.action = true
      return true
    },
    endAction: () => {
      state.action = false
    },
    beginSelection: () => {
      if (state.action) return null
      state.selection = ++state.sequence
      return state.selection
    },
    endSelection: (token) => {
      if (state.selection === token) state.selection = 0
    },
  }
}

/**
 * 同一档案工作区共享同步请求闸门，React 状态尚未重渲染时也能阻止重复提交。
 * 选择可以后发先至，但动作期间不接收新选择，选择期间也不启动动作。
 */
export function CanvasArchiveActionBoundary({ children }: { children: ReactNode }) {
  const gate = useMemo(createCanvasActionGate, [])
  return <CanvasActionGateContext.Provider value={gate}>{children}</CanvasActionGateContext.Provider>
}

export function useCanvasActionGate(): CanvasActionGate {
  const shared = useContext(CanvasActionGateContext)
  return useMemo(() => shared ?? createCanvasActionGate(), [shared])
}

/**
 * 为一个按钮建立同步防重与键盘回焦边界。
 * 原生 disabled 会中断激活后的提交，但不会在请求结束后自动把焦点还给按钮。
 */
export function useCanvasActionButton(action: () => void | Promise<void>, disabled: boolean) {
  const gate = useCanvasActionGate()
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const inFlight = useRef(false)
  const restoreFocus = useRef(false)
  const mounted = useRef(true)
  const [running, setRunning] = useState(false)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (running || !restoreFocus.current) return
    restoreFocus.current = false
    if (disabled) return
    const active = document.activeElement
    if (mounted.current && (!active || active === document.body)) {
      buttonRef.current?.focus({ preventScroll: true })
    }
  }, [running, disabled])

  function finish() {
    inFlight.current = false
    gate.endAction()
    if (mounted.current) setRunning(false)
  }

  function onClick(event: MouseEvent<HTMLButtonElement>) {
    if (disabled || inFlight.current || !gate.beginAction()) return
    inFlight.current = true
    restoreFocus.current = event.detail === 0
    setRunning(true)
    try {
      const result = action()
      void Promise.resolve(result).then(finish, finish)
    } catch (error) {
      finish()
      throw error
    }
  }

  return { buttonRef, onClick }
}
