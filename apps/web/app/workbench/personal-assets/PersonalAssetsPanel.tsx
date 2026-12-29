'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  filterPersonalEntries,
  personalAssetsBasePath,
  type PersonalAssetsFilter,
  type PersonalAssetEntryView,
} from '../../../lib/personal-assets-model.ts'
import { usePersonalAssetsState } from '../../../lib/personal-assets-state.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { CopyValue } from './CopyValue.tsx'
import { PersonalAssetCard } from './PersonalAssetCard.tsx'
import { PersonalAssetsCreateForm } from './PersonalAssetsCreateForm.tsx'
import { PersonalAssetsFilters } from './PersonalAssetsFilters.tsx'
import { PersonalAssetsReceipt } from './PersonalAssetsReceipt.tsx'
import { PersonalAssetsToolbar } from './PersonalAssetsToolbar.tsx'

import styles from './Library.module.css'

const EMPTY_FILTER: PersonalAssetsFilter = { kind: '', category: '', tag: '', keyword: '' }

function useInsertEntry(
  onInsert: ((entry: PersonalAssetEntryView) => Promise<void> | void) | undefined,
  busyKey: string | undefined,
) {
  const [inserting, setInserting] = useState<ReadonlySet<string>>(new Set())
  const insertLocks = useRef(new Set<string>())
  const insertTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  useEffect(
    () => () => {
      for (const timer of insertTimers.current.values()) clearTimeout(timer)
    },
    [],
  )
  function insertEntry(entry: PersonalAssetEntryView): void {
    if (!onInsert || insertLocks.current.has(entry.id) || busyKey !== undefined) return
    insertLocks.current.add(entry.id)
    setInserting((current) => new Set(current).add(entry.id))
    let outcome: Promise<void>
    try {
      outcome = Promise.resolve(onInsert(entry))
    } catch {
      insertLocks.current.delete(entry.id)
      setInserting((current) => {
        const next = new Set(current)
        next.delete(entry.id)
        return next
      })
      return
    }
    void outcome
      .catch(() => undefined)
      .finally(() => {
        const timer = setTimeout(() => {
          insertTimers.current.delete(entry.id)
          insertLocks.current.delete(entry.id)
          setInserting((current) => {
            const next = new Set(current)
            next.delete(entry.id)
            return next
          })
        }, 300)
        insertTimers.current.set(entry.id, timer)
      })
  }
  return { inserting, insertEntry }
}

function PanelNotice({ notice }: { notice: ReturnType<typeof usePersonalAssetsState>['notice'] }) {
  if (!notice) return null
  const reference = notice.tone === 'success' && /^(已登记引用|已移除引用)「(.+)」(.*)$/u.exec(notice.text)
  return (
    <div
      className={`personal-notice personal-notice--${notice.tone}`}
      data-testid="personal-assets-notice"
      data-tone={notice.tone}
      role={notice.tone === 'error' ? 'alert' : 'status'}
    >
      {reference && reference[2] ? (
        <details>
          <summary>
            {reference[1]}
            {reference[3]}
          </summary>
          <CopyValue label="引用目标" value={reference[2]} />
        </details>
      ) : (
        notice.text
      )}
    </div>
  )
}

function PanelList({
  state,
  canWrite,
  filtered,
  inserting,
  onInsert,
}: {
  state: ReturnType<typeof usePersonalAssetsState>
  canWrite: boolean
  filtered: ReturnType<typeof filterPersonalEntries>
  inserting: ReadonlySet<string>
  onInsert?: ((entry: PersonalAssetEntryView) => void) | undefined
}) {
  return (
    <div
      className="personal-assets-list"
      data-testid="personal-assets-list"
      data-loading={String(state.loading)}
    >
      {state.loading && state.entries.length === 0 ? (
        <p className="personal-empty" data-testid="personal-assets-loading">
          加载素材中…
        </p>
      ) : null}
      {!state.loading && filtered.length === 0 ? (
        <p className="personal-empty" data-testid="personal-assets-empty">
          {state.entries.length === 0
            ? canWrite
              ? '个人素材库为空，导入 ZIP 或新建文字素材开始。'
              : '个人素材库为空。'
            : '没有符合筛选条件的素材。'}
        </p>
      ) : null}
      {filtered.map((entry) => (
        <PersonalAssetCard
          key={entry.id}
          entry={entry}
          previews={state.previews}
          actions={{
            canWrite,
            busyKey: state.busyKey ?? (inserting.has(entry.id) ? `insert:${entry.id}` : undefined),
            selected: state.selected.includes(entry.id),
            onInsert,
            onToggleSelect: state.toggleSelect,
            onDelete: state.deleteEntry,
            onUpdate: state.updateEntry,
            onAddReference: state.addReference,
            onRemoveReference: state.removeReference,
          }}
        />
      ))}
    </div>
  )
}

export function PersonalAssetsPanel({
  detail,
  onInsert,
}: {
  detail: WorkbenchDetail
  onInsert?: ((entry: PersonalAssetEntryView) => Promise<void> | void) | undefined
}) {
  const canWrite = detail.canWrite
  const base = personalAssetsBasePath(detail.workspace.id)
  const state = usePersonalAssetsState(base, canWrite)
  const [filter, setFilter] = useState<PersonalAssetsFilter>(EMPTY_FILTER)
  const filtered = useMemo(() => filterPersonalEntries(state.entries, filter), [state.entries, filter])
  const { inserting, insertEntry } = useInsertEntry(onInsert, state.busyKey)
  return (
    <section
      className={styles.library}
      data-testid="personal-assets-panel"
      data-workbench={detail.workbench}
      data-can-write={String(canWrite)}
    >
      <header className={styles.heading}>
        <h2>个人素材库</h2>
        <span data-testid="personal-assets-count">
          {filtered.length} / {state.entries.length} 条素材
        </span>
        <PersonalAssetsReceipt receipt={state.receipt} lastExport={state.lastExport} />
      </header>
      <PanelNotice notice={state.notice} />
      {!canWrite ? (
        <p className="personal-readonly" data-testid="personal-assets-readonly">
          当前为只读角色，可查看素材、核对回执和导出。
        </p>
      ) : null}
      <PersonalAssetsToolbar
        canWrite={canWrite}
        busyKey={state.busyKey}
        selectedCount={state.selected.length}
        onImport={state.importFile}
        onExport={state.exportSelection}
        onDeleteSelected={state.deleteSelected}
        onSyncCheck={state.syncCheck}
        onReconcile={state.reconcile}
        onReload={state.reload}
      />
      <div className={styles.tools}>
        {canWrite ? (
          <PersonalAssetsCreateForm busy={state.busyKey !== undefined} onCreate={state.createText} />
        ) : null}
        <PersonalAssetsFilters entries={state.entries} filter={filter} onChange={setFilter} />
      </div>
      <PanelList
        state={state}
        canWrite={canWrite}
        filtered={filtered}
        inserting={inserting}
        onInsert={canWrite && onInsert ? insertEntry : undefined}
      />
    </section>
  )
}
