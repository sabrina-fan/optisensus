'use client'
import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import styles from './WorkspacePanel.module.css'

export type WorkspacePanelProps = {
  label: string
  children: ReactNode
  /** 仅控制窄屏展开。宽屏保持常显，由父级决定是否移动焦点。 */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  triggerRef?: RefObject<HTMLButtonElement | null>
}
const Active = createContext(true)

/** 仅暂停预览、订阅等可见性工作。保存、查单和权限刷新由域在面板外持有。 */
export function useWorkspacePanelActive() {
  return useContext(Active)
}

// CSS 决定触发器的显示，观察内容区实际可见性避免在 JS 重写断点。
function useDisclosure({ open: controlled, onOpenChange, triggerRef }: WorkspacePanelProps) {
  const local = useRef<HTMLButtonElement>(null)
  const trigger = triggerRef ?? local
  const fields = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(false)
  const [internal, setInternal] = useState(false)
  const open = controlled ?? internal
  function setOpen(next: boolean) {
    if (next === open) return
    if (controlled === undefined) setInternal(next)
    onOpenChange?.(next)
  }
  const [visited, visit] = useState(false)
  useLayoutEffect(() => {
    const section = fields.current
    if (!section) return
    const sync = () => setVisible(section.getClientRects().length > 0)
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(section)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (visible) visit(true)
  }, [visible])
  return { trigger, fields, visible, visited, open, setOpen }
}

/** 窄屏首次展开再挂载，关闭后保留实例。域内快捷键可先 preventDefault。 */
export function WorkspacePanel(props: WorkspacePanelProps & { overlay?: boolean }) {
  const { label, children, overlay } = props
  const id = useId()
  const { trigger, fields, visible, visited, open, setOpen } = useDisclosure(props)
  return (
    <div
      className={styles.panel}
      data-overlay={overlay}
      onBlur={(event) => {
        if (overlay && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setOpen(false)
      }}
      onKeyDown={(event) => {
        if (
          event.key !== 'Escape' ||
          event.defaultPrevented ||
          !open ||
          !trigger.current?.getClientRects().length
        )
          return
        event.stopPropagation()
        // 先恢复默认焦点，让页面可在关闭回调中转回具体选中项。
        trigger.current.focus()
        setOpen(false)
      }}
    >
      <button
        ref={trigger}
        className={styles.toggle}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {label}
      </button>
      <section
        ref={fields}
        id={id}
        aria-label={label}
        className={styles.fields}
        onFocusCapture={() => setOpen(true)}
      >
        <Active.Provider value={visible}>{(visible || visited) && children}</Active.Provider>
      </section>
    </div>
  )
}
