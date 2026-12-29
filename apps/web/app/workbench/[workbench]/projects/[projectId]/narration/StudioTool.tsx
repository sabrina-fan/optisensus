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
import type { Group } from './jm-presets.ts'
import { useToolTabOrder } from './use-tool-tab-order.ts'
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
type Selection = {
  tool: Tool
  trigger: HTMLButtonElement
  group?: Group | undefined
  index?: number | undefined
}
const Tools = createContext<{
  selected: Selection | null
  choose: (selection: Selection) => void
  dismiss: (selection: Selection, panel: HTMLElement) => void
} | null>(null)

export function StudioTools({ children, taskId }: { children: ReactNode; taskId: string | undefined }) {
  const [selection, choose] = useState<Selection | null>(null)
  const restore = useRef<{ trigger: HTMLButtonElement; panel: HTMLElement } | null>(null)
  useLayoutEffect(() => {
    restore.current = null
    choose(null)
  }, [taskId])
  // 页内按钮要等 React 去掉 popover 属性、面板回到文档流后才能聚焦。
  useLayoutEffect(() => {
    const pending = restore.current
    restore.current = null
    if (selection || !pending?.trigger.isConnected) return
    const active = document.activeElement
    if (active === document.body || pending.panel.contains(active)) {
      pending.trigger.focus()
    }
  }, [selection])
  const value = useMemo(
    () => ({
      selected: selection,
      choose,
      dismiss(closed: Selection, panel: HTMLElement) {
        restore.current = { trigger: closed.trigger, panel }
        choose((current) => (current === closed ? null : current))
      },
    }),
    [selection],
  )
  return <Tools.Provider value={value}>{children}</Tools.Provider>
}

export function ToolButton({
  tool,
  children,
  index,
  inline,
  group,
}: {
  tool: Tool
  children?: ReactNode
  index?: number
  inline?: boolean
  group?: Group
}) {
  const context = useContext(Tools)
  return (
    <button
      type="button"
      className={css.trigger}
      aria-describedby={inline ? 'jm-title-' + tool : undefined}
      aria-controls={'jm-' + tool}
      aria-haspopup="dialog"
      aria-expanded={context?.selected?.tool === tool}
      onClick={(event) => context?.choose({ tool, trigger: event.currentTarget, index, group })}
    >
      {!group && <StudioIcon name={tool} />}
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
  useLayoutEffect(() => {
    const node = panel.current
    if (!selected || !node) return
    // 同一工具有多个入口。重新打开，让浏览器也记住这次的返回位置。
    if (node.matches(':popover-open')) {
      node.hidePopover()
      selected.trigger.focus({ preventScroll: true })
    }
    node.showPopover()
    close.current?.focus({ preventScroll: true })
    node.scrollTop = 0
  }, [selected])
  return (
    <div
      id={'jm-' + tool}
      ref={panel}
      tabIndex={-1}
      className={css.panel}
      role={selected ? 'dialog' : undefined}
      aria-label={selected ? titles[tool] : undefined}
      popover={selected ? 'auto' : undefined}
      onToggle={(event) => {
        if (selected && !event.currentTarget.matches(':popover-open'))
          context?.dismiss(selected, event.currentTarget)
      }}
    >
      <header className={css.bar}>
        {!selected && (
          <a href="#jm-index" className={css.back}>
            工具目录
          </a>
        )}
        <strong id={'jm-title-' + tool}>{titles[tool]}</strong>
        <ToolButton tool={tool} inline>
          展开工具
        </ToolButton>
        {selected && (
          <button
            className={css.trigger}
            ref={close}
            type="button"
            onClick={() => panel.current?.hidePopover()}
          >
            关闭
          </button>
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

export function useToolOpen(tool: Tool) {
  return useContext(Tools)?.selected?.tool === tool
}

export function usePresetEntry() {
  const selection = useContext(Tools)?.selected
  return selection?.tool === 'presets' ? selection.group : undefined
}

// 在同一视口内切换工具。页内和抽屉共享控件、文件选择和授权请求。
export function StudioShelf({ tour, children }: { tour: boolean; children: ReactNode }) {
  const shelf = useToolTabOrder(useContext(Tools)?.selected?.tool)
  return (
    <section
      ref={shelf}
      aria-label="制作工具"
      className={css.shelf}
      onScroll={({ currentTarget }) =>
        currentTarget.toggleAttribute(
          'data-browsing',
          currentTarget.scrollLeft > currentTarget.clientWidth / 2,
        )
      }
    >
      <details id="jm-index">
        <summary>全部制作工具</summary>
        <nav aria-label="工具目录" className={css.directory}>
          {(Object.keys(titles) as Tool[])
            .filter((tool) => tour || tool !== 'tour')
            .map((tool) => (
              <a key={tool} href={'#jm-' + tool}>
                <StudioIcon name={tool} />
                {titles[tool]}
              </a>
            ))}
          <a href="#jm-models">
            <StudioIcon name="model" />
            授权与预算
          </a>
        </nav>
      </details>
      {children}
    </section>
  )
}
