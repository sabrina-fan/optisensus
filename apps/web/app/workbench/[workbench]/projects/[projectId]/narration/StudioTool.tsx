'use client'

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { StudioIcon } from './StudioIcon.tsx'
import css from './tools.module.css'

const titles = {
  settings: '作品设置',
  references: '服装与场景',
  tour: '行程安排',
  prompts: '分镜与提示词',
  presets: '使用模板',
  round: '历史与重制',
  transcribe: '从对标视频提取',
  segments: '语速校准与均衡分段',
  model: '生成模型',
  budget: '费用估算',
  generation: '中断恢复与分段生成',
  review: '复核片段',
  output: '合成与下载',
}
type Tool = keyof typeof titles
type Selection = { tool: Tool; trigger: HTMLButtonElement; index?: number | undefined }
const Tools = createContext<{
  selected: Selection | null
  choose: (selection: Selection | null) => void
} | null>(null)

export function StudioTools({ children, taskId }: { children: ReactNode; taskId: string | undefined }) {
  const [selection, choose] = useState<Selection | null>(null)
  useLayoutEffect(() => {
    choose(null)
  }, [taskId])
  const value = useMemo(() => ({ selected: selection, choose }), [selection])
  return <Tools.Provider value={value}>{children}</Tools.Provider>
}

export function ToolButton({ tool, children, index }: { tool: Tool; children?: ReactNode; index?: number }) {
  const context = useContext(Tools)
  return (
    <button
      type="button"
      className={css.trigger}
      aria-controls={'jm-' + tool}
      aria-haspopup="dialog"
      aria-expanded={context?.selected?.tool === tool}
      onClick={(event) => context?.choose({ tool, trigger: event.currentTarget, index })}
    >
      <StudioIcon name={tool} />
      {children ?? titles[tool]}
    </button>
  )
}

// 抽屉与页内编辑共用同一个面板，关闭时保留文件选择、输入和进行中的请求。
export function StudioTool({ tool, children }: { tool: Tool; children: ReactNode }) {
  const context = useContext(Tools)
  const selected = context?.selected?.tool === tool ? context.selected : null
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const choose = context?.choose
  useLayoutEffect(() => {
    const node = panel.current
    if (!selected || !node) return
    node.showPopover()
    close.current?.focus({ preventScroll: true })
    node.scrollTop = 0
    function dismiss() {
      if (node?.matches(':popover-open')) return
      choose?.(null)
      if (document.activeElement === document.body) {
        if (selected?.trigger.isConnected) selected.trigger.focus({ preventScroll: true })
        else node?.focus({ preventScroll: true })
      }
    }
    node.addEventListener('toggle', dismiss)
    return () => node.removeEventListener('toggle', dismiss)
  }, [selected, choose])
  return (
    <div
      id={'jm-' + tool}
      ref={panel}
      tabIndex={-1}
      className={css.panel}
      role={selected ? 'dialog' : undefined}
      aria-label={selected ? titles[tool] : undefined}
      popover={selected ? 'auto' : undefined}
    >
      <header className={css.bar}>
        <strong>{titles[tool]}</strong>
        {selected ? (
          <button
            className={css.trigger}
            ref={close}
            type="button"
            onClick={() => {
              panel.current?.hidePopover()
              selected.trigger.focus()
            }}
          >
            关闭
          </button>
        ) : (
          <ToolButton tool={tool}>展开工具</ToolButton>
        )}
      </header>
      {children}
    </div>
  )
}

export function useReceiptTarget(index: number) {
  const selected = useContext(Tools)?.selected
  const active = selected?.tool === 'generation' && selected.index === index
  const row = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (!active) return
    row.current?.scrollIntoView({ block: 'start' })
  }, [active])
  return { ref: row, 'aria-current': active ? ('true' as const) : undefined }
}
