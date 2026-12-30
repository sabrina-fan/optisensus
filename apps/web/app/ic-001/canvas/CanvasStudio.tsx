'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { kinds, type Kind } from './board-model.ts'
import { ResizeSidebar, useSidebar } from './BoardPanels.tsx'
import ui from './BoardActions.module.css'
import { icons } from './BoardTools.tsx'
import type { Board } from './use-board.ts'
import styles from './CanvasStudio.module.css'

const destinations = [
  ['canvas-layers', '图层'],
  ['canvas-library', '画布'],
  ['canvas-project-tools', '工具'],
] as const

export function focusSection(id: string) {
  const target = document.getElementById(id)
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start', inline: 'nearest' })
}

function PanelIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M10 4v16m7-11-3 3 3 3" />
    </svg>
  )
}

export function ShowLayers() {
  return (
    <button
      type="button"
      className={styles.showLayers}
      title="展开图层"
      aria-label="展开图层"
      aria-controls="canvas-layers"
      onClick={() => focusSection('canvas-layers')}
    >
      <PanelIcon />
    </button>
  )
}

function topSection(dock: HTMLElement) {
  const boundary = dock.getBoundingClientRect().top + 1
  const sections = dock.querySelectorAll<HTMLElement>('[data-studio-section]')
  return (
    Array.from(sections).findLast((el) => el.getBoundingClientRect().top <= boundary)?.id ?? 'canvas-layers'
  )
}

function SidebarNav({ section, dirty, close }: { section: string; dirty: boolean; close: () => void }) {
  return (
    <nav aria-label="画布侧栏" className={styles.nav}>
      {destinations.map(([id, label]) => (
        <button
          type="button"
          key={id}
          disabled={dirty && id !== 'canvas-layers'}
          aria-controls={id}
          aria-current={section === id ? 'location' : undefined}
          onClick={() => focusSection(id)}
        >
          {label}
        </button>
      ))}
      <button type="button" title="返回画布" aria-label="返回画布编辑区" onClick={close}>
        <PanelIcon />
      </button>
    </nav>
  )
}

type StudioProps = {
  activeId: string | undefined
  sidePanel: Parameters<typeof useSidebar>[1]
  startInLibrary: boolean
  dirty: boolean
  children: ReactNode
  library: ReactNode
  layerSlot: (el: HTMLDivElement | null) => void
}

function useStudioNavigation(activeId: StudioProps['activeId'], startInLibrary: boolean) {
  const deck = useRef<HTMLDivElement>(null)
  const dock = useRef<HTMLElement>(null)
  const [section, select] = useState('canvas-layers')
  useLayoutEffect(() => {
    if (!activeId) return
    deck.current?.removeAttribute('data-rail-active')
    const pane = dock.current
    if (!pane) return
    const section = startInLibrary ? 'canvas-library' : 'canvas-layers'
    const target = pane.querySelector('#' + section)
    if (target) pane.scrollTop += target.getBoundingClientRect().top - pane.getBoundingClientRect().top
    select(section)
  }, [activeId, startInLibrary])

  function back() {
    deck.current?.removeAttribute('data-rail-active')
    deck.current?.querySelector<HTMLElement>('[aria-label="无限画布编辑区"]')?.focus({ preventScroll: true })
  }

  function escape(event: React.KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
    const target = event.target
    if (target instanceof Element && target.closest('[data-studio-rail]') && !target.closest('dialog')) back()
  }

  return { deck, dock, section, select, back, escape }
}

export function CanvasStudio(props: StudioProps) {
  const { activeId, startInLibrary, dirty, children, library, layerSlot } = props
  const { compact, collapse, style, width, resize } = useSidebar(activeId, props.sidePanel)
  const { deck, dock, section, select, back, escape } = useStudioNavigation(activeId, startInLibrary)
  if (!activeId) return <>{library}</>
  return (
    <div
      ref={deck}
      style={style}
      className={styles.studio + ' ' + ui.workspace}
      data-compact={compact}
      onKeyDown={escape}
    >
      <div
        className={styles.stage}
        id="canvas-stage"
        onFocusCapture={({ currentTarget, target }) => {
          // Layer controls are rendered through a portal outside the stage.
          // Reveal the stage before the focused node measures its visible area.
          if (currentTarget.contains(target)) deck.current?.removeAttribute('data-rail-active')
        }}
      >
        {children}
      </div>
      <div
        data-studio-rail
        onClickCapture={() => collapse(false)}
        className={styles.rail + ' ' + ui.sidebar}
        onFocusCapture={({ target }) => {
          if (target.closest('dialog')) return
          // Wait for the click before resizing under a pressed pointer. Keyboard focus reveals immediately.
          if (!target.closest('button:active')) collapse(false)
          deck.current?.setAttribute('data-rail-active', '')
        }}
      >
        {!compact && <ResizeSidebar width={width} resize={resize} />}
        <SidebarNav
          section={section}
          dirty={dirty}
          close={() => {
            collapse(true)
            back()
          }}
        />
        <aside
          ref={dock}
          aria-label="画布浏览与工具"
          className={styles.scroller}
          onScroll={({ currentTarget }) => select(topSection(currentTarget))}
        >
          <div
            id="canvas-layers"
            data-studio-section
            tabIndex={-1}
            ref={layerSlot}
            className={styles.layers}
          />
          {library}
        </aside>
      </div>
    </div>
  )
}

export function LayerBrowser({ board, slot }: { board: Board; slot: HTMLDivElement | null }) {
  return slot && createPortal(<LayerList board={board} />, slot)
}

function LayerList({ board }: { board: Board }) {
  const [query, setQuery] = useState('')
  const { nodes, selection } = board.current
  const matches = nodes.filter((node) =>
    (node.title + ' ' + kinds[node.type as Kind]).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <>
      <div className={styles.search}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="6.5" />
          <path d="m15 15 6 6" />
        </svg>
        <input
          aria-label="查找画布节点"
          type="search"
          placeholder="查找节点"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className={styles.groupTitle}>
        画布元素 <span>{matches.length}</span>
      </div>
      <ul aria-label="画布元素" className={styles.outline}>
        {matches.map((node) => (
          <li key={node.id}>
            <button
              type="button"
              title={node.title}
              data-type={node.type}
              aria-pressed={selection.includes(node.id)}
              onClick={() => locate(board, node.id)}
            >
              <i aria-hidden="true">{icons[node.type as Kind]}</i>
              <span>{node.title}</span>
              <small>{kinds[node.type as Kind]}</small>
            </button>
          </li>
        ))}
      </ul>
      {!matches.length && (
        <p className={styles.note}>{query ? '没有匹配的节点' : '拖入素材，或用 ＋ 添加节点。'}</p>
      )}
    </>
  )
}

function locate(board: Board, id: string) {
  const surface = board.surface.current
  const element = surface?.querySelector<HTMLElement>('article[data-node="' + CSS.escape(id) + '"]')
  if (!element || !surface) return
  surface.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  element.focus({ preventScroll: true })
  // Keyboard focus already reveals the node. A pointer selection in the layer list should too.
  if (!element.matches(':focus-visible')) board.reveal(surface, element)
}
