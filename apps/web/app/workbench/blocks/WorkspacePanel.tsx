'use client'
import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import styles from './WorkspacePanel.module.css'

export type WorkspacePanelProps = {
  label: string
  children: ReactNode
  /** 默认 true。false 时常驻 inline 且不显示折叠入口。 */
  collapsible?: boolean
  /** 默认 inline；overlay 仅在窄屏浮动。常驻面板强制 inline。 */
  presentation?: 'inline' | 'overlay'
  /** 窄屏相对主区的顺序；宽屏由插槽位置决定。 */
  narrowPlacement?: 'before' | 'after'
  /** 仅控制可折叠面板的窄屏展开。宽屏保持常显，由父级决定是否移动焦点。 */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  triggerRef?: RefObject<HTMLButtonElement | null>
}
const Active = createContext(true)

/** 仅暂停预览、订阅等可见性工作。保存、查单和权限刷新由域在面板外持有。 */
export function useWorkspacePanelActive() {
  return useContext(Active)
}

type PanelProps = WorkspacePanelProps & { overlay?: boolean }

function panelPresentation(props: PanelProps) {
  const collapsible = props.collapsible ?? true
  const overlay =
    collapsible && (props.presentation ? props.presentation === 'overlay' : props.overlay === true)
  return {
    collapsible,
    overlay,
    presentation: overlay ? 'overlay' : 'inline',
    overlayAttribute: props.presentation !== undefined || props.overlay !== undefined || !collapsible,
  } as const
}

function panelMount(collapsible: boolean, open: boolean, visible: boolean, visited: boolean) {
  return !collapsible || open || visible || visited
}

function panelBlur(overlay: boolean, setOpen: (open: boolean) => void) {
  return (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget
    if (overlay && next && !event.currentTarget.contains(next)) setOpen(false)
  }
}

function panelEscape({
  collapsible,
  open,
  setOpen,
  trigger,
}: {
  collapsible: boolean
  open: boolean
  setOpen: (open: boolean) => void
  trigger: RefObject<HTMLButtonElement | null>
}) {
  return (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      !collapsible ||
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
  }
}

function PanelToggle({
  id,
  label,
  open,
  setOpen,
  trigger,
}: {
  id: string
  label: string
  open: boolean
  setOpen: (open: boolean) => void
  trigger: RefObject<HTMLButtonElement | null>
}) {
  return (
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
  )
}

function PanelFields({
  id,
  label,
  fieldsRef,
  collapsible,
  setOpen,
  visible,
  mounted,
  children,
}: {
  id: string
  label: string
  fieldsRef: RefObject<HTMLElement | null>
  collapsible: boolean
  setOpen: (open: boolean) => void
  visible: boolean
  mounted: boolean
  children: ReactNode
}) {
  return (
    <section
      ref={fieldsRef}
      id={id}
      aria-label={label}
      className={styles.fields}
      data-workspace-panel-fields=""
      onFocusCapture={collapsible ? () => setOpen(true) : undefined}
    >
      <Active.Provider value={visible}>{mounted && children}</Active.Provider>
    </section>
  )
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

/** 可折叠面板在窄屏首次展开再挂载，关闭后保留实例；常驻面板始终挂载并共享滚动。 */
export function WorkspacePanel(props: PanelProps) {
  const id = useId()
  const { trigger, fields, visible, visited, open, setOpen } = useDisclosure(props)
  const { collapsible, overlay, presentation, overlayAttribute } = panelPresentation(props)
  const narrowPlacement = props.narrowPlacement ?? 'before'
  const mounted = panelMount(collapsible, open, visible, visited)
  return (
    <div
      className={styles.panel}
      data-workspace-panel=""
      data-collapsible={String(collapsible)}
      data-presentation={presentation}
      data-overlay={overlayAttribute ? String(overlay) : undefined}
      data-narrow-placement={narrowPlacement}
      onBlur={panelBlur(overlay, setOpen)}
      onKeyDown={panelEscape({ collapsible, open, setOpen, trigger })}
    >
      {collapsible ? (
        <PanelToggle id={id} label={props.label} open={open} setOpen={setOpen} trigger={trigger} />
      ) : null}
      <PanelFields
        id={id}
        label={props.label}
        fieldsRef={fields}
        collapsible={collapsible}
        setOpen={setOpen}
        visible={visible}
        mounted={mounted}
      >
        {props.children}
      </PanelFields>
    </div>
  )
}
