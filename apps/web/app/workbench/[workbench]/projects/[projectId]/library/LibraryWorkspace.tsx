'use client'

import { useRef } from 'react'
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
export function LibraryWorkspace({ workspaceId, frameBase, base, canWrite, initialBookId }: LibraryProps) {
  const data = useLibraryData(base)
  const controller = useSelectionController(base, initialBookId)
  const bookField = useRef<HTMLInputElement>(null)
  const local = (
    <LocalSelection base={base} options={data.options} canWrite={canWrite} onItemsChanged={data.refresh} />
  )
  return (
    <div className={styles.page} data-testid="library-workspace">
      {data.loadError ? (
        <FormMessage kind="error" testId="library-load-error">
          {data.loadError}
        </FormMessage>
      ) : null}
      {data.loading ? <p className={styles.panelNote}>正在加载项目素材集…</p> : null}
      <MediaLinks canWrite={canWrite} count={data.items.length} />
      <div className={styles.collection}>
        {canWrite && local}
        <LibraryItems
          refresh={data.refresh}
          loading={data.loading}
          frameBase={frameBase}
          items={data.items}
          options={data.options}
          canWrite={canWrite}
          busyItemId={data.busyItemId}
          onFill={(item) => {
            controller.setForm((form) => ({
              ...form,
              bookId: item.bookId ?? form.bookId,
              purpose: item.purpose,
            }))
            bookField.current?.focus()
            bookField.current?.scrollIntoView({ block: 'center' })
          }}
          onDelete={(itemId) => {
            void data.remove(itemId)
          }}
        />
        {!canWrite && local}
      </div>
      <SelectionPanel
        workspaceId={workspaceId}
        controller={controller}
        bookField={bookField}
        items={data.items}
        options={data.options}
        canWrite={canWrite}
      />
    </div>
  )
}

function MediaLinks({ count, canWrite }: { count: number; canWrite: boolean }) {
  return (
    <nav aria-label="素材操作" className={styles.links}>
      {canWrite && <a href="#import-media">导入素材</a>}
      <a href="#library-items">项目素材（{count}）</a>
      {!canWrite && <a href="#import-media">本机比对</a>}
      <a href="#auto-select">{canWrite ? '自动选镜' : '选镜资料'}</a>
    </nav>
  )
}
