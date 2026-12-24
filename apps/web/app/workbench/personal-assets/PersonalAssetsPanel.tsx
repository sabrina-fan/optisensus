'use client'

import { useMemo, useState } from 'react'
import {
  filterPersonalEntries,
  personalAssetsBasePath,
  type PersonalAssetsFilter,
} from '../../../lib/personal-assets-model.ts'
import { usePersonalAssetsState } from '../../../lib/personal-assets-state.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { PersonalAssetCard } from './PersonalAssetCard.tsx'
import { PersonalAssetsCreateForm } from './PersonalAssetsCreateForm.tsx'
import { PersonalAssetsFilters } from './PersonalAssetsFilters.tsx'
import { PersonalAssetsReceipt } from './PersonalAssetsReceipt.tsx'
import { PersonalAssetsToolbar } from './PersonalAssetsToolbar.tsx'

const EMPTY_FILTER: PersonalAssetsFilter = { kind: '', category: '', tag: '', keyword: '' }

function PanelNotice({ notice }: { notice: ReturnType<typeof usePersonalAssetsState>['notice'] }) {
  if (!notice) return null
  return (
    <p
      className={`personal-notice personal-notice--${notice.tone}`}
      data-testid="personal-assets-notice"
      data-tone={notice.tone}
      role={notice.tone === 'error' ? 'alert' : 'status'}
    >
      {notice.text}
    </p>
  )
}

function PanelList({
  state,
  canWrite,
  filtered,
}: {
  state: ReturnType<typeof usePersonalAssetsState>
  canWrite: boolean
  filtered: ReturnType<typeof filterPersonalEntries>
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
            ? '个人素材库为空，导入 ZIP 或新建文字素材开始。'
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
            busyKey: state.busyKey,
            selected: state.selected.includes(entry.id),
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

export function PersonalAssetsPanel({ detail }: { detail: WorkbenchDetail }) {
  const canWrite = detail.canWrite
  const base = personalAssetsBasePath(detail.workspace.id)
  const state = usePersonalAssetsState(base, canWrite)
  const [filter, setFilter] = useState<PersonalAssetsFilter>(EMPTY_FILTER)
  const filtered = useMemo(() => filterPersonalEntries(state.entries, filter), [state.entries, filter])
  return (
    <section
      className="os-card workbench-card personal-assets-card"
      data-testid="personal-assets-panel"
      data-workbench={detail.workbench}
      data-can-write={String(canWrite)}
    >
      <div className="section-head personal-assets-head">
        <div>
          <p className="eyebrow">LIBRARY · 我的素材</p>
          <h2>个人素材库与同步</h2>
          <p className="lede">
            素材条目与资产版本分离登记；重复导入 ZIP 各自生成独立条目
            ID，共享视频按条目独立持有，删除一条后其余仍可播放和重新导出。
          </p>
        </div>
        <span className="count-badge" data-testid="personal-assets-count">
          {filtered.length} / {state.entries.length} 条素材
        </span>
      </div>
      <PersonalAssetsReceipt receipt={state.receipt} lastExport={state.lastExport} />
      <PanelNotice notice={state.notice} />
      {!canWrite ? (
        <p className="personal-readonly" data-testid="personal-assets-readonly">
          当前为只读角色：可查看本人素材、核对保存回执与导出，不能导入、创建、编辑、删除或添加引用。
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
      {canWrite ? (
        <PersonalAssetsCreateForm busy={state.busyKey !== undefined} onCreate={state.createText} />
      ) : null}
      <PersonalAssetsFilters entries={state.entries} filter={filter} onChange={setFilter} />
      <PanelList state={state} canWrite={canWrite} filtered={filtered} />
    </section>
  )
}
