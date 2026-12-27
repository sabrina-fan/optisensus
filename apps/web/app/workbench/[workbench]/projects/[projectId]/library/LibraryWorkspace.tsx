'use client'

import { FormMessage } from '@optisensus/ui'
import { LibraryItems } from './LibraryItems.tsx'
import { LocalSelection } from './LocalSelection.tsx'
import { SelectionPanel } from './SelectionPanel.tsx'
import styles from './library.module.css'
import { useLibraryData } from './useLibraryData.ts'

export function LibraryWorkspace({
  frameBase,
  base,
  canWrite,
  initialBookId,
}: {
  frameBase: string
  base: string
  canWrite: boolean
  initialBookId: string
}) {
  const data = useLibraryData(base)
  return (
    <div className={styles.page} data-testid="library-workspace">
      {data.loadError ? (
        <FormMessage kind="error" testId="library-load-error">
          {data.loadError}
        </FormMessage>
      ) : null}
      {data.loading ? <p className={styles.panelNote}>正在加载项目素材集…</p> : null}
      <LocalSelection base={base} options={data.options} canWrite={canWrite} onItemsChanged={data.refresh} />
      <LibraryItems
        frameBase={frameBase}
        items={data.items}
        options={data.options}
        canWrite={canWrite}
        busyItemId={data.busyItemId}
        onDelete={(itemId) => {
          void data.remove(itemId)
        }}
      />
      <SelectionPanel
        base={base}
        items={data.items}
        options={data.options}
        canWrite={canWrite}
        initialBookId={initialBookId}
      />
    </div>
  )
}
