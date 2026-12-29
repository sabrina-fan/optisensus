'use client'

import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import type { LibraryItem } from '../../../../../../lib/library-types.ts'
import { useRef, useState, useLayoutEffect } from 'react'
import { useSelectionController } from './useSelectionController.ts'
import { FormMessage } from '@optisensus/ui'
import { LibraryItems } from './LibraryItems.tsx'
import { LocalSelection } from './LocalSelection.tsx'
import { SelectionPanel } from './SelectionPanel.tsx'
import styles from './library.module.css'
import { useLibraryData } from './useLibraryData.ts'

type LibraryProps = {
  workspaceId: string
  frameBase: string
  base: string
  canWrite: boolean
  initialBookId: string
}
function useSelectionPanel(controller: ReturnType<typeof useSelectionController>) {
  const [open, setOpen] = useState(true)
  const bookField = useRef<HTMLInputElement>(null)
  const filling = useRef(false)
  useLayoutEffect(() => {
    if (!filling.current || !open || !bookField.current) return
    filling.current = false
    bookField.current.focus({ preventScroll: true })
    bookField.current.scrollIntoView({ block: 'center' })
  }, [controller.form, open])
  function fill(item: LibraryItem) {
    filling.current = true
    setOpen(true)
    controller.setForm((form) => ({ ...form, bookId: item.bookId ?? form.bookId, purpose: item.purpose }))
  }
  return { open, setOpen, bookField, fill }
}

export function LibraryWorkspace({ workspaceId, frameBase, base, canWrite, initialBookId }: LibraryProps) {
  const data = useLibraryData(base)
  const controller = useSelectionController(base, initialBookId)
  const panel = useSelectionPanel(controller)
  const local = (
    <LocalSelection base={base} options={data.options} canWrite={canWrite} onItemsChanged={data.refresh} />
  )
  const toolbar = (
    <>
      {data.loadError ? (
        <FormMessage kind="error" testId="library-load-error">
          {data.loadError}
        </FormMessage>
      ) : null}
      {data.loading ? <p className={styles.panelNote}>正在加载项目素材集…</p> : null}
      <MediaLinks onSelection={() => panel.setOpen(true)} canWrite={canWrite} count={data.items.length} />
    </>
  )
  const inspector = {
    label: canWrite ? '选镜条件与任务' : '选镜范围与资料',
    open: panel.open,
    onOpenChange: panel.setOpen,
    children: (
      <SelectionPanel
        workspaceId={workspaceId}
        controller={controller}
        bookField={panel.bookField}
        items={data.items}
        options={data.options}
        canWrite={canWrite}
      />
    ),
  }
  return (
    <div className={styles.page} data-testid="library-workspace">
      <WorkspaceLayout variant="browser" label="项目素材与本机比对" toolbar={toolbar} inspector={inspector}>
        <div className={styles.collection}>
          {canWrite && local}
          <LibraryItems
            refresh={data.refresh}
            loading={data.loading}
            frameBase={frameBase}
            items={data.items}
            options={data.options}
            canWrite={canWrite}
            busyItemIds={data.busyItemIds}
            onFill={panel.fill}
            onDelete={(itemId) => {
              void data.remove(itemId)
            }}
          />
          {!canWrite && local}
        </div>
      </WorkspaceLayout>
    </div>
  )
}

function MediaLinks({
  count,
  canWrite,
  onSelection,
}: {
  count: number
  canWrite: boolean
  onSelection: () => void
}) {
  return (
    <nav aria-label="素材操作" className={styles.links}>
      {canWrite && <a href="#import-media">导入素材</a>}
      <a href="#library-items">项目素材（{count}）</a>
      {!canWrite && <a href="#import-media">本机比对</a>}
      <a href="#auto-select" onClick={onSelection}>
        {canWrite ? '自动选镜' : '选镜资料'}
      </a>
    </nav>
  )
}
