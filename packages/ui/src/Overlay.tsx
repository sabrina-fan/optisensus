'use client'

import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react'

export type CloseReason = 'escape' | 'backdrop' | 'close' | 'select'
type FocusTarget = RefObject<HTMLElement | null>
type Visibility = {
  title: string
  open: boolean
  fallbackFocusRef?: FocusTarget
  onClose: (reason: CloseReason) => void
  /** Return false to keep editing. A controlled open=false always takes effect (including revocation). */
  onBeforeClose?: (reason: CloseReason) => boolean | Promise<boolean>
}
export type DialogProps = Visibility & {
  children: ReactNode
  initialFocusRef?: FocusTarget
  returnFocusRef?: FocusTarget
  className?: string
  closeLabel?: string
}
export type DrawerProps = DialogProps & { side?: 'left' | 'right' }
export type MenuItem = { label: string; disabled?: boolean; onSelect: () => void }
export type MenuProps = Visibility & { triggerRef: FocusTarget; items: readonly MenuItem[] }

function useClose({ onBeforeClose, onClose }: Visibility) {
  const pending = useRef(false)
  const generation = useRef(0)
  useLayoutEffect(
    () => () => {
      generation.current++
    },
    [],
  )
  return async (reason: CloseReason, after?: () => void) => {
    if (pending.current) return
    pending.current = true
    const current = generation.current
    try {
      if (onBeforeClose && !(await onBeforeClose(reason))) return
      if (current !== generation.current) return
      onClose(reason)
      after?.()
    } finally {
      pending.current = false
    }
  }
}

function availableControls(layer: HTMLDialogElement) {
  return Array.from(
    layer.querySelectorAll<HTMLElement>(
      'button,input,select,textarea,a[href],summary,[tabindex],[contenteditable="true"]',
    ),
  ).filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(':disabled') &&
      !el.closest('[inert]') &&
      el.checkVisibility({ visibilityProperty: true }),
  )
}
function nextControl(key: string, index: number, last: number, backward: boolean) {
  if (key === 'Home') return 0
  if (key === 'End') return last
  if (backward) return index <= 0 ? last : index - 1
  return index === last ? 0 : index + 1
}
function navigationKey(key: string, menu: boolean) {
  return key === 'Tab' || (menu && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key))
}
function navigate(event: KeyboardEvent<HTMLDialogElement>, menu: boolean) {
  const { key, currentTarget: layer } = event
  if (!navigationKey(key, menu)) return
  const controls = availableControls(layer)
  const index = controls.findIndex((el) => el === document.activeElement)
  const last = controls.length - 1
  const backward = key === 'Tab' ? event.shiftKey : key === 'ArrowUp'
  if (key === 'Tab' && index >= 0 && index !== (backward ? 0 : last)) return
  event.preventDefault()
  controls[nextControl(key, index, last, backward)]?.focus()
}

function anchorMenu(layer: HTMLDialogElement, trigger: HTMLElement) {
  function align() {
    const { left, top, bottom } = trigger.getBoundingClientRect()
    const edge = 8
    const below = innerHeight - bottom - edge
    const above = top - edge
    const up = below < layer.scrollHeight && above > below
    layer.style.maxHeight = Math.max(0, up ? above : below) + 'px'
    layer.style.left = Math.max(edge, Math.min(left, innerWidth - layer.offsetWidth - edge)) + 'px'
    layer.style.top = (up ? top - layer.offsetHeight : bottom) + 'px'
  }
  align()
  window.addEventListener('resize', align)
  window.addEventListener('scroll', align, true)
  return () => {
    window.removeEventListener('resize', align)
    window.removeEventListener('scroll', align, true)
  }
}

type LayerProps = (DrawerProps | MenuProps) & { kind: 'dialog' | 'drawer' | 'menu' }
function restoreFocus(previous: Element | null, fallback?: FocusTarget) {
  if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
  // Wait for React to remove a revoked trigger and attach its replacement.
  queueMicrotask(() => {
    if (document.activeElement === document.body) fallback?.current?.focus()
  })
}
function useLayer(props: LayerProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const fallback = props.fallbackFocusRef
  const initial = 'initialFocusRef' in props ? props.initialFocusRef : undefined
  const trigger = 'triggerRef' in props ? props.triggerRef : undefined
  const target = 'returnFocusRef' in props ? props.returnFocusRef : trigger
  useLayoutEffect(() => {
    const layer = ref.current
    if (!layer) return
    const previous = target?.current ?? document.activeElement
    layer.showModal()
    const detach = trigger?.current ? anchorMenu(layer, trigger.current) : undefined
    const first = initial?.current
    if (first && layer.contains(first)) first.focus()
    return () => {
      detach?.()
      layer.close()
      restoreFocus(previous, fallback)
    }
  }, [initial, target, trigger, fallback])
  return ref
}

function Layer(props: LayerProps) {
  const ref = useLayer(props)
  const request = useClose(props)
  const outside = useRef(false)
  const menu = 'items' in props
  const side = 'side' in props ? props.side : undefined
  return (
    <dialog
      ref={ref}
      aria-label={props.title}
      data-side={side}
      className={['os-layer', 'os-layer--' + props.kind, 'className' in props ? props.className : '']
        .filter(Boolean)
        .join(' ')}
      onSubmit={(event) => {
        if (
          event.target instanceof HTMLFormElement &&
          event.target.method === 'dialog' &&
          !event.defaultPrevented
        ) {
          event.preventDefault()
          event.stopPropagation()
          void request('close')
        }
      }}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        void request('escape')
      }}
      onPointerDown={(e) => {
        outside.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (outside.current && e.target === e.currentTarget) void request('backdrop')
        outside.current = false
      }}
      onKeyDown={(event) => {
        if (!event.defaultPrevented) navigate(event, menu)
      }}
    >
      {menu ? (
        <MenuBody {...props} request={request} />
      ) : (
        <LayerBody {...props} close={() => void request('close')} />
      )}
    </dialog>
  )
}
function MenuBody({ request, ...props }: MenuProps & { request: ReturnType<typeof useClose> }) {
  return (
    <div role="menu" aria-label={props.title} className="os-menu">
      {props.items.map((item) => (
        <button
          type="button"
          role="menuitem"
          key={item.label}
          disabled={item.disabled}
          onClick={() => void request('select', item.onSelect)}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}
function LayerBody({ close, ...props }: DialogProps & { close: () => void }) {
  return (
    <div className="os-layer-content">
      <header className="os-layer-head">
        <h2>{props.title}</h2>
        <button type="button" className="os-button os-button--ghost" onClick={close}>
          {props.closeLabel ?? '关闭'}
        </button>
      </header>
      {props.children}
    </div>
  )
}
export function Dialog(props: DialogProps) {
  return props.open ? <Layer {...props} kind="dialog" /> : null
}
export function Drawer(props: DrawerProps) {
  return props.open ? <Layer {...props} kind="drawer" /> : null
}
export function Menu(props: MenuProps) {
  return props.open ? <Layer {...props} kind="menu" /> : null
}
