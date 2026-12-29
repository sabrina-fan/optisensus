'use client'

import { usePendingActions } from '@optisensus/ui'
import { useMemo, useState } from 'react'
import {
  filterPersonalEntries,
  personalAssetsBasePath,
  type PersonalAssetsFilter,
  type PersonalAssetEntryView,
} from '../../../lib/personal-assets-model.ts'
import { usePersonalAssetsState } from '../../../lib/personal-assets-state.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { AssetBrowser, CopyValue } from '../asset-browser/index.ts'
import { personalAssetSlots } from './personalAssetSlots.tsx'
import { PersonalAssetsCreateForm } from './PersonalAssetsCreateForm.tsx'
import { PersonalAssetsFilters } from './PersonalAssetsFilters.tsx'
import { PersonalAssetsReceipt } from './PersonalAssetsReceipt.tsx'
import { PersonalAssetsToolbar } from './PersonalAssetsToolbar.tsx'

import styles from './Library.module.css'

const EMPTY_FILTER: PersonalAssetsFilter = { kind: '', category: '', tag: '', keyword: '' }

function PanelNotice({ notice }: { notice: ReturnType<typeof usePersonalAssetsState>['notice'] }) {
  if (!notice) return null
  const reference = notice.tone === 'success' && /^(已登记引用|已移除引用)「(.+)」(.*)$/u.exec(notice.text)
  return (
    <div
      className={styles.notice}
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

type Library = ReturnType<typeof usePersonalAssetsState>

function LibraryHeader({
  state,
  count,
  canWrite,
  notice,
  failed,
  reload,
}: {
  state: Library
  count: number
  canWrite: boolean
  notice: Library['notice']
  failed: boolean
  reload: () => Promise<void>
}) {
  return (
    <>
      <header className={styles.heading}>
        <h2>个人素材库</h2>
        <span data-testid="personal-assets-count">
          {count} / {state.entries.length} 条素材
        </span>
        {!failed && <PersonalAssetsReceipt receipt={state.receipt} lastExport={state.lastExport} />}
      </header>
      {!failed && <PanelNotice notice={notice} />}
      {!canWrite ? (
        <p className={styles.readonly} data-testid="personal-assets-readonly">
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
        loading={state.loading}
        onReload={reload}
      />
    </>
  )
}

function emptyMessage(count: number, canWrite: boolean) {
  if (count) return '没有符合筛选条件的素材。'
  return canWrite ? '个人素材库为空，导入 ZIP 或新建文字素材开始。' : '个人素材库为空。'
}

function useLibraryNotice(state: Library) {
  const [dismissed, dismiss] = useState<typeof state.notice>()
  const notice = state.notice === dismissed ? undefined : state.notice
  const failed = !state.receipt && notice?.tone === 'error'
  async function reload() {
    if (state.loading || state.busyKey !== undefined) return
    if (notice?.tone === 'error') dismiss(notice)
    await state.reload()
  }
  const error = failed && notice ? { message: notice.text, retry: reload } : undefined
  return { notice, failed, reload, error }
}

function usePersonalBrowse(state: Library) {
  const [filter, setFilter] = useState<PersonalAssetsFilter>(EMPTY_FILTER)
  const filtered = useMemo(() => filterPersonalEntries(state.entries, filter), [state.entries, filter])
  const selection = { ids: state.selected, toggle: state.toggleSelect }
  const query = { value: filter.keyword, change: (keyword: string) => setFilter({ ...filter, keyword }) }
  const filters = {
    active: [filter.kind, filter.category, filter.tag].filter(Boolean).length,
    controls: <PersonalAssetsFilters entries={state.entries} filter={filter} onChange={setFilter} />,
  }
  return { filtered, selection, query, filters }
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
  const { filtered, selection, query, filters } = usePersonalBrowse(state)
  const insert = usePendingActions(300)
  const { notice, failed, reload, error } = useLibraryNotice(state)
  function insertEntry(entry: PersonalAssetEntryView) {
    if (!canWrite || !onInsert || state.busyKey !== undefined) return
    void insert.run(entry.id, () => onInsert(entry)).catch(() => undefined)
  }
  return (
    <section
      className={styles.library}
      data-testid="personal-assets-panel"
      data-workbench={detail.workbench}
      data-can-write={String(canWrite)}
    >
      <LibraryHeader
        state={state}
        count={filtered.length}
        canWrite={canWrite}
        notice={notice}
        failed={failed}
        reload={reload}
      />
      <AssetBrowser
        testPrefix="personal"
        entries={filtered}
        error={error}
        loading={state.loading}
        access={canWrite ? 'write' : 'read'}
        disabled={state.busyKey !== undefined}
        pending={(entry) => insert.pending.has(entry.id)}
        selection={selection}
        create={<PersonalAssetsCreateForm busy={state.busyKey !== undefined} onCreate={state.createText} />}
        query={query}
        filters={filters}
        empty={emptyMessage(state.entries.length, canWrite)}
        slots={personalAssetSlots(state, onInsert ? insertEntry : undefined, insert.pending)}
      />
    </section>
  )
}
